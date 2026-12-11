// The lines of the official statement of assets ("état du patrimoine") and of the rights and
// commitments table — same model as $lib/rubriques.ts. Client-safe.
//
// `calcule` lines come from the books as they stood on the closing day (bank balances, unpaid
// invoices, accepted expense claims) or from a register (fixed assets, guarantees: biens.ts):
// nothing is typed for them, the books or the register are corrected instead. The official model's
// lines the association has no use for (buildings, mortgages) are `masque`: not on the screen,
// printed at 0 so the PDF keeps the model. The few others are typed.

export interface LignePatrimoine {
	key: string;
	label: string;
	// Indented under the previous non-indented line ("appartenant à l'association en pleine propriété").
	sousLigne?: boolean;
	// Heading of sub-lines, without an amount of its own.
	titre?: boolean;
	calcule?:
		| 'liquidites'
		| 'placements'
		| 'creances'
		| 'dettes_financieres'
		| 'dettes_fournisseurs'
		| 'dettes_membres'
		| 'dettes_fiscales'
		| 'machines_propres'
		| 'machines_autres'
		| 'mobilier_propres'
		| 'mobilier_autres'
		| 'garanties';
	// From a register: no amount typed here.
	registre?: boolean;
	masque?: boolean;
}

export const AVOIRS: LignePatrimoine[] = [
	{ key: 'immeubles', label: 'Immeubles (terrains, …)', titre: true, masque: true },
	{ key: 'immeubles_propres', label: 'appartenant à l’association en pleine propriété', sousLigne: true, masque: true },
	{ key: 'immeubles_autres', label: 'autres', sousLigne: true, masque: true },
	{ key: 'machines', label: 'Machines', titre: true },
	{ key: 'machines_propres', label: 'appartenant à l’association en pleine propriété', sousLigne: true, calcule: 'machines_propres', registre: true },
	{ key: 'machines_autres', label: 'autres', sousLigne: true, calcule: 'machines_autres', registre: true },
	{ key: 'mobilier', label: 'Mobilier et matériel roulant', titre: true },
	{ key: 'mobilier_propres', label: 'appartenant à l’association en pleine propriété', sousLigne: true, calcule: 'mobilier_propres', registre: true },
	{ key: 'mobilier_autres', label: 'autres', sousLigne: true, calcule: 'mobilier_autres', registre: true },
	{ key: 'stocks', label: 'Stocks' },
	{ key: 'creances', label: 'Créances', calcule: 'creances' },
	{ key: 'placements', label: 'Placements de trésorerie', calcule: 'placements' },
	{ key: 'liquidites', label: 'Liquidités', calcule: 'liquidites' },
	{ key: 'autres_actifs', label: 'Autres actifs' }
];

export const DETTES: LignePatrimoine[] = [
	{ key: 'dettes_financieres', label: 'Dettes financières', calcule: 'dettes_financieres' },
	{ key: 'dettes_fournisseurs', label: 'Dettes à l’égard des fournisseurs', calcule: 'dettes_fournisseurs' },
	{ key: 'dettes_membres', label: 'Dettes à l’égard des membres', calcule: 'dettes_membres' },
	{ key: 'dettes_fiscales', label: 'Dettes fiscales, salariales et sociales', calcule: 'dettes_fiscales' },
	{ key: 'autres_dettes', label: 'Autres dettes' }
];

export const DROITS: LignePatrimoine[] = [
	{ key: 'subsides_promis', label: 'Subsides promis' },
	{ key: 'dons_promis', label: 'Dons promis' },
	{ key: 'autres_droits', label: 'Autres droits' }
];

export const ENGAGEMENTS: LignePatrimoine[] = [
	{ key: 'hypotheques', label: 'Hypothèques et promesses d’hypothèque', masque: true },
	{ key: 'garanties', label: 'Garanties données', calcule: 'garanties', registre: true },
	{ key: 'autres_engagements', label: 'Autres engagements' }
];

export const LIGNES_SAISIES: string[] = [...AVOIRS, ...DETTES, ...DROITS, ...ENGAGEMENTS]
	.filter((l) => !l.titre && !l.calcule && !l.masque)
	.map((l) => l.key);

// Points 1 and 2 of the annexe, written from what the books do rather than typed: the rules are
// the ones Passport applies. `durees`: the depreciation periods of the assets held, in years.
export function reglesEvaluation(durees: number[]): string {
	const d = [...new Set(durees)].sort((a, b) => a - b);
	const periode = d.length === 0 ? null : d.length === 1 ? `${d[0]} an${d[0] > 1 ? 's' : ''}` : `${d[0]} à ${d[d.length - 1]} ans selon le bien`;
	return [
		periode
			? `Les machines, le mobilier et le matériel roulant sont repris à leur valeur d’acquisition et amortis linéairement, au prorata des jours, sur leur durée d’utilisation (${periode}).`
			: 'Les machines, le mobilier et le matériel roulant sont repris à leur valeur d’acquisition et amortis linéairement, au prorata des jours, sur leur durée d’utilisation.',
		'Les créances et les dettes sont reprises à leur valeur nominale, pour ce qui reste dû au jour de la clôture. Les liquidités et les placements sont repris au solde des comptes à cette date.',
		'Les garanties données sont reprises pour le montant non encore récupéré à la clôture.'
	].join(' ');
}

export const ADAPTATION_REGLES = 'Néant.';
