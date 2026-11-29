import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireTresorierUser } from '$lib/server/auth';
import { connecterGmail, GmailRequestError, GmailUnavailableError, type GmailConnexion } from '$lib/server/compta/gmail';
import { clearGmailOAuthStateCookie, GMAIL_OAUTH_STATE_COOKIE } from '$lib/server/session';
import { logAuditEvent } from '$lib/server/auditLog';
import { displayName } from '$lib/types';

// Where Google sends the treasurer back after the consent screen opened by /compta/parametres'
// "Connecter Gmail". The outcome is shown by that page, from the query string: a code
// (GMAIL_RAISONS in its +page.server.ts), never a message, so nothing Google wrote ends up in
// the URL or on the page.
export const GET: RequestHandler = async ({ url, cookies, locals }) => {
	const tresorier = requireTresorierUser(locals);
	const expected = cookies.get(GMAIL_OAUTH_STATE_COOKIE);
	clearGmailOAuthStateCookie(cookies);

	// Typed `never` explicitly so that TypeScript narrows after each call (redirect throws).
	const back: (params: Record<string, string>) => never = (params) =>
		redirect(303, `/compta/parametres?${new URLSearchParams(params)}#gmail`);

	const state = url.searchParams.get('state');
	if (!expected || !state || state !== expected) back({ gmail: 'erreur', raison: 'expire' });
	// The treasurer closed the consent screen or refused.
	if (url.searchParams.get('error')) back({ gmail: 'erreur', raison: 'annule' });
	const code = url.searchParams.get('code');
	if (!code) back({ gmail: 'erreur', raison: 'incomplet' });

	let connexion: GmailConnexion;
	try {
		connexion = await connecterGmail(code, `${url.origin}${url.pathname}`, displayName(tresorier));
	} catch (err) {
		// gmail.ts already logged the detail.
		if (err instanceof GmailUnavailableError) back({ gmail: 'erreur', raison: 'indisponible' });
		if (err instanceof GmailRequestError) back({ gmail: 'erreur', raison: 'refuse' });
		throw err;
	}
	await logAuditEvent({ sub: tresorier.sub, label: displayName(tresorier) }, 'admin', 'compta.gmail.connect', {}, {
		email: connexion.email
	});
	back({ gmail: 'ok' });
	// `back` always throws (redirect); this keeps the handler's return type honest.
	return new Response(null, { status: 204 });
};
