import { getDb } from '$lib/server/db';
import { brusselsToday, parseIsoDate, parseMoney, toIsoDate } from './dates';
import { listBiens, listGaranties, totalGaranties, valeursBiens, type ValeursBiens } from './biens';
import { valeurA } from '$lib/amortissement';
import { categorieConnue, categorieLabel, rubriqueDeCategorie, type Categorie } from '$lib/categories';
import {
	estDepense,
	estRecette,
	RUBRIQUE_LABEL,
	rubriqueParDefaut,
	RUBRIQUES_DEPENSES,
	RUBRIQUES_RECETTES,
	type Rubrique
} from '$lib/rubriques';

// The small-ASBL simplified books — docs/compta.md, "Sorties comptables": for one calendar year,
// the journal of receipts and expenses (every movement of every account, internal transfers left
// out), the receipts/expenses statement by heading, and the statement of assets and liabilities
// at year end. Headings are the official model's ($lib/rubriques.ts); each allocation takes the
// one chosen on its document, or that kind of document's default. What isn't matched yet is shown
// apart so the treasury knows what's left to qualify before closing.

export { RUBRIQUE_LABEL, RUBRIQUES_DEPENSES as DEPENSES, RUBRIQUES_RECETTES as RECETTES };
export type { Rubrique };

export interface JournalLigne {
	id: number;
	date: Date;
	compte: string;
	libelle: string;
	contrepartie: string | null;
	montant: number;
	// One line per allocation; a movement matched against two invoices shows twice, each with its
	// part. Unmatched remainder shows as its own line under 'non_lettre'.
	rubrique: Rubrique;
	// The finer category ($lib/categories.ts) the part is for; null when none is known.
	categorie: Categorie | null;
	detail: string | null;
}

export interface Journal {
	annee: number;
	lignes: JournalLigne[];
	recettes: Record<Rubrique, number>;
	depenses: Record<Rubrique, number>;
	totalRecettes: number;
	totalDepenses: number;
	// The same money by category, for the tax return: what was received and spent for each,
	// 'sans' for what no category describes.
	categories: { recettes: Record<string, number>; depenses: Record<string, number> };
	resultat: number;
	patrimoine: {
		date: Date;
		comptes: { nom: string; type: string; solde: number }[];
		// Bank and cash accounts; savings and term accounts apart, as « placements de trésorerie ».
		liquidites: number;
		placements: number;
		// All as they stood on `date`.
		creances: number;
		dettesFournisseurs: number;
		dettesFiscales: number;
		dettesFrais: number;
		// From the registers (biens.ts): what the fixed assets are worth, what guarantees are out.
		biens: ValeursBiens;
		garanties: number;
		// The depreciation periods of the assets held, for the valuation rules.
		dureesBiens: number[];
	};
}

interface LigneRow {
	id: number;
	date_valeur: string;
	compte: string;
	libelle: string;
	contrepartie_nom: string | null;
	contrepartie_iban: string | null;
	montant: string;
	lettre_montant: string | null;
	cible_type: string | null;
	cible_libelle: string | null;
	facture_sens: string | null;
	facture_type: string | null;
	facture_numero: string | null;
	facture_cotisation_type: string | null;
	cotisation_type: string | null;
	note_libelle: string | null;
	facture_rubrique: string | null;
	cotisation_rubrique: string | null;
	note_rubrique: string | null;
	lettrage_rubrique: string | null;
	cible_id: number | null;
}

// One part of an allocation to an invoice: an amount, its heading and its category.
export interface Part {
	montant: number;
	rubrique: Rubrique;
	categorie: Categorie | null;
}

