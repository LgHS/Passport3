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
	validerFacture,
	type Facture
} from '$lib/server/compta/factures';
import { factureInputFromForm } from '$lib/server/compta/factureForm';
import { destinatairesDe, envoyerFacture } from '$lib/server/compta/factureMail';
import { isMailConfigured, MailError } from '$lib/server/compta/mailer';
import { getTiers, listTiers, tiersDisplayName } from '$lib/server/compta/tiers';
import { parseFormDate } from '$lib/server/compta/dates';
import { listRappels } from '$lib/server/compta/rappels';
import { definirRubrique } from '$lib/server/compta/rubriquesDb';
import { parseRubrique, rubriqueParDefaut } from '$lib/rubriques';
import { logAuditEvent } from '$lib/server/auditLog';
import { changement, vueFacture } from '$lib/server/compta/auditVues';
import { acteurDe, ajouterNote, journaliser, listJournal, NoteError, NOTE_MAX } from '$lib/server/compta/factureJournal';
import type { FactureJournalAction } from '$lib/compta';
import { displayName, type AppUser } from '$lib/types';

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
		journal: await listJournal(facture.id),
		noteMax: NOTE_MAX
	};
};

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

// Every event names the invoice (id, number, tiers); the rest is its before/after, or the flat
// state of what was added — see auditVues.ts.
async function audit(user: AppUser, action: string, facture: Facture, details: Record<string, unknown> = {}) {
	const journal = JOURNAL[action];
	if (journal) await journaliser(facture.id, acteurDe(user), journal, Object.keys(details).length > 0 ? details : null);
	return logAuditEvent({ sub: user.sub, label: displayName(user) }, 'admin', action, {}, {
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
	payeeLe: f.payeeLe ? f.payeeLe.toISOString().slice(0, 10) : null
});

async function nomTiers(id: number): Promise<string> {
	const t = await getTiers(id);
	return t ? tiersDisplayName(t) : `#${id}`;
}

function echo(formData: FormData) {
	const values: Record<string, string> = {};
	for (const [k, v] of formData.entries()) if (typeof v === 'string' && !k.startsWith('ligne_')) values[k] = v;
	const libelles = formData.getAll('ligne_libelle').map(String);
	const quantites = formData.getAll('ligne_quantite').map(String);
	const prix = formData.getAll('ligne_prix').map(String);
	return { values, lignes: libelles.map((libelle, i) => ({ libelle, quantite: quantites[i] ?? '1', prix: prix[i] ?? '' })) };
}

// Every action funnels FactureError into a 400 with its message: those are business refusals
// ("only a draft can be edited"), not bugs.
async function run<T>(fn: () => Promise<T>, onError: (message: string) => ReturnType<typeof fail>) {
	try {
		return await fn();
	} catch (err) {
		if (err instanceof FactureError) return onError(err.message);
		throw err;
	}
}

export const actions: Actions = {
	update: async ({ request, params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const facture = await loadFacture(params);
		const formData = await request.formData();
		const parsed = factureInputFromForm(formData);
		if (!parsed.ok) return fail(400, { error: parsed.error, ...echo(formData) });
		if (parsed.input.sens !== facture.sens) return fail(400, { error: 'Le sens d’une facture ne change pas.', ...echo(formData) });
		return run(
			async () => {
				await updateFacture(facture.id, parsed.input);
				await audit(tresorier, 'compta.facture.update', facture, changement(vueFacture(facture, facture.tiers.nom), vueFacture(parsed.input, await nomTiers(parsed.input.tiersId))));
				return { success: 'Brouillon enregistré.' };
			},
			(message) => fail(400, { error: message, ...echo(formData) })
		);
	},

	// A received invoice stays correctable after it was registered (see corrigerFactureRecue).
	corriger: async ({ request, params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const facture = await loadFacture(params);
		const formData = await request.formData();
		formData.set('sens', 'recue');
		const parsed = factureInputFromForm(formData);
		if (!parsed.ok) return fail(400, { error: parsed.error, ...echo(formData) });
		return run(
			async () => {
				const corrigee = await corrigerFactureRecue(facture.id, parsed.input);
				await audit(tresorier, 'compta.facture.corriger', facture, changement(vueFacture(facture, facture.tiers.nom), vueFacture(corrigee, corrigee.tiers.nom)));
				return { success: 'Facture corrigée.' };
			},
			(message) => fail(400, { error: message, ...echo(formData) })
		);
	},

	supprimer: async ({ params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const facture = await loadFacture(params);
		const result = await run(
			async () => {
				await supprimerFactureRecue(facture.id);
				await audit(tresorier, 'compta.facture.supprimer', facture, vueFacture(facture, facture.tiers.nom));
				return null;
			},
			(message) => fail(400, { error: message })
		);
		if (result) return result;
		redirect(303, '/compta/factures?sens=recue');
	},

	annulerPaiement: async ({ params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const facture = await loadFacture(params);
		return run(
			async () => {
				const apres = await annulerPaiement(facture.id);
				await audit(tresorier, 'compta.facture.annulerPaiement', facture, changement(etat(facture), etat(apres)));
				return { success: 'Paiement annulé : la facture est à nouveau à payer.' };
			},
			(message) => fail(400, { error: message })
		);
	},

	rubrique: async ({ request, params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const facture = await loadFacture(params);
		const raw = String((await request.formData()).get('rubrique') ?? '');
		const rubrique = raw ? parseRubrique(raw, facture.sens === 'emise' ? 'recette' : 'depense') : null;
		if (raw && !rubrique) return fail(400, { error: 'Rubrique invalide pour cette facture.' });
		await definirRubrique('facture', facture.id, rubrique);
		await audit(tresorier, 'compta.rubrique.update', facture, changement({ rubrique: facture.rubrique ?? 'par défaut' }, { rubrique: rubrique ?? 'par défaut' }));
		return { success: 'Rubrique enregistrée.' };
	},

	valider: async ({ params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const facture = await loadFacture(params);
		return run(
			async () => {
				const validee = await validerFacture(facture.id);
				await audit(tresorier, 'compta.facture.valider', facture, changement(etat(facture), etat(validee)));
				return { success: `Facture ${validee.numero} validée.` };
			},
			(message) => fail(400, { error: message })
		);
	},

	marquerPayee: async ({ request, params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const facture = await loadFacture(params);
		const formData = await request.formData();
		const raw = formData.get('payeeLe');
		const payeeLe = raw ? parseFormDate(raw) : null;
		if (raw && !payeeLe) return fail(400, { error: 'Date de paiement invalide.' });
		return run(
			async () => {
				const apres = await marquerPayee(facture.id, payeeLe ?? undefined);
				await audit(tresorier, 'compta.facture.payee', facture, changement(etat(facture), etat(apres)));
				return { success: 'Facture marquée payée.' };
			},
			(message) => fail(400, { error: message })
		);
	},

	annuler: async ({ params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const facture = await loadFacture(params);
		return run(
			async () => {
				await annulerBrouillon(facture.id);
				await audit(tresorier, 'compta.facture.annuler', facture, changement(etat(facture), { ...etat(facture), statut: 'annulee' }));
				return { success: 'Brouillon annulé.' };
			},
			(message) => fail(400, { error: message })
		);
	},

	noteDeCredit: async ({ params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const facture = await loadFacture(params);
		let id: number | null = null;
		const failed = await run(
			async () => {
				const nc = await creerNoteDeCredit(facture.id);
				id = nc.id;
				await audit(tresorier, 'compta.facture.noteDeCredit', facture, { noteDeCreditId: nc.id, total: nc.total });
				await journaliser(nc.id, acteurDe(tresorier), 'creee', { via: 'note_de_credit', factureId: facture.id, numero: facture.numero });
				return null;
			},
			(message) => fail(400, { error: message })
		);
		if (failed) return failed;
		redirect(303, `/compta/factures/${id}`);
	},

	envoyer: async ({ params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const facture = await loadFacture(params);
		try {
			const to = await envoyerFacture(facture.id);
			await audit(tresorier, 'compta.facture.envoyer', facture, { to: to.join(', ') });
			return { success: `Envoyée à ${to.join(', ')}.` };
		} catch (err) {
			if (err instanceof MailError) return fail(400, { error: err.message });
			throw err;
		}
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

	// Internal note: for the treasury only — never printed, never sent. Kept as written, like the
	// rest of the journal.
	note: async ({ request, params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const facture = await loadFacture(params);
		const texte = String((await request.formData()).get('texte') ?? '');
		try {
			await ajouterNote(facture.id, acteurDe(tresorier), texte);
		} catch (err) {
			if (err instanceof NoteError) return fail(400, { error: err.message, noteTexte: texte });
			throw err;
		}
		return { success: 'Note ajoutée.' };
	}
};
