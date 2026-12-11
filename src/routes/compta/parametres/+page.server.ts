import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireTresorierUser } from '$lib/server/auth';
import { getComptaSettings, updateComptaSettings, type ComptaSettings } from '$lib/server/compta/settings';
import { isValidIban, normalizeIban } from '$lib/server/bankValidation';
import { deconnecterGmail, getGmailConnexion, GmailError, gmailAuthUrl, isGmailClientConfigured } from '$lib/server/compta/gmail';
import { generateState } from '$lib/server/pkce';
import { setGmailOAuthStateCookie } from '$lib/server/session';
import { COMPTA_EVENEMENTS, isMattermostBotConfigured, type ComptaEvenement } from '$lib/server/compta/comptaNotifications';
import { getSetting, setSetting, SETTING_KEYS } from '$lib/server/appSettings';
import { logAuditEvent } from '$lib/server/auditLog';
import { aChange, changement, vueParametres } from '$lib/server/compta/auditVues';
import { displayName } from '$lib/types';

const GMAIL_CALLBACK_PATH = '/compta/parametres/gmail/callback';

// "doccle.be, Doccle.com " → "doccle.be, doccle.com"; null when a piece isn't a domain name.
function normalizeDomaines(raw: string): string | null {
	const domaines = raw
		.split(/[\s,;]+/)
		.map((d) => d.trim().toLowerCase().replace(/^@/, ''))
		.filter(Boolean);
	if (domaines.length === 0) return null;
	if (!domaines.every((d) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d))) return null;
	return [...new Set(domaines)].join(', ');
}

// Mattermost channel ids are 26 lowercase alphanumerics.
const CHANNEL_ID_RE = /^[a-z0-9]{26}$/;
const EVENEMENTS = Object.keys(COMPTA_EVENEMENTS) as ComptaEvenement[];

// What the Gmail callback reports (`raison` in the URL), as the page says it. Anything else in
// the URL is ignored: the page never shows text it didn't write.
const GMAIL_RAISONS: Record<string, string> = {
	expire: 'La demande a expiré : recommence la connexion.',
	annule: 'Connexion annulée : la boîte n’a pas été connectée.',
	incomplet: 'Google n’a pas terminé la connexion : recommence.',
	refuse: 'Google a refusé l’accès, ou une autorisation n’a pas été cochée : recommence en autorisant l’envoi et la lecture.',
	indisponible: 'Google ne répond pas pour le moment : réessaie dans quelques minutes.'
};
const GMAIL_ERREUR = 'La boîte Gmail n’a pas pu être connectée : recommence.';

// The settings page saves one block at a time; each block owns these fields, and saving it
// leaves the others as they are.
type Bloc = 'adhesions' | 'factures' | 'rappels' | 'reception';
const BLOCS: Bloc[] = ['adhesions', 'factures', 'rappels', 'reception'];

const joursValides = (n: number) => Number.isInteger(n) && n >= 0 && n <= 365;

// The block's fields from the form, validated; an error message otherwise.
function lireBloc(bloc: Bloc, formData: FormData): { ok: true; values: Partial<ComptaSettings> } | { ok: false; error: string; values: Partial<ComptaSettings> } {
	const str = (key: string) => String(formData.get(key) ?? '').trim();
	switch (bloc) {
		case 'adhesions': {
			const values = {
				delaiGraceJours: Number(formData.get('delaiGraceJours')),
				desactivationAuto: formData.has('desactivationAuto'),
				rappelCotisationAuto: formData.has('rappelCotisationAuto')
			};
			if (!joursValides(values.delaiGraceJours)) return { ok: false, error: 'Délai de grâce invalide (0 à 365 jours).', values };
			return { ok: true, values };
		}
		case 'factures': {
			const values = {
				emetteurNom: str('emetteurNom'),
				emetteurAdresse: str('emetteurAdresse'),
				emetteurNumeroEntreprise: str('emetteurNumeroEntreprise'),
				emetteurEmail: str('emetteurEmail'),
				emetteurIban: normalizeIban(str('emetteurIban')),
				emetteurTelephone: str('emetteurTelephone'),
				emetteurSite: str('emetteurSite'),
				emetteurBanque: str('emetteurBanque'),
				emetteurBic: str('emetteurBic').replace(/\s+/g, '').toUpperCase(),
				mentionTva: str('mentionTva'),
				delaiPaiementJours: Number(formData.get('delaiPaiementJours'))
			};
			if (!values.emetteurNom) return { ok: false, error: 'Le nom de l’émetteur est obligatoire.', values };
			// Printed on every invoice, which a Belgian invoice must carry (factures.ts, verifierEmission).
			if (!values.emetteurAdresse) return { ok: false, error: 'L’adresse de l’émetteur est obligatoire.', values };
			if (values.emetteurIban && !isValidIban(values.emetteurIban)) return { ok: false, error: 'IBAN invalide (vérifie le numéro).', values };
			// ISO 9362: 4 letters (bank), 2 (country), 2 letters or digits (place), optionally 3 more (branch).
			if (values.emetteurBic && !/^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(values.emetteurBic)) {
				return { ok: false, error: 'Code BIC invalide (8 ou 11 caractères, ex. GKCCBEBB).', values };
			}
			if (!joursValides(values.delaiPaiementJours)) return { ok: false, error: 'Délai de paiement invalide (0 à 365 jours).', values };
			if (!values.mentionTva) return { ok: false, error: 'La mention TVA est obligatoire sur les factures.', values };
			return { ok: true, values };
		}
		case 'rappels': {
			const values = { rappelDelaiJours: Number(formData.get('rappelDelaiJours')) };
			if (!joursValides(values.rappelDelaiJours)) return { ok: false, error: 'Délai de rappel invalide (0 à 365 jours).', values };
			return { ok: true, values };
		}
		case 'reception': {
			const values = { receptionDomaines: str('receptionDomaines'), receptionAuto: formData.has('receptionAuto') };
			const domaines = normalizeDomaines(values.receptionDomaines);
			if (!domaines) return { ok: false, error: 'Domaines d’expéditeur invalides (ex. : doccle.be).', values };
			return { ok: true, values: { ...values, receptionDomaines: domaines } };
		}
	}
}

