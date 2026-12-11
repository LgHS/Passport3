import type postgres from 'postgres';
import { getDb } from '$lib/server/db';
import { addUTCDays, brusselsToday, parseIsoDate, parseMoney, toIsoDate } from './dates';
import { renderFacturePdf } from './facturePdf';
import { renderUbl } from './ubl';
import { getComptaSettings, type ComptaSettings } from './settings';
import { getTiers, tiersDisplayName, type Tiers, type TiersNature } from './tiers';
import { categorieConnue, type Categorie } from '$lib/categories';

// Issued and received invoices — model in docs/compta.md, "Factures"; tables in migration 21.
//
// Lifecycle of an issued invoice: brouillon (editable) → validee (numbered, PDF frozen, cotisation
// created as attendue) → payee (cotisation active). A brouillon can be annulee; a validated one can
// only be undone by a note de crédit, which on validation marks the original annulee.
// A received invoice is registered already validee (it's the supplier's document), then payee.

export type FactureSens = 'emise' | 'recue';
export type FactureType = 'facture' | 'note_de_credit';
export type FactureStatut = 'brouillon' | 'validee' | 'payee' | 'annulee';
export type FactureCotisationType = 'facturee' | 'sponsoring';

export interface FactureLigne {
	id: number;
	ordre: number;
	libelle: string;
	quantite: number;
	prixUnitaire: number;
	total: number;
	// On a credit note: the invoice line it credits.
	ligneOrigineId: number | null;
	// What the line is for ($lib/categories.ts); null when not categorised.
	categorie: Categorie | null;
}

export interface FactureCotisation {
	type: FactureCotisationType;
	debut: Date;
	fin: Date; // exclusive, like cotisations.fin
	sieges: number;
}

export interface Facture {
	id: number;
	createdAt: Date;
	sens: FactureSens;
	type: FactureType;
	tiersId: number;
	tiers: { id: number; nom: string; nature: TiersNature };
	numero: string | null;
	statut: FactureStatut;
	dateEmission: Date | null;
	dateEcheance: Date | null;
	total: number;
	note: string | null;
	communicationStructuree: string | null;
	factureOrigineId: number | null;
	factureOrigineNumero: string | null;
	referenceExterne: string | null;
	// Whether the documents exist — the bytes themselves are only read by readFacturePdf().
	hasPdf: boolean;
	hasUbl: boolean;
	payeeLe: Date | null;
	// Last email of the document (factureMail.ts): when, and to whom (comma-separated).
	envoyeeLe: Date | null;
	envoyeeA: string | null;
	cotisation: FactureCotisation | null;
	cotisationId: number | null;
	// Heading of the official statement chosen for this invoice; null = the default for its kind.
	rubrique: string | null;
	// What bank movements already cover of it (lettrages).
	lettre: number;
	// What credit covers of it without money moving: on an invoice, what its validated credit notes
	// set against it; on a credit note, what of it was set against its invoice (CREDITE_SQL).
	credite: number;
	lignes: FactureLigne[];
}

export interface LigneInput {
	libelle: string;
	quantite: number;
	prixUnitaire: number;
	ligneOrigineId?: number | null;
	categorie?: Categorie | null;
}

export interface FactureInput {
	sens: FactureSens;
	tiersId: number;
	dateEmission: Date | null;
	dateEcheance: Date | null;
	note: string | null;
	// Received invoices carry the supplier's number; issued ones get theirs at validation.
	numero: string | null;
	lignes: LigneInput[];
	cotisation: FactureCotisation | null;
}

interface FactureRow {
	id: number;
	created_at: Date;
	sens: FactureSens;
	type: FactureType;
	tiers_id: number;
	tiers_nom: string;
	tiers_prenom: string | null;
	tiers_nature: TiersNature;
	numero: string | null;
	statut: FactureStatut;
	date_emission: string | null;
	date_echeance: string | null;
	total: string;
	note: string | null;
	communication_structuree: string | null;
	facture_origine_id: number | null;
	facture_origine_numero: string | null;
	reference_externe: string | null;
	has_pdf: boolean;
	has_ubl: boolean;
	payee_le: string | null;
	envoyee_le: Date | null;
	envoyee_a: string | null;
	cotisation_type: FactureCotisationType | null;
	cotisation_debut: string | null;
	cotisation_fin: string | null;
	cotisation_sieges: number | null;
	cotisation_id: number | null;
	rubrique: string | null;
	lettre: string;
	credite: string;
}

interface LigneRow {
	id: number;
	facture_id: number;
	ordre: number;
	libelle: string;
	quantite: string;
	prix_unitaire: string;
	total: string;
	ligne_origine_id: number | null;
	categorie: string | null;
}

// DATE columns as text (see dates.ts); the tiers' name joined in for lists; the note de crédit's
// original number for display; the cotisation the invoice created, if any.
// What credit covers of an issued document, as SQL on the row aliased `alias`: for an invoice,
// the credit its validated credit notes set against it; for a credit note, its own imputed part.
// What's still due on a document is then |total| − lettré − crédité (resteDu).
export function creditéSql(alias: string): string {
	return `CASE WHEN ${alias}.type = 'note_de_credit' THEN ${alias}.credit_impute
	        ELSE COALESCE((SELECT sum(nc.credit_impute) FROM factures nc
	                       WHERE nc.facture_origine_id = ${alias}.id AND nc.statut IN ('validee', 'payee')), 0) END`;
}

