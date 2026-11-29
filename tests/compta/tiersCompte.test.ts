import { describe, expect, it } from 'vitest';
import { codePays, separerNom, tiersDepuisProfil } from '$lib/server/compta/tiersCompte';

describe('separerNom', () => {
	it('takes the first word as the first name and the rest as the family name', () => {
		expect(separerNom('Alice Martin', 'alice')).toEqual({ prenom: 'Alice', nom: 'Martin' });
		expect(separerNom('  Jean   Van Damme ', 'jvd')).toEqual({ prenom: 'Jean', nom: 'Van Damme' });
	});

	it('keeps a single word as the family name, and falls back to the username', () => {
		expect(separerNom('Cher', 'cher')).toEqual({ prenom: null, nom: 'Cher' });
		expect(separerNom('', 'pseudo')).toEqual({ prenom: null, nom: 'pseudo' });
	});
});

describe('codePays', () => {
	it('reads the country names members type, and ISO codes', () => {
		expect(codePays('Belgique')).toBe('BE');
		expect(codePays(' belgië ')).toBe('BE');
		expect(codePays('France')).toBe('FR');
		expect(codePays('nl')).toBe('NL');
	});

	it('defaults to Belgium when the country is missing or unknown', () => {
		expect(codePays(undefined)).toBe('BE');
		expect(codePays('Liège')).toBe('BE');
	});
});

describe('tiersDepuisProfil', () => {
	it('fills a person from the Authentik profile', () => {
		const t = tiersDepuisProfil({
			username: 'alice',
			name: 'Alice Martin',
			email: 'alice@exemple.test',
			attributes: { phoneNumber: '32470000000', street: 'Rue de la Paix 1', postal_code: '4000', locality: 'Liège', country: 'Belgique' }
		});
		expect(t).toMatchObject({
			nature: 'personne_physique',
			prenom: 'Alice',
			nom: 'Martin',
			email: 'alice@exemple.test',
			telephone: '+32470000000',
			adresse: 'Rue de la Paix 1',
			codePostal: '4000',
			ville: 'Liège',
			pays: 'BE',
			exempteCotisation: false,
			actif: true
		});
	});

	it('leaves blank what the profile does not have', () => {
		const t = tiersDepuisProfil({ username: 'bob', name: 'Bob', email: '', attributes: {} });
		expect(t).toMatchObject({ nom: 'Bob', prenom: null, email: null, telephone: null, adresse: null, pays: 'BE' });
	});
});
