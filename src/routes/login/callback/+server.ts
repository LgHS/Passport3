import { error, redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { exchangeCode, OidcUnavailableError, verifyIdToken } from '$lib/server/authentik';
import {
	clearOAuthCookies,
	OAUTH_STATE_COOKIE,
	OAUTH_VERIFIER_COOKIE,
	setSessionCookie
} from '$lib/server/session';
import { ensureTiersForUser } from '$lib/server/compta/tiersCompte';

export const GET: RequestHandler = async ({ url, cookies }) => {
	const code = url.searchParams.get('code');
	const state = url.searchParams.get('state');
	const expectedState = cookies.get(OAUTH_STATE_COOKIE);
	const codeVerifier = cookies.get(OAUTH_VERIFIER_COOKIE);

	clearOAuthCookies(cookies);

	if (!code || !state || !expectedState || !codeVerifier || state !== expectedState) {
		error(400, 'Invalid or expired login attempt. Please try logging in again.');
	}

	let tokens;
	let user;
	try {
		tokens = await exchangeCode(code, codeVerifier);
		// Verify before trusting the token as a session — also confirms it's really Authentik's.
		user = await verifyIdToken(tokens.id_token);
	} catch (err) {
		if (err instanceof OidcUnavailableError) {
			error(503, 'La connexion est temporairement indisponible. Réessaie dans quelques instants.');
		}
		throw err;
	}

	setSessionCookie(cookies, tokens.id_token, tokens.expires_in);

	// Best-effort: a database outage mustn't stop anyone logging in — most of Passport works
	// without it, and the next login tries again.
	try {
		await ensureTiersForUser(user);
	} catch (err) {
		console.error('[login] tiers non créé :', (err as Error).message);
	}

	redirect(302, '/');
};
