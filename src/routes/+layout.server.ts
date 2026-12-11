import type { LayoutServerLoad } from './$types';
import { getUserProfile, type UserProfile } from '$lib/server/authentikAdmin';
import { getCotisationStatusForUser } from '$lib/server/compta/cotisations';
import { getSystemStatus } from '$lib/server/health';
import { getMattermostCacheStatus } from '$lib/server/mattermost';
import { authentikPk, type CotisationStatus, type SystemStatus } from '$lib/types';

export const load: LayoutServerLoad = async ({ locals }) => {
	const pk = locals.user ? authentikPk(locals.user) : null;

	// Synchronous and never triggers a fetch itself — see getMattermostCacheStatus()'s own comment
	// for why this doesn't belong in the Promise.all below with the two live checks.
	const mattermostCacheStatus = locals.user ? getMattermostCacheStatus() : null;

	const [profile, cotisationStatus, systemStatus] = await Promise.all([
		pk
			? getUserProfile(pk).catch((): UserProfile | null => {
					// Header falls back to initials and /profile surfaces its own error if this is
					// still unavailable by the time it needs the full record — don't break every
					// page over a transient Authentik API hiccup.
					return null;
				})
			: Promise.resolve<UserProfile | null>(null),
		locals.user
			? getCotisationStatusForUser(locals.user).catch((err): CotisationStatus | null => {
					// Same rationale: the topbar just hides itself rather than breaking every page
					// over a Postgres hiccup (the pages that need the database report it themselves).
					// Only the error's kind is logged: a database message can quote the query's
					// parameters, here the member's own identifiers.
					const code = err instanceof Error && 'code' in err ? ` (${String(err.code)})` : '';
					console.error(`[layout] cotisation status unavailable: ${err instanceof Error ? err.name : 'unknown error'}${code}`);
					return null;
				})
			: Promise.resolve<CotisationStatus | null>(null),
		// Footer-only, shown to any logged-in member — getSystemStatus() never throws itself
		// (each check swallows its own failure), so no .catch() needed here.
		locals.user ? getSystemStatus() : Promise.resolve<SystemStatus | null>(null)
	]);

	return {
		user: locals.user,
		avatarUrl: profile?.avatar ?? null,
		profile,
		cotisationStatus,
		systemStatus,
		mattermostCacheStatus
	};
};
