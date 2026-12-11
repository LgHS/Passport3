import { describe, expect, it } from 'vitest';
import { computeSituation, proposerCotisationLibre, type CotisationHistorique } from '$lib/server/compta/cotisations';
import { cleRappel, membresARappeler, texteRappelCotisation } from '$lib/server/compta/rappelsCotisation';
import type { Tiers } from '$lib/server/compta/tiers';

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const TODAY = day('2026-04-15');

function tiers(extra: Partial<Tiers> = {}): Tiers {
	return {
		id: 1, nature: 'personne_physique', nom: 'Martin', prenom: 'Alice', email: 'alice@exemple.test', telephone: null,
		adresse: null, codePostal: null, ville: null, pays: 'BE', numeroEntreprise: null, iban: null, authentikPk: 7,
		exempteCotisation: false, estClient: false, estFournisseur: false, actif: true, notes: null,
		dolibarrMemberId: null, dolibarrSocId: null, ...extra
	} as Tiers;
}

// Inclusive end, as the history shows it.
function cotisation(start: string, end: string, via: string | null = null, amount = 120): CotisationHistorique {
	return { id: 1, start: day(start), end: day(end), amount, type: via ? 'facturee' : 'libre', statut: 'active', via };
}

function entree(t: Tiers, history: CotisationHistorique[]) {
	return { tiers: t, situation: computeSituation(t, history, 90, TODAY), absences: [] };
}

describe('membresARappeler', () => {
	it('picks a member whose own cotisation ended and who is in the grace period', () => {
		const r = membresARappeler([entree(tiers(), [cotisation('2025-04-01', '2026-03-31')])], new Set());
		expect(r).toHaveLength(1);
		expect(r[0]).toMatchObject({ datefin: day('2026-03-31'), finGrace: day('2026-06-29') });
		expect(r[0].derniere.amount).toBe(120);
	});

	it('leaves out who is in order, expired, already told, without email, or covered by a company', () => {
		const t = tiers();
		expect(membresARappeler([entree(t, [cotisation('2026-01-01', '2026-12-31')])], new Set())).toEqual([]);
		expect(membresARappeler([entree(t, [cotisation('2024-01-01', '2024-12-31')])], new Set())).toEqual([]);
		expect(membresARappeler([entree(t, [cotisation('2025-04-01', '2026-03-31')])], new Set([cleRappel(1, day('2026-03-31'))]))).toEqual([]);
		expect(membresARappeler([entree(tiers({ email: null }), [cotisation('2025-04-01', '2026-03-31')])], new Set())).toEqual([]);
		expect(membresARappeler([entree(t, [cotisation('2025-04-01', '2026-03-31', 'Atelier SRL')])], new Set())).toEqual([]);
	});

	it('still tells a member whose own cotisation ended the same day as a company seat', () => {
		const r = membresARappeler([entree(tiers(), [cotisation('2025-04-01', '2026-03-31', 'Atelier SRL'), cotisation('2025-04-01', '2026-03-31')])], new Set());
		expect(r).toHaveLength(1);
		expect(r[0].derniere.via).toBeNull();
	});
});

describe('texteRappelCotisation', () => {
	it('says when it ended, until when access stays, how much was paid last time and where to pay', () => {
		const [m] = membresARappeler([entree(tiers(), [cotisation('2025-04-01', '2026-03-31')])], new Set());
		const { subject, text } = texteRappelCotisation(
			m,
			{ emetteurNom: 'Liège Hackerspace ASBL', emetteurEmail: 'compta@lghs.be', emetteurIban: 'BE68539007547034' },
			'https://passport.lghs.be/cotisation'
		);
		expect(subject).toBe('Ta cotisation au Liège Hackerspace ASBL est à renouveler');
		const t = text.replace(/\s/g, ' ');
		expect(t).toContain('Bonjour Alice,');
		expect(t).toContain('a pris fin le 31 mars 2026');
		expect(t).toContain('jusqu\'au 29 juin 2026');
		expect(t).toContain('120,00 € pour 12 mois');
		expect(t).toContain('IBAN : BE68539007547034');
		expect(t).toContain('Communication : Cotisation Alice Martin');
		expect(t).toContain('https://passport.lghs.be/cotisation');
	});
});

describe('proposerCotisationLibre', () => {
	const c = (debut: string, fin: string, montant: number) => ({ debut: day(debut), fin: day(fin), montant, statut: 'active' as const });

	it('continues from where the last cotisation ended, for the same length', () => {
		expect(proposerCotisationLibre([c('2026-03-01', '2026-04-01', 10)], { date: day('2026-04-02'), montant: 10 }, 90)).toMatchObject({
			debut: day('2026-04-01'),
			duree: 'mois'
		});
		expect(proposerCotisationLibre([c('2025-04-01', '2026-04-01', 120)], { date: day('2026-05-20'), montant: 120 }, 90)).toMatchObject({
			debut: day('2026-04-01'),
			duree: 'annee'
		});
	});

	it('reads the amount when it says another length', () => {
		expect(proposerCotisationLibre([c('2025-04-01', '2026-04-01', 120)], { date: day('2026-04-02'), montant: 10 }, 90)?.duree).toBe('mois');
		expect(proposerCotisationLibre([c('2026-03-01', '2026-04-01', 10)], { date: day('2026-04-02'), montant: 120 }, 90)?.duree).toBe('annee');
	});

	it('starts this month when the last one lapsed beyond the grace period, and proposes nothing without history', () => {
		expect(proposerCotisationLibre([c('2025-01-01', '2025-02-01', 10)], { date: day('2026-04-20'), montant: 10 }, 90)?.debut).toEqual(day('2026-04-01'));
		expect(proposerCotisationLibre([], { date: day('2026-04-20'), montant: 10 }, 90)).toBeNull();
		expect(proposerCotisationLibre([{ ...c('2026-03-01', '2026-04-01', 10), statut: 'annulee' }], { date: day('2026-04-02'), montant: 10 }, 90)).toBeNull();
	});
});
