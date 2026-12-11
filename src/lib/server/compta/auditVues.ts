import { maskIban } from '$lib/server/bankValidation';
import { categorieLabel } from '$lib/categories';
import { pluriel } from '$lib/compta';
import { addUTCDays, toIsoDate } from './dates';
import type { TiersInput } from './tiers';
import type { CotisationStatut, CotisationType, Periodicite, AbonnementType } from './cotisations';
import type { FactureCotisation, LigneInput } from './factures';
import type { CompteInput, MouvementInput } from './banque';
import type { ComptaSettings } from './settings';

// What the compta writes into the audit (audit_events), shaped like the rest of Passport's: an
// update records the whole editable state as { before, after }, so /admin/audit shows exactly
// which field went from what to what; a creation or a deletion records the same state flat.
// Each "vue" is that state as a treasurer reads it — dates as days, a cotisation's last covered
// day rather than the exclusive end, names rather than ids, yes/no rather than true/false.
//
// The audit is read by every admin, and admins aren't the treasury (isTresorier, $lib/types.ts):
// a vue keeps what identifies the change, never contact details (email, phone, address), free
// text (notes, motive, bank communication, counterparty) or a full IBAN (CLAUDE.md, « Audit »).

type Valeur = string | number | null;
export type Vue = Record<string, Valeur>;

const jour = (d: Date | null | undefined): string | null => (d ? toIsoDate(d) : null);
// An exclusive end (first day not covered) as the last day covered, the way the forms show it.
const dernierJour = (fin: Date | null | undefined): string | null => (fin ? toIsoDate(addUTCDays(fin, -1)) : null);
const ouiNon = (b: boolean): string => (b ? 'oui' : 'non');
// The audit is read by every admin: an IBAN only ever goes in masked (CLAUDE.md, « Audit »).
const iban = (raw: string | null): string | null => (raw ? maskIban(raw) : null);

export function changement(before: Vue, after: Vue): { before: Vue; after: Vue } {
	return { before, after };
}

// Nothing to trace when nothing the audit shows changed (CLAUDE.md: never log a no-op).
export function aChange(c: { before: Vue; after: Vue }): boolean {
	return Object.keys({ ...c.before, ...c.after }).some((k) => c.before[k] !== c.after[k]);
}

export function vueTiers(t: TiersInput): Vue {
	return {
		nature: t.nature === 'personne_morale' ? 'société' : 'personne',
		nom: t.nom,
		prenom: t.prenom,
		pays: t.pays,
		numeroEntreprise: t.numeroEntreprise,
		iban: iban(t.iban),
		exempteCotisation: ouiNon(t.exempteCotisation),
		membreDepuis: jour(t.membreDepuis),
		client: ouiNon(t.estClient),
		fournisseur: ouiNon(t.estFournisseur),
		actif: ouiNon(t.actif)
	};
}

export function vueCotisation(c: { type: CotisationType; debut: Date; fin: Date; montant: number; sieges: number; statut: CotisationStatut; payeLe: Date | null; note: string | null }): Vue {
	return {
		type: c.type,
		du: jour(c.debut),
		au: dernierJour(c.fin),
		montant: c.montant,
		sieges: c.sieges,
		statut: c.statut,
		payeeLe: jour(c.payeLe)
	};
}

export function vueLien(
	l: { estEmploye: boolean; estAdministrateur: boolean; estContact: boolean; destinataireFactures: boolean; heriteAdhesion: boolean; depuis: Date; jusqua: Date | null },
	noms: { organisation: string; personne: string }
): Vue {
	return {
		societe: noms.organisation,
		personne: noms.personne,
		administrateur: ouiNon(l.estAdministrateur),
		employe: ouiNon(l.estEmploye),
		contact: ouiNon(l.estContact),
		recoitLesFactures: ouiNon(l.destinataireFactures),
		occupeUnSiege: ouiNon(l.heriteAdhesion),
		depuis: jour(l.depuis),
		jusquau: dernierJour(l.jusqua)
	};
}

export function vueAbonnement(a: { type: AbonnementType; libelle: string; prix: number; periodicite: Periodicite; sieges: number; prochaineEcheance: Date; actif: boolean }): Vue {
	return {
		type: a.type === 'sponsoring' ? 'sponsoring' : 'adhésion',
		libelle: a.libelle,
		prix: a.prix,
		periodicite: a.periodicite === 'mois' ? 'mensuelle' : 'annuelle',
		sieges: a.sieges,
		prochaineEcheance: jour(a.prochaineEcheance),
		actif: ouiNon(a.actif)
	};
}

