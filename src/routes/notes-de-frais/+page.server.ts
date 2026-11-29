import { lienPassport, notifierCompta } from '$lib/server/compta/comptaNotifications';
import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import {
	countNotesSoumises,
	creerNoteDeFrais,
	getNoteDeFrais,
	listNotesDeFrais,
	NoteDeFraisError,
	retirerNoteDeFrais
} from '$lib/server/compta/notesDeFrais';
import { resolveTiersForUser } from '$lib/server/compta/tiers';
import { brusselsToday, parseFormDate, parseFormMoney, toIsoDate } from '$lib/server/compta/dates';
import { logAuditEvent } from '$lib/server/auditLog';
import { authentikPk, displayName } from '$lib/types';

// 10 MB, and only the kinds of file a receipt comes as.
const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic']);

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) redirect(302, '/login');
	const tiers = await resolveTiersForUser(locals.user);
	return {
		// null: no tiers yet — the page explains, same as /cotisation's "compte introuvable".
		tiers: tiers ? { id: tiers.id, iban: tiers.iban } : null,
		notes: tiers ? await listNotesDeFrais({ tiersId: tiers.id }) : [],
		// The date field's default and maximum: today in Brussels, not on the reader's clock.
		today: toIsoDate(brusselsToday())
	};
};

export const actions: Actions = {
	soumettre: async ({ request, locals }) => {
		if (!locals.user) redirect(302, '/login');
		const tiers = await resolveTiersForUser(locals.user);
		if (!tiers) error(404, 'Aucun tiers trouvé pour ton compte.');

		const formData = await request.formData();
		const date = parseFormDate(formData.get('date')) ?? (formData.get('date') ? null : brusselsToday());
		const libelle = String(formData.get('libelle') ?? '').trim();
		const montant = parseFormMoney(formData.get('montant'));
		const file = formData.get('justificatif');
		const echo = { values: { date: String(formData.get('date') ?? ''), libelle, montant: String(formData.get('montant') ?? '') } };
		if (!date) return fail(400, { ...echo, error: 'Date invalide.' });
		if (date.getTime() > brusselsToday().getTime()) return fail(400, { ...echo, error: 'La date ne peut pas être dans le futur.' });
		if (!libelle) return fail(400, { ...echo, error: 'Décris la dépense.' });
		if (montant === null || montant <= 0) return fail(400, { ...echo, error: 'Montant invalide.' });

		let justificatif = null;
		if (file instanceof File && file.size > 0) {
			if (file.size > MAX_BYTES) return fail(400, { ...echo, error: 'Justificatif trop volumineux (10 Mo max).' });
			if (!ALLOWED_TYPES.has(file.type)) return fail(400, { ...echo, error: 'Le justificatif doit être un PDF ou une image.' });
			justificatif = { nom: file.name, type: file.type, bytes: Buffer.from(await file.arrayBuffer()) };
		} else {
			return fail(400, { ...echo, error: 'Le justificatif est obligatoire.' });
		}

		const note = await creerNoteDeFrais({ tiersId: tiers.id, date, libelle, montant, justificatif });
		const pk = authentikPk(locals.user);
		await logAuditEvent({ sub: locals.user.sub, label: displayName(locals.user) }, 'user', 'noteDeFrais.soumettre', pk ? { pk } : { email: locals.user.email }, {
			noteId: note.id,
			date: toIsoDate(note.date),
			libelle: note.libelle,
			montant: note.montant,
			justificatif: note.justificatifNom
		});
		// Best effort, and only if the treasury switched it on. The channel isn't only the
		// treasurers': no name, no amount, no label, only how many claims wait.
		const enAttente = await countNotesSoumises();
		await notifierCompta(
			'notesDeFrais',
			`🧾 Nouvelle note de frais à traiter (${enAttente} en attente) : ${lienPassport('/compta/notes-de-frais?statut=soumise', 'notes de frais')}`
		);
		return { success: 'Note de frais envoyée à la trésorerie.' };
	},

	retirer: async ({ request, locals }) => {
		if (!locals.user) redirect(302, '/login');
		const tiers = await resolveTiersForUser(locals.user);
		if (!tiers) error(404, 'Aucun tiers trouvé pour ton compte.');
		const formData = await request.formData();
		const id = Number(formData.get('noteId'));
		const avant = Number.isInteger(id) ? await getNoteDeFrais(id) : null;
		try {
			await retirerNoteDeFrais(id, tiers.id);
		} catch (err) {
			if (err instanceof NoteDeFraisError) return fail(400, { error: err.message });
			throw err;
		}
		const pk = authentikPk(locals.user);
		await logAuditEvent({ sub: locals.user.sub, label: displayName(locals.user) }, 'user', 'noteDeFrais.retirer', pk ? { pk } : { email: locals.user.email }, {
			noteId: id,
			...(avant ? { date: toIsoDate(avant.date), libelle: avant.libelle, montant: avant.montant } : {})
		});
		return { success: 'Note retirée.' };
	}
};