// Splits what a payment allocated to an invoice across the invoice's lines, pro rata of their
// totals: a categorised line counts in its category's heading, the others in `rubriqueFacture`
// (the invoice's heading) under `categorieFacture` (its implicit category, if any). Lines of the
// same category make one part; the last part takes the rounding, so the parts add up to `montant`.
export function repartir(
	montant: number,
	lignes: { total: number; categorie: Categorie | null }[],
	rubriqueFacture: Rubrique,
	categorieFacture: Categorie | null
): Part[] {
	// Uncategorised lines are one group: the invoice's heading, labelled with its implicit category.
	const groupes = new Map<string, { categorie: Categorie | null; rubrique: Rubrique; total: number }>();
	for (const l of lignes) {
		const cle = l.categorie ?? '';
		const g = groupes.get(cle) ?? {
			categorie: l.categorie ?? categorieFacture,
			rubrique: l.categorie ? rubriqueDeCategorie(l.categorie) : rubriqueFacture,
			total: 0
		};
		g.total += l.total;
		groupes.set(cle, g);
	}
	const liste = [...groupes.values()];
	const totalLignes = liste.reduce((a, g) => a + g.total, 0);
	if (liste.length === 0 || Math.abs(totalLignes) < 0.005) return [{ montant, rubrique: rubriqueFacture, categorie: categorieFacture }];
	let reparti = 0;
	return liste.map((g, i) => {
		const m = i === liste.length - 1 ? Math.round((montant - reparti) * 100) / 100 : Math.round(((montant * g.total) / totalLignes) * 100) / 100;
		reparti += m;
		return { montant: m, rubrique: g.rubrique, categorie: g.categorie };
	});
}

// The category an invoice's uncategorised lines take when the invoice itself says what it is:
// one that opens a cotisation or a sponsoring.
function categorieImplicite(cotisationType: string | null): Categorie | null {
	if (cotisationType === 'sponsoring') return 'sponsoring';
	if (cotisationType === 'facturee' || cotisationType === 'libre') return 'cotisation';
	return null;
}

// The heading an allocation falls under: the one chosen on the document (or on the allocation
// itself, for "autre"), when it's a heading of the right kind; the default otherwise.
function rubriqueDe(r: LigneRow, montant: number): Rubrique {
	if (r.cible_type === null) return 'non_lettre';
	const choisie = r.facture_rubrique ?? r.cotisation_rubrique ?? r.note_rubrique ?? r.lettrage_rubrique;
	if (choisie && (estRecette(choisie) || estDepense(choisie))) return choisie;
	return rubriqueParDefaut({
		type: r.cible_type as 'facture' | 'cotisation' | 'note_de_frais' | 'autre',
		sens: r.facture_sens,
		cotisationType: r.cible_type === 'cotisation' ? r.cotisation_type : r.facture_cotisation_type,
		montant
	});
}

function detailDe(r: LigneRow): string | null {
	if (r.cible_type === 'facture') return `Facture ${r.facture_numero ?? ''}${r.facture_type === 'note_de_credit' ? ' (NC)' : ''}`.trim();
	if (r.cible_type === 'cotisation') return 'Cotisation';
	if (r.cible_type === 'note_de_frais') return `Note de frais — ${r.note_libelle ?? ''}`;
	if (r.cible_type === 'autre') return r.cible_libelle;
	return null;
}