async function loadNotifications() {
	const actifs = await Promise.all(EVENEMENTS.map(async (e) => (await getSetting(COMPTA_EVENEMENTS[e].key)) === 'true'));
	return {
		botConfigured: isMattermostBotConfigured(),
		channel: (await getSetting(SETTING_KEYS.comptaChannel)) ?? '',
		evenements: EVENEMENTS.map((e, i) => ({ id: e, label: COMPTA_EVENEMENTS[e].label, actif: actifs[i] }))
	};
}

export const load: PageServerLoad = async ({ url }) => {
	const clientConfigured = isGmailClientConfigured();
	const resultat = url.searchParams.get('gmail');
	const raison = url.searchParams.get('raison') ?? '';
	return {
		settings: await getComptaSettings(),
		notifications: await loadNotifications(),
		gmail: {
			clientConfigured,
			connexion: clientConfigured ? await getGmailConnexion() : null,
			redirectUri: `${url.origin}${GMAIL_CALLBACK_PATH}`,
			// Outcome of the consent flow, set by the callback.
			resultat: resultat === 'ok' || resultat === 'erreur' ? resultat : null,
			erreur: resultat === 'erreur' ? (GMAIL_RAISONS[raison] ?? GMAIL_ERREUR) : null
		}
	};
};

export const actions: Actions = {
	update: async ({ request, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const formData = await request.formData();
		const bloc = BLOCS.find((b) => b === formData.get('bloc'));
		if (!bloc) return fail(400, { error: 'Bloc de paramètres inconnu : recharge la page.', bloc: null });

		const avant = await getComptaSettings();
		const lu = lireBloc(bloc, formData);
		if (!lu.ok) return fail(400, { error: lu.error, bloc, values: { ...avant, ...lu.values } });

		const apres: ComptaSettings = { ...avant, ...lu.values };
		const c = changement(vueParametres(avant), vueParametres(apres));
		if (!aChange(c)) return { success: true, bloc, values: apres };
		await updateComptaSettings(apres);
		// updateComptaSettings returns nothing: what it wrote is `apres`, whole.
		await logAuditEvent({ sub: tresorier.sub, label: displayName(tresorier) }, 'admin', 'compta.settings.update', {}, c);
		return { success: true, bloc, values: apres };
	},

	notifications: async ({ request, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const formData = await request.formData();
		const channel = String(formData.get('channel') ?? '').trim();
		if (channel && !CHANNEL_ID_RE.test(channel)) {
			return fail(400, { error: 'Identifiant de canal invalide : 26 caractères, visibles dans « Afficher les infos » du canal.', bloc: 'notifications' as const });
		}
		const avant = await loadNotifications();
		const apres: Record<string, boolean> = Object.fromEntries(EVENEMENTS.map((e) => [e, formData.has(e)]));
		const before = { canal: avant.channel || null, ...Object.fromEntries(avant.evenements.map((e) => [e.label, e.actif ? 'oui' : 'non'])) };
		const after = { canal: channel || null, ...Object.fromEntries(EVENEMENTS.map((e) => [COMPTA_EVENEMENTS[e].label, apres[e] ? 'oui' : 'non'])) };
		if (!aChange({ before, after })) return { success: true, bloc: 'notifications' as const };
		// One write per setting: appSettings' setSetting takes no transaction. Only what changed is
		// written, so a failure halfway leaves the rest as it was.
		for (const e of avant.evenements) {
			if (e.actif !== apres[e.id]) await setSetting(COMPTA_EVENEMENTS[e.id].key, apres[e.id] ? 'true' : null);
		}
		if ((avant.channel || null) !== (channel || null)) await setSetting(SETTING_KEYS.comptaChannel, channel || null);
		// Each event by its label, on or off, like the settings page shows them.
		await logAuditEvent({ sub: tresorier.sub, label: displayName(tresorier) }, 'admin', 'compta.notifications.update', {}, { before, after });
		return { success: true, bloc: 'notifications' as const };
	},

	// Sends the treasurer to Google's consent screen; the callback route stores the access.
	connecterGmail: async ({ locals, cookies, url }) => {
		requireTresorierUser(locals);
		let target: string;
		try {
			const state = generateState();
			target = gmailAuthUrl(`${url.origin}${GMAIL_CALLBACK_PATH}`, state);
			setGmailOAuthStateCookie(cookies, state);
		} catch (err) {
			// Only the missing OAuth client can fail here; its message says to warn an admin.
			if (err instanceof GmailError) return fail(400, { error: err.message, bloc: 'gmail' as const });
			throw err;
		}
		redirect(303, target);
	},

	deconnecterGmail: async ({ locals }) => {
		const tresorier = requireTresorierUser(locals);
		const email = await deconnecterGmail();
		// Nothing was connected: nothing changed.
		if (email !== null) {
			await logAuditEvent({ sub: tresorier.sub, label: displayName(tresorier) }, 'admin', 'compta.gmail.disconnect', {}, { email });
		}
		return { success: true, bloc: 'gmail' as const, gmailDeconnecte: true };
	}
};
