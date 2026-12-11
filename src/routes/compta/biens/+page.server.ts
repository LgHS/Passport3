import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireTresorierUser } from '$lib/server/auth';
import { createBien, listBiens, valeursBiens } from '$lib/server/compta/biens';
import { facturesAchat } from '$lib/server/compta/biensPage';
import { bienInputFromForm } from '$lib/server/compta/registresValidation';
import { brusselsToday, parseFormDate, toIsoDate } from '$lib/server/compta/dates';
import { getFacture } from '$lib/server/compta/factures';
import { vueBien } from '$lib/server/compta/auditVues';
import { logAuditEvent } from '$lib/server/auditLog';
import { valeurA } from '$lib/amortissement';
import { displayName } from '$lib/types';

export const load: PageServerLoad = async ({ url }) => {
	// The register at a chosen day (default today): what each thing is worth then.
	const date = parseFormDate(url.searchParams.get('date')) ?? brusselsToday();
	const [biens, factures] = await Promise.all([listBiens(), facturesAchat()]);

	// Opened from a received invoice's line ("Enregistrer comme bien"): its description, amount and
	// date are filled in.
	let prerempli: Record<string, string> | null = null;
	const factureId = Number(url.searchParams.get('facture'));
	if (Number.isInteger(factureId) && factureId > 0) {
		const facture = await getFacture(factureId);
		const ligne = facture?.lignes.find((l) => l.id === Number(url.searchParams.get('ligne')));
		if (facture && facture.sens === 'recue') {
			prerempli = {
				factureId: String(facture.id),
				nom: ligne?.libelle ?? '',
				valeurAcquisition: (ligne?.total ?? facture.total).toFixed(2),
				dateAcquisition: facture.dateEmission ? toIsoDate(facture.dateEmission) : ''
			};
		}
	}

	return {
		dateIso: toIsoDate(date),
		biens: biens.map((b) => ({
			id: b.id,
			nom: b.nom,
			type: b.type,
			propriete: b.propriete,
			dateAcquisition: b.dateAcquisition,
			valeurAcquisition: b.valeurAcquisition,
			dureeAnnees: b.dureeAnnees,
			dateSortie: b.dateSortie,
			valeur: valeurA(b, date)
		})),
		totaux: valeursBiens(biens, date),
		factures,
		prerempli
	};
};

export const actions: Actions = {
	create: async ({ request, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const formData = await request.formData();
		const parsed = bienInputFromForm(formData);
		if (!parsed.ok) return fail(400, { error: parsed.error, values: Object.fromEntries(formData) as Record<string, string> });
		const bien = await createBien(parsed.value);
		await logAuditEvent({ sub: tresorier.sub, label: displayName(tresorier) }, 'admin', 'compta.bien.create', {}, { bienId: bien.id, ...vueBien(bien) });
		redirect(303, `/compta/biens/${bien.id}`);
	}
};
