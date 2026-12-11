import { listActiveProfiles } from '$lib/server/authentikAdmin';
import type { UserProfile } from '$lib/types';
import { assurerTiers } from './tiersCompte';

// First sync with Authentik (docs/compta.md, "Tiers › Création à la connexion"): every active
// account gets its tiers at once, instead of waiting for each member's next login — same rules as
// at login, so it can be run again and only creates what's missing. Afterwards logins take over.

const ACTEUR = { sub: 'system:synchroComptes', label: 'Synchronisation des comptes Authentik' };

export interface RapportSynchro {
	comptes: number;
	// Ids of the tiers created by this run: the report goes to a terminal and its logs, where a
	// member's name has no place (CLAUDE.md, « Vie privée »).
	crees: number[];
	existants: number;
	ignores: number;
	erreurs: string[];
}

export async function synchroniserComptes(
	lister: () => Promise<(UserProfile & { pk: number })[]> = listActiveProfiles
): Promise<RapportSynchro> {
	const profils = await lister();
	const rapport: RapportSynchro = { comptes: profils.length, crees: [], existants: 0, ignores: 0, erreurs: [] };
	for (const p of profils) {
		const user = { sub: String(p.pk), email: p.email || undefined, name: p.name, preferred_username: p.username };
		try {
			const r = await assurerTiers(user, async () => p, { acteur: ACTEUR, source: 'admin', via: 'synchronisation' });
			if (r.statut === 'cree') rapport.crees.push(r.tiers.id);
			else if (r.statut === 'existant') rapport.existants += 1;
			else rapport.ignores += 1;
		} catch (err) {
			// One failing account is reported and skipped; the others still get their tiers.
			rapport.erreurs.push(`compte ${p.pk} : ${(err as Error).message}`);
		}
	}
	return rapport;
}
