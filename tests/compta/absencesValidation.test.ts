import { describe, expect, it } from 'vitest';
import { absenceFromForm, membreDepuisFromForm } from '$lib/server/compta/absencesValidation';

const form = (v: Record<string, string>) => {
	const f = new FormData();
	for (const [k, x] of Object.entries(v)) f.set(k, x);
	return f;
};
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

describe('absenceFromForm', () => {
	it('turns a first and last month, both included, into [debut, fin)', () => {
		expect(absenceFromForm(form({ debut: '2026-11', fin: '2027-01', motif: ' Erasmus ' }))).toEqual({
			ok: true,
			debut: day('2026-11-01'),
			fin: day('2027-02-01'),
			motif: 'Erasmus'
		});
		expect(absenceFromForm(form({ debut: '2026-04', fin: '2026-04' }))).toMatchObject({ ok: true, fin: day('2026-05-01'), motif: null });
	});

	it('refuses missing or reversed months, and an absence of more than ten years', () => {
		expect(absenceFromForm(form({ debut: '', fin: '2026-04' })).ok).toBe(false);
		expect(absenceFromForm(form({ debut: '2026-13', fin: '2026-04' })).ok).toBe(false);
		expect(absenceFromForm(form({ debut: '2026-05', fin: '2026-04' })).ok).toBe(false);
		expect(absenceFromForm(form({ debut: '2020-01', fin: '2029-12' })).ok).toBe(true);
		expect(absenceFromForm(form({ debut: '2020-01', fin: '2030-01' })).ok).toBe(false);
		expect(absenceFromForm(form({ debut: '2026-01', fin: '2026-02', motif: 'x'.repeat(201) })).ok).toBe(false);
	});
});

describe('membreDepuisFromForm', () => {
	it('keeps a real day, clears on empty, refuses the rest', () => {
		expect(membreDepuisFromForm(form({ membreDepuis: '2024-09-01' }))).toEqual({ ok: true, date: '2024-09-01' });
		expect(membreDepuisFromForm(form({ membreDepuis: '' }))).toEqual({ ok: true, date: null });
		expect(membreDepuisFromForm(form({ membreDepuis: '2024-02-30' })).ok).toBe(false);
		expect(membreDepuisFromForm(form({ membreDepuis: '01/09/2024' })).ok).toBe(false);
	});
});
