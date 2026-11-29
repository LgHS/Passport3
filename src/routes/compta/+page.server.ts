import type { PageServerLoad } from './$types';
import { listSituations } from '$lib/server/compta/cotisations';
import { brusselsToday, toIsoDate } from '$lib/server/compta/dates';
import { tiersDisplayName } from '$lib/server/compta/tiers';
import { getDb } from '$lib/server/db';
import type { CotisationStatus } from '$lib/types';

export interface MembreOverview {
	id: number;
	nom: string;
	email: string | null;
	hasAccount: boolean;
	status: CotisationStatus;
	datefin: Date | null;
	via: string | null;
}

// An organisation with dues of its own: a sponsor, or a member company whose seats cover people.
// Listed apart from the members so its renewal is chased too, even with nobody linked to it.
export interface SocieteOverview {
	id: number;
	nom: string;
	email: string | null;
	// From its latest cotisation.
	formule: 'sponsoring' | 'adhesion';
	status: CotisationStatus;
	datefin: Date | null;
	// People its cotisation covers today (open links with herite_adhesion).
	membresCouverts: number;
}

// Who to chase first: lapsed coverage, then never paid, then the ones in order.
const RELANCE_ORDER: CotisationStatus[] = ['en_grace', 'expiree', 'en_attente', 'a_jour', 'non_applicable'];

export const load: PageServerLoad = async () => {
	const today = brusselsToday();
	const iso = toIsoDate(today);
	const sql = await getDb();
	const [situations, couverts] = await Promise.all([
		listSituations(today),
		sql<{ organisation_id: number; n: number }[]>`
			SELECT organisation_id, count(*)::int AS n FROM tiers_liens
			WHERE herite_adhesion AND depuis <= ${iso}::date AND (jusqua IS NULL OR ${iso}::date < jusqua)
			GROUP BY organisation_id
		`
	]);
	const couvertsParSociete = new Map(couverts.map((r) => [r.organisation_id, r.n]));

	const membres: MembreOverview[] = situations
		.filter(({ tiers }) => tiers.nature === 'personne_physique' && tiers.actif)
		.map(({ tiers, situation }) => ({
			id: tiers.id,
			nom: tiersDisplayName(tiers),
			email: tiers.email,
			hasAccount: tiers.authentikPk !== null,
			status: situation.status,
			datefin: situation.datefin,
			via: situation.via
		}));

	const counts: Record<CotisationStatus, number> = {
		a_jour: 0,
		en_grace: 0,
		en_attente: 0,
		expiree: 0,
		non_applicable: 0
	};
	for (const m of membres) counts[m.status] += 1;

	const societes: SocieteOverview[] = situations
		.filter(({ tiers }) => tiers.nature === 'personne_morale' && tiers.actif)
		.flatMap(({ tiers, situation }) => {
			// Newest first; a cancelled cotisation alone doesn't make a sponsor (a credit note undid it).
			const derniere = situation.subscriptions.find((s) => s.statut !== 'annulee');
			return derniere ? [{ tiers, situation, derniere }] : [];
		})
		.map(({ tiers, situation, derniere }) => ({
			id: tiers.id,
			nom: tiersDisplayName(tiers),
			email: tiers.email,
			formule: derniere.type === 'sponsoring' ? ('sponsoring' as const) : ('adhesion' as const),
			status: situation.status,
			datefin: situation.datefin,
			membresCouverts: couvertsParSociete.get(tiers.id) ?? 0
		}))
		.sort((a, b) => RELANCE_ORDER.indexOf(a.status) - RELANCE_ORDER.indexOf(b.status) || a.nom.localeCompare(b.nom, 'fr'));

	return {
		membres,
		counts,
		societes,
		organisations: situations.filter(({ tiers }) => tiers.nature === 'personne_morale' && tiers.actif).length
	};
};
