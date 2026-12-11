// Straight-line depreciation of the association's fixed assets, prorated by day: a thing bought for
// V over N years loses V / N in each year from its purchase date to the next anniversary, spread
// over the days of that year (365 or 366), the day of purchase included, so it is worth 0 at the
// end of the day before its N-th anniversary. Sold or scrapped, it is worth 0
// from that day. Dates are calendar days at midnight UTC (the server's dates.ts convention).
// Client-safe: the register's page shows the same values the annual statement uses.

export type BienType = 'machines' | 'mobilier';
export type BienPropriete = 'propre' | 'autre';

export const BIEN_TYPE_LABEL: Record<BienType, string> = {
	machines: 'Machines',
	mobilier: 'Mobilier et matériel roulant'
};

export const BIEN_PROPRIETE_LABEL: Record<BienPropriete, string> = {
	propre: 'En pleine propriété',
	autre: 'Autre (leasing, mis à disposition…)'
};

export interface BienAmortissable {
	dateAcquisition: Date;
	valeurAcquisition: number;
	dureeAnnees: number;
	dateSortie: Date | null;
}

const JOUR = 86_400_000;
const round = (n: number) => Math.round(n * 100) / 100;

// The purchase date k years later (a 29 February falls on 1 March in other years).
function anniversaire(d: Date, k: number): Date {
	return new Date(Date.UTC(d.getUTCFullYear() + k, d.getUTCMonth(), d.getUTCDate()));
}

// The first day it is fully depreciated (the purchase date, N years later).
export function finAmortissement(b: Pick<BienAmortissable, 'dateAcquisition' | 'dureeAnnees'>): Date {
	return anniversaire(b.dateAcquisition, b.dureeAnnees);
}

// What it is worth at the end of `date`; null before it was bought.
export function valeurA(b: BienAmortissable, date: Date): number | null {
	if (date.getTime() < b.dateAcquisition.getTime()) return null;
	if (b.dateSortie && date.getTime() >= b.dateSortie.getTime()) return 0;
	// Years elapsed at the end of `date`: whole years since the purchase, plus the share of days of
	// the year under way.
	const lendemain = date.getTime() + JOUR;
	let k = 0;
	while (k < b.dureeAnnees && anniversaire(b.dateAcquisition, k + 1).getTime() <= lendemain) k++;
	if (k >= b.dureeAnnees) return 0;
	const debut = anniversaire(b.dateAcquisition, k).getTime();
	const fin = anniversaire(b.dateAcquisition, k + 1).getTime();
	const annees = k + (lendemain - debut) / (fin - debut);
	return round(b.valeurAcquisition * Math.max(0, 1 - annees / b.dureeAnnees));
}

export interface LigneAmortissement {
	annee: number;
	debut: number;
	dotation: number;
	// What leaving took away (its value the day before it left), in the year it left.
	sortie: number;
	fin: number;
}

// One row per year from the purchase until it is worth nothing or left; each year's charge is the
// difference of two year-end values, so the rows add up to the purchase value to the cent.
export function tableauAmortissement(b: BienAmortissable): LigneAmortissement[] {
	const lignes: LigneAmortissement[] = [];
	const derniere = b.dateSortie ?? new Date(finAmortissement(b).getTime() - JOUR);
	let debut = b.valeurAcquisition;
	for (let annee = b.dateAcquisition.getUTCFullYear(); annee <= derniere.getUTCFullYear(); annee++) {
		const finAnnee = new Date(Date.UTC(annee, 11, 31));
		if (b.dateSortie && b.dateSortie.getUTCFullYear() === annee) {
			const veille = new Date(b.dateSortie.getTime() - JOUR);
			const avantSortie = veille.getTime() < b.dateAcquisition.getTime() ? b.valeurAcquisition : (valeurA({ ...b, dateSortie: null }, veille) ?? 0);
			lignes.push({ annee, debut, dotation: round(debut - avantSortie), sortie: avantSortie, fin: 0 });
			break;
		}
		const fin = valeurA(b, finAnnee) ?? b.valeurAcquisition;
		lignes.push({ annee, debut, dotation: round(debut - fin), sortie: 0, fin });
		debut = fin;
	}
	return lignes;
}
