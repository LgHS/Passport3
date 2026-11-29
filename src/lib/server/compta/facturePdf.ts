import PDFDocument from 'pdfkit';
import logoFacture from './logo-facture.png?inline';
import { modulesQr, payloadEpc } from './epcQr';
import type { ComptaSettings } from './settings';
import type { Tiers } from './tiers';
import { tiersDisplayName } from './tiers';
import type { Facture } from './factures';

// Renders an issued invoice (or note de crédit) to PDF with pdfkit — pure JS, no browser, which is
// what the read-only, capability-less production container can run. Standard Helvetica (WinAnsi:
// accents and the euro sign are covered), A4.
//
// The layout (and the logo) is the one the hackerspace's invoices had under Dolibarr (its « crabe » model), so
// members and companies keep recognising them: logo and title, issuer and recipient side by side,
// the EPC QR code, a lines table that runs down to the total, the transfer details, the VAT
// mention and the footer.
//
// Called once, at validation (factures.ts): the bytes are stored in Postgres and served as-is
// afterwards, never re-rendered — the document a customer received must stay what it was even if
// this layout changes later.

const PAGE = { width: 595.28, height: 841.89, margin: 28 };
const CONTENT_WIDTH = PAGE.width - 2 * PAGE.margin;
const RIGHT = PAGE.width - PAGE.margin;
// Dolibarr's dark blue, for the title and the issuer's block.
const BLEU = '#00004b';
const GRIS_FOND = '#e6e6e6';

