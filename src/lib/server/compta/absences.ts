import { getDb } from '$lib/server/db';
import { parseIsoDate, toIsoDate } from './dates';

// Months a member wasn't around, set by an admin (migration 36): no cotisation is owed for them,
// so the monthly grid shows them as such and the member's "non perçu" months leave them out.
// [debut, fin), both the 1st of a month.

export interface Absence {
	id: number;
	tiersId: number;
	debut: Date;
	fin: Date;
	motif: string | null;
	createdBy: string;
}

interface AbsenceRow {
	id: number;
	tiers_id: number;
	debut: string;
	fin: string;
	motif: string | null;
	created_by: string;
}

const rowToAbsence = (r: AbsenceRow): Absence => ({
	id: r.id,
	tiersId: r.tiers_id,
	debut: parseIsoDate(r.debut),
	fin: parseIsoDate(r.fin),
	motif: r.motif,
	createdBy: r.created_by
});

// One member's, or everyone's when `tiersId` is left out; oldest first.
export async function listAbsences(tiersId?: number): Promise<Absence[]> {
	const sql = await getDb();
	const rows = await sql<AbsenceRow[]>`
		SELECT id, tiers_id, debut::text AS debut, fin::text AS fin, motif, created_by FROM cotisation_absences
		WHERE ${tiersId === undefined ? sql`TRUE` : sql`tiers_id = ${tiersId}`}
		ORDER BY debut, id
	`;
	return rows.map(rowToAbsence);
}

export async function createAbsence(input: { tiersId: number; debut: Date; fin: Date; motif: string | null }, createdBy: string): Promise<Absence> {
	const sql = await getDb();
	const [row] = await sql<AbsenceRow[]>`
		INSERT INTO cotisation_absences (tiers_id, debut, fin, motif, created_by)
		VALUES (${input.tiersId}, ${toIsoDate(input.debut)}, ${toIsoDate(input.fin)}, ${input.motif}, ${createdBy})
		RETURNING id, tiers_id, debut::text AS debut, fin::text AS fin, motif, created_by
	`;
	return rowToAbsence(row);
}

// Only one of `tiersId`'s: an absence id from another member's page removes nothing.
export async function deleteAbsence(tiersId: number, id: number): Promise<Absence | null> {
	const sql = await getDb();
	const [row] = await sql<AbsenceRow[]>`
		DELETE FROM cotisation_absences WHERE id = ${id} AND tiers_id = ${tiersId}
		RETURNING id, tiers_id, debut::text AS debut, fin::text AS fin, motif, created_by
	`;
	return row ? rowToAbsence(row) : null;
}
