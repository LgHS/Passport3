// Client-safe labels for the compta pages — no server imports here, this file is bundled into
// the browser. The types they key on live in $lib/server/compta/factures.ts.

export type FactureStatut = 'brouillon' | 'validee' | 'payee' | 'annulee';

export const FACTURE_STATUT_LABEL: Record<FactureStatut, string> = {
	brouillon: 'Brouillon',
	validee: 'À payer',
	payee: 'Payée',
	annulee: 'Annulée'
};

// A validated note de crédit is money the ASBL owes back, not money it's waiting for; once settled
// (refunded, or set against what its invoice still owed) it's « soldée », nothing was paid to it.
export function factureStatutLabel(statut: FactureStatut, type: 'facture' | 'note_de_credit'): string {
	if (type === 'note_de_credit' && statut === 'validee') return 'À rembourser';
	if (type === 'note_de_credit' && statut === 'payee') return 'Soldée';
	return FACTURE_STATUT_LABEL[statut];
}

export const FACTURE_STATUT_CLASS: Record<FactureStatut, string> = {
	brouillon: 'text-gray-600',
	validee: 'text-orange-700',
	payee: 'text-green-700',
	annulee: 'text-gray-500 line-through'
};

// What an invoice's journal records (factureJournal.ts), as shown on the invoice.
export type FactureJournalAction =
	| 'creee'
	| 'modifiee'
	| 'corrigee'
	| 'validee'
	| 'envoyee'
	| 'rappel'
	| 'lettree'
	| 'delettree'
	| 'payee'
	| 'paiement_annule'
	| 'annulee'
	| 'note_de_credit'
	| 'rubrique'
	| 'categories'
	| 'pdf_joint'
	| 'pdf_telecharge'
	| 'ubl_telecharge'
	| 'note';

export const FACTURE_JOURNAL_LABEL: Record<FactureJournalAction, string> = {
	creee: 'Créée',
	modifiee: 'Brouillon modifié',
	corrigee: 'Corrigée',
	validee: 'Validée',
	envoyee: 'Envoyée par email',
	rappel: 'Rappel envoyé',
	lettree: 'Paiement rattaché',
	delettree: 'Paiement détaché',
	payee: 'Marquée payée',
	paiement_annule: 'Paiement annulé',
	annulee: 'Annulée',
	note_de_credit: 'Note de crédit émise',
	rubrique: 'Rubrique changée',
	categories: 'Catégories changées',
	pdf_joint: 'PDF joint',
	pdf_telecharge: 'PDF téléchargé',
	ubl_telecharge: 'UBL téléchargé',
	note: 'Note interne'
};

// "1 facture", "3 factures" — never "facture(s)" (docs/DESIGN.md §9, plain French). The plural is
// given in full for the irregular ones ("1 mail", "2 mails"; "1 jour", "2 jours" are regular).
export function pluriel(n: number, singulier: string, plurielForme = `${singulier}s`): string {
	return `${n} ${Math.abs(n) >= 2 ? plurielForme : singulier}`;
}

// A bank or cash movement as a document's page lists it (lettrages): which money paid or refunded
// it, linking to the movement.
export interface MouvementLie {
	lettrageId: number;
	mouvementId: number;
	date: Date;
	compteNom: string;
	// The part of the movement allocated to this document, always positive.
	montant: number;
	// Money in (true) or out of the ASBL's account.
	entree: boolean;
}

// An expense claim's status, as the treasury reads it.
export const NOTE_DE_FRAIS_STATUT_LABEL = { soumise: 'À traiter', acceptee: 'À rembourser', refusee: 'Refusée', remboursee: 'Remboursée' } as const;
