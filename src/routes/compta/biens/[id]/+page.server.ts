import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireTresorierUser } from '$lib/server/auth';
import { deleteBien, getBien, RegistreError, sortirBien, updateBien } from '$lib/server/compta/biens';
import { facturesAchat } from '$lib/server/compta/biensPage';
import { bienInputFromForm, sortieFromForm } from '$lib/server/compta/registresValidation';
import { brusselsToday, toIsoDate } from '$lib/server/compta/dates';
import { aChange, changement, vueBien } from '$lib/server/compta/auditVues';
import { logAuditEvent } from '$lib/server/auditLog';
import { tableauAmortissement, valeurA } from '$lib/amortissement';
import { displayName, type AppUser } from '$lib/types';

async function loadBien(params: { id: string }) {
	const id = Number(params.id);
	const bien = Number.isInteger(id) && id > 0 ? await getBien(id) : null;
	if (!bien) error(404, 'Bien introuvable.');
	return bien;
}

export const load: PageServerLoad = async ({ params }) => {
	const bien = await loadBien(params);
	const today = brusselsToday();
	return {
		bien,
		valeurAujourdhui: valeurA(bien, today),
		tableau: tableauAmortissement(bien),
		factures: await facturesAchat(),
		todayIso: toIsoDate(today),
		// The edit form's fields, by name.
		values: {
			nom: bien.nom,
			type: bien.type,
			propriete: bien.propriete,
			dateAcquisition: toIsoDate(bien.dateAcquisition),
			valeurAcquisition: bien.valeurAcquisition.toFixed(2),
			dureeAnnees: String(bien.dureeAnnees),
			factureId: bien.factureId ? String(bien.factureId) : '',
			note: bien.note ?? ''
		}
	};
};

const auteur = (u: AppUser) => ({ sub: u.sub, label: displayName(u) });

export const actions: Actions = {
	update: async ({ request, params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const bien = await loadBien(params);
		const formData = await request.formData();
		const parsed = bienInputFromForm(formData);
		if (!parsed.ok) return fail(400, { error: parsed.error, values: Object.fromEntries(formData) as Record<string, string> });
		let apres;
		try {
			apres = await updateBien(bien.id, parsed.value);
		} catch (err) {
			if (err instanceof RegistreError) return fail(400, { error: err.message, values: Object.fromEntries(formData) as Record<string, string> });
			throw err;
		}
		const c = changement(vueBien(bien), vueBien(apres));
		if (aChange(c)) await logAuditEvent(auteur(tresorier), 'admin', 'compta.bien.update', {}, { bienId: bien.id, ...c });
		return { success: 'Bien modifié.' };
	},

	sortie: async ({ request, params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const bien = await loadBien(params);
		const parsed = sortieFromForm(await request.formData());
		if (!parsed.ok) return fail(400, { error: parsed.error });
		try {
			await sortirBien(bien.id, parsed.value);
		} catch (err) {
			if (err instanceof RegistreError) return fail(400, { error: err.message });
			throw err;
		}
		await logAuditEvent(auteur(tresorier), 'admin', 'compta.bien.sortie', {}, {
			bienId: bien.id,
			nom: bien.nom,
			before: { sortie: bien.dateSortie ? toIsoDate(bien.dateSortie) : null },
			after: { sortie: toIsoDate(parsed.value.date) }
		});
		return { success: 'Sortie enregistrée.' };
	},

	retour: async ({ params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const bien = await loadBien(params);
		if (!bien.dateSortie) return { success: 'Le bien est déjà en service.' };
		await sortirBien(bien.id, null);
		await logAuditEvent(auteur(tresorier), 'admin', 'compta.bien.retour', {}, {
			bienId: bien.id,
			nom: bien.nom,
			before: { sortie: toIsoDate(bien.dateSortie) },
			after: { sortie: null }
		});
		return { success: 'Bien remis en service.' };
	},

	delete: async ({ params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const bien = await loadBien(params);
		await deleteBien(bien.id);
		await logAuditEvent(auteur(tresorier), 'admin', 'compta.bien.delete', {}, { bienId: bien.id, ...vueBien(bien) });
		redirect(303, '/compta/biens');
	}
};