export function resteDu(f: Pick<Facture, 'total' | 'lettre' | 'credite'>): number {
	return Math.max(0, Math.round((Math.abs(f.total) - f.lettre - f.credite) * 100) / 100);
}

const FACTURE_SELECT = `
	SELECT f.id, f.created_at, f.sens, f.type, f.tiers_id, t.nom AS tiers_nom, t.prenom AS tiers_prenom,
	       t.nature AS tiers_nature, f.numero, f.statut, f.date_emission::text AS date_emission,
	       f.date_echeance::text AS date_echeance, f.total, f.note, f.communication_structuree,
	       f.facture_origine_id, o.numero AS facture_origine_numero, f.reference_externe,
	       (f.pdf IS NOT NULL) AS has_pdf, (f.ubl IS NOT NULL) AS has_ubl,
	       f.payee_le::text AS payee_le, f.envoyee_le, f.envoyee_a, f.cotisation_type, f.cotisation_debut::text AS cotisation_debut,
	       f.cotisation_fin::text AS cotisation_fin, f.cotisation_sieges,
	       (SELECT c.id FROM cotisations c WHERE c.facture_id = f.id ORDER BY c.id LIMIT 1) AS cotisation_id,
	       f.rubrique,
	       COALESCE((SELECT sum(l.montant) FROM lettrages l WHERE l.cible_type = 'facture' AND l.cible_id = f.id), 0) AS lettre,
	       ${creditéSql('f')} AS credite
	FROM factures f
	JOIN tiers t ON t.id = f.tiers_id
	LEFT JOIN factures o ON o.id = f.facture_origine_id
`;

function rowToFacture(r: FactureRow, lignes: LigneRow[]): Facture {
	return {
		id: r.id,
		createdAt: r.created_at,
		sens: r.sens,
		type: r.type,
		tiersId: r.tiers_id,
		tiers: {
			id: r.tiers_id,
			nom: tiersDisplayName({ nature: r.tiers_nature, nom: r.tiers_nom, prenom: r.tiers_prenom }),
			nature: r.tiers_nature
		},
		numero: r.numero,
		statut: r.statut,
		dateEmission: r.date_emission ? parseIsoDate(r.date_emission) : null,
		dateEcheance: r.date_echeance ? parseIsoDate(r.date_echeance) : null,
		total: parseMoney(r.total),
		note: r.note,
		communicationStructuree: r.communication_structuree,
		factureOrigineId: r.facture_origine_id,
		factureOrigineNumero: r.facture_origine_numero,
		referenceExterne: r.reference_externe,
		hasPdf: r.has_pdf,
		hasUbl: r.has_ubl,
		payeeLe: r.payee_le ? parseIsoDate(r.payee_le) : null,
		envoyeeLe: r.envoyee_le,
		envoyeeA: r.envoyee_a,
		cotisation:
			r.cotisation_type && r.cotisation_debut && r.cotisation_fin
				? {
						type: r.cotisation_type,
						debut: parseIsoDate(r.cotisation_debut),
						fin: parseIsoDate(r.cotisation_fin),
						sieges: r.cotisation_sieges ?? 1
					}
				: null,
		cotisationId: r.cotisation_id,
		rubrique: r.rubrique,
		lettre: parseMoney(r.lettre),
		credite: parseMoney(r.credite),
		lignes: lignes
			.filter((l) => l.facture_id === r.id)
			.sort((a, b) => a.ordre - b.ordre)
			.map((l) => ({
				id: l.id,
				ordre: l.ordre,
				libelle: l.libelle,
				quantite: parseMoney(l.quantite),
				prixUnitaire: parseMoney(l.prix_unitaire),
				total: parseMoney(l.total),
				ligneOrigineId: l.ligne_origine_id,
				categorie: categorieConnue(l.categorie)
			}))
	};
}

async function loadLignes(sql: postgres.Sql | postgres.TransactionSql, factureIds: number[]): Promise<LigneRow[]> {
	if (factureIds.length === 0) return [];
	return sql<LigneRow[]>`SELECT * FROM facture_lignes WHERE facture_id = ANY(${factureIds}) ORDER BY facture_id, ordre`;
}

export interface FactureFilter {
	sens?: FactureSens;
	statut?: FactureStatut;
	tiersId?: number;
	// Several tiers at once — the member page's "mine and my organisations'".
	tiersIds?: number[];
}

export async function listFactures(filter: FactureFilter = {}): Promise<Facture[]> {
	const sql = await getDb();
	const rows = await sql<FactureRow[]>`
		${sql.unsafe(FACTURE_SELECT)}
		WHERE ${filter.sens ? sql`f.sens = ${filter.sens}` : sql`true`}
		  AND ${filter.statut ? sql`f.statut = ${filter.statut}` : sql`true`}
		  AND ${filter.tiersId ? sql`f.tiers_id = ${filter.tiersId}` : sql`true`}
		  AND ${filter.tiersIds ? sql`f.tiers_id = ANY(${filter.tiersIds})` : sql`true`}
		ORDER BY f.date_emission DESC NULLS FIRST, f.id DESC
	`;
	const lignes = await loadLignes(
		sql,
		rows.map((r) => r.id)
	);
	return rows.map((r) => rowToFacture(r, lignes));
}

