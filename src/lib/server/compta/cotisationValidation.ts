// How long a free cotisation created from a payment lasts: a number of months, quarters, half-years
// or years, as typed on the movement's page. In months, or an error message.

export const UNITES_DUREE = { mois: 1, trimestre: 3, semestre: 6, annee: 12 } as const;
export type UniteDuree = keyof typeof UNITES_DUREE;

// Five years at most: beyond, it's a typo rather than a payment in advance.
const MAX_MOIS = 60;

export function dureeEnMois(nombreRaw: FormDataEntryValue | null, uniteRaw: FormDataEntryValue | null): { ok: true; mois: number } | { ok: false; error: string } {
	const unite = String(uniteRaw ?? '');
	if (!Object.hasOwn(UNITES_DUREE, unite)) return { ok: false, error: 'Choisis l’unité de la durée.' };
	const nombre = String(nombreRaw ?? '').trim();
	if (!/^\d{1,2}$/.test(nombre) || Number(nombre) < 1) return { ok: false, error: 'La durée doit être un nombre entier, au moins 1.' };
	const mois = Number(nombre) * UNITES_DUREE[unite as UniteDuree];
	if (mois > MAX_MOIS) return { ok: false, error: 'Une cotisation libre dure au plus 5 ans.' };
	return { ok: true, mois };
}
