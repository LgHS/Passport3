import { lienPassport, notifierCompta } from './comptaNotifications';
import { getDb } from '$lib/server/db';
import { logAuditEvent } from '$lib/server/auditLog';
import { addUTCDays, addUTCMonths, brusselsToday, parseIsoDate, parseMoney, toIsoDate } from './dates';
import { createFacture, FactureError, validerFacture, verifierEmission, type FactureInput } from './factures';
import { getComptaSettings } from './settings';
import { getTiers } from './tiers';
import { envoyerFacture } from './factureMail';
import { isMailConfigured } from './mailer';
import { ACTEUR_PLANIFICATEUR, journaliser } from './factureJournal';
import type { AbonnementType, Periodicite } from './cotisations';

// Issues each organisation's dues invoice at the start of every period — docs/compta.md,
// "Cotisations": the abonnement says the price, the periodicity and the seats; this turns it into
// a validated invoice (numbered, PDF) carrying the cotisation block, so validation itself creates
// the cotisation as `attendue`, and payment will activate it.
//
// Same shape as birthdayScheduler: started once from hooks.server.ts, an hourly check, and the
// work itself idempotent — an abonnement's prochaine_echeance only advances once its invoice
// exists, under a lock so two replicas (or a redeploy overlapping the old process) can't both
// issue it.

const CHECK_INTERVAL_MS = 60 * 60_000;
// Distinct from the migrations' (…001) and numbering (…002) lock ids.
const SCHEDULER_LOCK_ID = 727300003;

interface AbonnementDue {
	id: number;
	tiers_id: number;
	// The member's account, when the abonnement is a person's: the audit's target.
	authentik_pk: number | null;
	type: AbonnementType;
	libelle: string;
	prix: string;
	periodicite: Periodicite;
	sieges: number;
	prochaine_echeance: string;
}

function periodEnd(debut: Date, periodicite: Periodicite): Date {
	return addUTCMonths(debut, periodicite === 'mois' ? 1 : 12);
}

