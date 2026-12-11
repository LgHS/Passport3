import { getDb } from '$lib/server/db';
import { parseIsoDate, parseMoney, toIsoDate } from './dates';
import { tiersDisplayName, type TiersNature } from './tiers';
import { valeurA, type BienPropriete, type BienType } from '$lib/amortissement';

// The registers behind the statement of assets that the books can't compute (migration 35):
// fixed assets, depreciated by $lib/amortissement.ts, and guarantees given, whose dated history
// says what is still out at any date. docs/compta.md, "Biens et garanties".

export class RegistreError extends Error {}

const dateFormat = new Intl.DateTimeFormat('fr-BE', { dateStyle: 'short', timeZone: 'UTC' });

// ---------------------------------------------------------------------------------------------
// Biens

export interface Bien {
	id: number;
	nom: string;
	type: BienType;
	propriete: BienPropriete;
	dateAcquisition: Date;
	valeurAcquisition: number;
	dureeAnnees: number;
	factureId: number | null;
	factureNumero: string | null;
	dateSortie: Date | null;
	motifSortie: string | null;
	note: string | null;
}

export interface BienInput {
	nom: string;
	type: BienType;
	propriete: BienPropriete;
	dateAcquisition: Date;
	valeurAcquisition: number;
	dureeAnnees: number;
	factureId: number | null;
	note: string | null;
}

interface BienRow {
	id: number;
	nom: string;
	type: BienType;
	propriete: BienPropriete;
	date_acquisition: string;
	valeur_acquisition: string;
	duree_annees: number;
	facture_id: number | null;
	facture_numero: string | null;
	date_sortie: string | null;
	motif_sortie: string | null;
	note: string | null;
}

const BIEN_SELECT = `
	SELECT b.id, b.nom, b.type, b.propriete, b.date_acquisition::text AS date_acquisition, b.valeur_acquisition,
	       b.duree_annees, b.facture_id, f.numero AS facture_numero, b.date_sortie::text AS date_sortie, b.motif_sortie, b.note
	FROM biens b LEFT JOIN factures f ON f.id = b.facture_id
`;

function rowToBien(r: BienRow): Bien {
	return {
		id: r.id,
		nom: r.nom,
		type: r.type,
		propriete: r.propriete,
		dateAcquisition: parseIsoDate(r.date_acquisition),
		valeurAcquisition: parseMoney(r.valeur_acquisition),
		dureeAnnees: r.duree_annees,
		factureId: r.facture_id,
		factureNumero: r.facture_numero,
		dateSortie: r.date_sortie ? parseIsoDate(r.date_sortie) : null,
		motifSortie: r.motif_sortie,
		note: r.note
	};
}

export async function listBiens(): Promise<Bien[]> {
	const sql = await getDb();
	const rows = await sql<BienRow[]>`${sql.unsafe(BIEN_SELECT)} ORDER BY b.date_acquisition DESC, b.id DESC`;
	return rows.map(rowToBien);
}

export async function getBien(id: number): Promise<Bien | null> {
	const sql = await getDb();
	const [row] = await sql<BienRow[]>`${sql.unsafe(BIEN_SELECT)} WHERE b.id = ${id}`;
	return row ? rowToBien(row) : null;
}

export async function createBien(input: BienInput): Promise<Bien> {
	const sql = await getDb();
	const [row] = await sql<{ id: number }[]>`
		INSERT INTO biens (nom, type, propriete, date_acquisition, valeur_acquisition, duree_annees, facture_id, note)
		VALUES (${input.nom}, ${input.type}, ${input.propriete}, ${toIsoDate(input.dateAcquisition)}, ${input.valeurAcquisition},
		        ${input.dureeAnnees}, ${input.factureId}, ${input.note})
		RETURNING id
	`;
	return (await getBien(row.id)) as Bien;
}

export async function updateBien(id: number, input: BienInput): Promise<Bien> {
	const sql = await getDb();
	const avant = await getBien(id);
	if (!avant) throw new RegistreError('Bien introuvable.');
	if (avant.dateSortie && avant.dateSortie.getTime() < input.dateAcquisition.getTime()) {
		throw new RegistreError('La date d’acquisition doit précéder la sortie.');
	}
	await sql`
		UPDATE biens SET nom = ${input.nom}, type = ${input.type}, propriete = ${input.propriete},
		       date_acquisition = ${toIsoDate(input.dateAcquisition)}, valeur_acquisition = ${input.valeurAcquisition},
		       duree_annees = ${input.dureeAnnees}, facture_id = ${input.factureId}, note = ${input.note}, updated_at = now()
		WHERE id = ${id}
	`;
	return (await getBien(id)) as Bien;
}

