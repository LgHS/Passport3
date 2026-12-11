import { describe, expect, it } from 'vitest';
import { suggerer, type FactureOuverte, type MouvementALettrer } from '$lib/server/compta/lettrageMasse';

const mvt = (id: number, montant: number, extra: Partial<MouvementALettrer> = {}): MouvementALettrer => ({
	id,
	montant,
	reste: Math.abs(montant),
	communication: null,
	tiersId: null,
	proposition: null,
	...extra
});
const facture = (id: number, du: number, extra: Partial<FactureOuverte> = {}): FactureOuverte => ({
	id,
	entree: true,
	numero: `2026-000${id}`,
	tiersId: 100 + id,
	tiersNom: `Client ${id}`,
	du,
	communication: null,
	...extra
});

describe('suggerer', () => {
	it('matches a structured communication first, then the counterparty’s invoice of the same amount', () => {
		const s = suggerer(
			[mvt(1, 50, { communication: '+++202/6000/00192+++' }), mvt(2, 80, { tiersId: 103 })],
			[facture(1, 120, { communication: '202600000192' }), facture(2, 80), facture(3, 80)],
			[]
		);
		expect(s.get(1)).toMatchObject({ type: 'facture', cibleId: 1, montant: 50, raison: 'Communication structurée' });
		expect(s.get(2)).toMatchObject({ type: 'facture', cibleId: 3, raison: 'Même montant, même IBAN' });
	});

	it('proposes an invoice of the same amount only when it is the only one, and only once', () => {
		const s = suggerer([mvt(1, 60), mvt(2, 60), mvt(3, 40)], [facture(1, 60), facture(2, 40), facture(3, 40)], []);
		expect(s.get(1)).toMatchObject({ cibleId: 1 });
		expect(s.has(2)).toBe(false);
		expect(s.has(3)).toBe(false);
	});

	it('matches money out with a received invoice or an expense claim, never with an issued invoice', () => {
		const s = suggerer(
			[mvt(1, -82.15), mvt(2, -18.4), mvt(3, -60)],
			[facture(1, 82.15, { entree: false }), facture(2, 60)],
			[{ id: 7, tiersId: 9, tiersNom: 'Bruno', libelle: 'Filament', reste: 18.4 }]
		);
		expect(s.get(1)).toMatchObject({ type: 'facture', cibleId: 1 });
		expect(s.get(2)).toMatchObject({ type: 'note_de_frais', cibleId: 7 });
		expect(s.has(3)).toBe(false);
	});

	it('falls back on a free cotisation for a person known by their IBAN', () => {
		const debut = new Date('2026-12-01T00:00:00Z');
		const s = suggerer([mvt(1, 20, { tiersId: 5, proposition: { debut, mois: 1, tiersNom: 'Alice' } })], [], []);
		expect(s.get(1)).toMatchObject({ type: 'cotisation_libre', tiersId: 5, mois: 1, montant: 20 });
	});
});
