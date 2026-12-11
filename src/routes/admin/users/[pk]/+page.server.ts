import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import {
	getUserProfile,
	updateUserProfile,
	PROFILE_ATTRIBUTE_FIELDS,
	getTrombinoscopeOptin,
	updateTrombinoscopeOptin,
	optinFromFormData,
	getTrombinoscopeTag,
	updateTrombinoscopeTag,
	getUserGroups,
	HEX_COLOR_RE,
	getEmergencyContacts,
	updateEmergencyContacts,
	MAX_EMERGENCY_CONTACTS,
	getRfidUid,
	TAG_EXTENDED_MAX_LENGTH,
	regenerateRfidUid,
	listMfaDevices,
	getMemberSince,
	updateMemberSince
} from '$lib/server/authentikAdmin';
import { lookupMattermostUsername, buildMattermostDmUrl } from '$lib/server/mattermost';
import {
	validateProfileSubmission,
	validateEmergencyContactsSubmission,
	validateTrombiEmail
} from '$lib/server/profileValidation';
import { requireAdmin, requireAdminUser } from '$lib/server/auth';
import { deleteAvatar, hasUploadedAvatar } from '$lib/server/avatars';
import { logAuditEvent } from '$lib/server/auditLog';
import { displayName } from '$lib/types';
import { findTiersByAuthentikPk } from '$lib/server/compta/tiers';
import { createAbsence, deleteAbsence, listAbsences, type Absence } from '$lib/server/compta/absences';
import { absenceFromForm, membreDepuisFromForm } from '$lib/server/compta/absencesValidation';

// "2026-04" for the audit and the page: the last month an absence covers, not its exclusive end.
const moisIso = (d: Date) => d.toISOString().slice(0, 7);
const dernierMois = (fin: Date) => moisIso(new Date(Date.UTC(fin.getUTCFullYear(), fin.getUTCMonth() - 1, 1)));

// Months the member was away, from their compta tiers. `null`: the database couldn't be read, kept
// apart from "no tiers yet" (`tiers: false`) and from "no absence" (an empty list).
async function absencesDuMembre(pk: number): Promise<{ tiers: boolean; absences: { id: number; debut: string; fin: string; motif: string | null }[] } | null> {
	try {
		const tiers = await findTiersByAuthentikPk(pk);
		if (!tiers) return { tiers: false, absences: [] };
		const absences = await listAbsences(tiers.id);
		return { tiers: true, absences: absences.map((a: Absence) => ({ id: a.id, debut: moisIso(a.debut), fin: dernierMois(a.fin), motif: a.motif })) };
	} catch (err) {
		console.error('absences: lecture impossible', err);
		return null;
	}
}

function resolvePk(paramPk: string): number {
	const pk = Number(paramPk);
	if (!Number.isInteger(pk) || pk <= 0) {
		error(404, 'Membre introuvable.');
	}
	return pk;
}