// Sold, scrapped or given away on `date`; null puts it back in service.
export async function sortirBien(id: number, sortie: { date: Date; motif: string } | null): Promise<Bien> {
	const sql = await getDb();
	const bien = await getBien(id);
	if (!bien) throw new RegistreError('Bien introuvable.');
	if (sortie && sortie.date.getTime() < bien.dateAcquisition.getTime()) throw new RegistreError('La sortie ne peut pas précéder l’acquisition.');
	await sql`
		UPDATE biens SET date_sortie = ${sortie ? toIsoDate(sortie.date) : null}, motif_sortie = ${sortie?.motif ?? null}, updated_at = now()
		WHERE id = ${id}
	`;
	return (await getBien(id)) as Bien;
}

export async function deleteBien(id: number): Promise<Bien | null> {
	const sql = await getDb();
	const bien = await getBien(id);
	if (bien) await sql`DELETE FROM biens WHERE id = ${id}`;
	return bien;
}

// What the register holds at `date`, by line of the statement of assets.
export interface ValeursBiens {
	machines_propres: number;
	machines_autres: number;
	mobilier_propres: number;
	mobilier_autres: number;
}

export function valeursBiens(biens: Bien[], date: Date): ValeursBiens {
	const v: ValeursBiens = { machines_propres: 0, machines_autres: 0, mobilier_propres: 0, mobilier_autres: 0 };
	for (const b of biens) {
		const valeur = valeurA(b, date);
		if (!valeur) continue;
		const cle = `${b.type}_${b.propriete === 'propre' ? 'propres' : 'autres'}` as keyof ValeursBiens;
		v[cle] = Math.round((v[cle] + valeur) * 100) / 100;
	}
	return v;
}

// ---------------------------------------------------------------------------------------------
// Garanties

export type GarantieEvenementType = 'donnee' | 'recuperee';

export interface GarantieEvenement {
	id: number;
	date: Date;
	type: GarantieEvenementType;
	montant: number;
	note: string | null;
	// The bank movement it comes from: removed with its allocation, not by hand.
	lettrageId: number | null;
	mouvementId: number | null;
}

export interface Garantie {
	id: number;
	tiersId: number;
	tiersNom: string;
	objet: string;
	note: string | null;
	// Oldest first.
	evenements: GarantieEvenement[];
}

interface GarantieRow {
	id: number;
	tiers_id: number;
	objet: string;
	note: string | null;
	tiers_nom: string;
	tiers_prenom: string | null;
	tiers_nature: TiersNature;
}

interface EvenementRow {
	id: number;
	garantie_id: number;
	date: string;
	type: GarantieEvenementType;
	montant: string;
	note: string | null;
	lettrage_id: number | null;
	mouvement_id: number | null;
}

async function lireGaranties(id: number | null): Promise<Garantie[]> {
	const sql = await getDb();
	const garanties = await sql<GarantieRow[]>`
		SELECT g.id, g.tiers_id, g.objet, g.note, t.nom AS tiers_nom, t.prenom AS tiers_prenom, t.nature AS tiers_nature
		FROM garanties g JOIN tiers t ON t.id = g.tiers_id
		WHERE ${id === null ? sql`TRUE` : sql`g.id = ${id}`}
		ORDER BY g.id DESC
	`;
	if (garanties.length === 0) return [];
	const evenements = await sql<EvenementRow[]>`
		SELECT e.id, e.garantie_id, e.date::text AS date, e.type, e.montant, e.note, e.lettrage_id, l.mouvement_id
		FROM garantie_evenements e LEFT JOIN lettrages l ON l.id = e.lettrage_id
		WHERE e.garantie_id = ANY(${garanties.map((g) => g.id)})
		ORDER BY e.date, e.id
	`;
	return garanties.map((g) => ({
		id: g.id,
		tiersId: g.tiers_id,
		tiersNom: tiersDisplayName({ nature: g.tiers_nature, nom: g.tiers_nom, prenom: g.tiers_prenom }),
		objet: g.objet,
		note: g.note,
		evenements: evenements
			.filter((e) => e.garantie_id === g.id)
			.map((e) => ({
				id: e.id,
				date: parseIsoDate(e.date),
				type: e.type,
				montant: parseMoney(e.montant),
				note: e.note,
				lettrageId: e.lettrage_id,
				mouvementId: e.mouvement_id
			}))
	}));
}

export const listGaranties = () => lireGaranties(null);

export async function getGarantie(id: number): Promise<Garantie | null> {
	return (await lireGaranties(id))[0] ?? null;
}

// What is still out at the end of `date`: given less recovered.
export function encours(g: Pick<Garantie, 'evenements'>, date: Date): number {
	let total = 0;
	for (const e of g.evenements) {
		if (e.date.getTime() > date.getTime()) continue;
		total += e.type === 'donnee' ? e.montant : -e.montant;
	}
	return Math.round(total * 100) / 100;
}

