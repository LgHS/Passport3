import { describe, expect, it } from 'vitest';
import { parseNature, tiersInputFromForm } from '$lib/server/compta/tiersValidation';

function form(fields: Record<string, string>): FormData {
	const f = new FormData();
	for (const [k, v] of Object.entries(fields)) f.set(k, v);
	return f;
}

describe('parseNature', () => {
	it('accepts the two natures and nothing else', () => {
		expect(parseNature('personne_physique')).toBe('personne_physique');
		expect(parseNature('personne_morale')).toBe('personne_morale');
		expect(parseNature('societe')).toBeNull();
		expect(parseNature(null)).toBeNull();
	});
});

describe('tiersInputFromForm', () => {
	it('reads a complete form', () => {
		const r = tiersInputFromForm(
			form({
				nature: 'personne_physique',
				nom: ' Martin ',
				prenom: 'Alice',
				email: ' alice@exemple.test ',
				pays: 'fr',
				iban: 'be71 0961 2345 6769',
				estClient: 'on',
				inactif: 'on'
			})
		);
		expect(r).toMatchObject({
			ok: true,
			input: { nature: 'personne_physique', nom: 'Martin', prenom: 'Alice', email: 'alice@exemple.test', pays: 'FR', iban: 'BE71096123456769', estClient: true, estFournisseur: false, actif: false }
		});
	});

	it('needs only the nature and the name, and defaults the country to Belgium', () => {
		const r = tiersInputFromForm(form({ nature: 'personne_morale', nom: 'Atelier SRL' }));
		expect(r).toMatchObject({ ok: true, input: { nom: 'Atelier SRL', email: '', pays: 'BE', iban: '', actif: true } });
	});

	it('refuses a missing nature or name', () => {
		expect(tiersInputFromForm(form({ nom: 'X' }))).toEqual({ ok: false, error: 'Nature invalide.' });
		expect(tiersInputFromForm(form({ nature: 'personne_physique', nom: '  ' }))).toEqual({ ok: false, error: 'Le nom est obligatoire.' });
		expect(tiersInputFromForm(form({ nature: 'personne_morale', nom: '' }))).toEqual({ ok: false, error: 'La dénomination est obligatoire.' });
	});

	it('refuses a malformed email', () => {
		for (const email of ['alice', 'alice@exemple', 'a b@exemple.test', `${'a'.repeat(250)}@x.be`]) {
			expect(tiersInputFromForm(form({ nature: 'personne_physique', nom: 'Martin', email }))).toEqual({ ok: false, error: 'Adresse email invalide.' });
		}
	});

	it('refuses a country that is not a two-letter code, which the UBL invoice needs', () => {
		for (const pays of ['Belgique', 'B', 'BEL', 'B3']) {
			expect(tiersInputFromForm(form({ nature: 'personne_physique', nom: 'Martin', pays }))).toMatchObject({ ok: false });
		}
	});

	it('refuses an IBAN whose checksum is wrong', () => {
		expect(tiersInputFromForm(form({ nature: 'personne_physique', nom: 'Martin', iban: 'BE71 0961 2345 6760' }))).toEqual({
			ok: false,
			error: 'IBAN invalide (vérifie le numéro).'
		});
	});
});
