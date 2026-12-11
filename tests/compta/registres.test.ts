import { describe, expect, it } from 'vitest';
import { finAmortissement, tableauAmortissement, valeurA } from '$lib/amortissement';
import { encours, verifierEvenement } from '$lib/server/compta/biens';
import { bienInputFromForm, evenementFromForm, garantieInputFromForm, sortieFromForm } from '$lib/server/compta/registresValidation';

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const form = (fields: Record<string, string>) => {
	const fd = new FormData();
	for (const [k, v] of Object.entries(fields)) fd.append(k, v);
	return fd;
};

describe('amortissement', () => {
	const imprimante = { dateAcquisition: day('2026-01-01'), valeurAcquisition: 3000, dureeAnnees: 3, dateSortie: null };

	it('loses value day by day from the purchase, the purchase day included, down to 0', () => {
		expect(valeurA(imprimante, day('2025-12-31'))).toBeNull();
		expect(valeurA(imprimante, day('2026-12-31'))).toBe(2000);
		expect(finAmortissement(imprimante)).toEqual(day('2029-01-01'));
		expect(valeurA(imprimante, day('2028-12-31'))).toBe(0);
		expect(valeurA(imprimante, day('2031-06-01'))).toBe(0);
	});

	it('prorates a purchase during the year', () => {
		// 1 July 2026 to 31 December 2026: 184 of 365 days of a 1-year asset.
		expect(valeurA({ dateAcquisition: day('2026-07-01'), valeurAcquisition: 365, dureeAnnees: 1, dateSortie: null }, day('2026-12-31'))).toBe(181);
	});

	it('builds a schedule whose charges add up to the purchase value', () => {
		const t = tableauAmortissement({ dateAcquisition: day('2026-03-15'), valeurAcquisition: 1000, dureeAnnees: 3, dateSortie: null });
		expect(t.map((l) => l.annee)).toEqual([2026, 2027, 2028, 2029]);
		expect(Math.round(t.reduce((a, l) => a + l.dotation, 0) * 100) / 100).toBe(1000);
		expect(t[t.length - 1].fin).toBe(0);
	});

	it('takes an asset out of the books the day it leaves', () => {
		const vendu = { ...imprimante, dateSortie: day('2027-07-01') };
		expect(valeurA(vendu, day('2027-06-30'))).toBeGreaterThan(0);
		expect(valeurA(vendu, day('2027-07-01'))).toBe(0);
		const t = tableauAmortissement(vendu);
		expect(t.map((l) => l.annee)).toEqual([2026, 2027]);
		expect(t[1].sortie).toBeGreaterThan(0);
		expect(Math.round((t[1].dotation + t[1].sortie) * 100) / 100).toBe(2000);
	});
});

describe('garanties', () => {
	const g = {
		evenements: [
			{ id: 1, date: day('2026-02-01'), type: 'donnee' as const, montant: 1200, note: null, lettrageId: null, mouvementId: null },
			{ id: 2, date: day('2027-05-01'), type: 'recuperee' as const, montant: 800, note: null, lettrageId: null, mouvementId: null }
		]
	};

	it('says what is still out at a date', () => {
		expect(encours(g, day('2026-01-31'))).toBe(0);
		expect(encours(g, day('2026-12-31'))).toBe(1200);
		expect(encours(g, day('2027-12-31'))).toBe(400);
	});

	it('refuses to recover more than is out', () => {
		expect(verifierEvenement(g, { date: day('2027-06-01'), type: 'recuperee', montant: 400 })).toBeNull();
		expect(verifierEvenement(g, { date: day('2027-06-01'), type: 'recuperee', montant: 401 })).toMatch(/plus que la garantie/);
		expect(verifierEvenement(g, { date: day('2026-01-15'), type: 'recuperee', montant: 10 })).toMatch(/plus que la garantie/);
	});
});

describe('registresValidation', () => {
	it('reads an asset and refuses what is wrong', () => {
		const ok = bienInputFromForm(form({ nom: 'Imprimante 3D', type: 'machines', propriete: 'propre', dateAcquisition: '2026-03-01', valeurAcquisition: '1 499,99'.replace(' ', ''), dureeAnnees: '5', factureId: '' }));
		expect(ok).toEqual({ ok: true, value: { nom: 'Imprimante 3D', type: 'machines', propriete: 'propre', dateAcquisition: day('2026-03-01'), valeurAcquisition: 1499.99, dureeAnnees: 5, factureId: null, note: null } });
		expect(bienInputFromForm(form({ nom: 'X', type: 'immeubles', propriete: 'propre', dateAcquisition: '2026-03-01', valeurAcquisition: '1', dureeAnnees: '5' }))).toMatchObject({ ok: false });
		expect(bienInputFromForm(form({ nom: 'X', type: 'machines', propriete: 'propre', dateAcquisition: '2026-03-01', valeurAcquisition: '1', dureeAnnees: '0' }))).toMatchObject({ ok: false });
		expect(bienInputFromForm(form({ nom: 'X', type: 'machines', propriete: 'propre', dateAcquisition: '2026-02-30', valeurAcquisition: '1', dureeAnnees: '5' }))).toMatchObject({ ok: false });
	});

	it('needs a reason for an asset leaving, a beneficiary for a guarantee, a positive amount for an event', () => {
		expect(sortieFromForm(form({ dateSortie: '2027-01-01', motifSortie: '' }))).toMatchObject({ ok: false });
		expect(garantieInputFromForm(form({ tiersId: '', objet: 'Caution' }))).toMatchObject({ ok: false });
		expect(evenementFromForm(form({ date: '2026-01-01', type: 'donnee', montant: '0' }))).toMatchObject({ ok: false });
		expect(evenementFromForm(form({ date: '2026-01-01', type: 'recuperee', montant: '50' }))).toMatchObject({ ok: true });
	});
});