export async function getJournal(annee: number): Promise<Journal> {
	const sql = await getDb();
	const debut = `${annee}-01-01`;
	const finExclusive = `${annee + 1}-01-01`;

	// One row per (movement, allocation); a movement with no allocation yields one row with NULLs.
	const rows = await sql<LigneRow[]>`
		SELECT m.id, m.date_valeur::text AS date_valeur, c.nom AS compte, m.libelle, m.contrepartie_nom, m.contrepartie_iban, m.montant,
		       l.montant AS lettre_montant, l.cible_type, l.libelle AS cible_libelle,
		       f.sens AS facture_sens, f.type AS facture_type, f.numero AS facture_numero, f.cotisation_type AS facture_cotisation_type,
		       co.type AS cotisation_type, n.libelle AS note_libelle,
		       f.rubrique AS facture_rubrique, co.rubrique AS cotisation_rubrique, n.rubrique AS note_rubrique,
		       l.rubrique AS lettrage_rubrique, l.cible_id
		FROM mouvements m
		JOIN comptes c ON c.id = m.compte_id
		LEFT JOIN lettrages l ON l.mouvement_id = m.id
		LEFT JOIN factures f ON l.cible_type = 'facture' AND f.id = l.cible_id
		LEFT JOIN cotisations co ON l.cible_type = 'cotisation' AND co.id = l.cible_id
		LEFT JOIN notes_de_frais n ON l.cible_type = 'note_de_frais' AND n.id = l.cible_id
		WHERE m.transfert_id IS NULL AND m.date_valeur >= ${debut}::date AND m.date_valeur < ${finExclusive}::date
		ORDER BY m.date_valeur, m.id, l.id
	`;

	// The lines of the invoices paid this year, for splitting each payment across them.
	const factureIds = [...new Set(rows.filter((r) => r.cible_type === 'facture' && r.cible_id !== null).map((r) => r.cible_id as number))];
	const lignesFactures = new Map<number, { total: number; categorie: Categorie | null }[]>();
	if (factureIds.length > 0) {
		const fl = await sql<{ facture_id: number; total: string; categorie: string | null }[]>`
			SELECT facture_id, total, categorie FROM facture_lignes WHERE facture_id = ANY(${factureIds}) ORDER BY facture_id, ordre
		`;
		for (const l of fl) {
			const liste = lignesFactures.get(l.facture_id) ?? [];
			liste.push({ total: parseMoney(l.total), categorie: categorieConnue(l.categorie) });
			lignesFactures.set(l.facture_id, liste);
		}
	}

	const lignes: JournalLigne[] = [];
	const parCategorie = { recettes: {} as Record<string, number>, depenses: {} as Record<string, number> };
	const zero = () => Object.fromEntries(Object.keys(RUBRIQUE_LABEL).map((k) => [k, 0])) as Record<Rubrique, number>;
	const recettes = zero();
	const depenses = zero();
	// Track how much of each movement its allocations cover, to emit the unmatched remainder.
	const restes = new Map<number, { row: LigneRow; reste: number }>();

	for (const r of rows) {
		const total = parseMoney(r.montant);
		const sign = total < 0 ? -1 : 1;
		if (!restes.has(r.id)) restes.set(r.id, { row: r, reste: Math.abs(total) });
		if (r.cible_type === null) continue;
		const part = parseMoney(r.lettre_montant) * sign;
		restes.get(r.id)!.reste = Math.round((restes.get(r.id)!.reste - Math.abs(part)) * 100) / 100;
		// A guarantee given or recovered is money set aside, not spent: like a transfer between
		// accounts, it stays out of the statement (the annexe lists it under commitments).
		if (r.cible_type === 'garantie') continue;
		const rubrique = rubriqueDe(r, part);
		const parts: Part[] =
			r.cible_type === 'facture' && r.cible_id !== null
				? repartir(part, lignesFactures.get(r.cible_id) ?? [], rubrique, categorieImplicite(r.facture_cotisation_type))
				: [{ montant: part, rubrique, categorie: r.cible_type === 'cotisation' ? categorieImplicite(r.cotisation_type) : null }];
		for (const p of parts) {
			lignes.push({
				id: r.id,
				date: parseIsoDate(r.date_valeur),
				compte: r.compte,
				libelle: r.libelle,
				contrepartie: r.contrepartie_nom ?? r.contrepartie_iban,
				montant: p.montant,
				rubrique: p.rubrique,
				categorie: p.categorie,
				detail: detailDe(r)
			});
			// The heading decides the side, not the sign: a refund to a customer lowers the receipts
			// of its heading, a supplier's refund lowers the expenses of its own.
			const cle = p.categorie ?? 'sans';
			if (estRecette(p.rubrique)) {
				recettes[p.rubrique] += p.montant;
				parCategorie.recettes[cle] = (parCategorie.recettes[cle] ?? 0) + p.montant;
			} else {
				depenses[p.rubrique] += -p.montant;
				parCategorie.depenses[cle] = (parCategorie.depenses[cle] ?? 0) - p.montant;
			}
		}
	}
	for (const { row, reste } of restes.values()) {
		if (reste <= 0.005) continue;
		const sign = parseMoney(row.montant) < 0 ? -1 : 1;
		const part = reste * sign;
		lignes.push({
			id: row.id,
			date: parseIsoDate(row.date_valeur),
			compte: row.compte,
			libelle: row.libelle,
			contrepartie: row.contrepartie_nom ?? row.contrepartie_iban,
			montant: part,
			rubrique: 'non_lettre',
			categorie: null,
			detail: null
		});
		if (part >= 0) recettes.non_lettre += part;
		else depenses.non_lettre += -part;
	}
	lignes.sort((a, b) => a.date.getTime() - b.date.getTime() || a.id - b.id);

	const round = (n: number) => Math.round(n * 100) / 100;
	for (const k of Object.keys(recettes) as Rubrique[]) {
		recettes[k] = round(recettes[k]);
		depenses[k] = round(depenses[k]);
	}
	for (const cote of [parCategorie.recettes, parCategorie.depenses]) for (const k of Object.keys(cote)) cote[k] = round(cote[k]);
	const totalRecettes = round(Object.values(recettes).reduce((a, b) => a + b, 0));
	const totalDepenses = round(Object.values(depenses).reduce((a, b) => a + b, 0));

	// Statement of assets at year end (or today for the current year, since nothing later exists).
	const cloture = new Date(Math.min(Date.UTC(annee, 11, 31), brusselsToday().getTime()));
	const clotureIso = toIsoDate(cloture);
	const comptes = await sql<{ nom: string; type: string; solde: string }[]>`
		SELECT c.nom, c.type,
		       c.solde_ouverture + COALESCE((SELECT sum(m.montant) FROM mouvements m WHERE m.compte_id = c.id AND m.date_valeur <= ${clotureIso}::date), 0) AS solde
		FROM comptes c WHERE c.actif ORDER BY c.type, lower(c.nom)
	`;
	// What every invoice still owed on the closing day: a payment or a credit note dated later
	// doesn't count yet, so a past year reads as it stood then, not as it stands today. A credit note
	// counts for what it still owes back (sign of its total). Paid by hand (no movement) on or before
	// that day: nothing owed. A cancelled invoice is one a credit note cancelled; one cancelled any
	// other way (an old import) owes nothing.
	const factures = await sql<{ sens: 'emise' | 'recue'; reste: string; part_fiscale: string | null }[]>`
		SELECT f.sens,
		       sign(f.total) * CASE WHEN f.statut = 'payee' AND f.payee_le <= ${clotureIso}::date THEN 0
		         ELSE greatest(0, abs(f.total)
		           - COALESCE((SELECT sum(l.montant) FROM lettrages l JOIN mouvements m ON m.id = l.mouvement_id
		                       WHERE l.cible_type = 'facture' AND l.cible_id = f.id AND m.date_valeur <= ${clotureIso}::date), 0)
		           - CASE WHEN f.type = 'note_de_credit' THEN f.credit_impute
		                  ELSE COALESCE((SELECT sum(nc.credit_impute) FROM factures nc
		                                 WHERE nc.facture_origine_id = f.id AND nc.statut IN ('validee', 'payee', 'annulee')
		                                   AND nc.date_emission <= ${clotureIso}::date), 0) END)
		       END AS reste,
		       -- Taxes and wages on a received invoice are owed to the State or a worker, not to a supplier.
		       (SELECT sum(fl.total) FILTER (WHERE fl.categorie IN ('taxes', 'remunerations')) / NULLIF(sum(fl.total), 0)
		        FROM facture_lignes fl WHERE fl.facture_id = f.id) AS part_fiscale
		FROM factures f
		WHERE f.statut IN ('validee', 'payee', 'annulee') AND f.date_emission <= ${clotureIso}::date
		  AND (f.statut <> 'annulee' OR EXISTS (SELECT 1 FROM factures nc WHERE nc.facture_origine_id = f.id))
	`;
	let creances = 0;
	let dettesFournisseurs = 0;
	let dettesFiscales = 0;
	for (const f of factures) {
		const reste = parseMoney(f.reste);
		if (f.sens === 'emise') {
			creances += reste;
		} else {
			const fiscal = reste * Number(f.part_fiscale ?? 0);
			dettesFiscales += fiscal;
			dettesFournisseurs += reste - fiscal;
		}
	}
	// Accepted expense claims not yet refunded on that day.
	const [frais] = await sql<{ total: string }[]>`
		SELECT COALESCE(sum(CASE WHEN n.remboursee_le <= ${clotureIso}::date THEN 0
		         ELSE greatest(0, n.montant - COALESCE((SELECT sum(l.montant) FROM lettrages l JOIN mouvements m ON m.id = l.mouvement_id
		                                                WHERE l.cible_type = 'note_de_frais' AND l.cible_id = n.id
		                                                  AND m.date_valeur <= ${clotureIso}::date), 0)) END), 0) AS total
		FROM notes_de_frais n WHERE n.statut IN ('acceptee', 'remboursee') AND n.date <= ${clotureIso}::date
	`;
	const comptesList = comptes.map((c) => ({ nom: c.nom, type: c.type, solde: parseMoney(c.solde) }));
	const [biens, garanties] = await Promise.all([listBiens(), listGaranties()]);

	return {
		annee,
		lignes,
		recettes,
		depenses,
		totalRecettes,
		totalDepenses,
		categories: parCategorie,
		resultat: round(totalRecettes - totalDepenses),
		patrimoine: {
			date: cloture,
			comptes: comptesList,
			liquidites: round(comptesList.filter((c) => c.type !== 'placement').reduce((a, c) => a + c.solde, 0)),
			placements: round(comptesList.filter((c) => c.type === 'placement').reduce((a, c) => a + c.solde, 0)),
			creances: round(creances),
			dettesFournisseurs: round(dettesFournisseurs),
			dettesFiscales: round(dettesFiscales),
			dettesFrais: parseMoney(frais.total),
			biens: valeursBiens(biens, cloture),
			garanties: totalGaranties(garanties, cloture),
			dureesBiens: biens.filter((b) => (valeurA(b, cloture) ?? 0) > 0).map((b) => b.dureeAnnees)
		}
	};
}