export const load: PageServerLoad = async ({ params, locals }) => {
	requireAdmin(locals);
	const pk = resolvePk(params.pk);

	const [profile, optin, tag, groups, emergencyContacts, rfidUid, mfaDevices, membreDepuis] = await Promise.all([
		getUserProfile(pk).catch(() => null),
		getTrombinoscopeOptin(pk),
		getTrombinoscopeTag(pk),
		// Best-effort, same reasoning as getUserProfile's .catch() above — a transient Authentik
		// hiccup on this specific call shouldn't 500 the whole edit page (profile, visibility, tag
		// all fail together via Promise.all) just because the Permissions section couldn't load.
		// null (not []) on failure — "couldn't check" must stay distinguishable from "genuinely no
		// groups", the two read very differently to an admin looking at someone's access.
		getUserGroups(pk).catch(() => null),
		// Same reasoning — an admin seeing "aucun contact" during an actual emergency must never be
		// a fetch hiccup in disguise, see feedback_distinguish-fetch-failure-from-empty.
		getEmergencyContacts(pk).catch(() => null),
		// getRfidUid's own return already uses `null` to mean "no badge assigned" — that's a
		// legitimate, distinct value from a fetch failure, so the failure case is `undefined` here
		// rather than reusing `null` and collapsing the two meanings together.
		getRfidUid(pk).catch(() => undefined),
		// Same reasoning — null (not []) on failure, so "couldn't check" never reads as "no MFA".
		listMfaDevices(pk).catch(() => null),
		// `undefined` on failure: `null` already means "no date set".
		getMemberSince(pk).catch(() => undefined)
	]);
	if (!profile) {
		error(404, 'Membre introuvable.');
	}

	// Admin-only: shown regardless of the member's own "Pseudo Chat" opt-in on the
	// trombinoscope — this is an internal tool to reach a member for oral/email requests, not
	// the public directory, so it isn't gated by the same consent. `unavailable` stays
	// distinguishable from "no linked account" — see feedback_distinguish-fetch-failure-from-empty.
	const [mattermost, absences] = await Promise.all([lookupMattermostUsername(profile.email), absencesDuMembre(pk)]);
	const mattermostDmUrl = mattermost.username ? buildMattermostDmUrl(mattermost.username) : null;

	return {
		pk,
		profile,
		fields: PROFILE_ATTRIBUTE_FIELDS,
		optin,
		tag,
		mattermostUsername: mattermost.username,
		mattermostUnavailable: mattermost.unavailable,
		mattermostDmUrl,
		groups,
		emergencyContacts,
		maxEmergencyContacts: MAX_EMERGENCY_CONTACTS,
		rfidUid,
		// Distinct device types only (e.g. "Application TOTP, Codes de secours"): which kinds of MFA
		// the member has matters here, not how many of each.
		mfaTypes: mfaDevices ? [...new Set(mfaDevices.map((device) => device.type))] : null,
		hasLocalAvatar: hasUploadedAvatar(profile.email),
		membreDepuis,
		absences
	};
};