const dateFormat = new Intl.DateTimeFormat('fr-BE', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });
// Amounts in the table and the total, without the currency: « Montants exprimés en Euros ».
const amountFormat = new Intl.NumberFormat('fr-BE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const quantityFormat = new Intl.NumberFormat('fr-BE', { maximumFractionDigits: 3 });

// Kept on every invoice, as they were: what the treasury asks of whoever pays.
const RAPPEL_BENEVOLES = 'Le règlement à temps de vos factures préserve le temps précieux de nos bénévoles.';
const SIGNALER_ERREUR =
	'Si vous constatez une erreur sur la facture, veuillez la signaler avant la date d’échéance pour faciliter le traitement, passée cette date, la facture sera considérée comme acceptée.';

// The logo the invoices always carried (taken from a Dolibarr invoice: black, with its
// transparency), not the site's current one. The PNG has its own white margins, which this width
// and position account for: the drawing itself lands where it did on the old invoices.
const LOGO_WIDTH = 196;

// The EPC QR code, drawn as vector squares (sharp at any print size).
const QR_SIZE = 72;
function dessinerQr(doc: PDFKit.PDFDocument, texte: string, x: number, y: number): void {
	const { taille, noir } = modulesQr(texte);
	const module = QR_SIZE / taille;
	doc.fillColor('#000000');
	for (let l = 0; l < taille; l++) {
		for (let c = 0; c < taille; c++) {
			if (noir(l, c)) doc.rect(x + c * module, y + l * module, module, module);
		}
	}
	doc.fill();
}

function fmtDate(d: Date | null): string {
	return d ? dateFormat.format(d) : '—';
}

// A Belgian enterprise number as a VAT number, the way the old invoices printed it: BE + 10 digits.
function numeroTva(numeroEntreprise: string | null): string | null {
	const digits = (numeroEntreprise ?? '').replace(/\D/g, '');
	if (digits.length === 10) return `BE${digits}`;
	return numeroEntreprise?.trim() || null;
}

// pdfkit writes to a stream; collect the chunks into one Buffer for storage. Listeners are attached
// before any drawing (pdfkit emits the header right away), but the document is only ended by the
// caller once everything is drawn — ending it here would freeze an empty page.
function collect(doc: PDFKit.PDFDocument): Promise<Buffer> {
	return new Promise((resolve, reject) => {
		const chunks: Buffer[] = [];
		doc.on('data', (chunk: Buffer) => chunks.push(chunk));
		doc.on('end', () => resolve(Buffer.concat(chunks)));
		doc.on('error', reject);
	});
}

export async function renderFacturePdf(facture: Facture, tiers: Tiers, settings: ComptaSettings): Promise<Buffer> {
	const isCredit = facture.type === 'note_de_credit';
	const titre = `${isCredit ? 'Note de crédit' : 'Facture'} ${facture.numero ?? ''}`.trim();
	const doc = new PDFDocument({ size: 'A4', margin: PAGE.margin, info: { Title: titre, Author: settings.emetteurNom } });
	const done = collect(doc);
	// Everything is placed by hand: no text may push pdfkit into opening a second page.
	doc.page.margins.bottom = 0;

	// --- Logo (left), title and dates (right) ------------------------------------------------------
	doc.image(logoFacture, PAGE.margin - 2, 30, { width: LOGO_WIDTH });
	doc.fillColor(BLEU).font('Helvetica-Bold').fontSize(14).text(titre, PAGE.width / 2, 32, { width: RIGHT - PAGE.width / 2, align: 'right' });
	doc.font('Helvetica').fontSize(8.5);
	const dates = [
		`Date facturation : ${fmtDate(facture.dateEmission)}`,
		...(isCredit ? [] : [`Date échéance : ${fmtDate(facture.dateEcheance)}`]),
		// The invoice it credits, in full or in part: a Belgian credit note must name it.
		...(isCredit && facture.factureOrigineNumero ? [`Relative à la facture ${facture.factureOrigineNumero}`] : [])
	];
	dates.forEach((ligne, i) => doc.text(ligne, PAGE.width / 2, 52 + i * 9, { width: RIGHT - PAGE.width / 2, align: 'right' }));

	// --- Issuer (grey) and recipient (framed) -------------------------------------------------------
	const blocY = 119;
	const blocH = 113;
	const gaucheW = 233;
	const droiteX = PAGE.margin + 255;
	const droiteW = RIGHT - droiteX;
	doc.fillColor('#000000').font('Helvetica').fontSize(8);
	doc.text('Émetteur', PAGE.margin + 3, blocY - 11);
	doc.text('Adressé à', droiteX + 3, blocY - 11);

	doc.rect(PAGE.margin, blocY, gaucheW, blocH).fill(GRIS_FOND);
	doc.fillColor(BLEU).font('Helvetica-Bold').fontSize(10).text(settings.emetteurNom, PAGE.margin + 8, blocY + 9, { width: gaucheW - 16 });
	doc.font('Helvetica').fontSize(9);
	for (const ligne of settings.emetteurAdresse.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) doc.text(ligne, { width: gaucheW - 16 });
	const contact = [
		settings.emetteurTelephone ? `Tél. : ${settings.emetteurTelephone}` : '',
		settings.emetteurEmail ? `Email : ${settings.emetteurEmail}` : '',
		settings.emetteurSite ? `Web : ${settings.emetteurSite}` : ''
	].filter(Boolean);
	if (contact.length > 0) {
		doc.moveDown(0.8);
		for (const ligne of contact) doc.text(ligne, { width: gaucheW - 16 });
	}

	doc.rect(droiteX, blocY, droiteW, blocH).lineWidth(0.5).strokeColor('#808080').stroke();
	doc.fillColor('#000000').font('Helvetica-Bold').fontSize(10).text(tiersDisplayName(tiers), droiteX + 8, blocY + 9, { width: droiteW - 16 });
	doc.font('Helvetica').fontSize(9);
	if (tiers.adresse) doc.text(tiers.adresse, { width: droiteW - 16 });
	const ville = [tiers.codePostal, tiers.ville].filter(Boolean).join(' ');
	if (ville) doc.text(tiers.pays && tiers.pays !== 'BE' ? `${ville}, ${tiers.pays}` : ville, { width: droiteW - 16 });
	const tvaClient = numeroTva(tiers.numeroEntreprise);
	if (tvaClient) {
		doc.moveDown(0.8);
		doc.text(`Numéro TVA : ${tvaClient}`, { width: droiteW - 16 });
	}

	// --- EPC QR code, with its explanation ----------------------------------------------------------
	const qrY = blocY + blocH + 9;
	const epc = isCredit
		? null
		: payloadEpc({ beneficiaire: settings.emetteurNom, iban: settings.emetteurIban, montant: facture.total, communication: facture.communicationStructuree });
	if (epc) {
		dessinerQr(doc, epc, PAGE.margin, qrY);
		doc.fillColor('#000000').font('Helvetica').fontSize(6);
		doc.text('Scannez ce code QR pour payer avec un smartphone prenant en charge le paiement par QR code EPC.', PAGE.margin + 88, qrY + 28, { width: 110 });
	}

	// --- Lines table, down to the total -------------------------------------------------------------
	const tableY = 326;
	const tableBas = 624;
	const colX = { designation: PAGE.margin, prix: PAGE.margin + 366, quantite: PAGE.margin + 420, total: PAGE.margin + 465 };
	doc.fillColor('#000000').font('Helvetica').fontSize(8).text('Montants exprimés en Euros', PAGE.margin, tableY - 11, { width: CONTENT_WIDTH - 3, align: 'right' });

	const enTeteH = 14;
	doc.font('Helvetica').fontSize(9);
	doc.text('Désignation', colX.designation + 2, tableY + 3.5);
	doc.text('P.U. HT', colX.prix, tableY + 3.5, { width: colX.quantite - colX.prix, align: 'center' });
	doc.text('Qté', colX.quantite, tableY + 3.5, { width: colX.total - colX.quantite, align: 'center' });
	doc.text('Total HT', colX.total, tableY + 3.5, { width: RIGHT - colX.total, align: 'center' });

	let y = tableY + enTeteH + 4;
	for (const ligne of facture.lignes) {
		const hauteur = doc.heightOfString(ligne.libelle, { width: colX.prix - colX.designation - 8 });
		doc.text(ligne.libelle, colX.designation + 4, y, { width: colX.prix - colX.designation - 8 });
		doc.text(amountFormat.format(ligne.prixUnitaire), colX.prix, y, { width: colX.quantite - colX.prix - 3, align: 'right' });
		doc.text(quantityFormat.format(ligne.quantite), colX.quantite, y, { width: colX.total - colX.quantite - 3, align: 'right' });
		doc.text(amountFormat.format(ligne.total), colX.total, y, { width: RIGHT - colX.total - 3, align: 'right' });
		y += hauteur + 4;
	}
	// The frame runs down to the total whatever the number of lines, as on the old invoices; a long
	// invoice pushes it further down.
	const bas = Math.max(tableBas, y + 4);
	doc.lineWidth(0.5).strokeColor('#808080');
	doc.rect(PAGE.margin, tableY, CONTENT_WIDTH, bas - tableY).stroke();
	doc.moveTo(PAGE.margin, tableY + enTeteH).lineTo(RIGHT, tableY + enTeteH).stroke();
	for (const x of [colX.prix, colX.quantite, colX.total]) doc.moveTo(x, tableY).lineTo(x, bas).stroke();

	// --- Transfer details (left) and total (right) --------------------------------------------------
	y = bas + 7;
	doc.font('Helvetica').fontSize(9).text('Total', PAGE.margin + 300, y);
	doc.text(amountFormat.format(facture.total), colX.total, y, { width: RIGHT - colX.total - 3, align: 'right' });
	if (!isCredit) {
		doc.font('Helvetica-Bold').fontSize(7).text('Règlement par virement sur le compte bancaire suivant :', PAGE.margin + 3, y);
		const banque = [
			...(settings.emetteurBanque ? [{ texte: `Banque : ${settings.emetteurBanque}`, gras: false }] : []),
			{ texte: `Nom du propriétaire du compte : ${settings.emetteurNom}`, gras: false },
			{ texte: `Code IBAN : ${settings.emetteurIban || '—'}`, gras: true },
			...(settings.emetteurBic ? [{ texte: `Code BIC/SWIFT : ${settings.emetteurBic}`, gras: true }] : []),
			{ texte: `Communication structurée : ${facture.communicationStructuree ?? '—'}`, gras: true }
		];
		banque.forEach((l, i) => {
			doc.font(l.gras ? 'Helvetica-Bold' : 'Helvetica').fontSize(l.gras ? 7 : 6.5).text(l.texte, PAGE.margin + 3, y + 11 + i * 8.6, { width: 300 });
		});
	}
	if (facture.note) {
		doc.font('Helvetica').fontSize(8).fillColor('#333333').text(facture.note, PAGE.margin + 3, y + 62, { width: CONTENT_WIDTH - 6 });
		doc.fillColor('#000000');
	}

	// --- VAT mention, the treasury's reminder, footer ----------------------------------------------
	const tvaY = PAGE.height - 102;
	doc.font('Helvetica-Bold').fontSize(7).text('TVA 0 %', PAGE.margin + 3, tvaY, { continued: true }).font('Helvetica-Oblique').text(` : ${settings.mentionTva}`);
	doc.lineWidth(0.5).strokeColor('#000000').moveTo(PAGE.margin, tvaY + 13).lineTo(RIGHT - 6, tvaY + 13).stroke();
	doc.font('Helvetica-Bold').fontSize(7).text(RAPPEL_BENEVOLES, PAGE.margin + 3, tvaY + 18);
	doc.font('Helvetica-Oblique').fontSize(7).text(SIGNALER_ERREUR, PAGE.margin + 3, tvaY + 27, { width: CONTENT_WIDTH - 12 });

	const piedY = PAGE.height - 45;
	doc.lineWidth(0.3).strokeColor('#cccccc').moveTo(PAGE.margin, piedY).lineTo(RIGHT, piedY).stroke();
	const adresse = settings.emetteurAdresse.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).join(', ');
	const tvaEmetteur = numeroTva(settings.emetteurNumeroEntreprise);
	const pied = [`ASBL - Association sans but lucratif${adresse ? ` · ${adresse}` : ''}`, tvaEmetteur ? `Numéro TVA : ${tvaEmetteur}` : ''].filter(Boolean);
	doc.font('Helvetica').fontSize(7).fillColor('#000000');
	pied.forEach((ligne, i) => doc.text(ligne, PAGE.margin, piedY + 5 + i * 8.5, { width: CONTENT_WIDTH, align: 'center', lineBreak: false }));
	doc.text('1 / 1', RIGHT - 40, piedY + 13.5, { width: 22, align: 'right', lineBreak: false });

	doc.end();
	return done;
}