// Years that have at least one movement, newest first — the year picker.
export async function anneesDisponibles(): Promise<number[]> {
	const sql = await getDb();
	const rows = await sql<{ annee: number }[]>`
		SELECT DISTINCT extract(year FROM date_valeur)::int AS annee FROM mouvements ORDER BY annee DESC
	`;
	return rows.map((r) => r.annee);
}

// Semicolon-separated, Belgian decimals, for the accountant's spreadsheet.
export function journalCsv(journal: Journal): string {
	const esc = (v: string | null) => `"${(v ?? '').replace(/"/g, '""')}"`;
	const num = (n: number) => n.toFixed(2).replace('.', ',');
	const lines = ['Date;Compte;Libellé;Contrepartie;Rubrique;Catégorie;Détail;Recette;Dépense'];
	for (const l of journal.lignes) {
		lines.push(
			[
				toIsoDate(l.date),
				esc(l.compte),
				esc(l.libelle),
				esc(l.contrepartie),
				esc(RUBRIQUE_LABEL[l.rubrique]),
				esc(l.categorie ? categorieLabel(l.categorie) : null),
				esc(l.detail),
				l.montant >= 0 ? num(l.montant) : '',
				l.montant < 0 ? num(-l.montant) : ''
			].join(';')
		);
	}
	return '﻿' + lines.join('\r\n') + '\r\n';
}