const montant = new Intl.NumberFormat('fr-BE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Lines and the dues block are one value each: the diff then says "lignes" changed and shows both
// versions in full, rather than a dozen indexed fields.
export function vueFacture(
	f: { dateEmission: Date | null; dateEcheance: Date | null; note: string | null; numero: string | null; lignes: LigneInput[]; cotisation: FactureCotisation | null },
	tiersNom: string
): Vue {
	const total = f.lignes.reduce((a, l) => a + l.quantite * l.prixUnitaire, 0);
	return {
		tiers: tiersNom,
		numero: f.numero,
		emise: jour(f.dateEmission),
		echeance: jour(f.dateEcheance),
		lignes:
			f.lignes.map((l) => `${l.quantite} × ${l.libelle} à ${montant.format(l.prixUnitaire)} €${l.categorie ? ` (${categorieLabel(l.categorie)})` : ''}`).join(' ; ') ||
			null,
		total: Math.round(total * 100) / 100,
		cotisation: f.cotisation
			? `${f.cotisation.type} du ${jour(f.cotisation.debut)} au ${dernierJour(f.cotisation.fin)}, ${pluriel(f.cotisation.sieges, 'siège')}`
			: null
	};
}

export function vueMouvement(m: MouvementInput, compteNom: string): Vue {
	return {
		compte: compteNom,
		date: jour(m.dateValeur),
		montant: m.montant,
		ibanContrepartie: iban(m.contrepartieIban)
	};
}

export function vueCompte(c: CompteInput): Vue {
	return {
		type: c.type,
		nom: c.nom,
		iban: iban(c.iban),
		soldeOuverture: c.soldeOuverture,
		dateOuverture: jour(c.dateOuverture),
		actif: ouiNon(c.actif)
	};
}

export function vueParametres(s: ComptaSettings): Vue {
	return {
		delaiGraceJours: s.delaiGraceJours,
		emetteurNom: s.emetteurNom,
		emetteurAdresse: s.emetteurAdresse,
		emetteurNumeroEntreprise: s.emetteurNumeroEntreprise,
		emetteurEmail: s.emetteurEmail,
		emetteurIban: iban(s.emetteurIban),
		emetteurTelephone: s.emetteurTelephone,
		emetteurSite: s.emetteurSite,
		emetteurBanque: s.emetteurBanque,
		emetteurBic: s.emetteurBic,
		mentionTva: s.mentionTva,
		delaiPaiementJours: s.delaiPaiementJours,
		desactivationAuto: ouiNon(s.desactivationAuto),
		receptionDomaines: s.receptionDomaines,
		receptionAuto: ouiNon(s.receptionAuto),
		rappelDelaiJours: s.rappelDelaiJours,
		rappelCotisationAuto: ouiNon(s.rappelCotisationAuto)
	};
}

export function vueNoteDeFrais(n: { tiersNom: string; date: Date; libelle: string; montant: number; statut: string; motif: string | null }): Vue {
	return {
		membre: n.tiersNom,
		date: jour(n.date),
		libelle: n.libelle,
		montant: n.montant,
		statut: n.statut
	};
}

export function vueBien(b: { nom: string; type: string; propriete: string; dateAcquisition: Date; valeurAcquisition: number; dureeAnnees: number; factureNumero?: string | null; dateSortie?: Date | null }): Vue {
	return {
		nom: b.nom,
		type: b.type === 'machines' ? 'machines' : 'mobilier et matériel roulant',
		propriete: b.propriete === 'propre' ? 'pleine propriété' : 'autre',
		acquisition: jour(b.dateAcquisition),
		valeur: b.valeurAcquisition,
		duree: pluriel(b.dureeAnnees, 'an'),
		facture: b.factureNumero ?? null,
		sortie: jour(b.dateSortie)
	};
}

export function vueGarantie(g: { tiersNom: string; objet: string }): Vue {
	return { beneficiaire: g.tiersNom, objet: g.objet };
}

export function vueGarantieEvenement(e: { date: Date; type: string; montant: number }): Vue {
	return { date: jour(e.date), type: e.type === 'donnee' ? 'donnée' : 'récupérée', montant: e.montant };
}
