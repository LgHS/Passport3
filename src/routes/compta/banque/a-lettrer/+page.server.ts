import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireTresorierUser } from '$lib/server/auth';
import { BanqueError, creerCotisationLibre, getMouvement, lettrer, type Mouvement } from '$lib/server/compta/banque';
import { mouvementsALettrer } from '$lib/server/compta/aLettrer';
import { addUTCMonths } from '$lib/server/compta/dates';
import { acteurDe } from '$lib/server/compta/factureJournal';
import { tracerCotisationLibre, tracerLettrage } from '$lib/server/compta/lettrageAudit';
import { pluriel } from '$lib/compta';
import { parseRubrique, RUBRIQUE_LABEL } from '$lib/rubriques';

export const load: PageServerLoad = async () => {
	const { mouvements, suggestions } = await mouvementsALettrer();
	return {
		mouvements: mouvements.map((m) => {
			const s = suggestions.get(m.id) ?? null;
			return {
				id: m.id,
				compteNom: m.compteNom,
				dateValeur: m.dateValeur,
				montant: m.montant,
				reste: m.reste,
				libelle: m.libelle,
				contrepartie: m.contrepartieNom ?? m.contrepartieIban,
				communication: m.communication,
				suggestion: s ? { label: s.label, raison: s.raison, montant: s.montant, href: 'href' in s ? s.href : null } : null
			};
		})
	};
};

// The ticked movements, as ids; a number only once.
function idsCoches(formData: FormData): number[] {
	return [...new Set(formData.getAll('ids').map(Number))].filter((n) => Number.isInteger(n) && n > 0);
}

// "3 mouvements lettrés." then what was refused, by movement, so nothing is left unsaid when some
// went through and some didn't (CLAUDE.md, « Pannes »).
function bilan(faits: number, refus: string[]) {
	const ok = faits > 0 ? `${pluriel(faits, 'mouvement')} ${faits > 1 ? 'lettrés' : 'lettré'}.` : '';
	if (refus.length === 0) return { success: ok || 'Rien à lettrer.' };
	return fail(400, { error: [ok, `${pluriel(refus.length, 'refus', 'refus')} : ${refus.join(' ; ')}`].filter(Boolean).join(' ') });
}

const nomMouvement = (m: Pick<Mouvement, 'dateValeur' | 'montant'>) =>
	`${new Intl.DateTimeFormat('fr-BE', { dateStyle: 'short', timeZone: 'UTC' }).format(m.dateValeur)} (${m.montant.toFixed(2).replace('.', ',')} €)`;

export const actions: Actions = {
	// What the page proposed, computed again here from the database.
	accepter: async ({ request, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const ids = idsCoches(await request.formData());
		if (ids.length === 0) return fail(400, { error: 'Coche au moins un mouvement.' });
		const { mouvements, suggestions } = await mouvementsALettrer();
		let faits = 0;
		const refus: string[] = [];
		for (const id of ids) {
			const m = mouvements.find((x) => x.id === id);
			const s = suggestions.get(id);
			if (!m || !s) {
				if (m) refus.push(`${nomMouvement(m)} : aucune proposition`);
				continue;
			}
			try {
				if (s.type === 'cotisation_libre') {
					const cree = await creerCotisationLibre(m.id, { tiersId: s.tiersId, debut: s.debut, fin: addUTCMonths(s.debut, s.mois), note: m.communication });
					await tracerCotisationLibre(tresorier, m, cree);
				} else {
					const l = await lettrer(m.id, { type: s.type, id: s.cibleId }, s.montant, acteurDe(tresorier));
					await tracerLettrage(tresorier, m, l);
				}
				faits++;
			} catch (err) {
				if (!(err instanceof BanqueError)) throw err;
				refus.push(`${nomMouvement(m)} : ${err.message}`);
			}
		}
		return bilan(faits, refus);
	},

	// Bank fees, a cash donation…: the same description, and heading if chosen, for every ticked
	// movement, for all it has left to match.
	autre: async ({ request, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const formData = await request.formData();
		const ids = idsCoches(formData);
		const libelle = String(formData.get('libelle') ?? '').trim();
		const rubriqueRaw = String(formData.get('rubrique') ?? '');
		if (ids.length === 0) return fail(400, { error: 'Coche au moins un mouvement.' });
		if (!libelle) return fail(400, { error: 'Indique à quoi correspondent ces mouvements.' });
		if (libelle.length > 200) return fail(400, { error: 'Description trop longue (200 caractères max).' });
		const mouvements = (await Promise.all(ids.map((id) => getMouvement(id)))).filter((m): m is Mouvement => m !== null);
		// A heading belongs to one side: checked on every movement before any is written.
		const rubrique = rubriqueRaw ? (parseRubrique(rubriqueRaw, 'recette') ?? parseRubrique(rubriqueRaw, 'depense')) : null;
		if (rubriqueRaw && !rubrique) return fail(400, { error: 'Rubrique invalide.' });
		if (rubrique) {
			const sens = parseRubrique(rubrique, 'recette') ? 'recette' : 'depense';
			const contraires = mouvements.filter((m) => (m.montant > 0) !== (sens === 'recette'));
			if (contraires.length > 0) {
				return fail(400, {
					error: `« ${RUBRIQUE_LABEL[rubrique]} » est une ${sens === 'recette' ? 'recette' : 'dépense'} : décoche les ${sens === 'recette' ? 'sorties' : 'entrées'} (${contraires.map(nomMouvement).join(', ')}).`
				});
			}
		}
		let faits = 0;
		const refus: string[] = [];
		for (const m of mouvements) {
			if (m.reste <= 0) continue;
			try {
				const l = await lettrer(m.id, { type: 'autre', id: null, libelle, rubrique }, m.reste, acteurDe(tresorier));
				await tracerLettrage(tresorier, m, l);
				faits++;
			} catch (err) {
				if (!(err instanceof BanqueError)) throw err;
				refus.push(`${nomMouvement(m)} : ${err.message}`);
			}
		}
		return bilan(faits, refus);
	}
};
