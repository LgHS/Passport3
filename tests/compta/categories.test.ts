import { describe, expect, it } from 'vitest';
import { categoriesPour, parseCategorie, rubriqueDeCategorie } from '$lib/categories';
import { repartir } from '$lib/server/compta/journal';

describe('catégories', () => {
	it('offers income on an issued invoice and expenses on a received one, never the other side', () => {
		expect(categoriesPour('emise').map((c) => c.code)).toContain('atelier');
		expect(categoriesPour('recue').map((c) => c.code)).toContain('loyer');
		expect(parseCategorie('loyer', 'recue')).toBe('loyer');
		expect(parseCategorie('loyer', 'emise')).toBeNull();
		expect(parseCategorie('toString', 'emise')).toBeNull();
		expect(parseCategorie('', 'recue')).toBeNull();
	});

	it('ties each category to one official heading', () => {
		expect(rubriqueDeCategorie('cotisation')).toBe('cotisations');
		expect(rubriqueDeCategorie('materiel')).toBe('marchandises_services');
		expect(rubriqueDeCategorie('energie')).toBe('services_biens_divers');
		expect(rubriqueDeCategorie('frais_bancaires')).toBe('autres_depenses');
	});
});

describe('repartir', () => {
	it('splits a payment across the lines pro rata, each category in its heading, to the cent', () => {
		const parts = repartir(
			100,
			[
				{ total: 50, categorie: 'materiel' },
				{ total: 25, categorie: 'energie' },
				{ total: 25, categorie: null }
			],
			'autres_depenses',
			null
		);
		expect(parts).toEqual([
			{ montant: 50, rubrique: 'marchandises_services', categorie: 'materiel' },
			{ montant: 25, rubrique: 'services_biens_divers', categorie: 'energie' },
			{ montant: 25, rubrique: 'autres_depenses', categorie: null }
		]);
	});

	it('gives the rounding to the last part, so the parts add up', () => {
		const parts = repartir(10, [{ total: 1, categorie: 'atelier' }, { total: 1, categorie: 'vente' }, { total: 1, categorie: 'don' }], 'autres_recettes', null);
		expect(parts.map((p) => p.montant)).toEqual([3.33, 3.33, 3.34]);
	});

	it('keeps one part for an invoice of a single kind, and follows a partial payment', () => {
		expect(repartir(40, [{ total: 30, categorie: 'loyer' }, { total: 70, categorie: 'loyer' }], 'autres_depenses', null)).toEqual([
			{ montant: 40, rubrique: 'services_biens_divers', categorie: 'loyer' }
		]);
	});

	it('leaves an uncategorised invoice in its own heading, or its implicit category', () => {
		expect(repartir(80, [{ total: 80, categorie: null }], 'autres_recettes', null)).toEqual([{ montant: 80, rubrique: 'autres_recettes', categorie: null }]);
		expect(repartir(300, [{ total: 300, categorie: null }], 'autres_recettes', 'sponsoring')).toEqual([
			{ montant: 300, rubrique: 'autres_recettes', categorie: 'sponsoring' }
		]);
	});
});

describe('repartir et rubrique choisie', () => {
	it('keeps the heading chosen on the invoice for its uncategorised lines', () => {
		expect(repartir(300, [{ total: 300, categorie: null }], 'dons_legs', 'sponsoring')).toEqual([{ montant: 300, rubrique: 'dons_legs', categorie: 'sponsoring' }]);
	});
});
