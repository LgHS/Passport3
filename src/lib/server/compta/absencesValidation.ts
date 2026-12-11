// The admin form that marks a member away (/admin/users/[pk]): a first and a last month, both
// included, as <input type="month"> sends them ("2026-04"). Stored as [debut, fin) on the 1sts.

const MOIS_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
// Ten years: past that it's a typo, or someone who left (mark the tiers inactive instead).
const MAX_MOIS = 120;
const MOTIF_MAX = 200;

function mois(value: string): Date | null {
	const m = value.trim().match(MOIS_RE);
	return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1)) : null;
}

// « Membre depuis », a day ("2024-09-01"); empty clears it.
export function membreDepuisFromForm(formData: FormData): { ok: true; date: string | null } | { ok: false; error: string } {
	const raw = String(formData.get('membreDepuis') ?? '').trim();
	if (!raw) return { ok: true, date: null };
	const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
	const d = m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : null;
	if (!d || d.toISOString().slice(0, 10) !== raw || d.getUTCFullYear() < 1990) return { ok: false, error: 'Date « membre depuis » invalide.' };
	return { ok: true, date: raw };
}

export function absenceFromForm(
	formData: FormData
): { ok: true; debut: Date; fin: Date; motif: string | null } | { ok: false; error: string } {
	const debut = mois(String(formData.get('debut') ?? ''));
	if (!debut) return { ok: false, error: 'Indique le premier mois d’absence.' };
	const dernier = mois(String(formData.get('fin') ?? ''));
	if (!dernier) return { ok: false, error: 'Indique le dernier mois d’absence.' };
	if (dernier.getTime() < debut.getTime()) return { ok: false, error: 'Le dernier mois doit suivre le premier.' };
	const fin = new Date(Date.UTC(dernier.getUTCFullYear(), dernier.getUTCMonth() + 1, 1));
	const nbMois = (fin.getUTCFullYear() - debut.getUTCFullYear()) * 12 + fin.getUTCMonth() - debut.getUTCMonth();
	if (nbMois > MAX_MOIS) return { ok: false, error: 'Une absence dure dix ans au plus.' };
	const motif = String(formData.get('motif') ?? '').trim();
	if (motif.length > MOTIF_MAX) return { ok: false, error: `Le motif fait ${MOTIF_MAX} caractères au plus.` };
	return { ok: true, debut, fin, motif: motif || null };
}
