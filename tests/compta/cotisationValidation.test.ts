import { describe, expect, it } from 'vitest';
import { dureeEnMois } from '$lib/server/compta/cotisationValidation';

describe('dureeEnMois', () => {
	it('turns a number of months, quarters, half-years or years into months', () => {
		expect(dureeEnMois('1', 'mois')).toEqual({ ok: true, mois: 1 });
		expect(dureeEnMois('2', 'mois')).toEqual({ ok: true, mois: 2 });
		expect(dureeEnMois('1', 'trimestre')).toEqual({ ok: true, mois: 3 });
		expect(dureeEnMois('1', 'semestre')).toEqual({ ok: true, mois: 6 });
		expect(dureeEnMois('2', 'annee')).toEqual({ ok: true, mois: 24 });
	});

	it('refuses a missing unit, a number that is not a positive integer, or more than five years', () => {
		expect(dureeEnMois('1', 'semaine')).toMatchObject({ ok: false });
		expect(dureeEnMois('1', 'toString')).toMatchObject({ ok: false });
		expect(dureeEnMois('0', 'mois')).toMatchObject({ ok: false });
		expect(dureeEnMois('1,5', 'annee')).toMatchObject({ ok: false });
		expect(dureeEnMois('6', 'annee')).toMatchObject({ ok: false });
	});
});
