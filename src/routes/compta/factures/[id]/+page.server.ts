import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireTresorierUser } from '$lib/server/auth';
import {
	annulerBrouillon,
	annulerPaiement,
	attachPdf,
	corrigerFactureRecue,
	creerNoteDeCredit,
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
import { brusselsToday, parseFormDate, toIsoDate } from '$lib/server/compta/dates';
import { listRappels } from '$lib/server/compta/rappels';
import { definirRubrique, RubriqueError } from '$lib/server/compta/rubriquesDb';
import { parseRubrique, rubriqueParDefaut } from '$lib/rubriques';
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
		tiers: tiers.map((t) => ({ id: t.id, nom: tiersDisplayName(t), nature: t.nature })),
		mailConfigured: await isMailConfigured(),
		destinataires: facture.sens === 'emise' ? await destinatairesDe(facture) : [],
		// Why a draft can't be issued yet, said before the treasurer tries (factures.ts, verifierEmission).
		emissionImpossible: facture.sens === 'emise' && facture.statut === 'brouillon' ? await raisonNonEmettable(facture) : null,
		resteDu: resteDu(facture),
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
		// A credit note's lines are typed as the amounts credited: stored negative, whatever the sign typed.
		const input =
			facture.type === 'note_de_credit'
				? { ...parsed.input, lignes: parsed.input.lignes.map((l) => ({ ...l, prixUnitaire: -Math.abs(l.prixUnitaire) })) }
				: parsed.input;
		const r = await tenter(() => updateFacture(facture.id, input));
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
		// A credit note for all the invoice was still worth cancelled it, with the dues it announced
		// (validerFacture): traced on the original, which the note names. A partial one leaves it due
		// for the rest: its journal says so.
		if (validee.type === 'note_de_credit' && validee.factureOrigineId) {
			const acteur = acteurDe(tresorier);
			const origine = await getFacture(validee.factureOrigineId);
			if (origine?.statut === 'annulee') {
				await journaliser(validee.factureOrigineId, acteur, 'annulee', { via: 'note_de_credit', numero: validee.numero });
				await logAuditEvent(acteur, 'admin', 'compta.facture.annuleeParNoteDeCredit', await cible(validee.tiersId), {
					factureId: validee.factureOrigineId,
					numero: validee.factureOrigineNumero,
					tiers: validee.tiers.nom,
					noteDeCreditId: validee.id,
					noteDeCredit: validee.numero
				});
			} else {
				await journaliser(validee.factureOrigineId, acteur, 'note_de_credit', { numero: validee.numero, montant: Math.abs(validee.total), partielle: 'oui' });
			}
		}
		return { success: `${validee.type === 'note_de_credit' ? 'Note de crédit' : 'Facture'} ${validee.numero} validée.` };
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

	noteDeCredit: async ({ params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const facture = await loadFacture(params);
		const r = await tenter(() => creerNoteDeCredit(facture.id));
		if (!r.ok) return fail(400, { error: r.error });
		const nc = r.value;
		await audit(tresorier, 'compta.facture.noteDeCredit', facture, { noteDeCreditId: nc.id, total: nc.total });
		await journaliser(nc.id, acteurDe(tresorier), 'creee', { via: 'note_de_credit', factureId: facture.id, numero: facture.numero });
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
		if (!(pdf instanceof File) || pdf.size === 0) return fail(400, { error: 'Choisis un fichier PDF.' });
		if (pdf.type !== 'application/pdf') return fail(400, { error: 'Le fichier doit être un PDF.' });
		if (pdf.size > MAX_PDF_BYTES) return fail(400, { error: 'PDF trop volumineux (10 Mo max).' });
		await attachPdf(facture.id, Buffer.from(await pdf.arrayBuffer()));
		await audit(tresorier, 'compta.facture.pdf', facture, { fichier: pdf.name, taille: `${Math.round(pdf.size / 1024)} Ko` });
		return { success: 'PDF enregistré.' };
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
