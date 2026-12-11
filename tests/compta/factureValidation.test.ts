import { describe, expect, it } from 'vitest';
import { echoFactureForm, factureInputFromForm, parseSens } from '$lib/server/compta/factureValidation';

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

function form(fields: Record<string, string>, lignes: ([string, string, string] | [string, string, string, string])[] = [['Cotisation', '1', '120']]): FormData {
	const fd = new FormData();
	for (const [k, v] of Object.entries(fields)) fd.append(k, v);
	for (const [libelle, quantite, prix, categorie = ''] of lignes) {
		fd.append('ligne_libelle', libelle);
		fd.append('ligne_quantite', quantite);
		fd.append('ligne_prix', prix);
		fd.append('ligne_categorie', categorie);
	}
	return fd;
}

function ok(fd: FormData) {
	const r = factureInputFromForm(fd);
	if (!r.ok) throw new Error(`refusé : ${r.error}`);
	return r.input;
}

function refus(fd: FormData): string {
	const r = factureInputFromForm(fd);
	if (r.ok) throw new Error('accepté');
	return r.error;
}

describe('parseSens', () => {
	it('accepts only the two directions', () => {
		expect(parseSens('emise')).toBe('emise');
		expect(parseSens('recue')).toBe('recue');
		expect(parseSens('autre')).toBeNull();
		expect(parseSens(null)).toBeNull();
	});
});

describe('factureInputFromForm', () => {
	it('reads an issued invoice, its dates and its lines', () => {
		const input = ok(form({ sens: 'emise', tiersId: '4', dateEmission: '2026-03-01', dateEcheance: '', note: '' }, [
			['Salle', '2', '12,50', 'location'],
			['Remise', '1', '-5']
		]));
		expect(input).toMatchObject({ sens: 'emise', tiersId: 4, dateEmission: day('2026-03-01'), dateEcheance: null, note: null, numero: null, cotisation: null });
		expect(input.lignes).toEqual([
			{ libelle: 'Salle', quantite: 2, prixUnitaire: 12.5, categorie: 'location' },
			{ libelle: 'Remise', quantite: 1, prixUnitaire: -5, categorie: null }
		]);
	});

	it('refuses a category of the other side: an expense on an issued invoice', () => {
		expect(refus(form({ sens: 'emise', tiersId: '4' }, [['Salle', '1', '10', 'loyer']]))).toBe('Ligne 1 : catégorie invalide.');
		expect(ok(form({ sens: 'recue', tiersId: '4', numero: 'F-1', dateEmission: '2026-03-01' }, [['Loyer', '1', '500', 'loyer']])).lignes[0].categorie).toBe('loyer');
	});

	it('skips the blank trailing row the form always offers', () => {
		const input = ok(form({ sens: 'emise', tiersId: '4' }, [['Salle', '1', '10'], ['', '1', '']]));
		expect(input.lignes).toHaveLength(1);
	});

	it('keeps the supplier number only for a received invoice', () => {
		expect(ok(form({ sens: 'recue', tiersId: '4', numero: ' F-12 ', dateEmission: '2026-03-01' })).numero).toBe('F-12');
		expect(ok(form({ sens: 'emise', tiersId: '4', numero: 'F-12' })).numero).toBeNull();
	});

	it('turns the last covered day into the exclusive end of the cotisation', () => {
		const input = ok(form({ sens: 'emise', tiersId: '4', cotisationType: 'sponsoring', cotisationDebut: '2026-01-01', cotisationFin: '2026-12-31', cotisationSieges: '3' }));
		expect(input.cotisation).toEqual({ type: 'sponsoring', debut: day('2026-01-01'), fin: day('2027-01-01'), sieges: 3 });
	});

	it('ignores a cotisation on a received invoice or of an unknown type', () => {
		expect(ok(form({ sens: 'recue', tiersId: '4', numero: 'F-1', dateEmission: '2026-03-01', cotisationType: 'facturee', cotisationDebut: '2026-01-01', cotisationFin: '2026-12-31' })).cotisation).toBeNull();
		expect(ok(form({ sens: 'emise', tiersId: '4', cotisationType: 'libre', cotisationDebut: '2026-01-01', cotisationFin: '2026-12-31' })).cotisation).toBeNull();
	});

	it('refuses what it cannot read, with a message for the person', () => {
		expect(refus(form({ sens: 'x', tiersId: '4' }))).toBe('Choisis si la facture est émise ou reçue.');
		expect(refus(form({ sens: 'recue', tiersId: '' }))).toBe('Choisis le fournisseur.');
		expect(refus(form({ sens: 'emise', tiersId: '4', dateEmission: '2026-02-30' }))).toBe('Date de la facture invalide.');
		expect(refus(form({ sens: 'emise', tiersId: '4', dateEcheance: 'demain' }))).toBe('Date d’échéance invalide.');
		expect(refus(form({ sens: 'emise', tiersId: '4' }, []))).toBe('Ajoute au moins une ligne.');
		expect(refus(form({ sens: 'emise', tiersId: '4' }, [['', '1', '10']]))).toBe('Ligne 1 : description manquante.');
		expect(refus(form({ sens: 'emise', tiersId: '4' }, [['Salle', '0', '10']]))).toBe('Ligne 1 : quantité invalide.');
		expect(refus(form({ sens: 'emise', tiersId: '4' }, [['Salle', '1', '10,123']]))).toBe('Ligne 1 : prix unitaire invalide.');
		expect(refus(form({ sens: 'emise', tiersId: '4', cotisationType: 'facturee', cotisationDebut: '2026-01-01', cotisationFin: '' }))).toBe('Période de cotisation invalide.');
		expect(refus(form({ sens: 'emise', tiersId: '4', cotisationType: 'facturee', cotisationDebut: '2026-06-01', cotisationFin: '2026-04-30' }))).toBe('La fin de la période doit suivre son début.');
		expect(refus(form({ sens: 'emise', tiersId: '4', cotisationType: 'facturee', cotisationDebut: '2026-01-01', cotisationFin: '2026-12-31', cotisationSieges: '1,5' }))).toBe('Nombre de sièges invalide.');
	});
});

describe('echoFactureForm', () => {
	it('hands back the plain fields by name and the lines as rows', () => {
		const echo = echoFactureForm(form({ sens: 'emise', tiersId: '4', objet: 'Location' }, [['Salle', '2', '12,50']]));
		expect(echo.values).toEqual({ sens: 'emise', tiersId: '4', objet: 'Location' });
		expect(echo.lignes).toEqual([{ libelle: 'Salle', quantite: '2', prix: '12,50', categorie: '' }]);
	});
});
