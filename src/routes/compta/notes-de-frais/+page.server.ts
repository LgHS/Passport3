import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireTresorierUser } from '$lib/server/auth';
import {
	corrigerNoteDeFrais,
	deciderNoteDeFrais,
	getNoteDeFrais,
	listNotesDeFrais,
	NoteDeFraisError,
	reouvrirNoteDeFrais,
	type NoteDeFrais,
	type NoteStatut
} from '$lib/server/compta/notesDeFrais';
import { parseFormDate, parseFormMoney } from '$lib/server/compta/dates';
import { mouvementsDes } from '$lib/server/compta/banque';
import { logAuditEvent } from '$lib/server/auditLog';
import { aChange, changement, vueNoteDeFrais } from '$lib/server/compta/auditVues';
import { displayName } from '$lib/types';

function parseStatut(v: string | null): NoteStatut | undefined {
	return v === 'soumise' || v === 'acceptee' || v === 'refusee' || v === 'remboursee' ? v : undefined;
}

// The member the claim is theirs: they see the decision in their own history on /profile.
const cible = (n: NoteDeFrais) => (n.tiersAuthentikPk !== null ? { pk: n.tiersAuthentikPk } : {});

export const load: PageServerLoad = async ({ url }) => {
	// `?note=12`: that claim alone, where a movement's page links to what it refunded.
	const noteId = Number(url.searchParams.get('note'));
	if (Number.isInteger(noteId) && noteId > 0) {
		const note = await getNoteDeFrais(noteId);
		const notes = note ? [note] : [];
		return { statut: null, seule: true, notes, remboursements: await mouvementsDes('note_de_frais', notes.map((n) => n.id)) };
	}
	const statut = parseStatut(url.searchParams.get('statut'));
	const notes = await listNotesDeFrais({ statut });
	// The movements that refunded each claim, by claim id.
	return { statut: statut ?? null, seule: false, notes, remboursements: await mouvementsDes('note_de_frais', notes.map((n) => n.id)) };
};

export const actions: Actions = {
	decider: async ({ request, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const formData = await request.formData();
		const id = Number(formData.get('noteId'));
		const acceptee = formData.get('decision') === 'accepter';
		const motif = String(formData.get('motif') ?? '').trim() || null;
		const note = Number.isInteger(id) ? await getNoteDeFrais(id) : null;
		if (!note) error(404, 'Note introuvable.');
		let apres: NoteDeFrais;
		try {
			apres = await deciderNoteDeFrais(note.id, { acceptee, motif, par: displayName(tresorier) });
		} catch (err) {
			if (err instanceof NoteDeFraisError) return fail(400, { error: err.message, noteId: note.id });
			throw err;
		}
		await logAuditEvent({ sub: tresorier.sub, label: displayName(tresorier) }, 'admin', acceptee ? 'compta.noteDeFrais.accepter' : 'compta.noteDeFrais.refuser', cible(apres), {
			noteId: apres.id,
			tiersId: apres.tiersId,
			...changement(vueNoteDeFrais(note), vueNoteDeFrais(apres))
		});
		return { success: acceptee ? 'Note acceptée. Elle est à rembourser depuis la banque.' : 'Note refusée.' };
	},

	// Takes an acceptance or a refusal back.
	reouvrir: async ({ request, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const id = Number((await request.formData()).get('noteId'));
		const note = Number.isInteger(id) ? await getNoteDeFrais(id) : null;
		if (!note) error(404, 'Note introuvable.');
		let apres: NoteDeFrais;
		try {
			apres = await reouvrirNoteDeFrais(note.id);
		} catch (err) {
			if (err instanceof NoteDeFraisError) return fail(400, { error: err.message, noteId: note.id });
			throw err;
		}
		await logAuditEvent({ sub: tresorier.sub, label: displayName(tresorier) }, 'admin', 'compta.noteDeFrais.reouvrir', cible(apres), {
			noteId: apres.id,
			tiersId: apres.tiersId,
			...changement(vueNoteDeFrais(note), vueNoteDeFrais(apres))
		});
		return { success: 'Décision annulée : la note attend à nouveau une décision.' };
	},

	corriger: async ({ request, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const formData = await request.formData();
		const id = Number(formData.get('noteId'));
		const note = Number.isInteger(id) ? await getNoteDeFrais(id) : null;
		if (!note) error(404, 'Note introuvable.');
		const date = parseFormDate(formData.get('date'));
		const montant = parseFormMoney(formData.get('montant'));
		const libelle = String(formData.get('libelle') ?? '').trim();
		if (!date) return fail(400, { error: 'Date invalide.', noteId: note.id });
		if (montant === null) return fail(400, { error: 'Montant invalide.', noteId: note.id });
		let apres: NoteDeFrais;
		try {
			apres = await corrigerNoteDeFrais(note.id, { date, libelle, montant });
		} catch (err) {
			if (err instanceof NoteDeFraisError) return fail(400, { error: err.message, noteId: note.id });
			throw err;
		}
		const c = changement(vueNoteDeFrais(note), vueNoteDeFrais(apres));
		// Saved as it was: nothing to trace.
		if (aChange(c)) {
			await logAuditEvent({ sub: tresorier.sub, label: displayName(tresorier) }, 'admin', 'compta.noteDeFrais.corriger', cible(apres), {
				noteId: apres.id,
				tiersId: apres.tiersId,
				...c
			});
		}
		return { success: 'Note modifiée.' };
	}
};
