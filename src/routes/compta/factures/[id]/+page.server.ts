import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireTresorierUser } from '$lib/server/auth';
import {
	annulerBrouillon,
	annulerPaiement,
	attachPdf,
	corrigerFactureRecue,
	emettreNoteDeCredit,
	lignesACrediter,
	listNotesDeCreditDe,
	definirCategories,
	FactureError,
	getFacture,
	marquerPayee,
	supprimerFactureRecue,
	updateFacture,
	resteDu,
	validerFacture,
	verifierEmission,
	type Facture
} from '$lib/server/compta/factures';
import { getComptaSettings } from '$lib/server/compta/settings';
import { echoFactureForm, factureInputFromForm } from '$lib/server/compta/factureValidation';
import { destinatairesDe, envoyerFacture } from '$lib/server/compta/factureMail';
import { isMailConfigured, MailError } from '$lib/server/compta/mailer';
import { getTiers, listTiers, tiersDisplayName } from '$lib/server/compta/tiers';
import { brusselsToday, parseFormDate, parseFormMoney, toIsoDate } from '$lib/server/compta/dates';
import { listRappels } from '$lib/server/compta/rappels';
import { documentEnPdf, DocumentError } from '$lib/server/compta/documentEnPdf';
import { mouvementsDes } from '$lib/server/compta/banque';
import { definirRubrique, RubriqueError } from '$lib/server/compta/rubriquesDb';
import { parseRubrique, rubriqueParDefaut } from '$lib/rubriques';
import { categorieLabel, parseCategorie, type Categorie } from '$lib/categories';
import { logAuditEvent } from '$lib/server/auditLog';
import { aChange, changement, vueFacture } from '$lib/server/compta/auditVues';
import { acteurDe, ajouterNote, journaliser, listJournal, NoteError, NOTE_MAX } from '$lib/server/compta/factureJournal';
import type { FactureJournalAction } from '$lib/compta';
import type { AppUser } from '$lib/types';

const MAX_PDF_BYTES = 10 * 1024 * 1024;

async function loadFacture(params: { id: string }) {
	const id = Number(params.id);
	if (!Number.isInteger(id) || id <= 0) error(404, 'Facture introuvable.');
	const facture = await getFacture(id);
	if (!facture) error(404, 'Facture introuvable.');
	return facture;
}

export const load: PageServerLoad = async ({ params }) => {
	const facture = await loadFacture(params);
	// The tiers list is only needed where the invoice can be edited: a draft, or a received one.
	const tiers = facture.statut === 'brouillon' || facture.sens === 'recue' ? await listTiers({ actifOnly: true }) : [];
	return {
		facture,
		rubriqueParDefaut: rubriqueParDefaut({ type: 'facture', sens: facture.sens, cotisationType: facture.cotisation?.type ?? null }),
		rappels: facture.sens === 'emise' ? await listRappels(facture.id) : [],
		tiers: tiers.map((t) => ({ id: t.id, nom: tiersDisplayName(t), nature: t.nature, numeroEntreprise: t.numeroEntreprise, estClient: t.estClient, estFournisseur: t.estFournisseur })),
		mailConfigured: await isMailConfigured(),
		destinataires: facture.sens === 'emise' ? await destinatairesDe(facture) : [],
		// Why a draft can't be issued yet, said before the treasurer tries (factures.ts, verifierEmission).
		emissionImpossible: facture.sens === 'emise' && facture.statut === 'brouillon' ? await raisonNonEmettable(facture) : null,
		resteDu: resteDu(facture),
		// An issued invoice's lines and what each can still be credited for (the credit note form).
		aCrediter:
			facture.sens === 'emise' && facture.type === 'facture' && (facture.statut === 'validee' || facture.statut === 'payee')
				? await lignesACrediter(facture.id)
				: [],
		// Where the money came from: the movements allocated to it, and the credit notes issued
		// against it (or, for a credit note, the invoice it credits, already in `facture`).
		mouvements: (await mouvementsDes('facture', [facture.id]))[facture.id] ?? [],
		notesDeCredit:
			facture.type === 'facture'
				? (await listNotesDeCreditDe(facture.id)).map((n) => ({ id: n.id, numero: n.numero, date: n.dateEmission, total: n.total, statut: n.statut }))
				: [],
		journal: await listJournal(facture.id),
		noteMax: NOTE_MAX,
		// The payment date's default: today in Brussels, not the reader's clock.
		today: toIsoDate(brusselsToday())
	};
};

