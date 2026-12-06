import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireTresorierUser } from '$lib/server/auth';
import {
	BanqueError,
	creerCotisationLibre,
	delettrer,
	deleteMouvement,
	estImporte,
	getMouvement,
	lettrer,
	listLettrages,
	suggestionsPour,
	updateMouvement,
	type CibleType
} from '$lib/server/compta/banque';
import { addUTCMonths, parseFormDate, parseFormMoney, toIsoDate } from '$lib/server/compta/dates';
import { getTiers, listTiers, tiersDisplayName } from '$lib/server/compta/tiers';
import { getFacture } from '$lib/server/compta/factures';
import { getNoteDeFrais } from '$lib/server/compta/notesDeFrais';
import { getCotisation, listCotisations, proposerCotisationLibre } from '$lib/server/compta/cotisations';
import { getComptaSettings } from '$lib/server/compta/settings';
import { definirRubrique, RubriqueError } from '$lib/server/compta/rubriquesDb';
import { parseRubrique, RUBRIQUE_LABEL } from '$lib/rubriques';
import { isValidIban, normalizeIban } from '$lib/server/bankValidation';
import { logAuditEvent } from '$lib/server/auditLog';
import { aChange, changement, vueCotisation, vueMouvement } from '$lib/server/compta/auditVues';
import { acteurDe } from '$lib/server/compta/factureJournal';
import { displayName } from '$lib/types';

async function loadMouvement(params: { id: string }) {
	const id = Number(params.id);
	const mouvement = Number.isInteger(id) && id > 0 ? await getMouvement(id) : null;
	if (!mouvement) error(404, 'Mouvement introuvable.');
	return mouvement;
}

export const load: PageServerLoad = async ({ params }) => {
	const mouvement = await loadMouvement(params);
	const [lettrages, suggestions, personnes] = await Promise.all([
		listLettrages(mouvement.id),
		suggestionsPour(mouvement),
		// For "créer une cotisation libre": the person who paid.
		mouvement.montant > 0 ? listTiers({ nature: 'personne_physique', actifOnly: true }) : Promise.resolve([])
	]);
	// A person recognised by their IBAN, money in, nothing yet allocated: propose their next
	// cotisation from their last one.
	const personne = suggestions.tiers?.nature === 'personne_physique' && mouvement.montant > 0 && mouvement.reste > 0 ? suggestions.tiers : null;
	const proposition = personne
		? proposerCotisationLibre(
				await listCotisations(personne.id),
				{ date: mouvement.dateValeur, montant: mouvement.reste },
				(await getComptaSettings()).delaiGraceJours
			)
		: null;
	return {
		mouvement,
		// Date fields want 'YYYY-MM-DD'; the dates are calendar days, formatted here once.
		dateValeurIso: toIsoDate(mouvement.dateValeur),
		// The proposed start, or the first day of the movement's month: the usual period a monthly
		// payment is for.
		debutDefaut: proposition
			? toIsoDate(proposition.debut)
			: toIsoDate(new Date(Date.UTC(mouvement.dateValeur.getUTCFullYear(), mouvement.dateValeur.getUTCMonth(), 1))),
		importe: estImporte(mouvement),
		lettrages,
		factures: suggestions.factures.map((f) => ({
			id: f.id,
			numero: f.numero ?? `#${f.id}`,
			tiersNom: f.tiers.nom,
			tiersId: f.tiersId,
			total: f.total,
			type: f.type
		})),
		notes: suggestions.notes.map((n) => ({ id: n.id, tiersNom: n.tiersNom, tiersId: n.tiersId, libelle: n.libelle, montant: n.montant })),
		tiersSuggere: suggestions.tiers ? { id: suggestions.tiers.id, nom: tiersDisplayName(suggestions.tiers), nature: suggestions.tiers.nature } : null,
		personnes: personnes.map((p) => ({ id: p.id, nom: tiersDisplayName(p) })),
		proposition
	};
};

// How a movement is named in the audit: its day and signed amount, as stored.
// The movement as the audit names it: its date and amount. Not its bank label, which is free text
// (often the payer's name) — see auditVues.ts.
function mouvementAudit(m: { dateValeur: Date; montant: number }): string {
	return `${toIsoDate(m.dateValeur)}, ${m.montant} €`;
}

// The member a payment concerns, for the audit's target (CLAUDE.md, « Audit » : { pk } when a
// member is concerned): whoever the invoice, cotisation or expense claim belongs to.
async function cibleMembre(type: CibleType, id: number | null): Promise<{ pk?: number }> {
	if (!id || type === 'autre') return {};
	const tiersId =
		type === 'facture' ? (await getFacture(id))?.tiersId : type === 'cotisation' ? (await getCotisation(id))?.tiersId : (await getNoteDeFrais(id))?.tiersId;
	const tiers = tiersId ? await getTiers(tiersId) : null;
	return tiers?.authentikPk ? { pk: tiers.authentikPk } : {};
}

