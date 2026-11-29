import { describe, expect, it } from 'vitest';
import { detailRows } from '$lib/auditDisplay';
import { changement, vueCotisation, vueFacture, vueTiers } from '$lib/server/compta/auditVues';
import type { TiersInput } from '$lib/server/compta/tiers';

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

const alice: TiersInput = {
	nature: 'personne_physique', nom: 'Martin', prenom: 'Alice', email: 'alice@exemple.test', telephone: null, adresse: 'Rue Haute 5',
	codePostal: '4000', ville: 'Liège', pays: 'BE', numeroEntreprise: null, iban: null, exempteCotisation: false,
	estClient: false, estFournisseur: false, actif: true, notes: null
};

// What /admin/audit shows for an event: the same diff as for a profile or a task.
describe('compta audit, as the audit page shows it', () => {
	it('shows only the fields of a tiers that changed, from what to what', () => {
		const rows = detailRows({ tiersId: 3, nom: 'Alice Martin', ...changement(vueTiers(alice), vueTiers({ ...alice, ville: 'Seraing', estClient: true })) });
		expect(rows).toEqual([
			{ kind: 'changed', path: 'client', before: 'non', after: 'oui' },
			{ kind: 'changed', path: 'ville', before: 'Liège', after: 'Seraing' }
		]);
	});

	it('shows a cotisation by its last covered day, as the form does', () => {
		const c = { type: 'libre' as const, debut: day('2026-01-01'), fin: day('2027-01-01'), montant: 120, sieges: 1, statut: 'attendue' as const, payeLe: null, note: null };
		expect(vueCotisation(c)).toMatchObject({ du: '2026-01-01', au: '2026-12-31' });
		expect(detailRows(changement(vueCotisation(c), vueCotisation({ ...c, statut: 'active', payeLe: day('2026-02-03') })))).toEqual([
			{ kind: 'changed', path: 'payeeLe', before: 'null', after: '2026-02-03' },
			{ kind: 'changed', path: 'statut', before: 'attendue', after: 'active' }
		]);
	});

	it('shows an invoice’s lines as one readable value, and its new total', () => {
		const f = { dateEmission: null, dateEcheance: null, objet: null, note: null, numero: null, cotisation: null, lignes: [{ libelle: 'Atelier', quantite: 2, prixUnitaire: 10 }] };
		const rows = detailRows(changement(vueFacture(f, 'Atelier SRL'), vueFacture({ ...f, lignes: [{ libelle: 'Atelier', quantite: 3, prixUnitaire: 10 }] }, 'Atelier SRL')));
		expect(rows).toEqual([
			{ kind: 'changed', path: 'lignes', before: '2 × Atelier à 10,00 €', after: '3 × Atelier à 10,00 €' },
			{ kind: 'changed', path: 'total', before: '20', after: '30' }
		]);
	});

	it('lists a creation flat, every field as it was entered', () => {
		const rows = detailRows({ tiersId: 3, ...vueTiers(alice) });
		expect(rows).toContainEqual({ kind: 'same', path: 'prenom', value: 'Alice' });
		expect(rows).toContainEqual({ kind: 'same', path: 'ville', value: 'Liège' });
	});
});