async function raisonNonEmettable(facture: Facture): Promise<string | null> {
	const [client, settings] = await Promise.all([getTiers(facture.tiersId), getComptaSettings()]);
	if (!client) return 'Le tiers de cette facture est introuvable.';
	try {
		verifierEmission(facture, client, settings);
		return null;
	} catch (err) {
		if (err instanceof FactureError) return err.message;
		throw err;
	}
}

// The invoice's own journal line for each audited action; a deleted invoice has no journal left.
const JOURNAL: Record<string, Exclude<FactureJournalAction, 'note'>> = {
	'compta.facture.update': 'modifiee',
	'compta.facture.corriger': 'corrigee',
	'compta.facture.annulerPaiement': 'paiement_annule',
	'compta.rubrique.update': 'rubrique',
	'compta.facture.categories': 'categories',
	'compta.facture.valider': 'validee',
	'compta.facture.payee': 'payee',
	'compta.facture.annuler': 'annulee',
	'compta.facture.noteDeCredit': 'note_de_credit',
	'compta.facture.envoyer': 'envoyee',
	'compta.facture.pdf': 'pdf_joint'
};

// The audit's target: the member whose account the invoice's tiers is, if any (CLAUDE.md, « Audit »).
async function cible(tiersId: number): Promise<{ pk?: number }> {
	const tiers = await getTiers(tiersId);
	return tiers?.authentikPk ? { pk: tiers.authentikPk } : {};
}

// Every event names the invoice (id, number, tiers); the rest is its before/after, or the flat
// state of what was added — see auditVues.ts. The journal gets the same details unless the
// action gives its own (the recipients of a mail, which the audit doesn't keep).
async function audit(
	user: AppUser,
	action: string,
	facture: Facture,
	details: Record<string, unknown> = {},
	detailsJournal: Record<string, unknown> = details
) {
	const acteur = acteurDe(user);
	const journal = JOURNAL[action];
	if (journal) await journaliser(facture.id, acteur, journal, Object.keys(detailsJournal).length > 0 ? detailsJournal : null);
	await logAuditEvent(acteur, 'admin', action, await cible(facture.tiersId), {
		factureId: facture.id,
		numero: facture.numero,
		tiers: facture.tiers.nom,
		...details
	});
}

// What a status change touches, for its before/after.
const etat = (f: Facture) => ({
	statut: f.statut,
	numero: f.numero,
	payeeLe: f.payeeLe ? toIsoDate(f.payeeLe) : null
});

// A FactureError is a business refusal ("only a draft can be edited"), not a bug: the action turns
// it into a 400 with its message. Only the write goes through here, never the audit that follows.
async function tenter<T>(fn: () => Promise<T>): Promise<{ ok: true; value: T } | { ok: false; error: string }> {
	try {
		return { ok: true, value: await fn() };
	} catch (err) {
		if (err instanceof FactureError) return { ok: false, error: err.message };
		throw err;
	}
}

