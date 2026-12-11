import { isValidIban, normalizeIban } from '$lib/server/bankValidation';
import type { TiersInput, TiersNature } from './tiers';
import { parseFormDate } from './dates';

// Form parsing shared by /compta/tiers (create) and /compta/tiers/[id] (update) — one reading of the
// form, one set of messages. Lives here rather than in a +page.server.ts because SvelteKit only
// allows its own exports from those.

// Same check as validateTrombiEmail (profileValidation.ts), kept here so this module doesn't pull
// in authentikAdmin.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function parseNature(value: unknown): TiersNature | null {
	return value === 'personne_physique' || value === 'personne_morale' ? value : null;
}

export function tiersInputFromForm(formData: FormData): { ok: true; input: TiersInput } | { ok: false; error: string } {
	const str = (key: string) => String(formData.get(key) ?? '');
	const nature = parseNature(formData.get('nature'));
	if (!nature) return { ok: false, error: 'Nature invalide.' };
	const nom = str('nom').trim();
	if (!nom) return { ok: false, error: nature === 'personne_physique' ? 'Le nom est obligatoire.' : 'La dénomination est obligatoire.' };
	const email = str('email').trim();
	// 254: the longest address RFC 5321 allows.
	if (email && (email.length > 254 || !EMAIL_RE.test(email))) return { ok: false, error: 'Adresse email invalide.' };
	// The UBL invoice carries the country as its ISO 3166 code: a name ("Belgique") would make it invalid.
	const pays = str('pays').trim().toUpperCase() || 'BE';
	if (!/^[A-Z]{2}$/.test(pays)) return { ok: false, error: 'Le pays doit être un code à deux lettres (BE pour la Belgique).' };
	const iban = normalizeIban(str('iban'));
	if (iban && !isValidIban(iban)) return { ok: false, error: 'IBAN invalide (vérifie le numéro).' };
	// A person only: from when they owe a cotisation. Empty clears it.
	const membreRaw = str('membreDepuis').trim();
	const membreDepuis = membreRaw ? parseFormDate(membreRaw) : null;
	if (membreRaw && !membreDepuis) return { ok: false, error: 'Date « membre depuis » invalide.' };
	return {
		ok: true,
		input: {
			nature,
			nom,
			prenom: str('prenom'),
			email,
			telephone: str('telephone'),
			adresse: str('adresse'),
			codePostal: str('codePostal'),
			ville: str('ville'),
			pays,
			numeroEntreprise: str('numeroEntreprise'),
			iban,
			exempteCotisation: formData.has('exempteCotisation'),
			membreDepuis: nature === 'personne_physique' ? membreDepuis : null,
			estClient: formData.has('estClient'),
			estFournisseur: formData.has('estFournisseur'),
			actif: !formData.has('inactif'),
			notes: str('notes')
		}
	};
}
