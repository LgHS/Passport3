// The monthly grid of cotisations (/compta/cotisations): for each member and each calendar month,
// paid, not owed (absent, exempt, not yet a member) or unpaid. Pure, from what listSituations and
// absences.ts already load.
//
// A month counts as covered when its 15th is — the convention of missingMonthsInGap
// (cotisations.ts): a cotisation running from the end of one month to the end of the next pays for
// the second one.

export type EtatMois =
	// Covered by a paid cotisation, own or through a company.
	| 'paye'
	// Invoiced, waiting for the payment.
	| 'attendu'
	// Owed, past, and nothing paid.
	| 'non_paye'
	// Owed but still to come.
	| 'a_venir'
	// Not owed: away that month (set by an admin), exempt, or not a member yet.
	| 'absent'
	| 'exempte'
	| 'hors';

export const ETAT_MOIS_LABEL: Record<EtatMois, string> = {
	paye: 'Payé',
	attendu: 'Facturé, en attente',
	non_paye: 'Non payé',
	a_venir: 'À venir',
	absent: 'Absent',
	exempte: 'Exempté',
	hors: 'Pas encore membre'
};

export interface PeriodeCotisation {
	// Inclusive last day, as CotisationHistorique has it.
	start: Date;
	end: Date;
	statut: 'active' | 'attendue' | 'annulee';
}

export interface MembreGrille {
	exempte: boolean;
	membreDepuis: Date | null;
	periodes: PeriodeCotisation[];
	absences: { debut: Date; fin: Date }[];
}

const quinze = (mois: Date) => Date.UTC(mois.getUTCFullYear(), mois.getUTCMonth(), 15);

// From when the member owes: the date given, or their first cotisation's start.
export function debutObligation(m: Pick<MembreGrille, 'membreDepuis' | 'periodes'>): Date | null {
	if (m.membreDepuis) return m.membreDepuis;
	const debuts = m.periodes.filter((p) => p.statut !== 'annulee').map((p) => p.start.getTime());
	return debuts.length > 0 ? new Date(Math.min(...debuts)) : null;
}

export function estAbsent(absences: MembreGrille['absences'], mois: Date): boolean {
	const t = Date.UTC(mois.getUTCFullYear(), mois.getUTCMonth(), 1);
	return absences.some((a) => a.debut.getTime() <= t && t < a.fin.getTime());
}

// `mois`: any day of the month; `today`: Brussels' calendar day.
export function etatMois(m: MembreGrille, mois: Date, today: Date): EtatMois {
	const t = quinze(mois);
	const couvre = (statut: PeriodeCotisation['statut']) => m.periodes.some((p) => p.statut === statut && p.start.getTime() <= t && t <= p.end.getTime());
	if (couvre('active')) return 'paye';
	if (m.exempte) return 'exempte';
	const debut = debutObligation(m);
	if (!debut || t < debut.getTime()) return 'hors';
	if (estAbsent(m.absences, mois)) return 'absent';
	if (couvre('attendue')) return 'attendu';
	if (Date.UTC(mois.getUTCFullYear(), mois.getUTCMonth(), 1) > today.getTime()) return 'a_venir';
	return 'non_paye';
}

// `n` months from the one `debut` falls in, each as its 1st.
export function moisDepuis(debut: Date, n: number): Date[] {
	return Array.from({ length: n }, (_, i) => new Date(Date.UTC(debut.getUTCFullYear(), debut.getUTCMonth() + i, 1)));
}