// `db`: the caller's transaction, see getTiers.
export async function getFacture(id: number, db?: postgres.Sql | postgres.TransactionSql): Promise<Facture | null> {
	const sql = db ?? (await getDb());
	const [row] = await sql<FactureRow[]>`${sql.unsafe(FACTURE_SELECT)} WHERE f.id = ${id}`;
	if (!row) return null;
	return rowToFacture(row, await loadLignes(sql, [row.id]));
}

// The credit notes issued against an invoice, oldest first: its page lists them with its payments.
export async function listNotesDeCreditDe(origineId: number): Promise<Facture[]> {
	const sql = await getDb();
	const rows = await sql<FactureRow[]>`
		${sql.unsafe(FACTURE_SELECT)}
		WHERE f.facture_origine_id = ${origineId} AND f.type = 'note_de_credit' AND f.statut <> 'brouillon'
		ORDER BY f.date_emission, f.id
	`;
	return rows.map((r) => rowToFacture(r, []));
}

// The invoice as a write just left it. Missing only if it was deleted in between, which the
// caller reports like any other refusal.
async function relire(id: number, db?: postgres.Sql | postgres.TransactionSql): Promise<Facture> {
	const facture = await getFacture(id, db);
	if (!facture) throw new FactureError('Facture introuvable.');
	return facture;
}

// Money arithmetic in cents to keep 0.1 + 0.2 out of the books.
function lineTotal(l: LigneInput): number {
	return Math.round(l.quantite * l.prixUnitaire * 100) / 100;
}
function sumTotals(lignes: LigneInput[]): number {
	return lignes.reduce((acc, l) => acc + Math.round(lineTotal(l) * 100), 0) / 100;
}

async function writeLignes(tx: postgres.TransactionSql, factureId: number, lignes: LigneInput[]): Promise<void> {
	await tx`DELETE FROM facture_lignes WHERE facture_id = ${factureId}`;
	for (const [i, l] of lignes.entries()) {
		await tx`
			INSERT INTO facture_lignes (facture_id, ordre, libelle, quantite, prix_unitaire, total, ligne_origine_id, categorie)
			VALUES (${factureId}, ${i + 1}, ${l.libelle.trim()}, ${l.quantite}, ${l.prixUnitaire}, ${lineTotal(l)}, ${l.ligneOrigineId ?? null}, ${l.categorie ?? null})
		`;
	}
}

export class FactureError extends Error {}

// What an issued invoice needs before it gets a number, whoever issues it (a treasurer, the
// subscription scheduler): an amount owed, never zero or negative — money given back is a credit
// note — and the full address of both parties, which a Belgian invoice must carry.
export function adresseIncomplete(t: Pick<Tiers, 'adresse' | 'codePostal' | 'ville'>): boolean {
	return !t.adresse?.trim() || !t.codePostal?.trim() || !t.ville?.trim();
}

export function verifierEmission(
	facture: { type: FactureType; total: number },
	tiers: Pick<Tiers, 'nom' | 'prenom' | 'nature' | 'adresse' | 'codePostal' | 'ville'>,
	settings: Pick<ComptaSettings, 'emetteurAdresse'>
): void {
	if (facture.type === 'facture' && !(facture.total > 0)) {
		throw new FactureError('Le total d’une facture doit être positif. Pour rendre de l’argent, fais une note de crédit.');
	}
	if (adresseIncomplete(tiers)) {
		throw new FactureError(`L’adresse de ${tiersDisplayName(tiers)} est incomplète (rue, code postal et ville) : complète sa fiche avant d’émettre la facture.`);
	}
	if (!settings.emetteurAdresse.trim()) {
		throw new FactureError('L’adresse du hackerspace manque : renseigne-la dans Compta, Paramètres.');
	}
}

// A draft can be saved incomplete (its client's address filled in later), but never with a total
// that couldn't be issued.
function verifierTotalBrouillon(input: FactureInput, type: FactureType): void {
	if (input.sens === 'emise' && type === 'facture' && !(sumTotals(input.lignes) > 0)) {
		throw new FactureError('Le total d’une facture doit être positif. Pour rendre de l’argent, fais une note de crédit.');
	}
	if (input.sens === 'emise' && type === 'note_de_credit' && !(sumTotals(input.lignes) < 0)) {
		throw new FactureError('Une note de crédit doit créditer un montant : indique au moins une ligne à créditer.');
	}
}

