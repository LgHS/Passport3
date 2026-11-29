import { getUserProfile, isExcludedUsername } from '$lib/server/authentikAdmin';
import { logAuditEvent, type AuditActor, type AuditSource } from '$lib/server/auditLog';
import { authentikPk, displayName, type AppUser, type UserProfile } from '$lib/types';
import { vueTiers } from './auditVues';
import { createTiersPourCompte, resolveTiersForUser, tiersDisplayName, type Tiers, type TiersInput } from './tiers';

// Every Passport account has its tiers (docs/compta.md, "Tiers › Création à la connexion"): the
// first login creates it, filled from the Authentik profile — name, email, phone and address the
// member already typed on /profile. Afterwards the tiers is the treasury's: later profile changes
// aren't copied over, the same way an imported Dolibarr card isn't.

export type ProfilAuthentik = Pick<UserProfile, 'username' | 'name' | 'email' | 'attributes'>;

// Authentik's country is free text, typed by the member; the tiers needs the ISO code (UBL).
const PAYS: Record<string, string> = {
	belgique: 'BE', belgium: 'BE', belgie: 'BE', 'belgië': 'BE', belgien: 'BE',
	france: 'FR', frankreich: 'FR',
	'pays-bas': 'NL', nederland: 'NL', netherlands: 'NL',
	allemagne: 'DE', deutschland: 'DE', germany: 'DE',
	luxembourg: 'LU', luxemburg: 'LU'
};

export function codePays(country: string | undefined): string {
	const v = country?.trim() ?? '';
	if (/^[a-z]{2}$/i.test(v)) return v.toUpperCase();
	return PAYS[v.toLowerCase()] ?? 'BE';
}

// Authentik keeps one name field. First word = first name, the rest = family name ("Jean Van
// Damme" → Jean / Van Damme); a compound first name lands half in the family name, and the
// treasury corrects it on the tiers.
export function separerNom(name: string, username: string): { nom: string; prenom: string | null } {
	const parts = name.trim().split(/\s+/).filter(Boolean);
	if (parts.length === 0) return { nom: username || '?', prenom: null };
	if (parts.length === 1) return { nom: parts[0], prenom: null };
	return { nom: parts.slice(1).join(' '), prenom: parts[0] };
}

export function tiersDepuisProfil(p: ProfilAuthentik): TiersInput {
	const phone = p.attributes.phoneNumber?.trim();
	return {
		nature: 'personne_physique',
		...separerNom(p.name, p.username),
		email: p.email || null,
		// /profile stores country code + number, digits only (32470000000).
		telephone: phone ? (/^\d+$/.test(phone) ? `+${phone}` : phone) : null,
		adresse: p.attributes.street ?? null,
		codePostal: p.attributes.postal_code ?? null,
		ville: p.attributes.locality ?? null,
		pays: codePays(p.attributes.country),
		numeroEntreprise: null,
		iban: null,
		exempteCotisation: false,
		estClient: false,
		estFournisseur: false,
		actif: true,
		notes: null
	};
}

// What happened to one account: its tiers was there already, was created now, or the account is
// one that never gets a tiers (no Authentik pk, break-glass account).
export type ResultatCompte = { statut: 'existant' | 'cree'; tiers: Tiers } | { statut: 'ignore'; tiers: null };

export interface JournalCreation {
	acteur: AuditActor;
	source: AuditSource;
	// "connexion" or "synchronisation", kept in the audit details.
	via: string;
}

// The account's tiers, created on the spot if it has none. A new tiers has no cotisation: it reads
// `en_attente`, never `expiree`, so adhesionSync leaves the account alone.
//
// When Authentik's profile can't be read, the token's own name and email are enough to create the
// tiers; the rest can be filled in by the treasury.
export async function assurerTiers(
	user: AppUser,
	chargerProfil: (pk: number) => Promise<ProfilAuthentik>,
	journal: JournalCreation
): Promise<ResultatCompte> {
	// Only ever this account's own tiers: by pk, or one no account had claimed, linked now.
	const existing = await resolveTiersForUser(user, journal);
	if (existing) return { statut: 'existant', tiers: existing };

	const pk = authentikPk(user);
	if (pk === null || (user.preferred_username && isExcludedUsername(user.preferred_username))) {
		return { statut: 'ignore', tiers: null };
	}

	let profil: ProfilAuthentik;
	try {
		profil = await chargerProfil(pk);
	} catch (err) {
		console.warn(`[tiers] profil Authentik ${pk} illisible, tiers créé depuis le jeton :`, (err as Error).message);
		profil = { username: user.preferred_username ?? '', name: user.name ?? '', email: user.email ?? '', attributes: {} };
	}

	const { tiers, cree } = await createTiersPourCompte(pk, tiersDepuisProfil(profil));
	if (!cree) return { statut: 'existant', tiers };
	await logAuditEvent(journal.acteur, journal.source, 'compta.tiers.create', { pk, email: tiers.email ?? undefined }, {
		...vueTiers(tiers),
		tiersId: tiers.id,
		nom: tiersDisplayName(tiers),
		source: journal.via
	});
	return { statut: 'cree', tiers };
}

// At login. `chargerProfil` is there for the tests.
export async function ensureTiersForUser(
	user: AppUser,
	chargerProfil: (pk: number) => Promise<ProfilAuthentik> = getUserProfile
): Promise<Tiers | null> {
	const r = await assurerTiers(user, chargerProfil, {
		acteur: { sub: user.sub, label: displayName(user) },
		source: 'user',
		via: 'connexion'
	});
	return r.tiers;
}
