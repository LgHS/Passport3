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

// Coloured marks on white rather than filled cells: a year of red and green blocks reads as an
// alarm. Colour only for the three states that call for attention (docs/DESIGN.md: green, red and
// orange say a state); the rest in grey, and « pas encore membre » left blank.
export const ETATS_MOIS: Record<EtatMois, { label: string; symbole: string; classe: string }> = {
	paye: { label: 'Payé', symbole: '✓', classe: 'font-bold text-green-700' },
	non_paye: { label: 'Non perçu', symbole: '✗', classe: 'font-bold text-red-700' },
	attendu: { label: 'Facturé, en attente', symbole: '…', classe: 'font-bold text-orange-700' },
	a_venir: { label: 'À venir', symbole: '·', classe: 'text-gray-500' },
	absent: { label: 'Absent', symbole: 'A', classe: 'text-gray-500' },
	exempte: { label: 'Exempté', symbole: 'E', classe: 'text-gray-500' },
	hors: { label: 'Pas encore membre', symbole: '', classe: 'text-gray-500' }
};
