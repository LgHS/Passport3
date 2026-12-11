// Finding a tiers by what the treasurer types: part of the name, in any case and with or without
// accents, or part of the enterprise number (BCE), with or without « BE », dots and spaces.

export interface TiersChoix {
	id: number;
	nom: string;
	nature: string;
	// As stored on the tiers' record: « BE 0123.456.749 », « 0123456749 »…
	numeroEntreprise: string | null;
}

const sansAccents = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const chiffres = (s: string) => s.replace(/\D/g, '');

// The tiers that match, in the order given. Every word typed must be in the name; or, from three
// digits typed, those digits must be in the enterprise number.
export function rechercherTiers<T extends TiersChoix>(tiers: T[], recherche: string): T[] {
	const texte = sansAccents(recherche.trim());
	if (!texte) return tiers;
	const mots = texte.split(/\s+/);
	const numero = chiffres(recherche);
	return tiers.filter(
		(t) =>
			mots.every((m) => sansAccents(t.nom).includes(m)) ||
			(numero.length >= 3 && t.numeroEntreprise !== null && chiffres(t.numeroEntreprise).includes(numero))
	);
}
