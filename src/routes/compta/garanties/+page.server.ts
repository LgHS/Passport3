import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireTresorierUser } from '$lib/server/auth';
import { createGarantie, encours, listGaranties, totalGaranties } from '$lib/server/compta/biens';
import { garantieInputFromForm } from '$lib/server/compta/registresValidation';
import { brusselsToday, parseFormDate, toIsoDate } from '$lib/server/compta/dates';
import { getTiers, listTiers, tiersDisplayName } from '$lib/server/compta/tiers';
import { vueGarantie } from '$lib/server/compta/auditVues';
import { logAuditEvent } from '$lib/server/auditLog';
import { displayName } from '$lib/types';

export const load: PageServerLoad = async ({ url }) => {
	// What is out at a chosen day (default today).
	const date = parseFormDate(url.searchParams.get('date')) ?? brusselsToday();
	const [garanties, tiers] = await Promise.all([listGaranties(), listTiers({ actifOnly: true })]);
	return {
		dateIso: toIsoDate(date),
		garanties: garanties.map((g) => ({
			id: g.id,
			tiersNom: g.tiersNom,
			objet: g.objet,
			encours: encours(g, date),
			dernier: g.evenements.filter((e) => e.date.getTime() <= date.getTime()).at(-1) ?? null
		})),
		total: totalGaranties(garanties, date),
		tiers: tiers.map((t) => ({ id: t.id, nom: tiersDisplayName(t), nature: t.nature, numeroEntreprise: t.numeroEntreprise }))
	};
};

export const actions: Actions = {
	create: async ({ request, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const formData = await request.formData();
		const parsed = garantieInputFromForm(formData);
		if (!parsed.ok) return fail(400, { error: parsed.error, values: Object.fromEntries(formData) as Record<string, string> });
		if (!(await getTiers(parsed.value.tiersId))) return fail(400, { error: 'Bénéficiaire introuvable.', values: Object.fromEntries(formData) as Record<string, string> });
		const garantie = await createGarantie(parsed.value);
		await logAuditEvent({ sub: tresorier.sub, label: displayName(tresorier) }, 'admin', 'compta.garantie.create', {}, { garantieId: garantie.id, ...vueGarantie(garantie) });
		redirect(303, `/compta/garanties/${garantie.id}`);
	}
};
