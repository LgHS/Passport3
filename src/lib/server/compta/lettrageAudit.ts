import { logAuditEvent } from '$lib/server/auditLog';
import { displayName, type AppUser } from '$lib/types';
import { toIsoDate } from './dates';
import { getFacture } from './factures';
import { getCotisation } from './cotisations';
import { getNoteDeFrais } from './notesDeFrais';
import { getGarantie } from './biens';
import { getTiers, tiersDisplayName, type Tiers } from './tiers';
import { vueCotisation } from './auditVues';
import type { Cotisation } from './cotisations';
import type { CibleType, Lettrage } from './banque';

// The audit of an allocation, the same from a movement's page and from the list of movements to
// match (several at once).

export function mouvementAudit(m: { dateValeur: Date; montant: number }): string {
	return `${toIsoDate(m.dateValeur)}, ${m.montant} €`;
}

// The member a payment concerns, for the audit's target (CLAUDE.md, « Audit » : { pk } when a
// member is concerned): whoever the invoice, cotisation, expense claim or guarantee belongs to.
export async function cibleMembre(type: CibleType, id: number | null): Promise<{ pk?: number }> {
	if (!id || type === 'autre') return {};
	const tiersId =
		type === 'facture'
			? (await getFacture(id))?.tiersId
			: type === 'cotisation'
				? (await getCotisation(id))?.tiersId
				: type === 'garantie'
					? (await getGarantie(id))?.tiersId
					: (await getNoteDeFrais(id))?.tiersId;
	const tiers = tiersId ? await getTiers(tiersId) : null;
	return tiers?.authentikPk ? { pk: tiers.authentikPk } : {};
}

export async function tracerLettrage(tresorier: AppUser, mouvement: { id: number; dateValeur: Date; montant: number }, l: Lettrage): Promise<void> {
	await logAuditEvent({ sub: tresorier.sub, label: displayName(tresorier) }, 'admin', 'compta.lettrage.create', await cibleMembre(l.cibleType, l.cibleId), {
		mouvementId: mouvement.id,
		...(l.cibleType === 'facture' && l.cibleId ? { factureId: l.cibleId } : {}),
		lettrageId: l.id,
		mouvement: mouvementAudit(mouvement),
		cible: l.cibleLabel,
		montant: l.montant
	});
}

// A free cotisation created from a payment, and the allocation that pays it.
export async function tracerCotisationLibre(
	tresorier: AppUser,
	mouvement: { id: number },
	cree: { cotisation: Cotisation; tiers: Tiers; lettrageId: number }
): Promise<void> {
	const { cotisation, tiers, lettrageId } = cree;
	await logAuditEvent(
		{ sub: tresorier.sub, label: displayName(tresorier) },
		'admin',
		'compta.cotisation.libre',
		tiers.authentikPk !== null ? { pk: tiers.authentikPk } : {},
		{ mouvementId: mouvement.id, lettrageId, cotisationId: cotisation.id, tiersId: tiers.id, nom: tiersDisplayName(tiers), ...vueCotisation(cotisation) }
	);
}
