import { getDb } from '$lib/server/db';
import { parseMoney } from './dates';
import { listMouvementsNonLettres, type Mouvement } from './banque';
import { listFactures, resteDu } from './factures';
import { listNotesDeFrais } from './notesDeFrais';
import { listTiers, tiersDisplayName } from './tiers';
import { listCotisations, proposerCotisationLibre } from './cotisations';
import { getComptaSettings } from './settings';
import { suggerer, type FactureOuverte, type MouvementALettrer, type NoteOuverte, type Suggestion } from './lettrageMasse';

// The movements still to match, across all accounts, oldest first, each with what lettrageMasse.ts
// proposes for it: read again by the action that accepts the proposals.
export async function mouvementsALettrer(): Promise<{ mouvements: Mouvement[]; suggestions: Map<number, Suggestion> }> {
	const sql = await getDb();
	const [mouvements, factures, notes, tiers, settings] = await Promise.all([
		listMouvementsNonLettres(500),
		listFactures({ statut: 'validee' }),
		listNotesDeFrais({ statut: 'acceptee' }),
		listTiers(),
		getComptaSettings()
	]);

	// What each accepted claim still has to be refunded.
	const dejaNotes = new Map<number, number>();
	if (notes.length > 0) {
		const rows = await sql<{ cible_id: number; total: string }[]>`
			SELECT cible_id, sum(montant) AS total FROM lettrages
			WHERE cible_type = 'note_de_frais' AND cible_id = ANY(${notes.map((n) => n.id)}) GROUP BY cible_id
		`;
		for (const r of rows) dejaNotes.set(r.cible_id, parseMoney(r.total));
	}

	const parIban = new Map(tiers.filter((t) => t.iban).map((t) => [t.iban as string, t]));
	const entrees: MouvementALettrer[] = [];
	for (const m of mouvements) {
		const t = m.contrepartieIban ? (parIban.get(m.contrepartieIban) ?? null) : null;
		let proposition: MouvementALettrer['proposition'] = null;
		if (t && t.nature === 'personne_physique' && m.montant > 0) {
			const p = proposerCotisationLibre(await listCotisations(t.id), { date: m.dateValeur, montant: m.reste }, settings.delaiGraceJours);
			if (p) proposition = { debut: p.debut, mois: p.duree === 'annee' ? 12 : 1, tiersNom: tiersDisplayName(t) };
		}
		entrees.push({ id: m.id, montant: m.montant, reste: m.reste, communication: m.communication, tiersId: t?.id ?? null, proposition });
	}

	const ouvertes: FactureOuverte[] = factures.map((f) => ({
		id: f.id,
		entree: (f.sens === 'emise') !== (f.type === 'note_de_credit'),
		numero: f.numero ?? `#${f.id}`,
		tiersId: f.tiersId,
		tiersNom: f.tiers.nom,
		du: resteDu(f),
		communication: f.communicationStructuree
	}));
	const notesOuvertes: NoteOuverte[] = notes.map((n) => ({
		id: n.id,
		tiersId: n.tiersId,
		tiersNom: n.tiersNom,
		libelle: n.libelle,
		reste: Math.round((n.montant - (dejaNotes.get(n.id) ?? 0)) * 100) / 100
	}));
	return { mouvements, suggestions: suggerer(entrees, ouvertes, notesOuvertes) };
}
