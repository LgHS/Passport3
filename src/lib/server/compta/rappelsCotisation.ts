import { getDb } from '$lib/server/db';
import { logAuditEvent } from '$lib/server/auditLog';
import { addUTCDays, brusselsToday, toIsoDate } from './dates';
import { listSituations, type CotisationHistorique, type TiersSituation } from './cotisations';
import { getComptaSettings, type ComptaSettings } from './settings';
import { isMailConfigured, sendMail, type Mail } from './mailer';
import { tiersDisplayName, type Tiers } from './tiers';
import { lienPassport, notifierCompta, urlPassport } from './comptaNotifications';

// Members whose own cotisation ended get an email by themselves — docs/compta.md, "Rappels de
// cotisation". Unlike invoice reminders (rappels.ts, always a treasurer's decision), these are a
// plain notice with nothing owed on an invoice, so they leave on their own once the treasury has
// switched them on (compta_settings.rappel_cotisation_auto, off by default).
//
// Once per coverage end: a member whose cotisation ended on 31 March is told once, at the start of
// their grace period, and again only after a new cotisation has ended in turn. A member covered by
// an organisation isn't told: the organisation is the one invoiced, and reminded, for it.

const ACTEUR = { sub: 'system:rappelsCotisation', label: 'Rappels de cotisation' };

export interface MembreARappeler {
	tiers: Tiers;
	// Last covered day, and last day of grace (both inclusive, as shown).
	datefin: Date;
	finGrace: Date;
	// The member's latest own cotisation, to remind them what they paid last time.
	derniere: CotisationHistorique;
}

export function cleRappel(tiersId: number, datefin: Date): string {
	return `${tiersId}:${toIsoDate(datefin)}`;
}

// Pure: who gets a reminder now, given every situation and the reminders already sent.
export function membresARappeler(situations: TiersSituation[], dejaRappeles: Set<string>): MembreARappeler[] {
	const out: MembreARappeler[] = [];
	for (const { tiers, situation } of situations) {
		if (tiers.nature !== 'personne_physique' || !tiers.actif || !tiers.email) continue;
		if (situation.status !== 'en_grace' || !situation.datefin || !situation.finGrace) continue;
		if (dejaRappeles.has(cleRappel(tiers.id, situation.datefin))) continue;
		// Whatever ended on datefin: the member's own cotisation, or only an organisation's seat.
		const finissantes = situation.subscriptions.filter((h) => h.statut === 'active' && h.end.getTime() === situation.datefin!.getTime());
		const propre = finissantes.find((h) => h.via === null);
		if (!propre) continue;
		out.push({ tiers, datefin: situation.datefin, finGrace: situation.finGrace, derniere: propre });
	}
	return out;
}

const dateFormat = new Intl.DateTimeFormat('fr-BE', { dateStyle: 'long', timeZone: 'UTC' });
const amountFormat = new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR' });

function moisCouverts(h: CotisationHistorique): number {
	const jours = (addUTCDays(h.end, 1).getTime() - h.start.getTime()) / 86_400_000;
	return Math.max(1, Math.round(jours / 30.44));
}

// Members are addressed with "tu", like everywhere else in Passport; invoices to clients keep "vous".
export function texteRappelCotisation(
	m: MembreARappeler,
	settings: Pick<ComptaSettings, 'emetteurNom' | 'emetteurEmail' | 'emetteurIban'>,
	urlCotisation: string | null
): { subject: string; text: string } {
	const nom = tiersDisplayName(m.tiers);
	const mois = moisCouverts(m.derniere);
	const lines = [
		`Bonjour ${m.tiers.prenom ?? nom},`,
		'',
		`Ta cotisation au ${settings.emetteurNom} a pris fin le ${dateFormat.format(m.datefin)}. Tu gardes ton accès jusqu'au ${dateFormat.format(m.finGrace)} ; pour continuer au-delà, il suffit de la renouveler.`,
		'',
		`La dernière fois, tu as versé ${amountFormat.format(m.derniere.amount)} pour ${mois} mois.`,
		'',
		...(settings.emetteurIban ? [`IBAN : ${settings.emetteurIban}`] : []),
		`Communication : Cotisation ${nom}`,
		'',
		...(urlCotisation ? [`Ta situation et ton historique : ${urlCotisation}`, ''] : []),
		'Si tu as déjà payé, ne tiens pas compte de ce message : le virement sera rattaché à ta cotisation dès son passage en banque.',
		'',
		settings.emetteurNom,
		...(settings.emetteurEmail ? [settings.emetteurEmail] : [])
	];
	return { subject: `Ta cotisation au ${settings.emetteurNom} est à renouveler`, text: lines.join('\n') };
}