// `db`: the caller's transaction, when the invoice goes in together with other writes (its
// documents, see enregistrerFactureUbl); without one, the invoice and its lines get their own.
export async function createFacture(
	input: FactureInput,
	type: FactureType = 'facture',
	origineId: number | null = null,
	db?: postgres.TransactionSql
): Promise<Facture> {
	if (input.lignes.length === 0) throw new FactureError('Une facture doit avoir au moins une ligne.');
	verifierTotalBrouillon(input, type);
	// A received invoice is the supplier's document: no draft stage, it's validated on entry and
	// keeps the supplier's number.
	const recue = input.sens === 'recue';
	const numero = recue ? (input.numero?.trim() ?? '') : null;
	if (numero === '') throw new FactureError('Le numéro de la facture du fournisseur est obligatoire.');
	if (recue && !input.dateEmission) throw new FactureError('La date de la facture est obligatoire.');

	const inserer = async (tx: postgres.TransactionSql): Promise<number> => {
		const [row] = await tx<{ id: number }[]>`
			INSERT INTO factures (
				sens, type, tiers_id, numero, statut, date_emission, date_echeance, total, note,
				facture_origine_id, cotisation_type, cotisation_debut, cotisation_fin, cotisation_sieges
			) VALUES (
				${input.sens}, ${type}, ${input.tiersId}, ${numero},
				${recue ? 'validee' : 'brouillon'},
				${input.dateEmission ? toIsoDate(input.dateEmission) : null},
				${input.dateEcheance ? toIsoDate(input.dateEcheance) : null},
				${sumTotals(input.lignes)}, ${input.note}, ${origineId},
				${input.cotisation?.type ?? null},
				${input.cotisation ? toIsoDate(input.cotisation.debut) : null},
				${input.cotisation ? toIsoDate(input.cotisation.fin) : null},
				${input.cotisation?.sieges ?? null}
			)
			RETURNING id
		`;
		await writeLignes(tx, row.id, input.lignes);
		if (recue) {
			await tx`UPDATE tiers SET est_fournisseur = true, updated_at = now() WHERE id = ${input.tiersId}`;
		}
		return row.id;
	};
	if (db) return relire(await inserer(db), db);
	const sql = await getDb();
	return relire(await sql.begin(inserer));
}

// Only a brouillon changes; everything after validation is frozen (see the module comment).
export async function updateFacture(id: number, input: FactureInput): Promise<Facture> {
	if (input.lignes.length === 0) throw new FactureError('Une facture doit avoir au moins une ligne.');
	const sql = await getDb();
	await sql.begin(async (tx) => {
		const [current] = await tx<{ statut: FactureStatut; sens: FactureSens; type: FactureType }[]>`
			SELECT statut, sens, type FROM factures WHERE id = ${id} FOR UPDATE
		`;
		if (!current) throw new FactureError('Facture introuvable.');
		if (current.statut !== 'brouillon') throw new FactureError('Seul un brouillon peut être modifié.');
		verifierTotalBrouillon(input, current.type);
		await tx`
			UPDATE factures SET
				tiers_id = ${input.tiersId}, date_emission = ${input.dateEmission ? toIsoDate(input.dateEmission) : null},
				date_echeance = ${input.dateEcheance ? toIsoDate(input.dateEcheance) : null}, total = ${sumTotals(input.lignes)},
				note = ${input.note},
				cotisation_type = ${input.cotisation?.type ?? null},
				cotisation_debut = ${input.cotisation ? toIsoDate(input.cotisation.debut) : null},
				cotisation_fin = ${input.cotisation ? toIsoDate(input.cotisation.fin) : null},
				cotisation_sieges = ${input.cotisation?.sieges ?? null},
				updated_at = now()
			WHERE id = ${id}
		`;
		await writeLignes(tx, id, input.lignes);
	});
	return relire(id);
}

// ---------------------------------------------------------------------------------------------
// Numbering and structured communication

// Distinct from the migrations' lock id (727300001); same reasoning about collisions there.
const NUMBERING_LOCK_ID = 727300002;

// AAAA-NNNN, gapless per year: the sequence row is bumped under an advisory lock so two
// validations in flight can't draw the same number, and only inside the validating transaction —
// a rollback gives the number back because the bump rolls back with it.
// Gapless per series and year: invoices 2026-0001, credit notes NC-2026-0001.
async function nextNumero(tx: postgres.TransactionSql, dateEmission: Date, serie: FactureType): Promise<string> {
	await tx`SELECT pg_advisory_xact_lock(${NUMBERING_LOCK_ID})`;
	const annee = dateEmission.getUTCFullYear();
	const [row] = await tx<{ dernier: number }[]>`
		INSERT INTO facture_sequences (serie, annee, dernier) VALUES (${serie}, ${annee}, 1)
		ON CONFLICT (serie, annee) DO UPDATE SET dernier = facture_sequences.dernier + 1
		RETURNING dernier
	`;
	return `${serie === 'note_de_credit' ? 'NC-' : ''}${annee}-${String(row.dernier).padStart(4, '0')}`;
}

// Belgian structured communication (OGM/VCS): 10 digits of payload + 2 check digits (payload mod
// 97, with 0 written as 97), printed +++NNN/NNNN/NNNNN+++. The payload is the year and the
// sequence number, so the number is recoverable from a bank line at import time (phase 3).
export function communicationStructuree(numero: string): string {
	const [annee, seq] = numero.split('-');
	const payload = `${annee}${seq.padStart(6, '0')}`;
	const mod = Number(BigInt(payload) % 97n);
	const digits = payload + String(mod === 0 ? 97 : mod).padStart(2, '0');
	return `+++${digits.slice(0, 3)}/${digits.slice(3, 7)}/${digits.slice(7)}+++`;
}

// ---------------------------------------------------------------------------------------------
// Documents (stored in the row, see migration 21)

export async function readFacturePdf(id: number): Promise<Buffer | null> {
	const sql = await getDb();
	const [row] = await sql<{ pdf: Buffer | null }[]>`SELECT pdf FROM factures WHERE id = ${id}`;
	return row?.pdf ?? null;
}

export async function readFactureUbl(id: number): Promise<Buffer | null> {
	const sql = await getDb();
	const [row] = await sql<{ ubl: Buffer | null }[]>`SELECT ubl FROM factures WHERE id = ${id}`;
	return row?.ubl ?? null;
}

