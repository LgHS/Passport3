import type postgres from 'postgres';
import { getDb } from '$lib/server/db';
import { logAuditEvent, type AuditActor } from '$lib/server/auditLog';
import { attachPdf, attachUbl, createFacture, type Facture } from './factures';
import { createTiers, tiersDisplayName, type Tiers, type TiersInput } from './tiers';
import { parseIsoDate } from './dates';
import { vueTiers } from './auditVues';
import { journaliser } from './factureJournal';
import type { UblFournisseur, UblLu } from './ubl';

type Db = postgres.Sql | postgres.TransactionSql;

// Registering a supplier's invoice from its UBL file — shared by the manual upload
// (/compta/factures/nouvelle) and by the documents collected from the mailbox (reception.ts).

function numeroEntreprise(f: UblFournisseur): { digits: string; formatted: string | null } {
	// Belgian enterprise number, with or without the BE prefix of the VAT number.
	const digits = (f.numeroEntreprise ?? f.tva ?? '').replace(/\D/g, '');
	const formatted = digits.length === 10 ? `${digits.slice(0, 4)}.${digits.slice(4, 7)}.${digits.slice(7)}` : null;
	return { digits, formatted };
}

// The tiers a UBL's supplier block designates — by enterprise number first, then exact name —
// or null when the books don't know it yet. Pass `db` from inside a transaction.
export async function trouverFournisseur(f: UblFournisseur, db?: Db): Promise<{ id: number; nom: string } | null> {
	const sql = db ?? (await getDb());
	const { digits, formatted } = numeroEntreprise(f);
	const [found] = await sql<{ id: number; nom: string }[]>`
		SELECT id, nom FROM tiers
		WHERE (${formatted}::text IS NOT NULL AND regexp_replace(coalesce(numero_entreprise, ''), '[^0-9]', '', 'g') = ${digits})
		   OR lower(nom) = lower(${f.nom})
		ORDER BY numero_entreprise IS NULL
		LIMIT 1
	`;
	return found ?? null;
}

// Same, creating the tiers when it doesn't exist, inside the caller's transaction. A tiers created
// this way carries what the file says; the treasurer completes it. Returns the tiers it created,
// if it did, so the caller traces it once the transaction has committed (tracerFournisseurCree).
export async function tiersPourFournisseurDans(db: Db, f: UblFournisseur): Promise<{ id: number; cree: Tiers | null }> {
	const found = await trouverFournisseur(f, db);
	if (found) return { id: found.id, cree: null };
	const { formatted } = numeroEntreprise(f);
	const input: TiersInput = {
		nature: 'personne_morale',
		nom: f.nom,
		prenom: null,
		email: f.email,
		telephone: null,
		adresse: f.adresse,
		codePostal: f.codePostal,
		ville: f.ville,
		pays: f.pays,
		numeroEntreprise: formatted ?? f.tva,
		iban: null,
		exempteCotisation: false,
		estClient: false,
		estFournisseur: true,
		actif: true,
		notes: 'Créé depuis un fichier UBL.'
	};
	const created = await createTiers(input, db);
	return { id: created.id, cree: created };
}

// `acteur` is who registers the invoice (a treasurer, or the mailbox's automatic pass), traced as
// the tiers' author. A supplier is a company, never a member's account: no target.
export async function tracerFournisseurCree(t: Tiers, acteur: AuditActor): Promise<void> {
	await logAuditEvent(acteur, 'admin', 'compta.tiers.create', {}, {
		...vueTiers(t),
		tiersId: t.id,
		nom: tiersDisplayName(t),
		via: 'fichier UBL'
	});
}

// Both at once, outside any transaction.
export async function tiersPourFournisseur(f: UblFournisseur, acteur: AuditActor): Promise<number> {
	const { id, cree } = await tiersPourFournisseurDans(await getDb(), f);
	if (cree) await tracerFournisseurCree(cree, acteur);
	return id;
}

// A received invoice with this supplier and this number already in the books, if any — the same
// document arriving twice (uploaded by hand, then emailed by Doccle) must not be paid twice.
export async function factureRecueExistante(tiersId: number, numero: string, db?: Db): Promise<number | null> {
	const sql = db ?? (await getDb());
	const [row] = await sql<{ id: number }[]>`
		SELECT id FROM factures
		WHERE sens = 'recue' AND tiers_id = ${tiersId} AND lower(numero) = lower(${numero.trim()}) AND statut <> 'annulee'
		LIMIT 1
	`;
	return row?.id ?? null;
}

// Registers the invoice a parsed UBL describes, with its files, inside the caller's transaction:
// the books never hold a received invoice without the document it was read from. Writes no
// journal line (that comes after the commit). Throws FactureError.
export async function enregistrerFactureUblDans(
	tx: postgres.TransactionSql,
	lu: UblLu,
	tiersId: number,
	fichiers: { ubl: Buffer; pdf: Buffer | null }
): Promise<Facture> {
	const pdf = fichiers.pdf ?? lu.pdf;
	const f = await createFacture(
		{
			sens: 'recue',
			tiersId,
			dateEmission: parseIsoDate(lu.dateEmission),
			dateEcheance: lu.dateEcheance ? parseIsoDate(lu.dateEcheance) : null,
			objet: null,
			note: null,
			numero: lu.numero,
			lignes: lu.lignes,
			cotisation: null
		},
		lu.type,
		null,
		tx
	);
	await attachUbl(f.id, fichiers.ubl, tx);
	if (pdf) await attachPdf(f.id, pdf, tx);
	return { ...f, hasUbl: true, hasPdf: pdf !== null };
}

// Same in its own transaction, then the invoice's journal line (« créée »); the caller traces the
// action in the audit.
export async function enregistrerFactureUbl(
	lu: UblLu,
	tiersId: number,
	fichiers: { ubl: Buffer; pdf: Buffer | null },
	acteur: AuditActor
): Promise<Facture> {
	const sql = await getDb();
	const facture = await sql.begin((tx) => enregistrerFactureUblDans(tx, lu, tiersId, fichiers));
	// After the commit: journaliser never runs inside a transaction (see factureJournal.ts).
	await journaliser(facture.id, acteur, 'creee', { via: 'ubl', numero: facture.numero });
	return facture;
}
