import QRCode from 'qrcode';
import { normalizeIban } from '$lib/server/bankValidation';

// The EPC QR code ("SEPA credit transfer", EPC069-12 v002) printed on an issued invoice: a banking
// app that scans it prefills the transfer — beneficiary, IBAN, amount and communication — so the
// structured communication the automatic matching relies on (banque.ts, autoLettrer) is typed by
// nobody.

export interface VirementEpc {
	beneficiaire: string;
	iban: string;
	montant: number;
	// The Belgian structured communication, +++NNN/NNNN/NNNNN+++.
	communication: string | null;
}

// The payload, or null when there's nothing to pay by transfer (no IBAN, nothing owed, or an
// amount the format can't carry). Version 002 needs no BIC. The Belgian structured communication
// isn't an ISO 11649 creditor reference (the format's « structured » field), so it goes in the
// free remittance field, as Belgian banks print and read it.
export function payloadEpc(v: VirementEpc): string | null {
	const iban = normalizeIban(v.iban);
	if (!iban || !(v.montant > 0) || v.montant > 999_999_999.99) return null;
	const lignes = [
		'BCD',
		'002',
		'1', // UTF-8
		'SCT',
		'', // BIC, optional in version 002
		v.beneficiaire.trim().slice(0, 70),
		iban,
		`EUR${v.montant.toFixed(2)}`,
		'', // purpose
		'', // ISO 11649 reference
		(v.communication ?? '').slice(0, 140)
	];
	return lignes.join('\n').replace(/\n+$/, '');
}

// The code's modules, for pdfkit to draw as vector squares (sharp at any print size). Error
// correction M, as the EPC guidelines ask.
export function modulesQr(texte: string): { taille: number; noir: (ligne: number, colonne: number) => boolean } {
	const qr = QRCode.create(texte, { errorCorrectionLevel: 'M' });
	return { taille: qr.modules.size, noir: (l, c) => qr.modules.get(l, c) === 1 };
}
