import { describe, expect, it } from 'vitest';
import { etatMois, moisDepuis, moisParAnnee, type MembreGrille } from '$lib/server/compta/grilleCotisations';

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const today = day('2026-06-20');
const membre = (extra: Partial<MembreGrille> = {}): MembreGrille => ({ exempte: false, membreDepuis: null, periodes: [], absences: [], ...extra });

describe('etatMois', () => {
	it('reads paid, unpaid and future months from the cotisations, by their 15th', () => {
		const m = membre({
			membreDepuis: day('2026-01-01'),
			periodes: [{ start: day('2026-01-31'), end: day('2026-02-28'), statut: 'active' }]
		});
		expect(etatMois(m, day('2026-01-01'), today)).toBe('non_paye');
		expect(etatMois(m, day('2026-02-01'), today)).toBe('paye');
		expect(etatMois(m, day('2026-03-01'), today)).toBe('non_paye');
		expect(etatMois(m, day('2026-07-01'), today)).toBe('a_venir');
	});

	it('asks nothing before the member joined, nor in a month they were away', () => {
		const m = membre({ membreDepuis: day('2026-03-10'), absences: [{ debut: day('2026-04-01'), fin: day('2026-06-01') }] });
		expect(etatMois(m, day('2026-02-01'), today)).toBe('hors');
		expect(etatMois(m, day('2026-03-01'), today)).toBe('non_paye');
		expect(etatMois(m, day('2026-04-01'), today)).toBe('absent');
		expect(etatMois(m, day('2026-05-01'), today)).toBe('absent');
		expect(etatMois(m, day('2026-06-01'), today)).toBe('non_paye');
	});

	it('starts from the first cotisation when no join date is given, and shows a pending invoice', () => {
		const m = membre({
			periodes: [
				{ start: day('2026-03-01'), end: day('2026-03-31'), statut: 'active' },
				{ start: day('2026-05-01'), end: day('2026-05-31'), statut: 'attendue' }
			]
		});
		expect(etatMois(m, day('2026-02-01'), today)).toBe('hors');
		expect(etatMois(m, day('2026-04-01'), today)).toBe('non_paye');
		expect(etatMois(m, day('2026-05-01'), today)).toBe('attendu');
		expect(etatMois(membre({ exempte: true, membreDepuis: day('2020-01-01') }), day('2026-04-01'), today)).toBe('exempte');
	});

	it('lists months across a year boundary', () => {
		expect(moisDepuis(day('2025-11-20'), 3)).toEqual([day('2025-11-01'), day('2025-12-01'), day('2026-01-01')]);
	});

	it('gives every year from the first owed month to next year', () => {
		const ans = moisParAnnee(membre({ membreDepuis: day('2025-11-05') }), today);
		expect(ans.map((a) => a.annee)).toEqual([2025, 2026, 2027]);
		expect(ans[0].etats.slice(9)).toEqual(['hors', 'non_paye', 'non_paye']);
		expect(ans[1].etats[6]).toBe('a_venir');
		expect(moisParAnnee(membre(), today)).toEqual([]);
	});
});