const periodFormat = new Intl.DateTimeFormat('fr-BE', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayFormat = new Intl.DateTimeFormat('fr-BE', { dateStyle: 'medium', timeZone: 'UTC' });

function lineLabel(libelle: string, debut: Date, fin: Date, periodicite: Periodicite): string {
	const lastDay = addUTCDays(fin, -1);
	return periodicite === 'mois'
		? `${libelle} — ${periodFormat.format(debut)}`
		: `${libelle} — du ${dayFormat.format(debut)} au ${dayFormat.format(lastDay)}`;
}

// Issues every invoice that is due, one abonnement at a time. Catches up: an abonnement whose
// échéance is several periods in the past (Passport was down, or the abonnement was backdated)
// gets one invoice per missed period. Returns how many invoices were issued.
export async function issueDueInvoices(today: Date = brusselsToday()): Promise<number> {
	const sql = await getDb();
	let issued = 0;

	// The lock is held for the whole pass, in its own transaction; the invoices themselves are
	// created through the regular (committed) path so a failure on one abonnement doesn't roll back
	// the others already issued.
	await sql.begin(async (tx) => {
		const [locked] = await tx<{ ok: boolean }[]>`SELECT pg_try_advisory_xact_lock(${SCHEDULER_LOCK_ID}) AS ok`;
		if (!locked.ok) return; // another process is on it

		const due = await tx<AbonnementDue[]>`
			SELECT a.id, a.tiers_id, t.authentik_pk, a.type, a.libelle, a.prix, a.periodicite, a.sieges,
			       a.prochaine_echeance::text AS prochaine_echeance
			FROM abonnements a JOIN tiers t ON t.id = a.tiers_id
			WHERE a.actif AND a.prochaine_echeance <= ${toIsoDate(today)}::date
			ORDER BY a.prochaine_echeance, a.id
		`;

		for (const a of due) {
			let debut = parseIsoDate(a.prochaine_echeance);
			// One audit event per invoice issued, written once the abonnement's pass is over (never
			// from inside the try below: CLAUDE.md, « Audit »).
			const emises: Record<string, unknown>[] = [];
			try {
				// Bounded catch-up: never more than a year of missed periods in one pass, so a
				// misconfigured abonnement can't flood the books before anyone looks.
				for (let n = 0; n < 12 && debut.getTime() <= today.getTime(); n++) {
					const fin = periodEnd(debut, a.periodicite);
					// Dated at issue (validation's default), not at the period start: numbers must stay
					// chronological, and a catch-up run for a missed period would otherwise backdate an
					// invoice behind ones already numbered. The line says which period it covers.
					const input: FactureInput = {
						sens: 'emise',
						tiersId: a.tiers_id,
						dateEmission: null,
						dateEcheance: null,
						note: null,
						numero: null,
						lignes: [{ libelle: lineLabel(a.libelle, debut, fin, a.periodicite), quantite: 1, prixUnitaire: parseMoney(a.prix) }],
						cotisation: { type: a.type, debut, fin, sieges: a.sieges }
					};
					// Checked before the draft exists: an abonnement whose client has no full address
					// (or whose price is zero) must not leave a new draft behind at every hourly pass.
					const [client, settings] = await Promise.all([getTiers(a.tiers_id), getComptaSettings()]);
					if (!client) throw new Error(`tiers ${a.tiers_id} introuvable`);
					try {
						verifierEmission({ type: 'facture', total: input.lignes.reduce((t, l) => t + l.quantite * l.prixUnitaire, 0) }, client, settings);
					} catch (err) {
						if (!(err instanceof FactureError)) throw err;
						// No name in the log (CLAUDE.md, « Vie privée »): ids, and the treasury sees why on the tiers.
						console.error(`[factureScheduler] abonnement ${a.id} (tiers ${a.tiers_id}) : facture non émise, adresse incomplète ou total nul.`);
						break;
					}
					const facture = await createFacture(input);
					const validee = await validerFacture(facture.id, today);
					await journaliser(facture.id, ACTEUR_PLANIFICATEUR, 'creee', { via: 'abonnement', abonnementId: a.id });
					await journaliser(facture.id, ACTEUR_PLANIFICATEUR, 'validee', { numero: validee.numero, total: validee.total });
					// Sent right away when email is set up; a send failure is logged, never blocks the
					// issuing — the treasurer sees "non envoyée" on the invoice and can resend by hand.
					let envoyee = false;
					if (await isMailConfigured()) {
						try {
							const { to, enregistre } = await envoyerFacture(facture.id);
							envoyee = true;
							if (!enregistre) console.error(`[factureScheduler] facture ${facture.id} envoyée, mais pas notée comme telle`);
							await journaliser(facture.id, ACTEUR_PLANIFICATEUR, 'envoyee', { to });
						} catch (err) {
							console.error(`[factureScheduler] envoi de la facture ${facture.id} échoué:`, err instanceof Error ? err.message : err);
						}
					}
					// Advance only after the invoice exists, and on the autocommit connection (not the
					// lock's transaction): a crash between the two re-issues at the next pass rather than
					// silently skipping a period, and a failure on a later abonnement can't roll this back.
					await sql`UPDATE abonnements SET prochaine_echeance = ${toIsoDate(fin)} WHERE id = ${a.id}`;
					// Everything the pass did for this period, as one event: issued, numbered, sent or not.
					emises.push({
						factureId: validee.id,
						numero: validee.numero,
						tiers: validee.tiers.nom,
						total: validee.total,
						abonnementId: a.id,
						envoyee: envoyee ? 'oui' : 'non'
					});
					issued += 1;
					debut = fin;
				}
			} catch (err) {
				console.error(`[factureScheduler] abonnement ${a.id} (tiers ${a.tiers_id}):`, err);
			}
			for (const details of emises) {
				await logAuditEvent(ACTEUR_PLANIFICATEUR, 'admin', 'compta.facture.emettre', a.authentik_pk ? { pk: a.authentik_pk } : {}, details);
			}
		}
	});
	return issued;
}

let intervalStarted = false;

export function startFactureScheduler(): void {
	if (intervalStarted) return;
	intervalStarted = true;

	const run = () =>
		issueDueInvoices()
			.then(async (n) => {
				if (n === 0) return;
				console.info(`[factureScheduler] ${n} facture(s) d'abonnement émise(s)`);
				await notifierCompta(
					'abonnements',
					`📄 ${n} facture${n > 1 ? 's' : ''} d’abonnement émise${n > 1 ? 's' : ''} : ${lienPassport('/compta/factures?sens=emise&statut=validee', 'factures à encaisser')}`
				);
			})
			.catch((err) => console.error('[factureScheduler] check failed:', err));
	run();
	setInterval(run, CHECK_INTERVAL_MS);
}
