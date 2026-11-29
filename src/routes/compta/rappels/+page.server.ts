import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireTresorierUser } from '$lib/server/auth';
import { getComptaSettings } from '$lib/server/compta/settings';
import { isMailConfigured } from '$lib/server/compta/mailer';
import { apercuRappel, envoyerRappel, listFacturesEchues, listRappels, RappelError, type RappelParti } from '$lib/server/compta/rappels';
import { getTiers } from '$lib/server/compta/tiers';
import { logAuditEvent } from '$lib/server/auditLog';
import { acteurDe, journaliser } from '$lib/server/compta/factureJournal';

const COMPLEMENT_MAX = 2000;

export const load: PageServerLoad = async () => {
	const [echues, rappels, settings, mailConfigured] = await Promise.all([
		listFacturesEchues(),
		listRappels(),
		getComptaSettings(),
		isMailConfigured()
	]);
	// The exact mail each invoice would get, so the treasurer validates what leaves, not a summary.
	const factures = await Promise.all(
		echues.map(async (f) => {
			const apercu = await apercuRappel(f.id);
			return { ...f, niveau: apercu?.niveau ?? f.rappelsEnvoyes + 1, to: apercu?.to ?? [], subject: apercu?.subject ?? '', text: apercu?.text ?? '' };
		})
	);
	return { factures, rappels, delai: settings.rappelDelaiJours, mailConfigured };
};

export const actions: Actions = {
	// Sends the reminders the treasurer ticked, one mail per invoice. One failing, for whatever
	// reason, doesn't stop the others; the result lists exactly which left and which didn't.
	envoyer: async ({ request, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const acteur = acteurDe(tresorier);
		const formData = await request.formData();
		const ids = [...new Set(formData.getAll('factureId').map(Number))].filter((n) => Number.isInteger(n) && n > 0);
		if (ids.length === 0) return fail(400, { error: 'Coche au moins une facture.' });
		const complement = String(formData.get('complement') ?? '').trim();
		if (complement.length > COMPLEMENT_MAX) return fail(400, { error: `Message complémentaire trop long (${COMPLEMENT_MAX} caractères max).` });

		// Each invoice's number, to name one whose send failed unexpectedly, and its tiers, whose
		// account (if any) is the audit's target.
		const echues = new Map((await listFacturesEchues()).map((f) => [f.id, f]));
		const envoyes: { numero: string; to: string }[] = [];
		const echecs: string[] = [];
		// Sent, but not recorded: listed apart, since these did leave.
		const nonEnregistres: string[] = [];
		for (const id of ids) {
			let parti: RappelParti;
			try {
				parti = await envoyerRappel(id, acteur.label, complement || null);
			} catch (err) {
				if (err instanceof RappelError) {
					echecs.push(err.message);
				} else {
					console.error(`[rappels] facture ${id} :`, err);
					echecs.push(`Facture ${echues.get(id)?.numero ?? `n° ${id}`} : l'envoi a échoué. Réessaie plus tard.`);
				}
				continue;
			}
			envoyes.push({ numero: parti.factureNumero, to: parti.envoyeA });
			if (parti.rappelId === null) {
				nonEnregistres.push(
					`Facture ${parti.factureNumero} : le rappel est parti, mais il n'a pas pu être enregistré. ` +
						'Il sera proposé à nouveau au même rang : ne le renvoie pas.'
				);
			}
			await journaliser(id, acteur, 'rappel', { niveau: parti.niveau, to: parti.envoyeA });
			const tiersId = echues.get(id)?.tiersId;
			const tiers = tiersId ? await getTiers(tiersId) : null;
			await logAuditEvent(acteur, 'admin', 'compta.rappel.envoyer', tiers?.authentikPk ? { pk: tiers.authentikPk } : {}, {
				factureId: id,
				numero: parti.factureNumero,
				niveau: parti.niveau,
				// How many, not who: the audit keeps no contact details (the journal, read by the
				// treasury only, does).
				destinataires: parti.envoyeA.split(', ').length
			});
		}
		if (envoyes.length === 0) return fail(400, { envoyes, echecs, nonEnregistres });
		return { envoyes, echecs, nonEnregistres };
	}
};
