import type { RubriqueDepense, RubriqueOfficielle, RubriqueRecette } from './rubriques';

// What an invoice line is for, finer than the official headings ($lib/rubriques.ts): the detail
// the tax return and the treasury want (rent, energy, equipment…), each category falling under one
// heading so the annual statement follows by itself. Client-safe: the form's selects and the
// server's validation and journal share it.

export const CATEGORIES_RECETTES = {
	cotisation: { label: 'Cotisations', rubrique: 'cotisations' },
	sponsoring: { label: 'Sponsoring', rubrique: 'autres_recettes' },
	don: { label: 'Dons', rubrique: 'dons_legs' },
	subside: { label: 'Subsides', rubrique: 'subsides' },
	atelier: { label: 'Ateliers et formations', rubrique: 'autres_recettes' },
	location: { label: 'Location de la salle ou du matériel', rubrique: 'autres_recettes' },
	vente: { label: 'Ventes (bar, matériel, impressions)', rubrique: 'autres_recettes' },
	evenement: { label: 'Événements (entrées)', rubrique: 'autres_recettes' },
	interets: { label: 'Intérêts', rubrique: 'autres_recettes' },
	autre_recette: { label: 'Autres recettes', rubrique: 'autres_recettes' }
} as const satisfies Record<string, { label: string; rubrique: RubriqueRecette }>;

export const CATEGORIES_DEPENSES = {
	materiel: { label: 'Matériel et outillage', rubrique: 'marchandises_services' },
	consommables: { label: 'Consommables (filament, bois, composants…)', rubrique: 'marchandises_services' },
	boissons_nourriture: { label: 'Boissons et nourriture', rubrique: 'marchandises_services' },
	loyer: { label: 'Loyer et charges', rubrique: 'services_biens_divers' },
	energie: { label: 'Énergie et eau', rubrique: 'services_biens_divers' },
	assurance: { label: 'Assurances', rubrique: 'services_biens_divers' },
	telecom: { label: 'Internet et téléphone', rubrique: 'services_biens_divers' },
	logiciels: { label: 'Logiciels et services en ligne', rubrique: 'services_biens_divers' },
	entretien: { label: 'Entretien et réparations', rubrique: 'services_biens_divers' },
	honoraires: { label: 'Honoraires (comptable, avocat…)', rubrique: 'services_biens_divers' },
	deplacements: { label: 'Déplacements', rubrique: 'services_biens_divers' },
	remunerations: { label: 'Rémunérations', rubrique: 'remunerations' },
	frais_bancaires: { label: 'Frais bancaires', rubrique: 'autres_depenses' },
	taxes: { label: 'Taxes et impôts', rubrique: 'autres_depenses' },
	autre_depense: { label: 'Autres dépenses', rubrique: 'autres_depenses' }
} as const satisfies Record<string, { label: string; rubrique: RubriqueDepense }>;

export type CategorieRecette = keyof typeof CATEGORIES_RECETTES;
export type CategorieDepense = keyof typeof CATEGORIES_DEPENSES;
export type Categorie = CategorieRecette | CategorieDepense;

const TOUTES: Record<string, { label: string; rubrique: RubriqueOfficielle }> = { ...CATEGORIES_RECETTES, ...CATEGORIES_DEPENSES };

export function categorieLabel(c: Categorie): string {
	return TOUTES[c].label;
}

export function rubriqueDeCategorie(c: Categorie): RubriqueOfficielle {
	return TOUTES[c].rubrique;
}

// The categories offered on an invoice: income for an issued one, expenses for a received one.
export function categoriesPour(sens: 'emise' | 'recue'): { code: Categorie; label: string }[] {
	const liste = sens === 'emise' ? CATEGORIES_RECETTES : CATEGORIES_DEPENSES;
	return Object.entries(liste).map(([code, c]) => ({ code: code as Categorie, label: c.label }));
}

// A category posted by a form for that kind of invoice; null when empty or not one of its side.
export function parseCategorie(value: unknown, sens: 'emise' | 'recue'): Categorie | null {
	if (typeof value !== 'string' || !value) return null;
	const liste: Record<string, unknown> = sens === 'emise' ? CATEGORIES_RECETTES : CATEGORIES_DEPENSES;
	return Object.hasOwn(liste, value) ? (value as Categorie) : null;
}

// A category read back from the database (any side), or null.
export function categorieConnue(value: string | null): Categorie | null {
	return value !== null && Object.hasOwn(TOUTES, value) ? (value as Categorie) : null;
}
