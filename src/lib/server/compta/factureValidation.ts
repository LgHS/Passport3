import { addUTCDays, parseFormDate } from './dates';
import type { FactureCotisationType, FactureInput, FactureSens, LigneInput } from './factures';
import { parseCategorie } from '$lib/categories';

// Form validation shared by /compta/factures/nouvelle (create), /compta/factures/[id] (edit a
// draft, correct a received invoice) and /compta/reception/[id] (register a mailbox document).
// Field names are what FactureForm.svelte posts; lines are repeated fields read with getAll(),
// one entry per row in the same order.

export function parseSens(value: unknown): FactureSens | null {
	return value === 'emise' || value === 'recue' ? value : null;
}

function parseCotisationType(value: unknown): FactureCotisationType | null {
	return value === 'facturee' || value === 'sponsoring' ? value : null;
}

function parseQuantite(value: FormDataEntryValue | null): number | null {
	if (typeof value !== 'string') return null;
	const n = Number.parseFloat(value.trim().replace(',', '.'));
	return Number.isFinite(n) && n > 0 ? Math.round(n * 1000) / 1000 : null;
}

// Unit prices may be negative (a note de crédit's lines are the original's, negated).
function parsePrix(value: FormDataEntryValue | null): number | null {
	if (typeof value !== 'string') return null;
	const normalised = value.trim().replace(',', '.');
	if (!/^-?\d+(\.\d{1,2})?$/.test(normalised)) return null;
	return Number.parseFloat(normalised);
}

export function factureInputFromForm(formData: FormData): { ok: true; input: FactureInput } | { ok: false; error: string } {
	const sens = parseSens(formData.get('sens'));
	if (!sens) return { ok: false, error: 'Choisis si la facture est émise ou reçue.' };
	const tiersId = Number(formData.get('tiersId'));
	if (!Number.isInteger(tiersId) || tiersId <= 0) return { ok: false, error: sens === 'recue' ? 'Choisis le fournisseur.' : 'Choisis le client.' };

	const str = (key: string) => String(formData.get(key) ?? '').trim() || null;
	const dateEmissionRaw = formData.get('dateEmission');
	const dateEmission = dateEmissionRaw ? parseFormDate(dateEmissionRaw) : null;
	if (dateEmissionRaw && !dateEmission) return { ok: false, error: 'Date de la facture invalide.' };
	const dateEcheanceRaw = formData.get('dateEcheance');
	const dateEcheance = dateEcheanceRaw ? parseFormDate(dateEcheanceRaw) : null;
	if (dateEcheanceRaw && !dateEcheance) return { ok: false, error: 'Date d’échéance invalide.' };

	const libelles = formData.getAll('ligne_libelle');
	const quantites = formData.getAll('ligne_quantite');
	const prix = formData.getAll('ligne_prix');
	const categories = formData.getAll('ligne_categorie');
	const lignes: LigneInput[] = [];
	for (let i = 0; i < libelles.length; i++) {
		const libelle = String(libelles[i] ?? '').trim();
		// An empty trailing row (the form always offers one) is simply skipped.
		if (!libelle && !String(prix[i] ?? '').trim()) continue;
		if (!libelle) return { ok: false, error: `Ligne ${i + 1} : description manquante.` };
		const quantite = parseQuantite(quantites[i] ?? '1');
		if (quantite === null) return { ok: false, error: `Ligne ${i + 1} : quantité invalide.` };
		const prixUnitaire = parsePrix(prix[i] ?? null);
		if (prixUnitaire === null) return { ok: false, error: `Ligne ${i + 1} : prix unitaire invalide.` };
		// Optional; one of the invoice's side (income for an issued one, expenses for a received one).
		const categorieRaw = String(categories[i] ?? '');
		const categorie = parseCategorie(categorieRaw, sens);
		if (categorieRaw && !categorie) return { ok: false, error: `Ligne ${i + 1} : catégorie invalide.` };
		lignes.push({ libelle, quantite, prixUnitaire, categorie });
	}
	if (lignes.length === 0) return { ok: false, error: 'Ajoute au moins une ligne.' };

	let cotisation: FactureInput['cotisation'] = null;
	const cotisationType = parseCotisationType(formData.get('cotisationType'));
	if (sens === 'emise' && cotisationType) {
		const debut = parseFormDate(formData.get('cotisationDebut'));
		const dernierJour = parseFormDate(formData.get('cotisationFin'));
		if (!debut || !dernierJour) return { ok: false, error: 'Période de cotisation invalide.' };
		// The form asks for the last covered day; the model stores an exclusive end.
		const fin = addUTCDays(dernierJour, 1);
		if (fin.getTime() <= debut.getTime()) return { ok: false, error: 'La fin de la période doit suivre son début.' };
		const sieges = Number(formData.get('cotisationSieges') || 1);
		if (!Number.isInteger(sieges) || sieges < 0) return { ok: false, error: 'Nombre de sièges invalide.' };
		cotisation = { type: cotisationType, debut, fin, sieges };
	}

	return {
		ok: true,
		input: {
			sens,
			tiersId,
			dateEmission,
			dateEcheance,
			note: str('note'),
			numero: sens === 'recue' ? str('numero') : null,
			lignes,
			cotisation
		}
	};
}

export interface FactureFormEcho {
	values: Record<string, string>;
	lignes: { libelle: string; quantite: string; prix: string; categorie: string }[];
}

// What was typed, handed back on a refusal so the form shows it again: the plain fields by name,
// the lines as the form's own rows (FactureForm.svelte's `values` and `lignes`).
export function echoFactureForm(formData: FormData): FactureFormEcho {
	const values: Record<string, string> = {};
	for (const [k, v] of formData.entries()) if (typeof v === 'string' && !k.startsWith('ligne_')) values[k] = v;
	const libelles = formData.getAll('ligne_libelle').map(String);
	const quantites = formData.getAll('ligne_quantite').map(String);
	const prix = formData.getAll('ligne_prix').map(String);
	const categories = formData.getAll('ligne_categorie').map(String);
	return {
		values,
		lignes: libelles.map((libelle, i) => ({ libelle, quantite: quantites[i] ?? '1', prix: prix[i] ?? '', categorie: categories[i] ?? '' }))
	};
}
