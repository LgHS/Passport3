import type postgres from 'postgres';
import { getDb } from '$lib/server/db';
import type { FactureJournalAction } from '$lib/compta';
import { displayName, type AppUser } from '$lib/types';

// An invoice's journal — docs/compta.md, "Journal d'une facture": who created, changed,
// validated, sent, paid, cancelled, downloaded it, and the treasury's internal notes, on the
// invoice itself. The global audit (audit_events) keeps the treasurer actions as before; this one
// is read per invoice and also holds downloads, member ones included.

export interface Acteur {
	sub: string;
	label: string;
}

export const ACTEUR_PLANIFICATEUR: Acteur = { sub: 'system:factureScheduler', label: 'Planificateur d’abonnements' };
export const ACTEUR_LETTRAGE_AUTO: Acteur = { sub: 'system:autoLettrer', label: 'Lettrage automatique' };
export const ACTEUR_REPRISE: Acteur = { sub: 'system:repriseDolibarr', label: 'Reprise Dolibarr' };

export function acteurDe(user: AppUser): Acteur {
	return { sub: user.sub, label: displayName(user) };
}

export interface EntreeJournal {
	id: number;
	creeLe: Date;
	acteurLabel: string;
	// Set for a person, so the page can tell a member's download from the treasury's.
	systeme: boolean;
	action: FactureJournalAction;
	texte: string | null;
	details: Record<string, unknown> | null;
}

export const NOTE_MAX = 2000;

export class NoteError extends Error {}

// Best effort, like logAuditEvent: a journal line that can't be written never fails what it
// describes (a download, a payment). Never from inside a transaction: a failed insert there would
// abort it, error caught or not — call it once the transaction has committed.
export async function journaliser(
	factureId: number,
	acteur: Acteur,
	action: Exclude<FactureJournalAction, 'note'>,
	details: Record<string, unknown> | null = null
): Promise<void> {
	try {
		const sql = await getDb();
		await sql`
			INSERT INTO facture_journal (facture_id, acteur_sub, acteur_label, action, details)
			VALUES (${factureId}, ${acteur.sub}, ${acteur.label}, ${action}, ${details ? sql.json(details as postgres.JSONValue) : null})
		`;
	} catch (err) {
		console.error(`[factureJournal] facture ${factureId}, ${action} :`, (err as Error).message);
	}
}

// An internal note: the one entry a treasurer writes, so it fails loudly when it can't be kept.
export async function ajouterNote(factureId: number, acteur: Acteur, texte: string): Promise<void> {
	const t = texte.trim();
	if (!t) throw new NoteError('La note est vide.');
	if (t.length > NOTE_MAX) throw new NoteError(`Note trop longue (${NOTE_MAX} caractères max).`);
	const sql = await getDb();
	await sql`
		INSERT INTO facture_journal (facture_id, acteur_sub, acteur_label, action, texte)
		VALUES (${factureId}, ${acteur.sub}, ${acteur.label}, 'note', ${t})
	`;
}

export async function listJournal(factureId: number): Promise<EntreeJournal[]> {
	const sql = await getDb();
	const rows = await sql<{ id: number; cree_le: Date; acteur_sub: string; acteur_label: string; action: FactureJournalAction; texte: string | null; details: Record<string, unknown> | null }[]>`
		SELECT id, cree_le, acteur_sub, acteur_label, action, texte, details
		FROM facture_journal WHERE facture_id = ${factureId}
		ORDER BY id DESC
	`;
	return rows.map((r) => ({
		id: r.id,
		creeLe: r.cree_le,
		acteurLabel: r.acteur_label,
		systeme: r.acteur_sub.startsWith('system:'),
		action: r.action,
		texte: r.texte,
		details: r.details
	}));
}