// A supplier's UBL, kept as received next to the row it produced (see fournisseurs.ts).
// `db`: the caller's transaction, see createFacture.
export async function attachUbl(id: number, xml: Buffer, db?: postgres.TransactionSql): Promise<void> {
	const sql = db ?? (await getDb());
	await sql`UPDATE factures SET ubl = ${xml}, updated_at = now() WHERE id = ${id}`;
}

export async function marquerEnvoyee(id: number, to: string[]): Promise<void> {
	const sql = await getDb();
	await sql`UPDATE factures SET envoyee_le = now(), envoyee_a = ${to.join(', ')}, updated_at = now() WHERE id = ${id}`;
}

// Attaches a document a human or the import supplies (a received invoice's PDF, an archived
// one). An issued invoice's own PDF is written by validerFacture() and never replaced.
// `db`: the caller's transaction, see createFacture.
export async function attachPdf(id: number, bytes: Buffer, db?: postgres.TransactionSql): Promise<void> {
	const sql = db ?? (await getDb());
	await sql`UPDATE factures SET pdf = ${bytes}, updated_at = now() WHERE id = ${id}`;
}

// ---------------------------------------------------------------------------------------------
// Validation, payment, credit note

// Numbers the draft, renders and stores its PDF, creates the cotisation it announces (attendue),
// and freezes it — all in one transaction, so a render failure gives the number back and a
// validated invoice never exists without its PDF.
export async function validerFacture(id: number, today: Date = brusselsToday()): Promise<Facture> {
	const sql = await getDb();
	const settings = await getComptaSettings();
	await sql.begin(async (tx) => {
		const [current] = await tx<{ statut: FactureStatut; sens: FactureSens; type: FactureType; total: string; tiers_id: number; facture_origine_id: number | null; date_emission: string | null }[]>`
			SELECT statut, sens, type, total, tiers_id, facture_origine_id, date_emission::text AS date_emission FROM factures WHERE id = ${id} FOR UPDATE
		`;
		if (!current) throw new FactureError('Facture introuvable.');
		if (current.sens !== 'emise') throw new FactureError('Une facture reçue n’a pas à être validée.');
		if (current.statut !== 'brouillon') throw new FactureError('Seul un brouillon peut être validé.');
		// Before the number is drawn: a refused validation never uses one up.
		const client = await getTiers(current.tiers_id, tx);
		if (!client) throw new FactureError('Tiers introuvable.');
		verifierEmission({ type: current.type, total: parseMoney(current.total) }, client, settings);
		const credit = current.type === 'note_de_credit' ? await verifierCredit(tx, current.facture_origine_id, parseMoney(current.total)) : null;

		// An invoice is dated the day it's validated unless the draft said otherwise (e.g. a
		// subscription invoice dated at its period start).
		const dateEmission = current.date_emission ? parseIsoDate(current.date_emission) : today;
		const numero = await nextNumero(tx, dateEmission, current.type);
		// What an incoming transfer quotes to be matched; a credit note is money going out.
		const communication = current.type === 'facture' ? communicationStructuree(numero) : null;
		await tx`
			UPDATE factures SET
				numero = ${numero}, statut = 'validee', date_emission = ${toIsoDate(dateEmission)},
				date_echeance = COALESCE(date_echeance, ${toIsoDate(addUTCDays(dateEmission, settings.delaiPaiementJours))}),
				communication_structuree = ${communication}, updated_at = now()
			WHERE id = ${id}
		`;

		const [row] = await tx<FactureRow[]>`${tx.unsafe(FACTURE_SELECT)} WHERE f.id = ${id}`;
		const facture = rowToFacture(row, await loadLignes(tx, [id]));
		const tiers = await getTiers(facture.tiersId, tx);
		if (!tiers) throw new FactureError('Tiers introuvable.');

		if (facture.cotisation) {
			await tx`
				INSERT INTO cotisations (tiers_id, type, debut, fin, montant, sieges, statut, facture_id, note)
				VALUES (${facture.tiersId}, ${facture.cotisation.type}, ${toIsoDate(facture.cotisation.debut)},
				        ${toIsoDate(facture.cotisation.fin)}, ${facture.total}, ${facture.cotisation.sieges}, 'attendue',
				        ${id}, ${`Facture ${numero}`})
			`;
		}
		if (credit) await appliquerCredit(tx, facture, credit, dateEmission);
		await tx`UPDATE tiers SET est_client = true, updated_at = now() WHERE id = ${facture.tiersId} AND NOT est_client`;

		// Both documents are produced from the same frozen row: the UBL is what the customer's
		// e-invoicing platform reads, the PDF what a human reads.
		const pdf = await renderFacturePdf(facture, tiers, settings);
		const ubl = Buffer.from(renderUbl(facture, tiers, settings), 'utf8');
		await tx`UPDATE factures SET pdf = ${pdf}, ubl = ${ubl} WHERE id = ${id}`;
	});
	return relire(id);
}

// A credit note credits one invoice, for all it's still worth or for part of it. Checked before
// the number is drawn: never more than the invoice still holds once its other credit notes are
// counted.
interface CreditAApplique {
	origineId: number;
	origineTotal: number;
	montant: number;
	// What the invoice was still worth before this note (its total less the other credit notes).
	valeurRestante: number;
}

