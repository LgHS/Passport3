import { beforeEach, describe, expect, it, vi } from 'vitest';

// What the audit log must never hold, whichever action writes to it: third parties' contact
// details, a live physical-access credential, or what a declaration says. The audit log is read by
// every admin, and by the member on their own /profile.
const CONTACT = { name: 'Jeanne Secret', phone: '32471234567', relation: 'Mère' };
const RFID_UUID = '6f1c2a4e-9b7d-4c3a-8e21-0d5f7a9b1c34';
const INCIDENT_SECRETS = ['Entaille profonde', 'Bob Blessé', 'compresses stériles', 'Carol Témoin', 'découpeuse laser'];

const audit = vi.fn(async (..._args: unknown[]) => {});
vi.mock('$lib/server/auditLog', () => ({ logAuditEvent: audit, listAuditEventsForTarget: async () => [] }));
vi.mock('$env/dynamic/public', () => ({ env: { PUBLIC_AUTHENTIK_ADMIN_GROUP: 'Passport Admin' } }));

// Authentik: the calls these actions make, returning what a real one would — the UUID in clear.
vi.mock('$lib/server/authentikAdmin', async (importOriginal) => ({
	...(await importOriginal<object>()),
	updateEmergencyContacts: async (_pk: number, contacts: unknown[]) => ({ before: [CONTACT], after: contacts }),
	getRfidUid: async () => RFID_UUID,
	regenerateRfidUid: async () => RFID_UUID
}));
vi.mock('$lib/server/incidents', () => ({ createIncident: async () => 4 }));
const MOTIF_ABSENCE = 'Hospitalisation longue';
vi.mock('$lib/server/compta/tiers', async (importOriginal) => ({
	...(await importOriginal<object>()),
	findTiersByAuthentikPk: async () => ({ id: 3 })
}));
vi.mock('$lib/server/compta/absences', () => ({
	createAbsence: async (input: { tiersId: number; debut: Date; fin: Date; motif: string | null }) => ({ id: 1, ...input, createdBy: '1' }),
	deleteAbsence: async () => null,
	listAbsences: async () => []
}));
vi.mock('$lib/server/incidentPhotos', () => ({
	validateIncidentPhotos: async () => ({ ok: true, photos: [] }),
	saveIncidentPhotos: () => {}
}));

const member = { sub: '12', name: 'Ana Membre', preferred_username: 'ana', groups: ['Membres'] };
const admin = { sub: '1', name: 'Admin', preferred_username: 'admin', groups: ['Passport Admin'] };

function form(fields: [string, string][]): Request {
	const data = new FormData();
	for (const [k, v] of fields) data.append(k, v);
	return new Request('http://localhost/', { method: 'POST', body: data });
}

// Everything the action handed to the audit log, as one string.
const logged = () => JSON.stringify(audit.mock.calls);

type Action = (event: unknown) => Promise<unknown>;
const run = (action: unknown, event: Record<string, unknown>) => (action as Action)(event);

beforeEach(() => audit.mockClear());

describe("journal d'audit : contacts d'urgence", () => {
	const contactsForm = () =>
		form([
			['name[]', CONTACT.name],
			['phone[]', CONTACT.phone],
			['relation[]', CONTACT.relation]
		]);

	it("le membre qui modifie les siens : seulement le nombre de contacts", async () => {
		const { actions } = await import('../src/routes/profile/+page.server');
		await run(actions.updateEmergencyContacts, { request: contactsForm(), locals: { user: member } });
		expect(audit).toHaveBeenCalledOnce();
		for (const secret of Object.values(CONTACT)) expect(logged()).not.toContain(secret);
		expect(logged()).toContain('contactCount');
	});

	it("un admin qui modifie ceux d'un membre : seulement le nombre de contacts", async () => {
		const { actions } = await import('../src/routes/admin/users/[pk]/+page.server');
		await run(actions.updateEmergencyContacts, {
			request: contactsForm(),
			params: { pk: '12' },
			locals: { user: admin }
		});
		expect(audit).toHaveBeenCalledOnce();
		for (const secret of Object.values(CONTACT)) expect(logged()).not.toContain(secret);
	});
});

