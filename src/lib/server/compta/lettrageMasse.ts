// What to propose for each movement still to match, on the page that matches many at once
// (/compta/banque/a-lettrer). Pure: the page loads the unpaid documents once, and the action that
// accepts the proposals computes them again from the database rather than trusting the browser.
//
// In order, the first that fits:
// 1. money in whose structured communication is an unpaid issued invoice's;
// 2. an unpaid invoice in the movement's direction, for exactly the amount, from the counterparty
//    the IBAN names — or, failing that, the only invoice anywhere for exactly that amount;
// 3. money out for exactly an accepted expense claim's amount, the counterparty's or the only one;
// 4. money in from a person the IBAN names, whose next free cotisation can be proposed.
// A document is proposed for one movement only, the oldest.

export interface FactureOuverte {
	id: number;
	// Money in settles it (an issued invoice, a received credit note), or money out.
	entree: boolean;
	numero: string;
	tiersId: number;
	tiersNom: string;
	du: number;
	communication: string | null;
}

export interface NoteOuverte {
	id: number;
	tiersId: number;
	tiersNom: string;
	libelle: string;
	reste: number;
}

export interface MouvementALettrer {
	id: number;
	montant: number;
	reste: number;
	communication: string | null;
	// Who the counterparty IBAN belongs to, if known.
	tiersId: number | null;
	// A free cotisation for that person, from their last one, if one can be proposed.
	proposition: { debut: Date; mois: number; tiersNom: string } | null;
}

export type Suggestion =
	| { type: 'facture'; cibleId: number; montant: number; label: string; href: string; raison: string }
	| { type: 'note_de_frais'; cibleId: number; montant: number; label: string; href: string; raison: string }
	| { type: 'cotisation_libre'; tiersId: number; montant: number; debut: Date; mois: number; label: string; raison: string };

const chiffres = (raw: string | null) => {
	const d = (raw ?? '').replace(/\D/g, '');
	return d.length === 12 ? d : null;
};
const egal = (a: number, b: number) => Math.abs(a - b) < 0.005;

export function suggerer(mouvements: MouvementALettrer[], factures: FactureOuverte[], notes: NoteOuverte[]): Map<number, Suggestion> {
	const prises = new Set<string>();
	const resultat = new Map<number, Suggestion>();
	const libre = (cle: string) => !prises.has(cle);
	for (const m of mouvements) {
		const entree = m.montant > 0;
		const montant = m.reste;
		const facture = (f: FactureOuverte, raison: string): Suggestion => ({
			type: 'facture',
			cibleId: f.id,
			montant: Math.min(montant, f.du),
			label: `Facture ${f.numero} · ${f.tiersNom}`,
			href: `/compta/factures/${f.id}`,
			raison
		});
		const candidates = factures.filter((f) => f.entree === entree && f.du > 0 && libre(`f${f.id}`));
		let s: Suggestion | null = null;

		const digits = entree ? chiffres(m.communication) : null;
		const parCommunication = digits ? candidates.find((f) => chiffres(f.communication) === digits) : undefined;
		if (parCommunication) s = facture(parCommunication, 'Communication structurée');

		if (!s) {
			const memeMontant = candidates.filter((f) => egal(f.du, montant));
			const duTiers = m.tiersId !== null ? memeMontant.find((f) => f.tiersId === m.tiersId) : undefined;
			if (duTiers) s = facture(duTiers, 'Même montant, même IBAN');
			else if (memeMontant.length === 1) s = facture(memeMontant[0], 'Seule facture de ce montant');
		}

		if (!s && !entree) {
			const memeMontant = notes.filter((n) => egal(n.reste, montant) && libre(`n${n.id}`));
			const n = (m.tiersId !== null ? memeMontant.find((x) => x.tiersId === m.tiersId) : undefined) ?? (memeMontant.length === 1 ? memeMontant[0] : undefined);
			if (n) {
				s = {
					type: 'note_de_frais',
					cibleId: n.id,
					montant,
					label: `Note de frais · ${n.tiersNom} · ${n.libelle}`,
					href: `/compta/notes-de-frais?note=${n.id}`,
					raison: n.tiersId === m.tiersId ? 'Même montant, même IBAN' : 'Seule note de ce montant'
				};
			}
		}

		if (!s && entree && m.proposition && m.tiersId !== null) {
			s = {
				type: 'cotisation_libre',
				tiersId: m.tiersId,
				montant,
				debut: m.proposition.debut,
				mois: m.proposition.mois,
				label: `Cotisation libre · ${m.proposition.tiersNom} · ${m.proposition.mois === 12 ? '1 an' : `${m.proposition.mois} mois`}`,
				raison: 'D’après sa dernière cotisation'
			};
		}

		if (s) {
			resultat.set(m.id, s);
			if (s.type === 'facture') prises.add(`f${s.cibleId}`);
			if (s.type === 'note_de_frais') prises.add(`n${s.cibleId}`);
		}
	}
	return resultat;
}
