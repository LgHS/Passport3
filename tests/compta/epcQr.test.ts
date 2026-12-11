import { describe, expect, it } from 'vitest';
import { modulesQr, payloadEpc } from '$lib/server/compta/epcQr';

describe('payloadEpc', () => {
	it('writes an EPC v002 SEPA credit transfer: beneficiary, IBAN, amount and the structured communication', () => {
		expect(
			payloadEpc({ beneficiaire: 'Liège Hackerspace ASBL', iban: 'BE68 5390 0754 7034', montant: 120, communication: '+++202/6000/00192+++' })
		).toBe(['BCD', '002', '1', 'SCT', '', 'Liège Hackerspace ASBL', 'BE68539007547034', 'EUR120.00', '', '', '+++202/6000/00192+++'].join('\n'));
	});

	it('gives nothing to scan without an IBAN or an amount owed', () => {
		const base = { beneficiaire: 'LgHS', iban: 'BE68539007547034', montant: 10, communication: null };
		expect(payloadEpc({ ...base, iban: '' })).toBeNull();
		expect(payloadEpc({ ...base, montant: 0 })).toBeNull();
		expect(payloadEpc({ ...base, montant: -5 })).toBeNull();
	});

	it('drops the empty trailing fields and keeps names within the format’s limits', () => {
		const p = payloadEpc({ beneficiaire: 'x'.repeat(90), iban: 'BE68539007547034', montant: 10.5, communication: null });
		expect(p?.split('\n')).toEqual(['BCD', '002', '1', 'SCT', '', 'x'.repeat(70), 'BE68539007547034', 'EUR10.50']);
	});

	it('encodes into a QR code', () => {
		const p = payloadEpc({ beneficiaire: 'LgHS', iban: 'BE68539007547034', montant: 10, communication: '+++202/6000/00192+++' });
		const { taille, noir } = modulesQr(p ?? '');
		expect(taille).toBeGreaterThanOrEqual(21);
		expect(noir(0, 0)).toBe(true); // finder pattern corner
	});
});
