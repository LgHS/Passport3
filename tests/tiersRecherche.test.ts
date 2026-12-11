import { describe, expect, it } from 'vitest';
import { rechercherTiers } from '$lib/tiersRecherche';

const tiers = [
	{ id: 1, nom: 'Atelier Démo SRL', nature: 'personne_morale', numeroEntreprise: 'BE 0123.456.749' },
	{ id: 2, nom: 'Café Démo SPRL', nature: 'personne_morale', numeroEntreprise: '0987654321' },
	{ id: 3, nom: 'Martin Alice', nature: 'personne_physique', numeroEntreprise: null }
];
const ids = (recherche: string) => rechercherTiers(tiers, recherche).map((t) => t.id);

describe('rechercherTiers', () => {
	it('returns everyone when nothing is typed', () => {
		expect(ids('  ')).toEqual([1, 2, 3]);
	});

	it('finds a name by any of its words, whatever the case and the accents', () => {
		expect(ids('demo')).toEqual([1, 2]);
		expect(ids('CAFÉ')).toEqual([2]);
		expect(ids('alice martin')).toEqual([3]);
		expect(ids('atelier cafe')).toEqual([]);
	});

	it('finds an enterprise number however it is written', () => {
		expect(ids('0123.456.749')).toEqual([1]);
		expect(ids('BE0123456749')).toEqual([1]);
		expect(ids('987 654')).toEqual([2]);
	});

	it('waits for three digits before searching the numbers', () => {
		expect(ids('12')).toEqual([]);
	});
});