// One pass: sends what's due and returns who was told. Each reminder is claimed in the table
// before sending (UNIQUE per coverage end), so two processes can't both send it; a send that fails
// gives the claim back, and the next pass tries again. `envoyer` is there for the tests.
export async function envoyerRappelsCotisation(today: Date = brusselsToday(), envoyer?: (mail: Mail) => Promise<void>): Promise<string[]> {
	const settings = await getComptaSettings();
	if (!settings.rappelCotisationAuto) return [];
	if (!envoyer) {
		if (!(await isMailConfigured())) return [];
		envoyer = sendMail;
	}

	const sql = await getDb();
	const [situations, envoyes] = await Promise.all([
		listSituations(today),
		sql<{ tiers_id: number; fin_couverture: string }[]>`SELECT tiers_id, fin_couverture::text AS fin_couverture FROM rappels_cotisation`
	]);
	const deja = new Set(envoyes.map((r) => `${r.tiers_id}:${r.fin_couverture}`));
	const urlCotisation = urlPassport('/cotisation');

	const prevenus: string[] = [];
	for (const m of membresARappeler(situations, deja)) {
		const email = m.tiers.email!;
		const [claim] = await sql<{ id: number }[]>`
			INSERT INTO rappels_cotisation (tiers_id, fin_couverture, destinataire)
			VALUES (${m.tiers.id}, ${toIsoDate(m.datefin)}, ${email})
			ON CONFLICT (tiers_id, fin_couverture) DO NOTHING
			RETURNING id
		`;
		if (!claim) continue;
		try {
			await envoyer({ to: [email], ...texteRappelCotisation(m, settings, urlCotisation) });
		} catch (err) {
			await sql`DELETE FROM rappels_cotisation WHERE id = ${claim.id}`;
			console.error(`[rappelsCotisation] tiers ${m.tiers.id} :`, (err as Error).message);
			continue;
		}
		await logAuditEvent(ACTEUR, 'admin', 'compta.cotisation.rappel', { pk: m.tiers.authentikPk ?? undefined, email }, {
			tiersId: m.tiers.id,
			datefin: toIsoDate(m.datefin)
		});
		prevenus.push(tiersDisplayName(m.tiers));
	}
	return prevenus;
}

const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
let timer: ReturnType<typeof setInterval> | null = null;

async function tick(): Promise<void> {
	try {
		const prevenus = await envoyerRappelsCotisation();
		if (prevenus.length === 0) return;
		console.info(`[rappelsCotisation] ${prevenus.length} membre(s) prévenu(s)`);
		await notifierCompta(
			'rappelsCotisation',
			`📨 ${prevenus.length} membre${prevenus.length > 1 ? 's' : ''} prévenu${prevenus.length > 1 ? 's' : ''} que leur cotisation a pris fin : ` +
				`${prevenus.join(', ')} — ${lienPassport('/compta', 'tableau de bord')}`
		);
	} catch (err) {
		console.error('[rappelsCotisation] pass failed:', err);
	}
}

export function startRappelsCotisation(): void {
	if (timer) return;
	timer = setInterval(tick, CHECK_INTERVAL_MS);
	timer.unref?.();
	// Not at boot: a redeploy loop must not turn into a burst of passes.
	setTimeout(tick, 10 * 60 * 1000).unref?.();
}
