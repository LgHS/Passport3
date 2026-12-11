import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getSituationForTiers } from '$lib/server/compta/cotisations';
import {
	findIbanOwnerConflict,
	listOrganisationsAdministrees,
	resolveTiersForUser,
	tiersDisplayName,
	updateTiersIban,
	type Tiers
} from '$lib/server/compta/tiers';
import { listFactures } from '$lib/server/compta/factures';
import { facturesPourMembre, type FactureMembre } from '$lib/server/compta/paiements';
import { isValidIban, maskIban, normalizeIban } from '$lib/server/bankValidation';
import { logAuditEvent } from '$lib/server/auditLog';
import { authentikPk, displayName } from '$lib/types';
import { getMemberSince } from '$lib/server/authentikAdmin';
import { listAbsences } from '$lib/server/compta/absences';
import { moisParAnnee } from '$lib/server/compta/grilleCotisations';
import { brusselsToday, parseIsoDate } from '$lib/server/compta/dates';

// Auth guard shared by the load and the action below — never trust a client-submitted tiers id,
// always re-derive from the authenticated session.
async function resolveOwnTiers(locals: App.Locals): Promise<{ user: NonNullable<App.Locals['user']>; tiers: Tiers | null }> {
	const user = locals.user;
	if (!user) {
		redirect(302, '/login');
	}
	return { user, tiers: await resolveTiersForUser(user) };
}

// The organisations linked from the bank section: id and name, and whether an IBAN is set.
function bankOrganisation(t: Tiers) {
	return { id: t.id, nom: tiersDisplayName(t), ibanSet: t.iban !== null };
}

// "No tiers found" is a plausible business state (not yet registered in the books), rendered by
// the page as "compte introuvable"; a Postgres outage, by contrast, throws and is reported by
// handleError — so this page no longer needs an `unavailable` flag of its own.
const NO_MEMBER_RESULT = {
	status: null,
	datefin: null,
	finGrace: null,
	via: null,
	sources: [] as (string | null)[],
	subscriptions: [],
	gaps: [],
	isInactive: false,
	bankInfo: null,
	invoices: [] as FactureMembre[],
	mois: [] as ReturnType<typeof moisParAnnee>,
	anneeCourante: 0,
	moisDepuisIndisponible: false
};

// The member's own invoices and those of the organisations they administer.
async function loadInvoices(tiers: Tiers, organisations: Tiers[]): Promise<FactureMembre[]> {
	return facturesPourMembre(await listFactures({ sens: 'emise', tiersIds: [tiers, ...organisations].map((t) => t.id) }));
}

export const load: PageServerLoad = async ({ locals }) => {
	const { user, tiers } = await resolveOwnTiers(locals);
	if (!tiers) {
		// Not a technical failure — a plausible business state (not yet registered in the books,
		// or an email mismatch) — so the page handles it itself with an explanation instead of
		// bouncing to the generic error page.
		return NO_MEMBER_RESULT;
	}

	const pk = authentikPk(user);
	const [situation, organisations, absences, membreDepuis] = await Promise.all([
		getSituationForTiers(tiers),
		listOrganisationsAdministrees(tiers.id),
		listAbsences(tiers.id),
		// `undefined`: Authentik didn't answer; `null`: no date set (the first cotisation stands in).
		pk ? getMemberSince(pk).catch(() => undefined) : Promise.resolve(null)
	]);
	// Month by month, oldest year first, as the treasury's grid reads it.
	const mois = moisParAnnee(
		{
			exempte: tiers.exempteCotisation,
			membreDepuis: membreDepuis ? parseIsoDate(membreDepuis) : null,
			periodes: situation.subscriptions.map((s) => ({ start: s.start, end: s.end, statut: s.statut })),
			absences
		},
		brusselsToday()
	);
	const invoices = await loadInvoices(tiers, organisations);

	return {
		status: situation.status,
		datefin: situation.datefin,
		finGrace: situation.finGrace,
		via: situation.via,
		subscriptions: situation.subscriptions,
		gaps: situation.gaps,
		isInactive: situation.isInactive,
		sources: situation.sourcesAujourdhui,
		bankInfo: {
			perso: tiers.iban,
			// The organisations the member administers: each has its own page, where its IBAN is
			// edited. Empty for a "classic" member.
			organisations: organisations.map(bankOrganisation)
		},
		invoices,
		mois,
		// Brussels' year, not the browser's or the server's clock.
		anneeCourante: brusselsToday().getUTCFullYear(),
		moisDepuisIndisponible: membreDepuis === undefined
	};
};

export const actions: Actions = {
	// Only the member's own IBAN is edited here; an organisation's IBAN lives on its own page
	// (/societes/[id]), for its administrators.
	updateBankInfo: async ({ request, locals }) => {
		const { user, tiers } = await resolveOwnTiers(locals);
		if (!tiers) {
			error(404, 'Aucun tiers trouvé pour ton compte.');
		}
		const pk = authentikPk(user);

		const formData = await request.formData();
		const ibanPerso = normalizeIban(String(formData.get('ibanPerso') ?? ''));
		// Empty is a valid submission — it means "clear this IBAN" — but anything non-empty has to
		// be a real, checksum-valid IBAN before it's written into the books.
		if (ibanPerso && !isValidIban(ibanPerso)) {
			return fail(400, { error: 'IBAN personnel invalide (vérifie le numéro).', ibanPerso });
		}
		if (ibanPerso === normalizeIban(tiers.iban ?? '')) {
			return { success: true, ibanPerso };
		}
		// Stop a member from entering someone else's IBAN. Their own tiers and the organisations
		// they administer are excluded — a person and their one-person company legitimately share
		// one (the "indépendant" case).
		const organisations = await listOrganisationsAdministrees(tiers.id);
		if (ibanPerso && (await findIbanOwnerConflict(ibanPerso, [tiers.id, ...organisations.map((o) => o.id)]))) {
			return fail(400, { error: 'Cet IBAN est déjà utilisé.', ibanPerso });
		}
		await updateTiersIban(tiers.id, ibanPerso);
		// Masked to the last 4 digits — this is the flagship case an audit trail exists for
		// (knowing who changed a payout IBAN, for fraud prevention), but the full number doesn't
		// need to live a second time at rest here just to serve that purpose.
		await logAuditEvent(
			{ sub: user.sub, label: displayName(user) },
			'user',
			'bankInfo.update',
			pk ? { pk } : { email: user.email },
			// Objects, so the history shows a field that went from one value to the other.
			{ before: { iban: maskIban(tiers.iban ?? '') }, after: { iban: maskIban(ibanPerso) } }
		);
		return { success: true, ibanPerso };
	}
};