export const actions: Actions = {
	updateProfile: async ({ request, params, locals }) => {
		const admin = requireAdminUser(locals);

		const pk = resolvePk(params.pk);
		const result = validateProfileSubmission(await request.formData());

		if (!result.ok) {
			return fail(400, {
				error: result.error,
				firstName: result.firstName,
				lastName: result.lastName,
				attributes: result.attributes
			});
		}

		// before/after come from updateUserProfile()'s own internal read, not a separate call here
		// — see the member-facing version of this same fix (src/routes/profile/+page.server.ts).
		const mutation = await updateUserProfile(pk, { name: result.name, attributes: result.attributes });

		if (mutation.changed) {
			await logAuditEvent(
				{ sub: admin.sub, label: displayName(admin) },
				'admin',
				'profile.update',
				{ pk },
				{ before: mutation.before, after: mutation.after }
			);
		}

		return {
			success: true,
			changed: mutation.changed,
			firstName: result.firstName,
			lastName: result.lastName,
			attributes: result.attributes
		};
	},

	// Lets an admin set another member's trombinoscope visibility on their behalf (oral/email
	// requests) — same read-merge-write helper as the member-facing form, but the target pk comes
	// from the trusted route param, never from form data.
	updateOptin: async ({ request, params, locals }) => {
		const admin = requireAdminUser(locals);

		const pk = resolvePk(params.pk);
		const formData = await request.formData();
		const optin = optinFromFormData(formData);

		const trombiEmailResult = validateTrombiEmail(optin.trombiEmail);
		if (!trombiEmailResult.ok) {
			return fail(400, { optinError: trombiEmailResult.error, optin });
		}
		optin.trombiEmail = trombiEmailResult.value;

		let mutation;
		try {
			mutation = await updateTrombinoscopeOptin(pk, optin);
		} catch {
			return fail(500, { optinError: "La sauvegarde de la visibilité a échoué, réessaie." });
		}

		await logAuditEvent(
			{ sub: admin.sub, label: displayName(admin) },
			'admin',
			'trombinoscope.optin.update',
			{ pk },
			{ before: mutation.before, after: mutation.after }
		);

		return { optinSuccess: true, optin };
	},

	// Admin-only role label (e.g. "Prés. CA") + badge color shown on the trombinoscope —
	// never edited by the member themselves, see TrombinoscopeTag.
	updateTag: async ({ request, params, locals }) => {
		const admin = requireAdminUser(locals);

		const pk = resolvePk(params.pk);
		const formData = await request.formData();
		const tag = String(formData.get('tag') ?? '').trim();
		const tagExtended = String(formData.get('tagExtended') ?? '').trim();
		const tagColor = String(formData.get('tagColor') ?? '')
			.trim()
			.replace(/^#/, '')
			.toLowerCase();

		if (tagColor && !HEX_COLOR_RE.test(tagColor)) {
			return fail(400, {
				tagError: 'Couleur invalide (format attendu : 6 caractères hexadécimaux, ex. ffd800).',
				tag,
				tagColor,
				tagExtended
			});
		}
		if (tagExtended.length > TAG_EXTENDED_MAX_LENGTH) {
			return fail(400, {
				tagError: `Le rôle étendu ne peut pas dépasser ${TAG_EXTENDED_MAX_LENGTH} caractères.`,
				tag,
				tagColor,
				tagExtended
			});
		}

		let mutation;
		try {
			mutation = await updateTrombinoscopeTag(pk, {
				tag: tag || null,
				tagColor: tagColor || null,
				tagExtended: tagExtended || null
			});
		} catch {
			return fail(500, { tagError: 'La sauvegarde du rôle a échoué, réessaie.', tag, tagColor, tagExtended });
		}

		await logAuditEvent(
			{ sub: admin.sub, label: displayName(admin) },
			'admin',
			'trombinoscope.tag.update',
			{ pk },
			{ before: mutation.before, after: mutation.after }
		);

		return { tagSuccess: true, tag, tagColor, tagExtended };
	},

	updateEmergencyContacts: async ({ request, params, locals }) => {
		const admin = requireAdminUser(locals);

		const pk = resolvePk(params.pk);
		const result = validateEmergencyContactsSubmission(await request.formData());

		if (!result.ok) {
			return fail(400, { emergencyContactsError: result.error, emergencyContacts: result.contacts });
		}

		let mutation;
		try {
			mutation = await updateEmergencyContacts(pk, result.contacts);
		} catch {
			return fail(500, {
				emergencyContactsError: "La sauvegarde des contacts d'urgence a échoué, réessaie.",
				emergencyContacts: result.contacts
			});
		}

		// Deliberately not logging the contacts themselves (names/phone numbers of third parties,
		// not even the member's own data) — just how many entries there were and how many there are
		// now. Same stricter-than-usual posture as the rest of this feature's admin-only visibility
		// rule.
		await logAuditEvent(
			{ sub: admin.sub, label: displayName(admin) },
			'admin',
			'emergencyContacts.update',
			{ pk },
			{ before: { contactCount: mutation.before.length }, after: { contactCount: mutation.after.length } }
		);

		return { emergencyContactsSuccess: true, emergencyContacts: result.contacts };
	},

	// Lets an admin force-regenerate a member's badge on their behalf (lost/stolen/unreachable
	// member) — the confirmation checkbox is enforced here, not just on the client: an admin
	// action invalidating someone else's physical-access credential is higher-stakes than the
	// member's own /badge regenerate (which exempts a first-ever badge, nothing to lose there —
	// this page always shows the warning, so it's always required here too).
	regenerateRfid: async ({ request, params, locals }) => {
		const admin = requireAdminUser(locals);
		const pk = resolvePk(params.pk);

		const formData = await request.formData();
		if (!formData.has('confirmRegenerate')) {
			return fail(400, { rfidError: 'Confirmation requise.' });
		}

		await regenerateRfidUid(pk);

		// Deliberately no UUID in `details` — same posture as the member's own /badge regenerate
		// action: a live physical-access credential is too sensitive to duplicate into the log.
		await logAuditEvent({ sub: admin.sub, label: displayName(admin) }, 'admin', 'badge.regenerate', { pk });

		return { rfidRegenerated: true };
	},

	// From when the member owes a cotisation: theirs, an Authentik attribute (not their compta tiers).
	setMembreDepuis: async ({ request, params, locals }) => {
		const admin = requireAdminUser(locals);
		const pk = resolvePk(params.pk);
		const parsed = membreDepuisFromForm(await request.formData());
		if (!parsed.ok) return fail(400, { absenceError: parsed.error });
		let mutation;
		try {
			mutation = await updateMemberSince(pk, parsed.date);
		} catch (err) {
			console.error('membre depuis: enregistrement impossible', err);
			return fail(500, { absenceError: 'L’enregistrement de la date a échoué, réessaie.' });
		}
		if (mutation.changed) {
			await logAuditEvent({ sub: admin.sub, label: displayName(admin) }, 'admin', 'membre.depuis.update', { pk }, {
				before: { membreDepuis: mutation.before },
				after: { membreDepuis: mutation.after }
			});
		}
		return { membreDepuisSaved: true };
	},

	// Months a member was away: no cotisation is owed for them (grilleCotisations.ts). Admins only,
	// not the treasury: whether someone was around is a membership matter.
	addAbsence: async ({ request, params, locals }) => {
		const admin = requireAdminUser(locals);
		const pk = resolvePk(params.pk);
		const parsed = absenceFromForm(await request.formData());
		if (!parsed.ok) return fail(400, { absenceError: parsed.error });
		const tiers = await findTiersByAuthentikPk(pk);
		if (!tiers) return fail(400, { absenceError: 'Ce membre n’a pas encore de fiche dans la comptabilité.' });
		const absence = await createAbsence({ tiersId: tiers.id, debut: parsed.debut, fin: parsed.fin, motif: parsed.motif }, admin.sub);
		// The months only: the reason may be private, and the log is read by every admin and the member.
		await logAuditEvent({ sub: admin.sub, label: displayName(admin) }, 'admin', 'compta.absence.create', { pk }, {
			after: { debut: moisIso(absence.debut), fin: dernierMois(absence.fin) }
		});
		return { absenceAdded: true };
	},

	deleteAbsence: async ({ request, params, locals }) => {
		const admin = requireAdminUser(locals);
		const pk = resolvePk(params.pk);
		const id = Number((await request.formData()).get('id'));
		const tiers = await findTiersByAuthentikPk(pk);
		if (!tiers || !Number.isInteger(id)) return fail(400, { absenceError: 'Absence introuvable.' });
		const absence = await deleteAbsence(tiers.id, id);
		if (!absence) return fail(404, { absenceError: 'Absence introuvable.' });
		await logAuditEvent({ sub: admin.sub, label: displayName(admin) }, 'admin', 'compta.absence.delete', { pk }, {
			before: { debut: moisIso(absence.debut), fin: dernierMois(absence.fin) }
		});
		return { absenceDeleted: true };
	},

	// Moderation: removes a member's uploaded photo (they fall back to their generated initials). Admins can
	// only remove, never upload on someone's behalf — the photo is the member's own choice.
	deleteAvatar: async ({ params, locals }) => {
		const admin = requireAdminUser(locals);
		const pk = resolvePk(params.pk);
		const profile = await getUserProfile(pk);
		if (deleteAvatar(profile.email)) {
			await logAuditEvent({ sub: admin.sub, label: displayName(admin) }, 'admin', 'avatar.delete', { pk });
		}
		return { avatarDeleted: true };
	}
};
