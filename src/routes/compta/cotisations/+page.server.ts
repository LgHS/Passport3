import type { PageServerLoad } from './$types';
import { requireTresorier } from '$lib/server/auth';
import { listSituations } from '$lib/server/compta/cotisations';
import { brusselsToday } from '$lib/server/compta/dates';
import { tiersDisplayName } from '$lib/server/compta/tiers';
import { listMemberSince } from '$lib/server/authentikAdmin';
import { parseIsoDate } from '$lib/server/compta/dates';
import { debutObligation, etatMois, moisDepuis, type MembreGrille } from '$lib/server/compta/grilleCotisations';

const NB_MOIS = 12;

// `?depuis=2026-03`: the first month shown. Default: January of this year, so the page opens on
// the calendar year and the arrows slide it a month at a time.
function premierMois(param: string | null, today: Date): Date {
	const m = param?.match(/^(\d{4})-(0[1-9]|1[0-2])$/);
	if (m) return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1));
	return new Date(Date.UTC(today.getUTCFullYear(), 0, 1));
}

const isoMois = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;

export const load: PageServerLoad = async ({ locals, url }) => {
	requireTresorier(locals);
	const today = brusselsToday();
	const debut = premierMois(url.searchParams.get('depuis'), today);
	const mois = moisDepuis(debut, NB_MOIS);
	const fin = new Date(Date.UTC(debut.getUTCFullYear(), debut.getUTCMonth() + NB_MOIS, 1));

	// « Membre depuis » is the member's own (an Authentik attribute). Authentik down: `null`, and
	// the page says the first cotisation stands in for it, rather than passing that off as the date.
	const [situations, depuis] = await Promise.all([
		listSituations(today),
		listMemberSince().catch((err) => {
			console.error('cotisations: dates « membre depuis » illisibles', err);
			return null;
		})
	]);
	const membres = situations
		.filter(({ tiers }) => tiers.nature === 'personne_physique')
		.map(({ tiers, situation, absences }) => {
			const m: MembreGrille = {
				exempte: tiers.exempteCotisation,
				membreDepuis: tiers.authentikPk !== null && depuis?.get(tiers.authentikPk) ? parseIsoDate(depuis.get(tiers.authentikPk) as string) : null,
				periodes: situation.subscriptions.map((s) => ({ start: s.start, end: s.end, statut: s.statut })),
				absences
			};
			return { tiers, m };
		})
		// Every person, even one who wasn't a member yet in the window (a row of « pas encore
		// membre »). An inactive tiers only while it owed something in the window.
		.filter(({ tiers, m }) => {
			if (tiers.actif) return true;
			const d = debutObligation(m);
			return d !== null && d.getTime() < fin.getTime();
		})
		.map(({ tiers, m }) => {
			const etats = mois.map((x) => etatMois(m, x, today));
			return {
				id: tiers.id,
				nom: tiersDisplayName(tiers),
				actif: tiers.actif,
				etats,
				// Something to read in the window: not only « pas encore membre ».
				aDesDonnees: etats.some((e) => e !== 'hors'),
				nonPayes: etats.filter((e) => e === 'non_paye').length
			};
		})
		.sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));

	const decale = (n: number) => isoMois(new Date(Date.UTC(debut.getUTCFullYear(), debut.getUTCMonth() + n, 1)));
	return {
		mois: mois.map((d) => d.toISOString()),
		membres,
		nav: {
			moisPrecedent: decale(-1),
			moisSuivant: decale(1),
			anneePrecedente: decale(-12),
			anneeSuivante: decale(12),
			aujourdhui: isoMois(new Date(Date.UTC(today.getUTCFullYear(), 0, 1)))
		},
		courant: isoMois(debut),
		depuisIndisponible: depuis === null
	};
};
