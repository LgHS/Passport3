import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireTresorierUser } from '$lib/server/auth';
import { ajouterEvenement, deleteGarantie, encours, getGarantie, RegistreError, supprimerEvenement, updateGarantie } from '$lib/server/compta/biens';
import { evenementFromForm, garantieInputFromForm } from '$lib/server/compta/registresValidation';
import { brusselsToday, toIsoDate } from '$lib/server/compta/dates';
import { getTiers, listTiers, tiersDisplayName } from '$lib/server/compta/tiers';
import { aChange, changement, vueGarantie, vueGarantieEvenement } from '$lib/server/compta/auditVues';
import { logAuditEvent } from '$lib/server/auditLog';
import { displayName, type AppUser } from '$lib/types';

async function loadGarantie(params: { id: string }) {
	const id = Number(params.id);
	const garantie = Number.isInteger(id) && id > 0 ? await getGarantie(id) : null;
	if (!garantie) error(404, 'Garantie introuvable.');
	return garantie;
}

const auteur = (u: AppUser) => ({ sub: u.sub, label: displayName(u) });

export const load: PageServerLoad = async ({ params }) => {
	const garantie = await loadGarantie(params);
	const today = brusselsToday();
	// Each event with what was out once it happened.
	let cumul = 0;
	const historique = garantie.evenements.map((e) => {
		cumul = Math.round((cumul + (e.type === 'donnee' ? e.montant : -e.montant)) * 100) / 100;
		return { ...e, apres: cumul };
	});
	return {
		garantie,
		historique,
		encours: encours(garantie, today),
		todayIso: toIsoDate(today),
		tiers: (await listTiers({ actifOnly: true })).map((t) => ({ id: t.id, nom: tiersDisplayName(t), nature: t.nature, numeroEntreprise: t.numeroEntreprise })),
		values: { tiersId: String(garantie.tiersId), objet: garantie.objet, note: garantie.note ?? '' }
	};
};

export const actions: Actions = {
	update: async ({ request, params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const garantie = await loadGarantie(params);
		const formData = await request.formData();
		const parsed = garantieInputFromForm(formData);
		if (!parsed.ok) return fail(400, { error: parsed.error, values: Object.fromEntries(formData) as Record<string, string> });
		if (!(await getTiers(parsed.value.tiersId))) return fail(400, { error: 'Bénéficiaire introuvable.', values: Object.fromEntries(formData) as Record<string, string> });
		const apres = await updateGarantie(garantie.id, parsed.value);
		const c = changement(vueGarantie(garantie), vueGarantie(apres));
		if (aChange(c)) await logAuditEvent(auteur(tresorier), 'admin', 'compta.garantie.update', {}, { garantieId: garantie.id, ...c });
		return { success: 'Garantie modifiée.' };
	},

	evenement: async ({ request, params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const garantie = await loadGarantie(params);
		const parsed = evenementFromForm(await request.formData());
		if (!parsed.ok) return fail(400, { error: parsed.error });
		let e;
		try {
			e = await ajouterEvenement(garantie.id, parsed.value);
		} catch (err) {
			if (err instanceof RegistreError) return fail(400, { error: err.message });
			throw err;
		}
		await logAuditEvent(auteur(tresorier), 'admin', 'compta.garantie.evenement.create', {}, {
			garantieId: garantie.id,
			...vueGarantie(garantie),
			...vueGarantieEvenement(e)
		});
		return { success: e.type === 'donnee' ? 'Garantie donnée enregistrée.' : 'Récupération enregistrée.' };
	},

	supprimerEvenement: async ({ request, params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const garantie = await loadGarantie(params);
		const id = Number((await request.formData()).get('evenementId'));
		let e;
		try {
			e = await supprimerEvenement(garantie.id, id);
		} catch (err) {
			if (err instanceof RegistreError) return fail(400, { error: err.message });
			throw err;
		}
		await logAuditEvent(auteur(tresorier), 'admin', 'compta.garantie.evenement.delete', {}, {
			garantieId: garantie.id,
			...vueGarantie(garantie),
			...vueGarantieEvenement(e)
		});
		return { success: 'Événement supprimé.' };
	},

	delete: async ({ params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const garantie = await loadGarantie(params);
		try {
			await deleteGarantie(garantie.id);
		} catch (err) {
			if (err instanceof RegistreError) return fail(400, { error: err.message });
			throw err;
		}
		await logAuditEvent(auteur(tresorier), 'admin', 'compta.garantie.delete', {}, { garantieId: garantie.id, ...vueGarantie(garantie) });
		redirect(303, '/compta/garanties');
	}
};
