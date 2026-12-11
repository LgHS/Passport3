// What a calendar month is for a member's cotisation (server/compta/grilleCotisations.ts), and how
// the pages show it: the treasury's grid (/compta/cotisations) and the member's own (/cotisation).
// Client-safe. A symbol alone would say it by colour and shape only: the pages also give the label.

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

export const ETATS_MOIS: Record<EtatMois, { label: string; symbole: string; classe: string }> = {
	paye: { label: 'Payé', symbole: '✓', classe: 'bg-green-600 text-white' },
	non_paye: { label: 'Non payé', symbole: '✗', classe: 'bg-red-600 text-white' },
	attendu: { label: 'Facturé, en attente', symbole: '…', classe: 'font-bold text-orange-700' },
	a_venir: { label: 'À venir', symbole: '·', classe: 'text-gray-500' },
	absent: { label: 'Absent', symbole: 'A', classe: 'bg-gray-100 text-gray-600' },
	exempte: { label: 'Exempté', symbole: 'E', classe: 'bg-gray-100 text-gray-600' },
	hors: { label: 'Pas encore membre', symbole: '–', classe: 'text-gray-500' }
};