async function verifierCredit(tx: postgres.TransactionSql, origineId: number | null, totalNote: number): Promise<CreditAApplique> {
	if (!origineId) throw new FactureError('Une note de crédit se rapporte toujours à une facture.');
	const [origine] = await tx<{ statut: FactureStatut; total: string; numero: string | null }[]>`
		SELECT statut, total, numero FROM factures WHERE id = ${origineId} FOR UPDATE
	`;
	if (!origine || (origine.statut !== 'validee' && origine.statut !== 'payee')) {
		throw new FactureError('La facture d’origine n’est plus à créditer (annulée entre-temps).');
	}
	const montant = Math.round(-totalNote * 100) / 100;
	if (!(montant > 0)) throw new FactureError('Une note de crédit crédite un montant positif : ses lignes sont en négatif.');
	const [{ deja }] = await tx<{ deja: string }[]>`
		SELECT COALESCE(sum(-total), 0) AS deja FROM factures
		WHERE facture_origine_id = ${origineId} AND type = 'note_de_credit' AND statut IN ('validee', 'payee')
	`;
	const origineTotal = parseMoney(origine.total);
	const valeurRestante = Math.round((origineTotal - parseMoney(deja)) * 100) / 100;
	if (montant > valeurRestante + 0.005) {
		throw new FactureError(
			`Cette note de crédit (${montant.toFixed(2)} €) dépasse ce que la facture ${origine.numero ?? ''} vaut encore (${valeurRestante.toFixed(2)} €).`
		);
	}
	return { origineId, origineTotal, montant, valeurRestante };
}

// What the credit does, once the note is numbered:
// - it's first set against what the invoice still owes (credit_impute): no money moves for that
//   part, and the note is settled for it; anything beyond (the invoice was already paid) is to be
//   refunded, the note staying « à rembourser » until a bank movement is allocated to it;
// - crediting all the invoice is still worth cancels it, with the dues it announced; crediting
//   part of it leaves it due for the rest, and settles it if the rest was already paid.
// The caller traces the cancellation (compta.facture.annuleeParNoteDeCredit).
async function appliquerCredit(tx: postgres.TransactionSql, note: Facture, c: CreditAApplique, date: Date): Promise<void> {
	const [{ lettre, impute }] = await tx<{ lettre: string; impute: string }[]>`
		SELECT COALESCE((SELECT sum(montant) FROM lettrages WHERE cible_type = 'facture' AND cible_id = ${c.origineId}), 0) AS lettre,
		       COALESCE((SELECT sum(credit_impute) FROM factures
		                 WHERE facture_origine_id = ${c.origineId} AND id <> ${note.id} AND statut IN ('validee', 'payee')), 0) AS impute
	`;
	const nonPaye = Math.max(0, c.origineTotal - parseMoney(lettre) - parseMoney(impute));
	const imputation = Math.round(Math.min(c.montant, nonPaye) * 100) / 100;
	const soldee = imputation >= c.montant - 0.005;
	await tx`
		UPDATE factures SET credit_impute = ${imputation},
			statut = ${soldee ? 'payee' : 'validee'}, payee_le = ${soldee ? toIsoDate(date) : null}, updated_at = now()
		WHERE id = ${note.id}
	`;
	if (c.montant >= c.valeurRestante - 0.005) {
		await tx`UPDATE factures SET statut = 'annulee', updated_at = now() WHERE id = ${c.origineId}`;
		await tx`UPDATE cotisations SET statut = 'annulee' WHERE facture_id = ${c.origineId}`;
		return;
	}
	const [origine] = await tx<{ statut: FactureStatut }[]>`SELECT statut FROM factures WHERE id = ${c.origineId}`;
	if (origine.statut === 'validee' && parseMoney(lettre) + parseMoney(impute) + imputation >= c.origineTotal - 0.005) {
		await marquerPayeeDans(tx, c.origineId, date);
	}
}

// Settles the invoice and activates the dues it carried, inside the caller's transaction — the
// bank allocation that completes a payment must commit or roll back together with it.
export async function marquerPayeeDans(tx: postgres.TransactionSql, id: number, payeeLe: Date): Promise<void> {
	const [current] = await tx<{ statut: FactureStatut }[]>`SELECT statut FROM factures WHERE id = ${id} FOR UPDATE`;
	if (!current) throw new FactureError('Facture introuvable.');
	if (current.statut !== 'validee') throw new FactureError('Seule une facture validée peut être marquée payée.');
	await tx`UPDATE factures SET statut = 'payee', payee_le = ${toIsoDate(payeeLe)}, updated_at = now() WHERE id = ${id}`;
	await tx`
		UPDATE cotisations SET statut = 'active', paye_le = ${toIsoDate(payeeLe)}
		WHERE facture_id = ${id} AND statut = 'attendue'
	`;
}

// By hand, for a payment that never went through a bank account we import.
export async function marquerPayee(id: number, payeeLe: Date = brusselsToday()): Promise<Facture> {
	const sql = await getDb();
	await sql.begin((tx) => marquerPayeeDans(tx, id, payeeLe));
	return relire(id);
}