describe("journal d'audit : badge RFID", () => {
	it('le membre qui régénère son badge : jamais l’UUID', async () => {
		const { actions } = await import('../src/routes/badge/+page.server');
		await run(actions.regenerate, { request: form([['confirmRegenerate', 'yes']]), locals: { user: member } });
		expect(audit).toHaveBeenCalledOnce();
		expect(logged()).not.toContain(RFID_UUID);
	});

	it("un admin qui régénère celui d'un membre : jamais l’UUID", async () => {
		const { actions } = await import('../src/routes/admin/users/[pk]/+page.server');
		await run(actions.regenerateRfid, {
			request: form([['confirmRegenerate', 'yes']]),
			params: { pk: '12' },
			locals: { user: admin }
		});
		expect(audit).toHaveBeenCalledOnce();
		expect(logged()).not.toContain(RFID_UUID);
	});
});

describe("journal d'audit : absence d'un membre", () => {
	it('seulement les mois, jamais le motif', async () => {
		const { actions } = await import('../src/routes/admin/users/[pk]/+page.server');
		await run(actions.addAbsence, {
			request: form([['debut', '2026-04'], ['fin', '2026-06'], ['motif', MOTIF_ABSENCE]]),
			params: { pk: '12' },
			locals: { user: admin }
		});
		expect(audit).toHaveBeenCalledOnce();
		expect(logged()).not.toContain(MOTIF_ABSENCE);
		expect(logged()).toContain('2026-06');
	});
});

describe("journal d'audit : déclaration d'incident", () => {
	it('seulement le numéro, le type et le nombre de photos', async () => {
		const { actions } = await import('../src/routes/incidents/+page.server');
		await run(actions.create, {
			request: form([
				['kind', 'accident'],
				['occurredAt', '2026-09-01T10:00'],
				['people', 'Bob Blessé'],
				['witnesses', 'Carol Témoin'],
				['equipment', 'découpeuse laser'],
				['description', 'Entaille profonde à la main gauche'],
				['firstAidUsed', 'on'],
				['firstAidDetails', 'compresses stériles'],
				['certified', 'on']
			]),
			locals: { user: member }
		});
		expect(audit).toHaveBeenCalledOnce();
		const details = audit.mock.calls[0][4];
		expect(details).toEqual({ incidentId: 4, kind: 'accident', photos: 0 });
		for (const secret of INCIDENT_SECRETS) expect(logged()).not.toContain(secret);
	});
});

// The treasury's audit entries are built from these views (src/lib/server/compta/auditVues.ts):
// the audit is read by every admin, who isn't necessarily the treasury, so a view keeps neither a
// full IBAN nor contact details nor free text.
describe('compta', () => {
	const IBAN = 'BE71 0961 2345 6769';
	const SECRETS = ['096123456', 'alice@exemple.test', '+32470000000', 'Rue Haute 5', 'Paie toujours en retard', 'Remboursement Alice', 'REMB ALICE'];

	it('keeps no IBAN in clear, no contact details and no free text in any view', async () => {
		const v = await import('$lib/server/compta/auditVues');
		const day = new Date('2026-03-01T00:00:00Z');
		const vues = [
			v.vueTiers({
				nature: 'personne_physique', nom: 'Martin', prenom: 'Alice', email: 'alice@exemple.test', telephone: '+32470000000',
				adresse: 'Rue Haute 5', codePostal: '4000', ville: 'Liège', pays: 'BE', numeroEntreprise: null, iban: IBAN,
				exempteCotisation: false, estClient: false, estFournisseur: false, actif: true, notes: 'Paie toujours en retard'
			}),
			v.vueCompte({ type: 'banque', nom: 'Belfius', iban: IBAN, soldeOuverture: 0, dateOuverture: day, actif: true }),
			v.vueMouvement(
				{ compteId: 1, dateValeur: day, montant: 20, libelle: 'REMB ALICE', contrepartieNom: 'Alice Martin', contrepartieIban: IBAN, communication: 'Remboursement Alice' },
				'Belfius'
			),
			v.vueCotisation({ type: 'libre', debut: day, fin: day, montant: 10, sieges: 1, statut: 'active', payeLe: null, note: 'Paie toujours en retard' }),
			v.vueNoteDeFrais({ tiersNom: 'Alice Martin', date: day, libelle: 'Filament', montant: 12, statut: 'refusee', motif: 'Paie toujours en retard' })
		];
		const all = JSON.stringify(vues);
		for (const secret of SECRETS) expect(all).not.toContain(secret);
		expect(all).toContain('••••6769');
	});
});
