import { parseFormDate, parseFormMoney } from './dates';
import type { BienInput, GarantieEvenementType } from './biens';

// The forms of the fixed-assets and guarantees registers (biens.ts), checked on the server.

type Resultat<T> = { ok: true; value: T } | { ok: false; error: string };

const NOM_MAX = 200;
const NOTE_MAX = 2000;

const texte = (formData: FormData, key: string) => String(formData.get(key) ?? '').replace(/\r\n/g, '\n').trim();

export function bienInputFromForm(formData: FormData): Resultat<BienInput> {
	const nom = texte(formData, 'nom');
	if (!nom) return { ok: false, error: 'Donne un nom au bien.' };
	if (nom.length > NOM_MAX) return { ok: false, error: `Nom trop long (${NOM_MAX} caractères max).` };
	const type = formData.get('type');
	if (type !== 'machines' && type !== 'mobilier') return { ok: false, error: 'Choisis le type du bien.' };
	const propriete = formData.get('propriete');
	if (propriete !== 'propre' && propriete !== 'autre') return { ok: false, error: 'Choisis à qui appartient le bien.' };
	const dateAcquisition = parseFormDate(formData.get('dateAcquisition'));
	if (!dateAcquisition) return { ok: false, error: 'Date d’acquisition invalide.' };
	const valeurAcquisition = parseFormMoney(formData.get('valeurAcquisition'));
	if (valeurAcquisition === null) return { ok: false, error: 'Valeur d’acquisition invalide.' };
	const dureeRaw = String(formData.get('dureeAnnees') ?? '').trim();
	const dureeAnnees = /^\d{1,2}$/.test(dureeRaw) ? Number(dureeRaw) : NaN;
	if (!(dureeAnnees >= 1 && dureeAnnees <= 50)) return { ok: false, error: 'La durée d’amortissement va de 1 à 50 ans.' };
	const factureRaw = String(formData.get('factureId') ?? '').trim();
	const factureId = factureRaw ? Number(factureRaw) : null;
	if (factureId !== null && !(Number.isInteger(factureId) && factureId > 0)) return { ok: false, error: 'Facture invalide.' };
	const note = texte(formData, 'note');
	if (note.length > NOTE_MAX) return { ok: false, error: `Note trop longue (${NOTE_MAX} caractères max).` };
	return { ok: true, value: { nom, type, propriete, dateAcquisition, valeurAcquisition, dureeAnnees, factureId, note: note || null } };
}

export function sortieFromForm(formData: FormData): Resultat<{ date: Date; motif: string }> {
	const date = parseFormDate(formData.get('dateSortie'));
	if (!date) return { ok: false, error: 'Date de sortie invalide.' };
	const motif = texte(formData, 'motifSortie');
	if (!motif) return { ok: false, error: 'Indique pourquoi le bien sort (vendu, mis au rebut…).' };
	if (motif.length > NOM_MAX) return { ok: false, error: `Motif trop long (${NOM_MAX} caractères max).` };
	return { ok: true, value: { date, motif } };
}

export function garantieInputFromForm(formData: FormData): Resultat<{ tiersId: number; objet: string; note: string | null }> {
	const tiersId = Number(formData.get('tiersId'));
	if (!Number.isInteger(tiersId) || tiersId <= 0) return { ok: false, error: 'Choisis le bénéficiaire.' };
	const objet = texte(formData, 'objet');
	if (!objet) return { ok: false, error: 'Indique l’objet de la garantie (caution du local…).' };
	if (objet.length > NOM_MAX) return { ok: false, error: `Objet trop long (${NOM_MAX} caractères max).` };
	const note = texte(formData, 'note');
	if (note.length > NOTE_MAX) return { ok: false, error: `Note trop longue (${NOTE_MAX} caractères max).` };
	return { ok: true, value: { tiersId, objet, note: note || null } };
}

export function evenementFromForm(formData: FormData): Resultat<{ date: Date; type: GarantieEvenementType; montant: number; note: string | null }> {
	const date = parseFormDate(formData.get('date'));
	if (!date) return { ok: false, error: 'Date invalide.' };
	const type = formData.get('type');
	if (type !== 'donnee' && type !== 'recuperee') return { ok: false, error: 'Choisis « donnée » ou « récupérée ».' };
	const montant = parseFormMoney(formData.get('montant'));
	if (montant === null || montant <= 0) return { ok: false, error: 'Montant invalide.' };
	const note = texte(formData, 'note');
	if (note.length > NOM_MAX) return { ok: false, error: `Note trop longue (${NOM_MAX} caractères max).` };
	return { ok: true, value: { date, type, montant, note: note || null } };
}