// Undoes "marquer payée" — the invoice is owed again, and the dues it carried wait for payment
// again. Not for an invoice paid by bank movements: there the status follows the allocations,
// which are what has to be undone.
export async function annulerPaiement(id: number): Promise<Facture> {
	const sql = await getDb();
	await sql.begin(async (tx) => {
		const [current] = await tx<{ statut: FactureStatut }[]>`SELECT statut FROM factures WHERE id = ${id} FOR UPDATE`;
		if (!current) throw new FactureError('Facture introuvable.');
		if (current.statut !== 'payee') throw new FactureError('Cette facture n’est pas marquée payée.');
		const [lettre] = await tx`SELECT 1 FROM lettrages WHERE cible_type = 'facture' AND cible_id = ${id} LIMIT 1`;
		if (lettre) throw new FactureError('Cette facture est payée par un mouvement bancaire : retire le lettrage sur le mouvement.');
		await tx`UPDATE factures SET statut = 'validee', payee_le = NULL, updated_at = now() WHERE id = ${id}`;
		await tx`UPDATE cotisations SET statut = 'attendue', paye_le = NULL WHERE facture_id = ${id} AND statut = 'active'`;
	});
	return relire(id);
}

// Corrects a received invoice after it was registered: it's the supplier's document, what we
// hold is our transcription of it, and a transcription can be wrong. (An issued invoice, once
// numbered, is ours and was sent: that one is corrected by a note de crédit.)
export async function corrigerFactureRecue(id: number, input: FactureInput): Promise<Facture> {
	if (input.lignes.length === 0) throw new FactureError('Une facture doit avoir au moins une ligne.');
	const numero = input.numero?.trim();
	if (!numero) throw new FactureError('Le numéro de la facture du fournisseur est obligatoire.');
	const dateEmission = input.dateEmission;
	if (!dateEmission) throw new FactureError('La date de la facture est obligatoire.');
	const total = sumTotals(input.lignes);
	const sql = await getDb();
	await sql.begin(async (tx) => {
		const [current] = await tx<{ sens: FactureSens; statut: FactureStatut }[]>`SELECT sens, statut FROM factures WHERE id = ${id} FOR UPDATE`;
		if (!current || current.sens !== 'recue') throw new FactureError('Facture reçue introuvable.');
		const [{ lettre }] = await tx<{ lettre: string }[]>`
			SELECT COALESCE(sum(montant), 0) AS lettre FROM lettrages WHERE cible_type = 'facture' AND cible_id = ${id}
		`;
		const deja = parseMoney(lettre);
		if (Math.abs(total) < deja - 0.005) {
			throw new FactureError(`${deja.toFixed(2)} € sont déjà payés sur cette facture : son total ne peut pas être inférieur.`);
		}
		// Paid in full by movements stays paid; a total raised above what was paid is owed again.
		const statut: FactureStatut =
			current.statut === 'payee' && deja > 0 && Math.abs(total) > deja + 0.005 ? 'validee' : current.statut === 'annulee' ? 'annulee' : current.statut;
		await tx`
			UPDATE factures SET
				tiers_id = ${input.tiersId}, numero = ${numero},
				date_emission = ${toIsoDate(dateEmission)},
				date_echeance = ${input.dateEcheance ? toIsoDate(input.dateEcheance) : null},
				total = ${total}, note = ${input.note}, statut = ${statut},
				payee_le = ${statut === 'validee' ? null : sql`payee_le`}, updated_at = now()
			WHERE id = ${id}
		`;
		await writeLignes(tx, id, input.lignes);
		await tx`UPDATE tiers SET est_fournisseur = true, updated_at = now() WHERE id = ${input.tiersId}`;
	});
	return relire(id);
}

// Removes a received invoice registered by mistake (a duplicate, the wrong document). If it came
// from the mailbox, its document goes back to the ones waiting for a decision.
export async function supprimerFactureRecue(id: number): Promise<void> {
	const sql = await getDb();
	await sql.begin(async (tx) => {
		const [current] = await tx<{ sens: FactureSens }[]>`SELECT sens FROM factures WHERE id = ${id} FOR UPDATE`;
		if (!current || current.sens !== 'recue') throw new FactureError('Facture reçue introuvable.');
		const [lettre] = await tx`SELECT 1 FROM lettrages WHERE cible_type = 'facture' AND cible_id = ${id} LIMIT 1`;
		if (lettre) throw new FactureError('Un paiement est lettré sur cette facture : retire d’abord le lettrage.');
		await tx`UPDATE documents_recus SET statut = 'a_traiter', traite_le = NULL, traite_par = NULL WHERE facture_id = ${id}`;
		await tx`DELETE FROM factures WHERE id = ${id}`;
	});
}

// Only a draft can simply be cancelled; a validated invoice needs a note de crédit.
export async function annulerBrouillon(id: number): Promise<Facture> {
	const sql = await getDb();
	const result = await sql`UPDATE factures SET statut = 'annulee', updated_at = now() WHERE id = ${id} AND statut = 'brouillon'`;
	if (result.count === 0) throw new FactureError('Seul un brouillon peut être annulé.');
	return relire(id);
}

