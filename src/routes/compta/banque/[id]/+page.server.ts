import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireTresorierUser } from '$lib/server/auth';
import { BanqueError, ciblesDesMouvements, createMouvement, getCompte, importerMouvements, listMouvements, updateCompte } from '$lib/server/compta/banque';
import { BelfiusCsvError, parseBelfiusCsv } from '$lib/server/compta/belfiusCsv';
import { brusselsToday, parseFormDate, parseFormMoney, toIsoDate } from '$lib/server/compta/dates';
import { isValidIban, normalizeIban } from '$lib/server/bankValidation';
import { logAuditEvent } from '$lib/server/auditLog';
import { aChange, changement, vueCompte, vueMouvement } from '$lib/server/compta/auditVues';
import type { CompteInput, Mouvement } from '$lib/server/compta/banque';
import { displayName } from '$lib/types';
import { pluriel } from '$lib/compta';

// 5 MB — a year of statements is a few hundred KB.
const MAX_CSV_BYTES = 5 * 1024 * 1024;

// The page paginates what it gets; older movements than this aren't sent, and the page says so.
const MOUVEMENTS_MAX = 300;

async function loadCompte(params: { id: string }) {
	const id = Number(params.id);
	const compte = Number.isInteger(id) && id > 0 ? await getCompte(id) : null;
	if (!compte) error(404, 'Compte introuvable.');
	return compte;
}

export const load: PageServerLoad = async ({ params }) => {
	const compte = await loadCompte(params);
	const mouvements = await listMouvements(compte.id, MOUVEMENTS_MAX);
	return {
		compte,
		mouvements,
		// What each movement paid, by name, for the list's "Lettrage" column.
		cibles: await ciblesDesMouvements(mouvements.map((m) => m.id)),
		mouvementsMax: MOUVEMENTS_MAX,
		dateOuverture: toIsoDate(compte.dateOuverture),
		// Prefills the date field: "today" is Brussels', from the server (not the browser's clock).
		today: toIsoDate(brusselsToday())
	};
};

export const actions: Actions = {
	importer: async ({ request, params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const compte = await loadCompte(params);
		const formData = await request.formData();
		const file = formData.get('fichier');
		if (!(file instanceof File) || file.size === 0) return fail(400, { section: 'import', error: 'Choisis un fichier CSV.' });
		if (file.size > MAX_CSV_BYTES) return fail(400, { section: 'import', error: 'Fichier trop volumineux (5 Mo max).' });

		let parsed;
		try {
			parsed = parseBelfiusCsv(new Uint8Array(await file.arrayBuffer()));
		} catch (err) {
			if (err instanceof BelfiusCsvError) return fail(400, { section: 'import', error: err.message });
			throw err;
		}
		// The file names an account: refuse to pour it into another one.
		if (parsed.compte && compte.iban && parsed.compte !== compte.iban) {
			return fail(400, { section: 'import', error: `Ce fichier concerne le compte ${parsed.compte}, pas ${compte.iban}.` });
		}
		if (parsed.mouvements.length === 0) {
			return fail(400, { section: 'import', error: 'Aucun mouvement lisible dans ce fichier.', erreurs: parsed.erreurs });
		}

		const result = await importerMouvements(compte.id, parsed.mouvements, { nomFichier: file.name, actorSub: tresorier.sub });
		// A file holding only lines already known changes nothing: nothing to trace.
		if (result.nouvelles > 0) {
			await logAuditEvent({ sub: tresorier.sub, label: displayName(tresorier) }, 'admin', 'compta.banque.import', {}, {
				compteId: compte.id,
				fichier: file.name,
				...result
			});
		}
		return {
			section: 'import',
			success:
				result.nouvelles === 0
					? `Aucun nouveau mouvement : ${pluriel(result.ignorees, 'ligne déjà connue', 'lignes déjà connues')}.`
					: `${pluriel(result.nouvelles, 'mouvement importé', 'mouvements importés')}, ${pluriel(result.ignorees, 'déjà connu', 'déjà connus')}, ${pluriel(result.lettresAuto, 'lettré automatiquement', 'lettrés automatiquement')}.`,
			erreurs: parsed.erreurs
		};
	},

	ajouter: async ({ request, params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const compte = await loadCompte(params);
		const formData = await request.formData();
		const dateValeur = parseFormDate(formData.get('dateValeur')) ?? (formData.get('dateValeur') ? null : brusselsToday());
		const montantAbs = parseFormMoney(formData.get('montant'));
		const sens = formData.get('sens') === 'sortie' ? -1 : 1;
		const libelle = String(formData.get('libelle') ?? '').trim();
		const contrepartieIban = normalizeIban(String(formData.get('contrepartieIban') ?? ''));
		const echo = { section: 'mouvement', values: Object.fromEntries(formData) as Record<string, string> };
		if (!dateValeur) return fail(400, { ...echo, error: 'Date invalide.' });
		if (montantAbs === null || montantAbs <= 0) return fail(400, { ...echo, error: 'Montant invalide.' });
		if (!libelle) return fail(400, { ...echo, error: 'Le libellé est obligatoire.' });
		if (contrepartieIban && !isValidIban(contrepartieIban)) return fail(400, { ...echo, error: 'IBAN de contrepartie invalide.' });
		const input = {
			compteId: compte.id,
			dateValeur,
			montant: sens * montantAbs,
			libelle,
			contrepartieNom: String(formData.get('contrepartieNom') ?? '').trim() || null,
			contrepartieIban: contrepartieIban || null,
			communication: String(formData.get('communication') ?? '').trim() || null
		};
		let m: Mouvement;
		try {
			m = await createMouvement(input);
		} catch (err) {
			if (err instanceof BanqueError) return fail(400, { ...echo, error: err.message });
			throw err;
		}
		await logAuditEvent({ sub: tresorier.sub, label: displayName(tresorier) }, 'admin', 'compta.mouvement.create', {}, { mouvementId: m.id, ...vueMouvement(m, compte.nom) });
		return { section: 'mouvement', success: 'Mouvement enregistré.' };
	},

	update: async ({ request, params, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const compte = await loadCompte(params);
		const formData = await request.formData();
		const nom = String(formData.get('nom') ?? '').trim();
		const iban = normalizeIban(String(formData.get('iban') ?? ''));
		const soldeOuverture = parseFormMoney(formData.get('soldeOuverture') || '0');
		const dateOuverture = parseFormDate(formData.get('dateOuverture'));
		const echo = { section: 'compte', values: Object.fromEntries(formData) as Record<string, string> };
		if (!nom) return fail(400, { ...echo, error: 'Le nom du compte est obligatoire.' });
		if (iban && !isValidIban(iban)) return fail(400, { ...echo, error: 'IBAN invalide.' });
		if (soldeOuverture === null) return fail(400, { ...echo, error: 'Solde d’ouverture invalide.' });
		if (!dateOuverture) return fail(400, { ...echo, error: 'Date d’ouverture invalide.' });
		const input = {
			type: (formData.get('type') === 'caisse' ? 'caisse' : 'banque') as CompteInput['type'],
			nom,
			iban: iban || null,
			soldeOuverture,
			dateOuverture,
			actif: !formData.has('inactif')
		};
		const modifie = await updateCompte(compte.id, input);
		if (!modifie) error(404, 'Compte introuvable.');
		const diff = changement(vueCompte(compte), vueCompte(modifie));
		if (aChange(diff)) {
			await logAuditEvent({ sub: tresorier.sub, label: displayName(tresorier) }, 'admin', 'compta.compte.update', {}, { compteId: compte.id, ...diff });
		}
		return { section: 'compte', success: 'Compte modifié.' };
	}
};