export function totalGaranties(garanties: Garantie[], date: Date): number {
	return Math.round(garanties.reduce((a, g) => a + encours(g, date), 0) * 100) / 100;
}

export async function createGarantie(input: { tiersId: number; objet: string; note: string | null }): Promise<Garantie> {
	const sql = await getDb();
	const [row] = await sql<{ id: number }[]>`
		INSERT INTO garanties (tiers_id, objet, note) VALUES (${input.tiersId}, ${input.objet}, ${input.note}) RETURNING id
	`;
	return (await getGarantie(row.id)) as Garantie;
}

export async function updateGarantie(id: number, input: { tiersId: number; objet: string; note: string | null }): Promise<Garantie> {
	const sql = await getDb();
	const rows = await sql`UPDATE garanties SET tiers_id = ${input.tiersId}, objet = ${input.objet}, note = ${input.note} WHERE id = ${id} RETURNING id`;
	if (rows.length === 0) throw new RegistreError('Garantie introuvable.');
	return (await getGarantie(id)) as Garantie;
}

// Only while no bank movement is allocated to it: those allocations would lose their target.
export async function deleteGarantie(id: number): Promise<Garantie> {
	const sql = await getDb();
	const garantie = await getGarantie(id);
	if (!garantie) throw new RegistreError('Garantie introuvable.');
	if (garantie.evenements.some((e) => e.lettrageId !== null)) {
		throw new RegistreError('Des mouvements bancaires sont lettrés sur cette garantie : délettre-les d’abord.');
	}
	await sql`DELETE FROM garanties WHERE id = ${id}`;
	return garantie;
}

// A recovery can't take back more than is out at its date, nor leave a later date below zero.
export function verifierEvenement(g: Pick<Garantie, 'evenements'>, e: { date: Date; type: GarantieEvenementType; montant: number }): string | null {
	if (!(e.montant > 0)) return 'Le montant doit être positif.';
	const evenements = [...g.evenements, { ...e, id: 0, note: null, lettrageId: null, mouvementId: null }].sort(
		(a, b) => a.date.getTime() - b.date.getTime() || (a.type === 'donnee' ? -1 : 1) - (b.type === 'donnee' ? -1 : 1)
	);
	let total = 0;
	for (const x of evenements) {
		total = Math.round((total + (x.type === 'donnee' ? x.montant : -x.montant)) * 100) / 100;
		if (total < -0.005) return `On ne peut pas récupérer plus que la garantie en cours au ${dateFormat.format(x.date)}.`;
	}
	return null;
}

export async function ajouterEvenement(
	garantieId: number,
	e: { date: Date; type: GarantieEvenementType; montant: number; note: string | null }
): Promise<GarantieEvenement> {
	const sql = await getDb();
	return sql.begin(async (tx) => {
		await tx`SELECT id FROM garanties WHERE id = ${garantieId} FOR UPDATE`;
		const garantie = await getGarantie(garantieId);
		if (!garantie) throw new RegistreError('Garantie introuvable.');
		const refus = verifierEvenement(garantie, e);
		if (refus) throw new RegistreError(refus);
		const [row] = await tx<{ id: number }[]>`
			INSERT INTO garantie_evenements (garantie_id, date, type, montant, note)
			VALUES (${garantieId}, ${toIsoDate(e.date)}, ${e.type}, ${e.montant}, ${e.note}) RETURNING id
		`;
		return { id: row.id, ...e, lettrageId: null, mouvementId: null };
	});
}

// A typed event only: one from a bank movement goes with its allocation.
export async function supprimerEvenement(garantieId: number, evenementId: number): Promise<GarantieEvenement> {
	const sql = await getDb();
	return sql.begin(async (tx) => {
		await tx`SELECT id FROM garanties WHERE id = ${garantieId} FOR UPDATE`;
		const garantie = await getGarantie(garantieId);
		const e = garantie?.evenements.find((x) => x.id === evenementId);
		if (!garantie || !e) throw new RegistreError('Événement introuvable.');
		if (e.lettrageId !== null) throw new RegistreError('Cet événement vient d’un mouvement bancaire : délettre le mouvement pour le retirer.');
		const reste = { evenements: garantie.evenements.filter((x) => x.id !== evenementId) };
		// Removing a deposit must not leave a later recovery larger than what was given.
		let total = 0;
		for (const x of reste.evenements) {
			total += x.type === 'donnee' ? x.montant : -x.montant;
			if (total < -0.005) throw new RegistreError('Une récupération plus tardive dépasserait alors la garantie : retire-la d’abord.');
		}
		await tx`DELETE FROM garantie_evenements WHERE id = ${evenementId}`;
		return e;
	});
}
