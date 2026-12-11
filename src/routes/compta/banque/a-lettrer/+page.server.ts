import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireTresorierUser } from '$lib/server/auth';
import { BanqueError, creerCotisationLibre, getMouvement, lettrer, type Mouvement } from '$lib/server/compta/banque';
import { mouvementsALettrer } from '$lib/server/compta/aLettrer';
import { addUTCMonths, parseFormDate } from '$lib/server/compta/dates';
import { listCotisations, proposerCotisationLibre } from '$lib/server/compta/cotisations';
import { dureeEnMois } from '$lib/server/compta/cotisationValidation';
import { getComptaSettings } from '$lib/server/compta/settings';
import { tiersDisplayName } from '$lib/server/compta/tiers';
import { acteurDe } from '$lib/server/compta/factureJournal';
import { tracerCotisationLibre, tracerLettrage } from '$lib/server/compta/lettrageAudit';
import { pluriel } from '$lib/compta';
import { parseRubrique, RUBRIQUE_LABEL } from '$lib/rubriques';

export const load: PageServerLoad = async () => {
	const { mouvements, suggestions, factures, notes, personnes, tiersDuMouvement } = await mouvementsALettrer();
	return {
		factures: factures.map((f) => ({ id: f.id, entree: f.entree, label: `${f.numero} · ${f.tiersNom}`, du: f.du, tiersId: f.tiersId })),
		notes: notes.map((n) => ({ id: n.id, label: `${n.tiersNom} · ${n.libelle}`, reste: n.reste, tiersId: n.tiersId })),
		personnes: personnes.map((t) => ({ id: t.id, nom: tiersDisplayName(t), nature: t.nature, numeroEntreprise: null })),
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
				tiersId: tiersDuMouvement.get(m.id) ?? null,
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

// A heading belongs to one side: a receipt's for money in, an expense's for money out.
function rubriqueDuMouvement(raw: string, montant: number) {
	if (!raw) return { ok: true as const, rubrique: null };
	const rubrique = parseRubrique(raw, montant > 0 ? 'recette' : 'depense');
	return rubrique ? { ok: true as const, rubrique } : { ok: false as const };
}

export const actions: Actions = {
	// One row, matched to what was chosen beside it. Its fields carry the movement's id as a suffix:
	// every row sits in the same form, only this one's are read.
	ligne: async ({ request, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const formData = await request.formData();
		const id = Number(formData.get('ligne'));
		const champ = (nom: string) => String(formData.get(`${nom}_${id}`) ?? '').trim();
		const { mouvements, suggestions, factures, notes } = await mouvementsALettrer();
		const m = mouvements.find((x) => x.id === id);
		if (!m) return fail(404, { error: 'Ce mouvement est déjà lettré, ou n’existe pas.' });
		const type = champ('type');
		try {
			if (type === 'proposition') {
				const s = suggestions.get(id);
				if (!s) return fail(400, { error: 'Ce mouvement n’a plus de proposition.' });
				if (s.type === 'cotisation_libre') {
					const cree = await creerCotisationLibre(m.id, { tiersId: s.tiersId, debut: s.debut, fin: addUTCMonths(s.debut, s.mois), note: m.communication });
					await tracerCotisationLibre(tresorier, m, cree);
				} else {
					await tracerLettrage(tresorier, m, await lettrer(m.id, { type: s.type, id: s.cibleId }, s.montant, acteurDe(tresorier)));
				}
			} else if (type === 'facture') {
				const f = factures.find((x) => x.id === Number(champ('facture')));
				if (!f) return fail(400, { error: 'Choisis la facture.' });
				const montant = Math.min(m.reste, f.du);
				await tracerLettrage(tresorier, m, await lettrer(m.id, { type: 'facture', id: f.id }, montant, acteurDe(tresorier)));
			} else if (type === 'note_de_frais') {
				const n = notes.find((x) => x.id === Number(champ('note')));
				if (!n) return fail(400, { error: 'Choisis la note de frais.' });
				const montant = Math.min(m.reste, n.reste);
				await tracerLettrage(tresorier, m, await lettrer(m.id, { type: 'note_de_frais', id: n.id }, montant, acteurDe(tresorier)));
			} else if (type === 'cotisation') {
				const tiersId = Number(champ('personne'));
				if (!Number.isInteger(tiersId) || tiersId <= 0) return fail(400, { error: 'Choisis la personne.' });
				const duree = dureeEnMois(champ('dureeNombre'), champ('dureeUnite'));
				if (!duree.ok) return fail(400, { error: duree.error });
				// Without a date: right after the person's last cotisation, as the movement page proposes.
				const debutSaisi = champ('debut');
				let debut = debutSaisi ? parseFormDate(debutSaisi) : null;
				if (debutSaisi && !debut) return fail(400, { error: 'Date de début invalide.' });
				if (!debut) {
					const { delaiGraceJours } = await getComptaSettings();
					debut =
						proposerCotisationLibre(await listCotisations(tiersId), { date: m.dateValeur, montant: m.reste }, delaiGraceJours)?.debut ??
						new Date(Date.UTC(m.dateValeur.getUTCFullYear(), m.dateValeur.getUTCMonth(), 1));
				}
				const cree = await creerCotisationLibre(m.id, { tiersId, debut, fin: addUTCMonths(debut, duree.mois), note: m.communication });
				await tracerCotisationLibre(tresorier, m, cree);
			} else if (type === 'autre') {
				const libelle = champ('libelle');
				if (!libelle) return fail(400, { error: 'Indique à quoi correspond ce mouvement.' });
				if (libelle.length > 200) return fail(400, { error: 'Description trop longue (200 caractères max).' });
				const r = rubriqueDuMouvement(champ('rubrique'), m.montant);
				if (!r.ok) return fail(400, { error: `Cette rubrique ne convient pas à une ${m.montant > 0 ? 'entrée' : 'sortie'}.` });
				await tracerLettrage(tresorier, m, await lettrer(m.id, { type: 'autre', id: null, libelle, rubrique: r.rubrique }, m.reste, acteurDe(tresorier)));
			} else {
				return fail(400, { error: 'Choisis à quoi correspond ce mouvement.' });
			}
		} catch (err) {
			if (err instanceof BanqueError) return fail(400, { error: `${nomMouvement(m)} : ${err.message}` });
			throw err;
		}
		return { success: `${nomMouvement(m)} lettré.` };
	},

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