// Sets the category of some of an invoice's lines, whatever its status: a category isn't printed, it
// sorts the books, like the invoice's heading. `choix` maps a line id to its new category (null: none);
// lines of another invoice are ignored. Returns the lines that changed, before and after.
export async function definirCategories(
	factureId: number,
	choix: Map<number, Categorie | null>
): Promise<{ libelle: string; avant: Categorie | null; apres: Categorie | null }[]> {
	const sql = await getDb();
	return sql.begin(async (tx) => {
		const lignes = await tx<{ id: number; libelle: string; categorie: string | null }[]>`
			SELECT id, libelle, categorie FROM facture_lignes WHERE facture_id = ${factureId} ORDER BY ordre FOR UPDATE
		`;
		const changees: { libelle: string; avant: Categorie | null; apres: Categorie | null }[] = [];
		for (const l of lignes) {
			if (!choix.has(l.id)) continue;
			const avant = categorieConnue(l.categorie);
			const apres = choix.get(l.id) ?? null;
			if (avant === apres) continue;
			await tx`UPDATE facture_lignes SET categorie = ${apres} WHERE id = ${l.id}`;
			changees.push({ libelle: l.libelle, avant, apres });
		}
		return changees;
	});
}

// What an issued invoice's lines can still be credited for: each line's total, less what validated
// credit notes already credited on it (their lines name it, ligne_origine_id).
export interface LigneACrediter {
	ligneId: number;
	libelle: string;
	quantite: number;
	prixUnitaire: number;
	total: number;
	dejaCredite: number;
	reste: number;
	// Carried onto the credit note's line: the money given back is the same kind as the money billed.
	categorie: Categorie | null;
}

export async function lignesACrediter(origineId: number, db?: postgres.Sql | postgres.TransactionSql): Promise<LigneACrediter[]> {
	const sql = db ?? (await getDb());
	const rows = await sql<{ id: number; libelle: string; quantite: string; prix_unitaire: string; total: string; deja: string; categorie: string | null }[]>`
		SELECT l.id, l.libelle, l.quantite, l.prix_unitaire, l.total, l.categorie,
		       COALESCE((SELECT sum(-c.total) FROM facture_lignes c JOIN factures nc ON nc.id = c.facture_id
		                 WHERE c.ligne_origine_id = l.id AND nc.statut IN ('validee', 'payee')), 0) AS deja
		FROM facture_lignes l WHERE l.facture_id = ${origineId} ORDER BY l.ordre
	`;
	return rows.map((r) => {
		const total = parseMoney(r.total);
		const dejaCredite = parseMoney(r.deja);
		return {
			ligneId: r.id,
			libelle: r.libelle,
			quantite: parseMoney(r.quantite),
			prixUnitaire: parseMoney(r.prix_unitaire),
			total,
			dejaCredite,
			reste: Math.max(0, Math.round((total - dejaCredite) * 100) / 100),
			categorie: categorieConnue(r.categorie)
		};
	});
}

// Issues a credit note for the lines the treasurer chose, each for all it can still be credited or
// for less: created and validated at once (numbered in its own series, PDF). A line credited in
// full keeps its quantity and unit price; a part of a line is one line for that amount. Crediting
// all the invoice is still worth cancels it (validerFacture, appliquerCredit). Throws FactureError.
export async function emettreNoteDeCredit(
	origineId: number,
	choix: { ligneId: number; montant: number }[],
	motif: string | null,
	today: Date = brusselsToday()
): Promise<Facture> {
	const origine = await getFacture(origineId);
	if (!origine || origine.sens !== 'emise' || origine.type !== 'facture') throw new FactureError('Facture introuvable.');
	if (origine.statut !== 'validee' && origine.statut !== 'payee') {
		throw new FactureError('Une note de crédit ne s’applique qu’à une facture validée.');
	}
	const retenus = choix.filter((c) => c.montant > 0);
	if (retenus.length === 0) throw new FactureError('Choisis au moins une ligne à créditer.');
	const lignes = new Map((await lignesACrediter(origineId)).map((l) => [l.ligneId, l]));
	const ncLignes: LigneInput[] = [];
	for (const c of retenus) {
		const l = lignes.get(c.ligneId);
		if (!l) throw new FactureError('Cette ligne n’est pas sur la facture.');
		const montant = Math.round(c.montant * 100) / 100;
		if (montant > l.reste + 0.005) {
			throw new FactureError(`« ${l.libelle} » ne peut plus être créditée que de ${l.reste.toFixed(2)} €.`);
		}
		const entiere = l.dejaCredite === 0 && Math.abs(montant - l.total) < 0.005;
		ncLignes.push(
			entiere
				? { libelle: l.libelle, quantite: l.quantite, prixUnitaire: -l.prixUnitaire, ligneOrigineId: l.ligneId, categorie: l.categorie }
				: { libelle: l.libelle, quantite: 1, prixUnitaire: -montant, ligneOrigineId: l.ligneId, categorie: l.categorie }
		);
	}
	const brouillon = await createFacture(
		{ sens: 'emise', tiersId: origine.tiersId, dateEmission: null, dateEcheance: null, note: motif?.trim() || null, numero: null, lignes: ncLignes, cotisation: null },
		'note_de_credit',
		origine.id
	);
	try {
		return await validerFacture(brouillon.id, today);
	} catch (err) {
		// Never left behind as a draft: the treasurer starts again from the invoice.
		const sql = await getDb();
		await sql`DELETE FROM factures WHERE id = ${brouillon.id} AND statut = 'brouillon'`;
		throw err;
	}
}

// Re-exported for callers that only need the issuer block (e.g. the parameters page preview).
export type { ComptaSettings };