export const actions: Actions = {
	update: async ({ request, params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const facture = await loadFacture(params);
		const formData = await request.formData();
		const parsed = factureInputFromForm(formData);
		if (!parsed.ok) return fail(400, { error: parsed.error, ...echoFactureForm(formData) });
		if (parsed.input.sens !== facture.sens) return fail(400, { error: 'Le sens d’une facture ne change pas.', ...echoFactureForm(formData) });
		const r = await tenter(() => updateFacture(facture.id, parsed.input));
		if (!r.ok) return fail(400, { error: r.error, ...echoFactureForm(formData) });
		const c = changement(vueFacture(facture, facture.tiers.nom), vueFacture(r.value, r.value.tiers.nom));
		if (aChange(c)) await audit(tresorier, 'compta.facture.update', r.value, c);
		return { success: 'Brouillon enregistré.' };
	},

	// A received invoice stays correctable after it was registered (see corrigerFactureRecue).
	corriger: async ({ request, params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const facture = await loadFacture(params);
		const formData = await request.formData();
		formData.set('sens', 'recue');
		const parsed = factureInputFromForm(formData);
		if (!parsed.ok) return fail(400, { error: parsed.error, ...echoFactureForm(formData) });
		const r = await tenter(() => corrigerFactureRecue(facture.id, parsed.input));
		if (!r.ok) return fail(400, { error: r.error, ...echoFactureForm(formData) });
		const c = changement(vueFacture(facture, facture.tiers.nom), vueFacture(r.value, r.value.tiers.nom));
		if (aChange(c)) await audit(tresorier, 'compta.facture.corriger', r.value, c);
		return { success: 'Facture modifiée.' };
	},

	supprimer: async ({ params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const facture = await loadFacture(params);
		const r = await tenter(() => supprimerFactureRecue(facture.id));
		if (!r.ok) return fail(400, { error: r.error });
		await audit(tresorier, 'compta.facture.supprimer', facture, vueFacture(facture, facture.tiers.nom));
		redirect(303, '/compta/factures?sens=recue');
	},

	annulerPaiement: async ({ params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const facture = await loadFacture(params);
		const r = await tenter(() => annulerPaiement(facture.id));
		if (!r.ok) return fail(400, { error: r.error });
		await audit(tresorier, 'compta.facture.annulerPaiement', r.value, changement(etat(facture), etat(r.value)));
		return { success: 'Paiement annulé : la facture est à nouveau à payer.' };
	},

	// The category of each line, on an invoice that can't be edited any more (validated, paid…): it
	// sorts the books, it isn't printed. Fields `categorie_<line id>`; empty = none.
	categories: async ({ request, params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const facture = await loadFacture(params);
		const formData = await request.formData();
		const choix = new Map<number, Categorie | null>();
		for (const l of facture.lignes) {
			const raw = formData.get(`categorie_${l.id}`);
			if (raw === null) continue;
			const categorie = parseCategorie(raw, facture.sens);
			if (raw !== '' && !categorie) return fail(400, { error: `« ${l.libelle} » : catégorie invalide pour cette facture.` });
			choix.set(l.id, categorie);
		}
		const changees = await definirCategories(facture.id, choix);
		if (changees.length === 0) return { success: 'Catégories enregistrées.' };
		// Each line by its description, the category by its label; « aucune » when removed.
		const nom = (c: Categorie | null) => (c ? categorieLabel(c) : 'aucune');
		await audit(tresorier, 'compta.facture.categories', facture, {
			before: Object.fromEntries(changees.map((c) => [c.libelle, nom(c.avant)])),
			after: Object.fromEntries(changees.map((c) => [c.libelle, nom(c.apres)]))
		});
		return { success: 'Catégories enregistrées.' };
	},

	rubrique: async ({ request, params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const facture = await loadFacture(params);
		const raw = String((await request.formData()).get('rubrique') ?? '');
		const rubrique = raw ? parseRubrique(raw, facture.sens === 'emise' ? 'recette' : 'depense') : null;
		if (raw && !rubrique) return fail(400, { error: 'Cette rubrique ne convient pas à cette facture.' });
		try {
			await definirRubrique('facture', facture.id, rubrique);
		} catch (err) {
			if (!(err instanceof RubriqueError)) throw err;
			console.error(`[factures] rubrique de la facture ${facture.id} :`, err.message);
			return fail(400, { error: 'La rubrique n’a pas pu être enregistrée : recharge la page et réessaie.' });
		}
		const c = changement({ rubrique: facture.rubrique ?? 'par défaut' }, { rubrique: rubrique ?? 'par défaut' });
		if (aChange(c)) await audit(tresorier, 'compta.rubrique.update', facture, c);
		return { success: 'Rubrique enregistrée.' };
	},

	valider: async ({ params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const facture = await loadFacture(params);
		const r = await tenter(() => validerFacture(facture.id));
		if (!r.ok) return fail(400, { error: r.error });
		const validee = r.value;
		await audit(tresorier, 'compta.facture.valider', validee, changement(etat(facture), etat(validee)));
		return { success: `Facture ${validee.numero} validée.` };
	},

	marquerPayee: async ({ request, params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const facture = await loadFacture(params);
		const formData = await request.formData();
		const raw = formData.get('payeeLe');
		const payeeLe = raw ? parseFormDate(raw) : null;
		if (raw && !payeeLe) return fail(400, { error: 'Date de paiement invalide.' });
		const r = await tenter(() => marquerPayee(facture.id, payeeLe ?? undefined));
		if (!r.ok) return fail(400, { error: r.error });
		await audit(tresorier, 'compta.facture.payee', r.value, changement(etat(facture), etat(r.value)));
		return { success: facture.type === 'note_de_credit' ? 'Note de crédit marquée remboursée.' : 'Facture marquée payée.' };
	},

	annuler: async ({ params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const facture = await loadFacture(params);
		const r = await tenter(() => annulerBrouillon(facture.id));
		if (!r.ok) return fail(400, { error: r.error });
		await audit(tresorier, 'compta.facture.annuler', r.value, changement(etat(facture), etat(r.value)));
		return { success: 'Brouillon annulé.' };
	},

	// The lines ticked on the invoice, each for the amount typed (all it can still be credited by
	// default): one credit note, numbered and validated at once (factures.ts, emettreNoteDeCredit).
	noteDeCredit: async ({ request, params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const acteur = acteurDe(tresorier);
		const facture = await loadFacture(params);
		const formData = await request.formData();
		const choix: { ligneId: number; montant: number }[] = [];
		for (const id of formData.getAll('ligne').map(Number)) {
			if (!Number.isInteger(id)) continue;
			const montant = parseFormMoney(formData.get(`montant_${id}`));
			if (montant === null || !(montant > 0)) return fail(400, { error: 'Montant à créditer invalide : un nombre positif, comme 12,50.' });
			choix.push({ ligneId: id, montant });
		}
		const motif = String(formData.get('motif') ?? '').trim().slice(0, 500) || null;
		const r = await tenter(() => emettreNoteDeCredit(facture.id, choix, motif));
		if (!r.ok) return fail(400, { error: r.error });
		const nc = r.value;
		const origine = await getFacture(facture.id);
		const annulee = origine?.statut === 'annulee';
		await audit(tresorier, 'compta.facture.noteDeCredit', facture, {
			noteDeCreditId: nc.id,
			noteDeCredit: nc.numero,
			montant: Math.abs(nc.total),
			lignes: nc.lignes.length,
			facture: annulee ? 'annulée' : 'reste due pour le reste'
		});
		await journaliser(nc.id, acteur, 'creee', { via: 'note_de_credit', factureId: facture.id, numero: facture.numero });
		await journaliser(nc.id, acteur, 'validee', { numero: nc.numero, total: nc.total });
		// Credited for all it was still worth, the invoice is cancelled with the dues it announced:
		// traced on it. Credited in part, it stays due for the rest: its journal says so.
		if (annulee) {
			await journaliser(facture.id, acteur, 'annulee', { via: 'note_de_credit', numero: nc.numero });
			await logAuditEvent(acteur, 'admin', 'compta.facture.annuleeParNoteDeCredit', await cible(facture.tiersId), {
				factureId: facture.id,
				numero: facture.numero,
				tiers: facture.tiers.nom,
				noteDeCreditId: nc.id,
				noteDeCredit: nc.numero
			});
		}
		redirect(303, `/compta/factures/${nc.id}`);
	},

	envoyer: async ({ params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const facture = await loadFacture(params);
		let envoi;
		try {
			envoi = await envoyerFacture(facture.id);
		} catch (err) {
			if (err instanceof MailError) return fail(400, { error: err.message });
			throw err;
		}
		// The audit keeps how many people got it, not their addresses; the invoice's journal, read
		// by the treasury only, keeps who.
		await audit(tresorier, 'compta.facture.envoyer', facture, { destinataires: envoi.to.length }, { to: envoi.to });
		if (!envoi.enregistre) return fail(500, { error: 'Le mail est parti, mais son envoi n’a pas pu être noté sur la facture.' });
		return { success: `Facture envoyée à ${envoi.to.join(', ')}.` };
	},

	attachPdf: async ({ request, params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const facture = await loadFacture(params);
		if (facture.sens !== 'recue') return fail(400, { error: 'Le PDF d’une facture émise est généré à la validation.' });
		const formData = await request.formData();
		const pdf = formData.get('pdf');
		if (!(pdf instanceof File) || pdf.size === 0) return fail(400, { error: 'Choisis un fichier : PDF, JPEG ou PNG.' });
		if (pdf.size > MAX_PDF_BYTES) return fail(400, { error: 'Fichier trop volumineux (10 Mo max).' });
		// A photo or a scan becomes a PDF here: stored invoices are always PDFs.
		let bytes: Buffer;
		try {
			bytes = await documentEnPdf(Buffer.from(await pdf.arrayBuffer()), pdf.name);
		} catch (err) {
			if (err instanceof DocumentError) return fail(400, { error: err.message });
			throw err;
		}
		await attachPdf(facture.id, bytes);
		await audit(tresorier, 'compta.facture.pdf', facture, { fichier: pdf.name, taille: `${Math.round(pdf.size / 1024)} Ko` });
		return { success: 'Document enregistré.' };
	},

	// Internal note: for the treasury only — never printed, never sent. Kept as written in the
	// invoice's journal; the audit only says a note was added, never what it says.
	note: async ({ request, params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const acteur = acteurDe(tresorier);
		const facture = await loadFacture(params);
		const texte = String((await request.formData()).get('texte') ?? '');
		try {
			await ajouterNote(facture.id, acteur, texte);
		} catch (err) {
			if (err instanceof NoteError) return fail(400, { error: err.message, noteTexte: texte });
			throw err;
		}
		await logAuditEvent(acteur, 'admin', 'compta.facture.note', await cible(facture.tiersId), {
			factureId: facture.id,
			numero: facture.numero
		});
		return { success: 'Note ajoutée.' };
	}
};