function parseCible(value: unknown): CibleType | null {
	return value === 'facture' || value === 'cotisation' || value === 'note_de_frais' || value === 'autre' ? value : null;
}

export const actions: Actions = {
	lettrer: async ({ request, params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const mouvement = await loadMouvement(params);
		const formData = await request.formData();
		const type = parseCible(formData.get('cibleType'));
		const cibleId = formData.get('cibleId') ? Number(formData.get('cibleId')) : null;
		const montant = parseFormMoney(formData.get('montant') || String(mouvement.reste));
		const libelle = String(formData.get('libelle') ?? '').trim() || null;
		if (!type) return fail(400, { error: 'Cible invalide.' });
		if (type !== 'autre' && (!cibleId || !Number.isInteger(cibleId))) return fail(400, { error: 'Choisis une cible.' });
		if (type === 'autre' && !libelle) return fail(400, { error: 'Indique à quoi correspond ce mouvement.' });
		if (montant === null) return fail(400, { error: 'Montant invalide.' });
		let l;
		try {
			l = await lettrer(mouvement.id, { type, id: type === 'autre' ? null : cibleId, libelle }, montant, acteurDe(tresorier));
		} catch (err) {
			if (err instanceof BanqueError) return fail(400, { error: err.message });
			throw err;
		}
		await logAuditEvent({ sub: tresorier.sub, label: displayName(tresorier) }, 'admin', 'compta.lettrage.create', await cibleMembre(l.cibleType, l.cibleId), {
			mouvementId: mouvement.id,
			...(l.cibleType === 'facture' && l.cibleId ? { factureId: l.cibleId } : {}),
			lettrageId: l.id,
			mouvement: mouvementAudit(mouvement),
			cible: l.cibleLabel,
			montant: l.montant
		});
		return { success: 'Lettrage enregistré.' };
	},

	delettrer: async ({ request, params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const mouvement = await loadMouvement(params);
		const formData = await request.formData();
		const id = Number(formData.get('lettrageId'));
		const lettrages = await listLettrages(mouvement.id);
		// Belongs-to check: the id comes from the form, the movement from the URL.
		const retire = lettrages.find((l) => l.id === id);
		if (!retire) error(404, 'Lettrage introuvable.');
		await delettrer(id, acteurDe(tresorier));
		await logAuditEvent({ sub: tresorier.sub, label: displayName(tresorier) }, 'admin', 'compta.lettrage.delete', await cibleMembre(retire.cibleType, retire.cibleId), {
			mouvementId: mouvement.id,
			...(retire.cibleType === 'facture' && retire.cibleId ? { factureId: retire.cibleId } : {}),
			lettrageId: id,
			mouvement: mouvementAudit(mouvement),
			cible: retire.cibleLabel,
			montant: retire.montant
		});
		return { success: 'Lettrage retiré.' };
	},

	// The heading of the official statement an allocation falls under. It's stored on the document
	// the allocation points to (or on the allocation itself, for "autre"), so an invoice paid in
	// two movements has one heading.
	rubrique: async ({ request, params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const mouvement = await loadMouvement(params);
		const formData = await request.formData();
		const id = Number(formData.get('lettrageId'));
		const lettrage = (await listLettrages(mouvement.id)).find((l) => l.id === id);
		if (!lettrage) error(404, 'Lettrage introuvable.');
		// An invoice's heading is chosen on the invoice: it holds for all its payments.
		if (lettrage.cibleType === 'facture') return fail(400, { error: 'La rubrique d’une facture se change sur la facture.' });
		const raw = String(formData.get('rubrique') ?? '');
		// Empty = back to the default.
		const rubrique = raw ? parseRubrique(raw, lettrage.rubriqueSens) : null;
		if (raw && !rubrique) return fail(400, { error: 'Rubrique invalide pour ce document.' });
		const diff = changement(
			{ rubrique: lettrage.rubriqueChoisie ? RUBRIQUE_LABEL[lettrage.rubrique] : 'par défaut' },
			{ rubrique: rubrique ? RUBRIQUE_LABEL[rubrique] : 'par défaut' }
		);
		// The same heading chosen again: nothing to write, nothing to trace.
		if (!aChange(diff)) return { success: 'Rubrique enregistrée.' };
		try {
			if (lettrage.cibleType === 'autre') await definirRubrique('lettrage', lettrage.id, rubrique);
			else if (lettrage.cibleId !== null) await definirRubrique(lettrage.cibleType, lettrage.cibleId, rubrique);
			else return fail(400, { error: 'Ce lettrage ne pointe vers aucun document.' });
		} catch (err) {
			if (err instanceof RubriqueError) return fail(400, { error: err.message });
			throw err;
		}
		await logAuditEvent({ sub: tresorier.sub, label: displayName(tresorier) }, 'admin', 'compta.rubrique.update', {}, {
			mouvementId: mouvement.id,
			cible: lettrage.cibleLabel,
			...diff
		});
		return { success: 'Rubrique enregistrée.' };
	},

	modifier: async ({ request, params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const mouvement = await loadMouvement(params);
		const formData = await request.formData();
		const str = (key: string) => String(formData.get(key) ?? '').trim() || null;
		const importe = estImporte(mouvement);

		const libelle = str('libelle');
		if (!libelle) return fail(400, { error: 'Le libellé est obligatoire.' });
		// The bank's own date and amount aren't submitted for an imported movement.
		const dateValeur = importe ? mouvement.dateValeur : parseFormDate(formData.get('dateValeur'));
		if (!dateValeur) return fail(400, { error: 'Date invalide.' });
		let montant = mouvement.montant;
		if (!importe) {
			const saisi = parseFormMoney(formData.get('montant'));
			if (saisi === null || saisi === 0) return fail(400, { error: 'Montant invalide.' });
			// Typed without sign, like when the movement was entered; the direction is its own field.
			montant = mouvement.transfertId !== null ? saisi : formData.get('sens') === 'sortie' ? -Math.abs(saisi) : Math.abs(saisi);
		}
		const iban = normalizeIban(str('contrepartieIban') ?? '');
		if (iban && !isValidIban(iban)) return fail(400, { error: 'IBAN de la contrepartie invalide.' });

		const modification = {
			dateValeur,
			montant,
			libelle,
			contrepartieNom: str('contrepartieNom'),
			contrepartieIban: iban || null,
			communication: str('communication')
		};
		let modifie;
		try {
			// What was written, not what was typed: an imported movement keeps the bank's date and
			// amount, an internal transfer leg keeps its sign.
			modifie = await updateMouvement(mouvement.id, modification);
		} catch (err) {
			if (err instanceof BanqueError) return fail(400, { error: err.message });
			throw err;
		}
		const diff = changement(vueMouvement(mouvement, mouvement.compteNom), vueMouvement(modifie, modifie.compteNom));
		// The audit only shows the date, amount and IBAN (no free text): a change of label or
		// communication alone is saved but not traced.
		if (aChange(diff)) {
			await logAuditEvent({ sub: tresorier.sub, label: displayName(tresorier) }, 'admin', 'compta.mouvement.update', {}, { mouvementId: mouvement.id, ...diff });
		}
		return { success: 'Mouvement modifié.' };
	},

	supprimer: async ({ params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const mouvement = await loadMouvement(params);
		try {
			await deleteMouvement(mouvement.id);
		} catch (err) {
			if (err instanceof BanqueError) return fail(400, { error: err.message });
			throw err;
		}
		await logAuditEvent({ sub: tresorier.sub, label: displayName(tresorier) }, 'admin', 'compta.mouvement.delete', {}, {
			mouvementId: mouvement.id,
			...vueMouvement(mouvement, mouvement.compteNom),
			importe: estImporte(mouvement) ? 'oui' : 'non',
			virementInterne: mouvement.transfertId !== null ? 'oui' : 'non'
		});
		redirect(303, `/compta/banque/${mouvement.compteId}`);
	},

	cotisationLibre: async ({ request, params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const mouvement = await loadMouvement(params);
		const formData = await request.formData();
		const tiersId = Number(formData.get('tiersId'));
		const debut = parseFormDate(formData.get('debut'));
		const duree = formData.get('duree') === 'annee' ? 12 : 1;
		const note = String(formData.get('note') ?? '').trim() || null;
		if (!Number.isInteger(tiersId) || tiersId <= 0) return fail(400, { error: 'Choisis la personne.' });
		if (!debut) return fail(400, { error: 'Date de début invalide.' });
		let cree;
		try {
			cree = await creerCotisationLibre(mouvement.id, { tiersId, debut, fin: addUTCMonths(debut, duree), note });
		} catch (err) {
			if (err instanceof BanqueError) return fail(400, { error: err.message });
			throw err;
		}
		const { cotisation, tiers, lettrageId } = cree;
		await logAuditEvent(
			{ sub: tresorier.sub, label: displayName(tresorier) },
			'admin',
			'compta.cotisation.libre',
			tiers.authentikPk !== null ? { pk: tiers.authentikPk } : {},
			{ mouvementId: mouvement.id, lettrageId, cotisationId: cotisation.id, tiersId: tiers.id, nom: tiersDisplayName(tiers), ...vueCotisation(cotisation) }
		);
		return { success: 'Cotisation créée et lettrée.' };
	}
};
