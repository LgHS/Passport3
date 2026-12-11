import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// Against a real Postgres: numbering, allocations and the invoice → cotisation cycle are rules held
// by SQL (locks, upserts, transactions), which a mocked database would only pretend to check.
//
// Runs only when a dedicated test database is configured, and only one whose name ends in `_test`:
// the schema is dropped and rebuilt from the migrations at the start. Locally:
//   docker run -d --name passport-test-pg -e POSTGRES_USER=passport -e POSTGRES_PASSWORD=test \
//     -e POSTGRES_DB=passport_test -p 55432:5432 postgres:17-alpine
//   TEST_POSTGRES_PORT=55432 TEST_POSTGRES_DB=passport_test TEST_POSTGRES_USER=passport \
//     TEST_POSTGRES_PASSWORD=test pnpm test
const target = {
	host: process.env.TEST_POSTGRES_HOST || 'localhost',
	port: Number(process.env.TEST_POSTGRES_PORT) || 5432,
	database: process.env.TEST_POSTGRES_DB ?? '',
	user: process.env.TEST_POSTGRES_USER,
	password: process.env.TEST_POSTGRES_PASSWORD
};
const enabled = target.database.endsWith('_test');

vi.mock('$env/dynamic/private', () => ({
	env: {
		POSTGRES_HOST: process.env.TEST_POSTGRES_HOST || 'localhost',
		POSTGRES_PORT: process.env.TEST_POSTGRES_PORT || '5432',
		POSTGRES_DB: process.env.TEST_POSTGRES_DB,
		POSTGRES_USER: process.env.TEST_POSTGRES_USER,
		POSTGRES_PASSWORD: process.env.TEST_POSTGRES_PASSWORD,
		DATA_DIR: mkdtempSync(join(tmpdir(), 'passport-compta-'))
	}
}));

const { closeDb, getDb } = await import('$lib/server/db');
const { migrations, runMigrations } = await import('$lib/server/migrations');
const { createTiers } = await import('$lib/server/compta/tiers');
const { createFacture, definirCategories, emettreNoteDeCredit, getFacture, lignesACrediter, listNotesDeCreditDe, resteDu, updateFacture, validerFacture, FactureError } = await import('$lib/server/compta/factures');
const { autoLettrer, ciblesDesMouvements, createCompte, createMouvement, creerCotisationLibre, delettrer, getMouvement, lettrer, mouvementsDes, BanqueError } = await import('$lib/server/compta/banque');
const { createAbonnement, createCotisation, listCotisations } = await import('$lib/server/compta/cotisations');
const { issueDueInvoices } = await import('$lib/server/compta/factureScheduler');
const { envoyerRappelsCotisation } = await import('$lib/server/compta/rappelsCotisation');
const { getComptaSettings, updateComptaSettings } = await import('$lib/server/compta/settings');
const { importDolibarr } = await import('$lib/server/compta/importDolibarr');
const { chargerPassport, comparer } = await import('$lib/server/compta/controleDolibarr');
const { getHistoriquePaiements } = await import('$lib/server/compta/paiements');
const { ensureTiersForUser } = await import('$lib/server/compta/tiersCompte');
const { synchroniserComptes } = await import('$lib/server/compta/synchroComptes');
const { ajouterNote, listJournal, NoteError } = await import('$lib/server/compta/factureJournal');
const { brusselsToday, addUTCDays } = await import('$lib/server/compta/dates');
const { getJournal } = await import('$lib/server/compta/journal');
const { createBien, createGarantie, getGarantie, ajouterEvenement } = await import('$lib/server/compta/biens');
const { mouvementsALettrer } = await import('$lib/server/compta/aLettrer');
const { createAbsence } = await import('$lib/server/compta/absences');
const { getSituationForTiers } = await import('$lib/server/compta/cotisations');
const { updateTiers, getTiers } = await import('$lib/server/compta/tiers');
type DonneesDolibarr = import('$lib/server/compta/importDolibarr').DonneesDolibarr;

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

// Dolibarr dates are epoch seconds; noon UTC is the same calendar day in Brussels all year round.
const epoch = (d: Date) => Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12) / 1000);

// A small but complete Dolibarr: members in order, in grace and expired, a company member with its
// contact, an honorary member, a plain client, an issued and a received invoice, a bank account with
// its opening balance. Relative to today, so the "in order" check has something to compare.
function dolibarrDeTest(): DonneesDolibarr {
	const today = brusselsToday();
	const rel = (days: number) => epoch(addUTCDays(today, days));
	return {
		types: [
			{ id: 1, label: 'Membre', subscriptionRequired: true },
			{ id: 2, label: 'Membre d’honneur', subscriptionRequired: false }
		],
		members: [
			{ id: 101, statut: 1, morphy: 'phy', typeid: 1, firstname: 'Alice', lastname: 'Martin', email: 'alice@exemple.test', array_options: { options_iban_perso: 'BE71 0961 2345 6769' } },
			{ id: 102, statut: 1, morphy: 'phy', typeid: 1, firstname: 'Bruno', lastname: 'Leroy', email: 'bruno@exemple.test' },
			{ id: 103, statut: 1, morphy: 'phy', typeid: 1, firstname: 'Chloé', lastname: 'Dubois', email: null },
			{ id: 104, statut: 1, morphy: 'mor', typeid: 1, fk_soc: 201, firstname: 'Denis', lastname: 'Petit', email: 'denis@atelier.test' },
			{ id: 105, statut: 1, morphy: 'phy', typeid: 2, firstname: 'Eva', lastname: 'Honneur', email: null }
		],
		thirdParties: [
			{ id: 201, name: 'Atelier SRL', typent_code: 'TE_SMALL', idprof1: '0123456789', client: 1 },
			{ id: 202, name: 'Fournil SRL', typent_code: 'TE_SMALL', fournisseur: 1 }
		],
		subscriptionsByMember: new Map([
			[101, [{ rowid: 1001, dateh: rel(-200), datef: rel(165), amount: '120.00' }]],
			[102, [{ rowid: 1002, dateh: rel(-395), datef: rel(-30), amount: '120.00' }]],
			[103, [{ rowid: 1003, dateh: rel(-800), datef: rel(-400), amount: '60.00' }]],
			[104, [{ rowid: 1004, dateh: rel(-100), datef: rel(265), amount: '300.00' }]],
			[105, []]
		]),
		invoices: [
			{ id: 301, ref: 'FA2026-0001', socid: 201, statut: 2, paye: 1, date: rel(-90), total_ttc: '300.00', lines: [{ desc: 'Cotisation société', qty: 1, total_ttc: '300.00' }] },
			{ id: 302, ref: 'FA2026-0002', socid: 201, statut: 1, paye: 0, date: rel(-10), total_ttc: '45.50', lines: [{ desc: 'Atelier', qty: 2, total_ttc: '45.50' }] },
			{ id: 303, ref: '(PROV303)', socid: 201, statut: 0, total_ttc: '10.00' }
		],
		supplierInvoices: [{ id: 401, ref: 'SI2026-0001', ref_supplier: 'F-77', socid: 202, statut: 2, paye: 1, date: rel(-60), total_ttc: '82.15', lines: [{ desc: 'Pain', qty: 1, total_ttc: '82.15' }] }],
		bankAccounts: [{ id: 501, label: 'Belfius', type: 0, iban: 'BE68 5390 0754 7034', status: 0 }],
		bankLinesByAccount: new Map([
			[
				501,
				[
					{ id: 9001, datev: rel(-400), amount: '1500.00', label: '(Solde initial)' },
					{ id: 9002, datev: rel(-90), amount: '300.00', label: 'Atelier SRL' },
					{ id: 9003, datev: rel(-60), amount: '-82.15', label: 'Fournil' }
				]
			]
		]),
		authentikUsers: [{ pk: 77, email: 'alice@exemple.test' }]
	};
}

async function nombre(table: string): Promise<number> {
	const sql = await getDb();
	const [{ count }] = await sql<{ count: number }[]>`SELECT count(*) AS count FROM ${sql(table)}`;
	return count;
}

// With a full address by default: an invoice can't be issued to a client without one.
async function unTiers(nom = 'Client SRL', adresse: { adresse: string | null; codePostal: string | null; ville: string | null } = { adresse: 'Rue de la Paix 1', codePostal: '4000', ville: 'Liège' }) {
	return createTiers({
		nature: 'personne_morale',
		nom,
		prenom: null,
		email: null,
		telephone: null,
		...adresse,
		pays: 'BE',
		numeroEntreprise: null,
		iban: null,
		exempteCotisation: false,
		estClient: false,
		estFournisseur: false,
		actif: true,
		notes: null
	});
}

// Each test draws its numbers from its own year: the sequence is per year and shared by everything.
async function factureValidee(tiersId: number, total: number, annee: number, cotisation: { debut: string; fin: string } | null = null) {
	const f = await createFacture({
		sens: 'emise',
		tiersId,
		dateEmission: day(`${annee}-03-01`),
		dateEcheance: null,
		note: null,
		numero: null,
		lignes: [{ libelle: 'Cotisation', quantite: 1, prixUnitaire: total }],
		cotisation: cotisation ? { type: 'facturee', debut: day(cotisation.debut), fin: day(cotisation.fin), sieges: 1 } : null
	});
	return validerFacture(f.id);
}

let compteId: number;
async function entree(montant: number, communication: string | null = null) {
	return createMouvement({ compteId, dateValeur: day('2026-04-02'), montant, libelle: 'VIREMENT', contrepartieNom: null, contrepartieIban: null, communication });
}

describe.skipIf(!enabled)('compta sur une base réelle', () => {
	beforeAll(async () => {
		const admin = postgres({ ...target, onnotice: () => {} });
		await admin.unsafe('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
		await admin.end();
		await getDb();
		compteId = (await createCompte({ type: 'banque', nom: 'Belfius', iban: null, soldeOuverture: 0, dateOuverture: day('2020-01-01'), actif: true })).id;
		// Printed on every invoice, so required to issue one.
		await updateComptaSettings({ ...(await getComptaSettings()), emetteurAdresse: 'Rue de Rotterdam 31\n4000 Liège' });
	}, 60_000);

	afterAll(async () => {
		await closeDb();
	});

	describe('migrations', () => {
		it('apply in full on an empty database, once', async () => {
			const sql = await getDb();
			const [{ count }] = await sql<{ count: number }[]>`SELECT count(*) AS count FROM schema_migrations`;
			expect(count).toBe(migrations.length);
			await runMigrations(sql);
			const [{ count: again }] = await sql<{ count: number }[]>`SELECT count(*) AS count FROM schema_migrations`;
			expect(again).toBe(migrations.length);
		});
	});

	describe('numérotation des factures émises', () => {
		it('numbers per year, gapless, from 0001', async () => {
			const t = await unTiers();
			const numeros = [];
			for (const annee of [2031, 2031, 2031, 2032]) numeros.push((await factureValidee(t.id, 10, annee)).numero);
			expect(numeros).toEqual(['2031-0001', '2031-0002', '2031-0003', '2032-0001']);
		});

		it('never gives the same number twice, even to validations running at the same time', async () => {
			const t = await unTiers();
			const brouillons = await Promise.all(
				[...Array(12).keys()].map(() =>
					createFacture({ sens: 'emise', tiersId: t.id, dateEmission: day('2033-01-15'), dateEcheance: null, note: null, numero: null, lignes: [{ libelle: 'x', quantite: 1, prixUnitaire: 5 }], cotisation: null })
				)
			);
			const valides = await Promise.all(brouillons.map((b) => validerFacture(b.id)));
			expect(valides.map((f) => f.numero).sort()).toEqual([...Array(12).keys()].map((i) => `2033-${String(i + 1).padStart(4, '0')}`));
		});

		it('does not use up a number when validation is refused', async () => {
			const t = await unTiers();
			const premiere = await factureValidee(t.id, 10, 2034);
			await expect(validerFacture(premiere.id)).rejects.toThrow(FactureError);
			expect((await factureValidee(t.id, 10, 2034)).numero).toBe('2034-0002');
		});

		it('freezes the number with its structured communication, PDF and UBL', async () => {
			const t = await unTiers();
			const f = await factureValidee(t.id, 42, 2035);
			expect(f).toMatchObject({ statut: 'validee', numero: '2035-0001', hasPdf: true, hasUbl: true });
			expect(f.communicationStructuree?.replace(/\D/g, '').slice(0, 10)).toBe('2035000001');
			expect(f.dateEcheance).not.toBeNull();
		});
	});

	describe('lettrage', () => {
		it('settles an invoice once its payments add up, and the cotisation it announced with it', async () => {
			const t = await unTiers();
			const f = await factureValidee(t.id, 100, 2040, { debut: '2026-01-01', fin: '2027-01-01' });
			expect((await listCotisations(t.id)).map((c) => c.statut)).toEqual(['attendue']);

			await lettrer((await entree(60)).id, { type: 'facture', id: f.id }, 60);
			expect((await getFacture(f.id))?.statut).toBe('validee');
			await lettrer((await entree(40)).id, { type: 'facture', id: f.id }, 40);
			expect((await getFacture(f.id))?.statut).toBe('payee');
			expect((await listCotisations(t.id)).map((c) => c.statut)).toEqual(['active']);
		});

		it('refuses to allocate more than the invoice still owes or the movement still has', async () => {
			const t = await unTiers();
			const f = await factureValidee(t.id, 50, 2041);
			const m = await entree(80);
			await expect(lettrer(m.id, { type: 'facture', id: f.id }, 60)).rejects.toThrow(BanqueError);
			await expect(lettrer(m.id, { type: 'facture', id: f.id }, 90)).rejects.toThrow(BanqueError);
			await lettrer(m.id, { type: 'facture', id: f.id }, 50);
			expect((await getMouvement(m.id))?.reste).toBe(30);
		});

		it('refuses money going the wrong way for the document', async () => {
			const t = await unTiers();
			const f = await factureValidee(t.id, 20, 2042);
			await expect(lettrer((await entree(-20)).id, { type: 'facture', id: f.id }, 20)).rejects.toThrow(BanqueError);
		});

		it('puts the invoice and its cotisation back to unpaid when an allocation is removed', async () => {
			const t = await unTiers();
			const f = await factureValidee(t.id, 30, 2043, { debut: '2026-01-01', fin: '2027-01-01' });
			const l = await lettrer((await entree(30)).id, { type: 'facture', id: f.id }, 30);
			await delettrer(l.id, { sub: "test", label: "Test" });
			expect((await getFacture(f.id))?.statut).toBe('validee');
			expect((await listCotisations(t.id)).map((c) => c.statut)).toEqual(['attendue']);
		});

		// The import's automatic matching and a treasurer clicking at the same moment, or a double
		// click: both checks pass before either allocation is written, and the invoice is paid twice.
		it('never lets two simultaneous allocations pay the same invoice twice', async () => {
			const t = await unTiers();
			const f = await factureValidee(t.id, 100, 2044);
			const [a, b] = [await entree(100), await entree(100)];
			const results = await Promise.allSettled([lettrer(a.id, { type: 'facture', id: f.id }, 100), lettrer(b.id, { type: 'facture', id: f.id }, 100)]);
			expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
			expect((await getFacture(f.id))?.lettre).toBe(100);
		});

		it('never lets two simultaneous allocations spend the same movement twice', async () => {
			const t = await unTiers();
			const [f1, f2] = [await factureValidee(t.id, 100, 2045), await factureValidee(t.id, 100, 2045)];
			const m = await entree(100);
			const results = await Promise.allSettled([lettrer(m.id, { type: 'facture', id: f1.id }, 100), lettrer(m.id, { type: 'facture', id: f2.id }, 100)]);
			expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
			expect((await getMouvement(m.id))?.reste).toBe(0);
		});
	});

	describe('lettrage automatique', () => {
		it('matches the structured communication whatever its formatting, and only what is owed', async () => {
			const t = await unTiers();
			const f = await factureValidee(t.id, 75, 2046);
			const digits = f.communicationStructuree!.replace(/\D/g, '');
			const m = await entree(100, `***${digits.slice(0, 3)}/${digits.slice(3, 7)}/${digits.slice(7)}***`);
			expect(await autoLettrer([m.id])).toBe(1);
			expect((await getFacture(f.id))?.statut).toBe('payee');
			expect((await getMouvement(m.id))?.reste).toBe(25);
		});

		it('leaves alone a movement whose communication names no invoice of ours', async () => {
			const m = await entree(10, '+++000/0000/00097+++');
			expect(await autoLettrer([m.id])).toBe(0);
			expect((await getMouvement(m.id))?.reste).toBe(10);
		});

		it('traces each allocation in the audit, with the system as its author', async () => {
			const t = await unTiers();
			const f = await factureValidee(t.id, 40, 2048);
			const m = await entree(40, f.communicationStructuree);
			expect(await autoLettrer([m.id])).toBe(1);
			const sql = await getDb();
			// `details` is stored as JSON text.
			const audit = await sql<{ actor_sub: string; actor_label: string; source: string; target_pk: number | null; details: string }[]>`
				SELECT actor_sub, actor_label, source, target_pk, details FROM audit_events
				WHERE action = 'compta.lettrage.auto' AND details::jsonb->>'mouvementId' = ${String(m.id)}
			`;
			expect(audit).toHaveLength(1);
			// The invoice's tiers has no Passport account: no member to target.
			expect(audit[0]).toMatchObject({ actor_sub: 'system:autoLettrer', actor_label: 'Lettrage automatique', source: 'admin', target_pk: null });
			expect(JSON.parse(audit[0].details)).toMatchObject({ mouvementId: m.id, factureId: f.id, numero: f.numero, montant: 40, soldee: 'oui' });
		});
	});

	describe('cotisation libre depuis un paiement', () => {
		it('creates the cotisation and its allocation together, for what is left on the movement', async () => {
			const t = await unTiers('Membre libre');
			const m = await entree(30);
			await lettrer(m.id, { type: 'autre', id: null, libelle: 'Don' }, 5);
			const { cotisation, tiers, lettrageId } = await creerCotisationLibre(m.id, { tiersId: t.id, debut: day('2026-04-01'), fin: day('2026-05-01'), note: null });
			expect(tiers.id).toBe(t.id);
			expect(cotisation).toMatchObject({ tiersId: t.id, type: 'libre', statut: 'active', montant: 25 });
			expect(lettrageId).toBeGreaterThan(0);
			expect((await getMouvement(m.id))?.reste).toBe(0);
		});

		it('never allocates more than the movement holds, even when submitted twice at once', async () => {
			const t = await unTiers('Membre pressé');
			const m = await entree(20);
			const avant = await nombre('cotisations');
			const input = { tiersId: t.id, debut: day('2026-04-01'), fin: day('2026-05-01'), note: null };
			const results = await Promise.allSettled([creerCotisationLibre(m.id, input), creerCotisationLibre(m.id, input)]);
			expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
			const refus = results.find((r) => r.status === 'rejected');
			expect(refus?.status === 'rejected' && refus.reason).toBeInstanceOf(BanqueError);
			expect(await nombre('cotisations')).toBe(avant + 1);
			expect((await getMouvement(m.id))?.lettre).toBe(20);
		});

		it('leaves nothing behind when the person is unknown', async () => {
			const m = await entree(15);
			const avant = await nombre('cotisations');
			await expect(creerCotisationLibre(m.id, { tiersId: 999_999, debut: day('2026-04-01'), fin: day('2026-05-01'), note: null })).rejects.toThrow(BanqueError);
			expect(await nombre('cotisations')).toBe(avant);
			expect((await getMouvement(m.id))?.reste).toBe(15);
		});
	});

	describe('historique des paiements', () => {
		it('shows a member what they paid, how, and what is still owed — and nothing of anyone else', async () => {
			const sql = await getDb();
			const moi = await unTiers('Moi');
			const societe = await unTiers('Ma Société SRL');
			const autre = await unTiers('Quelqu’un d’autre');

			// An invoice paid in two transfers.
			const f = await factureValidee(moi.id, 100, 2060);
			await lettrer((await entree(60)).id, { type: 'facture', id: f.id }, 60);
			await lettrer((await entree(40)).id, { type: 'facture', id: f.id }, 40);
			// A cotisation the treasury recorded by hand.
			await sql`
				INSERT INTO cotisations (tiers_id, type, debut, fin, montant, statut, paye_le)
				VALUES (${moi.id}, 'libre', '2026-01-01', '2027-01-01', 20, 'active', '2026-01-03')
			`;
			// An expense claim paid back from the cash box.
			const caisse = await createCompte({ type: 'caisse', nom: 'Caisse', iban: null, soldeOuverture: 0, dateOuverture: day('2020-01-01'), actif: true });
			const [note] = await sql<{ id: number }[]>`
				INSERT INTO notes_de_frais (tiers_id, date, libelle, montant, statut) VALUES (${moi.id}, '2026-03-01', 'Filament', 18.40, 'acceptee') RETURNING id
			`;
			const sortie = await createMouvement({ compteId: caisse.id, dateValeur: day('2026-03-05'), montant: -18.4, libelle: 'Remboursement', contrepartieNom: null, contrepartieIban: null, communication: null });
			await lettrer(sortie.id, { type: 'note_de_frais', id: note.id }, 18.4);
			// The company's invoice, not paid yet; and someone else's, paid.
			const due = await factureValidee(societe.id, 300, 2061);
			const ailleurs = await factureValidee(autre.id, 999, 2062);
			await lettrer((await entree(999)).id, { type: 'facture', id: ailleurs.id }, 999);

			const h = await getHistoriquePaiements(moi.id, [{ id: societe.id, nom: 'Ma Société SRL' }]);
			expect(h.paiements.map((p) => [p.montant, p.mode, p.objet.split(' du ')[0], p.pour])).toEqual(
				expect.arrayContaining([
					[60, 'banque', `Facture ${f.numero}`, null],
					[40, 'banque', `Facture ${f.numero}`, null],
					[20, 'manuel', 'Cotisation', null],
					[-18.4, 'caisse', 'Note de frais : Filament', null]
				])
			);
			expect(h.paiements).toHaveLength(4);
			expect(h.paiements.some((p) => p.montant === 999)).toBe(false);
			expect(h.resteDu).toEqual([
				expect.objectContaining({ factureId: due.id, reste: 300, pour: 'Ma Société SRL', communication: due.communicationStructuree })
			]);
		});
	});

	// Last in the file on purpose: the counts below include what the tests above created.
	describe('tiers créé à la connexion', () => {
		const profilBruno = async () => ({
			username: 'bruno',
			name: 'Bruno Leroy',
			email: 'bruno@exemple.test',
			attributes: { phoneNumber: '32470000000', street: 'Rue Haute 5', postal_code: '4000', locality: 'Liège', country: 'Belgique' }
		});
		const bruno = { sub: '78', email: 'bruno@exemple.test', name: 'Bruno Leroy', preferred_username: 'bruno' };

		it('creates the tiers of a first login from the Authentik profile, linked to the account', async () => {
			const t = await ensureTiersForUser(bruno, profilBruno);
			expect(t).toMatchObject({ nature: 'personne_physique', prenom: 'Bruno', nom: 'Leroy', authentikPk: 78, telephone: '+32470000000', ville: 'Liège' });
			const sql = await getDb();
			const [audit] = await sql<{ actor_sub: string }[]>`SELECT actor_sub FROM audit_events WHERE action = 'compta.tiers.create' AND target_pk = 78`;
			expect(audit?.actor_sub).toBe('78');
		});

		it('finds it again on the next logins, even several at once, without asking Authentik', async () => {
			const avant = await nombre('tiers');
			const jamais = async () => {
				throw new Error('Authentik ne devrait pas être appelé');
			};
			const ids = await Promise.all([1, 2, 3].map(() => ensureTiersForUser(bruno, jamais)));
			expect(new Set(ids.map((t) => t?.id)).size).toBe(1);
			expect(await nombre('tiers')).toBe(avant);
		});

		it('creates only one tiers when two first logins race', async () => {
			const zoe = { sub: '79', email: 'zoe@exemple.test', name: 'Zoé Lambert', preferred_username: 'zoe' };
			const profil = async () => ({ username: 'zoe', name: 'Zoé Lambert', email: 'zoe@exemple.test', attributes: {} });
			const ids = await Promise.all([1, 2, 3].map(() => ensureTiersForUser(zoe, profil)));
			expect(new Set(ids.map((t) => t?.id)).size).toBe(1);
			const sql = await getDb();
			const [{ count }] = await sql<{ count: number }[]>`SELECT count(*)::int AS count FROM tiers WHERE authentik_pk = 79`;
			expect(count).toBe(1);
		});

		it('uses the token when Authentik cannot be read, and creates nothing for the break-glass account', async () => {
			const hs = async () => {
				throw new Error('Authentik injoignable');
			};
			const t = await ensureTiersForUser({ sub: '80', email: 'yann@exemple.test', name: 'Yann Collin', preferred_username: 'yann' }, hs);
			expect(t).toMatchObject({ prenom: 'Yann', nom: 'Collin', email: 'yann@exemple.test', authentikPk: 80, telephone: null });
			expect(await ensureTiersForUser({ sub: '81', email: 'root@exemple.test', name: 'Admin', preferred_username: 'akadmin' }, hs)).toBeNull();
		});

		it('links an unclaimed tiers found by email, and records it', async () => {
			const sql = await getDb();
			const orphelin = await createTiers({
				nature: 'personne_physique', nom: 'Renard', prenom: 'Paul', email: 'paul@exemple.test', telephone: null, adresse: null,
				codePostal: null, ville: null, pays: 'BE', numeroEntreprise: null, iban: null, exempteCotisation: false,
				estClient: false, estFournisseur: false, actif: true, notes: null
			});
			const jamais = async () => {
				throw new Error('Authentik ne devrait pas être appelé');
			};
			const t = await ensureTiersForUser({ sub: '84', email: 'PAUL@exemple.test', name: 'Paul Renard', preferred_username: 'paul' }, jamais);
			expect(t).toMatchObject({ id: orphelin.id, authentikPk: 84 });
			const audits = await sql<{ actor_sub: string; details: string }[]>`
				SELECT actor_sub, details FROM audit_events WHERE action = 'compta.tiers.lier' AND target_pk = 84
			`;
			expect(audits).toHaveLength(1);
			expect(audits[0].actor_sub).toBe('84');
			expect(JSON.parse(audits[0].details)).toEqual({ tiersId: orphelin.id, nom: 'Paul Renard' });
		});

		it('never hands an account the tiers of another account that has the same email', async () => {
			const a = { sub: '85', email: 'partage@exemple.test', name: 'Anne Partage', preferred_username: 'anne' };
			const b = { sub: '86', email: 'partage@exemple.test', name: 'Benoît Partage', preferred_username: 'benoit' };
			const profil = (u: typeof a) => async () => ({ username: u.preferred_username, name: u.name, email: u.email, attributes: {} });
			const tiersA = await ensureTiersForUser(a, profil(a));
			const tiersB = await ensureTiersForUser(b, profil(b));
			expect(tiersA).toMatchObject({ authentikPk: 85, prenom: 'Anne' });
			expect(tiersB).toMatchObject({ authentikPk: 86, prenom: 'Benoît' });
			expect(tiersB?.id).not.toBe(tiersA?.id);
			// And A's tiers stays A's: nothing was linked over it.
			const sql = await getDb();
			const [{ count }] = await sql<{ count: number }[]>`SELECT count(*)::int AS count FROM audit_events WHERE action = 'compta.tiers.lier' AND target_pk IN (85, 86)`;
			expect(count).toBe(0);
		});
	});

	describe('première synchronisation avec Authentik', () => {
		const compte = (pk: number, username: string, name: string, email: string) => ({ pk, username, name, email, avatar: null, attributes: {} });
		const comptes = async () => [
			compte(78, 'bruno', 'Bruno Leroy', 'bruno@exemple.test'),
			compte(82, 'marc', 'Marc Dupont', 'marc@exemple.test'),
			compte(83, 'akadmin', 'authentik Default Admin', 'root@exemple.test')
		];

		it('creates the tiers of every account that has none, and only those', async () => {
			const r = await synchroniserComptes(comptes);
			// Ids, not names: the report also goes to the command line's output (no personal data there).
			expect(r).toEqual({ comptes: 3, crees: [expect.any(Number)], existants: 1, ignores: 1, erreurs: [] });
			const sql = await getDb();
			const [marc] = await sql<{ authentik_pk: number }[]>`SELECT authentik_pk FROM tiers WHERE email = 'marc@exemple.test'`;
			expect(marc.authentik_pk).toBe(82);
		});

		it('can be run again without creating anything', async () => {
			const avant = await nombre('tiers');
			expect(await synchroniserComptes(comptes)).toMatchObject({ crees: [], existants: 2, ignores: 1 });
			expect(await nombre('tiers')).toBe(avant);
		});
	});

	describe('reprise Dolibarr', () => {
		it('a dry run writes nothing', async () => {
			const avant = await Promise.all(['tiers', 'cotisations', 'factures', 'mouvements'].map(nombre));
			const report = await importDolibarr(true, dolibarrDeTest());
			expect(report.tiers.created).toBeGreaterThan(0);
			expect(await Promise.all(['tiers', 'cotisations', 'factures', 'mouvements'].map(nombre))).toEqual(avant);
		});

		it('imports members, companies, cotisations, invoices and the bank account', async () => {
			const report = await importDolibarr(false, dolibarrDeTest());
			// Five members, the company's contact person, two third parties (one is member 104's) —
			// less Bruno, whose login already created his tiers: the import takes that one over.
			expect(report.tiers.created).toBe(6);
			expect(report.liens.created).toBe(1);
			expect(report.cotisations.created).toBe(4);
			// The draft is skipped: never issued.
			expect(report.factures.created).toBe(3);
			expect(report.comptes.created).toBe(1);
			expect(report.mouvements.created).toBe(2);
			expect(report.authentikLinked).toBe(1);

			const sql = await getDb();
			const [compte] = await sql<{ solde_ouverture: string }[]>`SELECT solde_ouverture FROM comptes WHERE dolibarr_bank_id = 501`;
			expect(Number(compte.solde_ouverture)).toBe(1500);
			const [alice] = await sql<{ authentik_pk: number; iban: string }[]>`SELECT authentik_pk, iban FROM tiers WHERE dolibarr_member_id = 101`;
			expect(alice).toEqual({ authentik_pk: 77, iban: 'BE71096123456769' });
			const brunos = await sql<{ authentik_pk: number; dolibarr_member_id: number }[]>`
				SELECT authentik_pk, dolibarr_member_id FROM tiers WHERE lower(email) = 'bruno@exemple.test'
			`;
			expect(brunos).toEqual([{ authentik_pk: 78, dolibarr_member_id: 102 }]);
		});

		it('can be run again without duplicating anything', async () => {
			const avant = await Promise.all(['tiers', 'tiers_liens', 'cotisations', 'factures', 'mouvements', 'comptes'].map(nombre));
			const report = await importDolibarr(false, dolibarrDeTest());
			expect([report.tiers.created, report.liens.created, report.cotisations.created, report.factures.created, report.comptes.created, report.mouvements.created]).toEqual([0, 0, 0, 0, 0, 0]);
			expect(await Promise.all(['tiers', 'tiers_liens', 'cotisations', 'factures', 'mouvements', 'comptes'].map(nombre))).toEqual(avant);
		});

		it('passes its own control report: same tiers, invoices, cotisations, balance and members in order', async () => {
			const today = brusselsToday();
			const rapport = comparer(dolibarrDeTest(), await chargerPassport(today), today);
			expect(rapport.ecarts).toEqual([]);
			expect(rapport.lignes.every((l) => l.ok)).toBe(true);
			expect(rapport.lignes.find((l) => l.domaine === 'Solde Belfius')?.passport.replace(/\s/g, ' ')).toBe('1 717,85 €');
			// Alice (paid), the company member Atelier SRL (paid) and Eva (honorary). Bruno is in
			// Passport's grace period — not in order on either side — and Chloé expired.
			expect(rapport.lignes.find((l) => l.domaine === 'En ordre aujourd’hui')).toMatchObject({ dolibarr: '3', passport: '3' });
		});

		it('names each difference once Passport no longer matches Dolibarr', async () => {
			const sql = await getDb();
			await sql`UPDATE factures SET total = 45.00 WHERE dolibarr_invoice_id = 302`;
			await sql`DELETE FROM cotisations WHERE dolibarr_subscription_id = 1001`;
			await sql`DELETE FROM mouvements WHERE external_id = 'dolibarr-9003'`;
			const today = brusselsToday();
			const rapport = comparer(dolibarrDeTest(), await chargerPassport(today), today);
			// Intl puts a non-breaking space before the € sign.
			const details = rapport.ecarts.map((e) => `${e.domaine} — ${e.detail}`.replace(/\s/g, ' '));
			expect(details).toEqual(
				expect.arrayContaining([
					expect.stringMatching(/^Factures émises — FA2026-0002 : 45,50 € dans Dolibarr, 45,00 € dans Passport\.$/),
					expect.stringMatching(/^Cotisations — Alice Martin : souscription 1001 du \d{4}-\d{2}-\d{2} absente de Passport\.$/),
					expect.stringMatching(/^Solde Belfius — Écart de 82,15 €\.$/),
					'En ordre aujourd’hui — Alice Martin : en ordre dans Dolibarr, en attente dans Passport.'
				])
			);
			expect(rapport.lignes.filter((l) => !l.ok).map((l) => l.domaine)).toEqual(['Factures émises', 'Cotisations', 'Solde Belfius', 'En ordre aujourd’hui']);
		});
	});

	describe('émission', () => {
		it('refuses an invoice whose total is zero or negative, from the draft on', async () => {
			const t = await unTiers();
			const brouillon = (lignes: { libelle: string; quantite: number; prixUnitaire: number }[]) =>
				createFacture({ sens: 'emise', tiersId: t.id, dateEmission: day('2053-01-15'), dateEcheance: null, note: null, numero: null, lignes, cotisation: null });
			await expect(brouillon([{ libelle: 'Remise', quantite: 1, prixUnitaire: -10 }])).rejects.toThrow(/positif/);
			await expect(brouillon([{ libelle: 'Rien', quantite: 1, prixUnitaire: 0 }])).rejects.toThrow(/positif/);
			// A discount line is fine as long as the invoice still asks for money.
			const ok = await brouillon([
				{ libelle: 'Atelier', quantite: 1, prixUnitaire: 50 },
				{ libelle: 'Remise', quantite: 1, prixUnitaire: -10 }
			]);
			expect(ok.total).toBe(40);
		});

		it('refuses to number an invoice whose client has no full address, without using a number', async () => {
			const sansAdresse = await unTiers('Sans Adresse SRL', { adresse: null, codePostal: '4000', ville: 'Liège' });
			const f = await createFacture({ sens: 'emise', tiersId: sansAdresse.id, dateEmission: day('2054-01-15'), dateEcheance: null, note: null, numero: null, lignes: [{ libelle: 'x', quantite: 1, prixUnitaire: 5 }], cotisation: null });
			await expect(validerFacture(f.id)).rejects.toThrow(/adresse/);
			expect((await getFacture(f.id))?.statut).toBe('brouillon');
			expect((await factureValidee((await unTiers()).id, 5, 2054)).numero).toBe('2054-0001');
		});

		it('leaves no draft behind when a subscription’s client has no address', async () => {
			const t = await unTiers('Abonné Sans Adresse SRL', { adresse: null, codePostal: null, ville: null });
			await createAbonnement({ tiersId: t.id, type: 'facturee', libelle: 'Adhésion', prix: 300, periodicite: 'annee', sieges: 1, prochaineEcheance: day('2055-01-01'), actif: true });
			expect(await issueDueInvoices(day('2055-01-05'))).toBe(0);
			expect(await issueDueInvoices(day('2055-01-05'))).toBe(0);
			const sql = await getDb();
			const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM factures WHERE tiers_id = ${t.id}`;
			expect(n).toBe(0);
		});
	});

	describe('abonnement de sponsoring', () => {
		it('invoices sponsoring every period, filed as sponsoring rather than dues', async () => {
			const t = await unTiers('Sponsor SRL');
			await createAbonnement({ tiersId: t.id, type: 'sponsoring', libelle: 'Sponsoring annuel', prix: 500, periodicite: 'annee', sieges: 0, prochaineEcheance: day('2049-01-01'), actif: true });
			expect(await issueDueInvoices(day('2049-01-10'))).toBe(1);
			expect((await listCotisations(t.id)).map((c) => [c.type, c.statut, c.montant])).toEqual([['sponsoring', 'attendue', 500]]);
			expect(await issueDueInvoices(day('2049-01-10'))).toBe(0);
		});
	});

	describe('rappels de cotisation', () => {
		const envoyes: string[][] = [];
		const facteur = async (mail: { to: string[] }) => {
			envoyes.push(mail.to);
		};

		it('sends nothing while the treasury has not switched them on', async () => {
			expect(await envoyerRappelsCotisation(brusselsToday(), facteur)).toEqual([]);
			expect(envoyes).toEqual([]);
		});

		it('tells a member once that their cotisation ended, and again only after a send failed', async () => {
			await updateComptaSettings({ ...(await getComptaSettings()), rappelCotisationAuto: true });
			const today = brusselsToday();
			const t = await createTiers({
				nature: 'personne_physique', nom: 'Rappel', prenom: 'Rita', email: 'rita@exemple.test', telephone: null, adresse: null,
				codePostal: null, ville: null, pays: 'BE', numeroEntreprise: null, iban: null, exempteCotisation: false,
				estClient: false, estFournisseur: false, actif: true, notes: null
			});
			await createCotisation({ tiersId: t.id, type: 'libre', debut: addUTCDays(today, -375), fin: addUTCDays(today, -10), montant: 60, sieges: 1, statut: 'active', abonnementId: null, factureId: null, payeLe: null, note: null });

			const panne = async () => {
				throw new Error('Gmail indisponible');
			};
			expect(await envoyerRappelsCotisation(today, panne)).not.toContain('Rita Rappel');

			expect(await envoyerRappelsCotisation(today, facteur)).toContain('Rita Rappel');
			expect(envoyes).toContainEqual(['rita@exemple.test']);
			const avant = envoyes.length;
			expect(await envoyerRappelsCotisation(today, facteur)).toEqual([]);
			expect(envoyes.length).toBe(avant);
			await updateComptaSettings({ ...(await getComptaSettings()), rappelCotisationAuto: false });
		});
	});

	describe('journal d’une facture', () => {
		const tresoriere = { sub: '42', label: 'Tina Trésorière' };

		it('records each payment attached or detached, by whom, and when it settled the invoice', async () => {
			const t = await unTiers();
			const f = await factureValidee(t.id, 50, 2050);
			const l1 = await lettrer((await entree(20)).id, { type: 'facture', id: f.id }, 20, tresoriere);
			await lettrer((await entree(30)).id, { type: 'facture', id: f.id }, 30);
			await delettrer(l1.id, tresoriere);
			const j = await listJournal(f.id);
			expect(j.map((e) => [e.action, e.acteurLabel, e.details?.montant, e.details?.soldee ?? null])).toEqual([
				['delettree', 'Tina Trésorière', 20, null],
				['lettree', 'Lettrage automatique', 30, true],
				['lettree', 'Tina Trésorière', 20, false]
			]);
			expect(j[1].systeme).toBe(true);
		});

		it('records what the subscription scheduler issued', async () => {
			const t = await unTiers('Abonnée SRL');
			await createAbonnement({ tiersId: t.id, type: 'facturee', libelle: 'Adhésion', prix: 300, periodicite: 'annee', sieges: 1, prochaineEcheance: day('2051-01-01'), actif: true });
			await issueDueInvoices(day('2051-01-05'));
			const [c] = await listCotisations(t.id);
			const j = await listJournal(c.factureId!);
			expect(j.map((e) => [e.action, e.details?.via ?? null])).toEqual([
				['validee', null],
				['creee', 'abonnement']
			]);
		});

		it('keeps internal notes as written, and refuses an empty or oversized one', async () => {
			const t = await unTiers();
			const f = await factureValidee(t.id, 10, 2052);
			await ajouterNote(f.id, tresoriere, '  Le client paiera en deux fois.  ');
			const [note] = await listJournal(f.id);
			expect(note).toMatchObject({ action: 'note', texte: 'Le client paiera en deux fois.', acteurLabel: 'Tina Trésorière', systeme: false });
			await expect(ajouterNote(f.id, tresoriere, '   ')).rejects.toBeInstanceOf(NoteError);
			await expect(ajouterNote(f.id, tresoriere, 'x'.repeat(2001))).rejects.toBeInstanceOf(NoteError);
		});

		it('marks the invoices the Dolibarr import brought, and only when it was applied', async () => {
			const sql = await getDb();
			const rows = await sql<{ n: number }[]>`
				SELECT count(*)::int AS n FROM facture_journal j JOIN factures f ON f.id = j.facture_id
				WHERE f.dolibarr_invoice_id IS NOT NULL AND j.action = 'creee' AND j.details->>'via' = 'dolibarr'
			`;
			// The import ran once applied (twice in all, the second creating nothing): one line each.
			const [{ n: importees }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM factures WHERE dolibarr_invoice_id IS NOT NULL`;
			expect(rows[0].n).toBe(importees);
		});
	});

	describe('note de crédit', () => {
		// Every line ticked, each for all it can still be credited: as « Tout créditer » does.
		async function tout(factureId: number) {
			return (await lignesACrediter(factureId)).filter((l) => l.reste > 0).map((l) => ({ ligneId: l.ligneId, montant: l.reste }));
		}
		// The first line, for `montant`.
		async function partielle(factureId: number, montant: number, motif: string | null = null) {
			const [l] = await lignesACrediter(factureId);
			return emettreNoteDeCredit(factureId, [{ ligneId: l.ligneId, montant }], motif);
		}

		it('cancels the original invoice and the cotisation it announced, numbered in its own series', async () => {
			const t = await unTiers();
			const f = await factureValidee(t.id, 40, 2047, { debut: '2026-01-01', fin: '2027-01-01' });
			const nc = await emettreNoteDeCredit(f.id, await tout(f.id), null, day('2047-05-01'));
			expect(nc.numero).toBe('NC-2047-0001');
			expect(nc.communicationStructuree).toBeNull();
			expect((await getFacture(f.id))?.statut).toBe('annulee');
			expect((await listCotisations(t.id)).map((c) => c.statut)).toEqual(['annulee']);
			// Nothing had been paid: the whole credit is set against the invoice, nothing to refund.
			expect(nc.statut).toBe('payee');
			// The invoices' own numbering goes on where it was.
			expect((await factureValidee(t.id, 10, 2047)).numero).toBe('2047-0002');
		});

		it('credits part of an unpaid invoice: the invoice stays due for the rest, the note is settled by it', async () => {
			const t = await unTiers();
			const f = await factureValidee(t.id, 100, 2057);
			const nc = await partielle(f.id, 30, 'Remise accordée');
			expect(nc.note).toBe('Remise accordée');
			expect(nc.lignes.map((l) => [l.prixUnitaire, l.ligneOrigineId])).toEqual([[-30, f.lignes[0].id]]);
			const apres = await getFacture(f.id);
			expect([apres?.statut, apres?.credite, apres && resteDu(apres)]).toEqual(['validee', 30, 70]);
			expect([nc.statut, nc.credite]).toEqual(['payee', 30]);
			// The rest paid by transfer settles the invoice.
			await lettrer((await entree(70)).id, { type: 'facture', id: f.id }, 70);
			expect((await getFacture(f.id))?.statut).toBe('payee');
		});

		it('refuses to allocate more than what credit left due', async () => {
			const t = await unTiers();
			const f = await factureValidee(t.id, 100, 2058);
			await partielle(f.id, 40);
			await expect(lettrer((await entree(100)).id, { type: 'facture', id: f.id }, 100)).rejects.toBeInstanceOf(BanqueError);
		});

		it('credits part of an invoice already paid: the note is to be refunded, the invoice stays paid', async () => {
			const t = await unTiers();
			const f = await factureValidee(t.id, 100, 2059);
			await lettrer((await entree(100)).id, { type: 'facture', id: f.id }, 100);
			const nc = await partielle(f.id, 25);
			expect([nc.statut, nc.credite, resteDu(nc)]).toEqual(['validee', 0, 25]);
			expect((await getFacture(f.id))?.statut).toBe('payee');
		});

		it('never credits a line for more than it is still worth, and cancels the invoice once all is credited', async () => {
			const t = await unTiers();
			const f = await factureValidee(t.id, 100, 2060, { debut: '2026-01-01', fin: '2027-01-01' });
			await partielle(f.id, 30);
			await expect(partielle(f.id, 80)).rejects.toThrow(/plus être créditée que de 70/);
			// A refused note leaves nothing behind, and uses no number.
			const sql = await getDb();
			const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM factures WHERE facture_origine_id = ${f.id}`;
			expect(n).toBe(1);
			expect((await lignesACrediter(f.id)).map((l) => [l.dejaCredite, l.reste])).toEqual([[30, 70]]);
			const solde = await emettreNoteDeCredit(f.id, await tout(f.id), null);
			expect(solde.lignes.map((l) => l.prixUnitaire)).toEqual([-70]);
			expect((await getFacture(f.id))?.statut).toBe('annulee');
			expect((await listCotisations(t.id)).map((c) => c.statut)).toEqual(['annulee']);
			await expect(emettreNoteDeCredit(f.id, await tout(f.id), null)).rejects.toBeInstanceOf(FactureError);
		});

		it('credits only the lines chosen, each in full keeping its quantity and price', async () => {
			const t = await unTiers();
			const f = await createFacture({
				sens: 'emise', tiersId: t.id, dateEmission: day('2062-03-01'), dateEcheance: null, note: null, numero: null, cotisation: null,
				lignes: [
					{ libelle: 'Atelier', quantite: 2, prixUnitaire: 25 },
					{ libelle: 'Matériel', quantite: 1, prixUnitaire: 40 }
				]
			});
			const v = await validerFacture(f.id);
			const nc = await emettreNoteDeCredit(v.id, [{ ligneId: v.lignes[1].id, montant: 40 }], null);
			expect(nc.lignes.map((l) => [l.libelle, l.quantite, l.prixUnitaire])).toEqual([['Matériel', 1, -40]]);
			expect(resteDu((await getFacture(v.id))!)).toBe(50);
			await expect(emettreNoteDeCredit(v.id, [], null)).rejects.toThrow(/au moins une ligne/);
		});
	});

	describe('suivi des paiements', () => {
		it('links each document to the movements that paid it, and each movement to what it paid', async () => {
			const t = await unTiers();
			const f = await factureValidee(t.id, 100, 2075);
			const autre = await factureValidee(t.id, 10, 2075);
			const nc = await emettreNoteDeCredit(f.id, [{ ligneId: f.lignes[0].id, montant: 30 }], null);
			const a = await entree(50);
			const b = await entree(30);
			await lettrer(a.id, { type: 'facture', id: f.id }, 40);
			await lettrer(a.id, { type: 'facture', id: autre.id }, 10);
			await lettrer(b.id, { type: 'facture', id: f.id }, 30);

			const parFacture = await mouvementsDes('facture', [f.id, autre.id]);
			expect(parFacture[f.id].map((m) => [m.mouvementId, m.montant, m.compteNom, m.entree])).toEqual([
				[a.id, 40, 'Belfius', true],
				[b.id, 30, 'Belfius', true]
			]);
			expect(parFacture[autre.id].map((m) => m.mouvementId)).toEqual([a.id]);
			expect(await mouvementsDes('cotisation', [])).toEqual({});

			const cibles = await ciblesDesMouvements([a.id, b.id]);
			expect(cibles[a.id]).toEqual([`Facture ${f.numero} — Client SRL`, `Facture ${autre.numero} — Client SRL`]);
			expect(cibles[b.id]).toEqual([`Facture ${f.numero} — Client SRL`]);

			expect((await listNotesDeCreditDe(f.id)).map((n) => [n.id, n.total])).toEqual([[nc.id, -30]]);
			expect(await listNotesDeCreditDe(autre.id)).toEqual([]);
		});
	});

	describe('catégories des lignes', () => {
		it('keeps each line\'s category, lets it change after validation, carries it onto a credit note, and splits the books by it', async () => {
			const t = await unTiers();
			const brouillon = await createFacture({
				sens: 'emise', tiersId: t.id, dateEmission: day('2077-02-01'), dateEcheance: null, note: null, numero: null, cotisation: null,
				lignes: [
					{ libelle: 'Atelier', quantite: 1, prixUnitaire: 60, categorie: 'atelier' },
					{ libelle: 'Matériel', quantite: 1, prixUnitaire: 40, categorie: null }
				]
			});
			const f = await validerFacture(brouillon.id);
			expect(f.lignes.map((l) => l.categorie)).toEqual(['atelier', null]);

			// Validated, the invoice no longer changes, but its lines' categories still do.
			const changees = await definirCategories(f.id, new Map([[f.lignes[1].id, 'vente'], [f.lignes[0].id, 'atelier']]));
			expect(changees).toEqual([{ libelle: 'Matériel', avant: null, apres: 'vente' }]);

			const nc = await emettreNoteDeCredit(f.id, [{ ligneId: f.lignes[1].id, montant: 10 }], null);
			expect(nc.lignes.map((l) => l.categorie)).toEqual(['vente']);

			const m = await createMouvement({ compteId, dateValeur: day('2077-03-01'), montant: 90, libelle: 'VIREMENT', contrepartieNom: null, contrepartieIban: null, communication: null });
			await lettrer(m.id, { type: 'facture', id: f.id }, 90);
			const j = await getJournal(2077);
			// 90 paid for 60 of workshop and 40 of sales: split 54 / 36, both under « autres recettes ».
			expect(j.categories.recettes).toEqual({ atelier: 54, vente: 36 });
			expect(j.recettes.autres_recettes).toBe(90);
			expect(j.lignes.filter((l) => l.id === m.id).map((l) => [l.categorie, l.montant])).toEqual([['atelier', 54], ['vente', 36]]);
		});
	});

	describe('biens et garanties', () => {
		it('letters a deposit on a guarantee, keeps it out of the statement, and removes it with the lettrage', async () => {
			const t = await unTiers('Propriétaire SA');
			const g = await createGarantie({ tiersId: t.id, objet: 'Caution du local', note: null });
			const sortie = await createMouvement({ compteId, dateValeur: day('2019-02-01'), montant: -1200, libelle: 'CAUTION', contrepartieNom: null, contrepartieIban: null, communication: null });
			const l = await lettrer(sortie.id, { type: 'garantie', id: g.id }, 1200);
			expect(l.horsResultat).toBe(true);
			expect((await getGarantie(g.id))!.evenements.map((e) => [e.type, e.montant, e.mouvementId])).toEqual([['donnee', 1200, sortie.id]]);

			// Getting back more than was given is refused, from the bank as by hand.
			const retour = await createMouvement({ compteId, dateValeur: day('2019-06-01'), montant: 1500, libelle: 'RETOUR', contrepartieNom: null, contrepartieIban: null, communication: null });
			await expect(lettrer(retour.id, { type: 'garantie', id: g.id }, 1500)).rejects.toThrow(BanqueError);
			await expect(ajouterEvenement(g.id, { date: day('2019-06-01'), type: 'recuperee', montant: 1300, note: null })).rejects.toThrow();

			await createBien({ nom: 'Découpeuse laser', type: 'machines', propriete: 'propre', dateAcquisition: day('2019-01-01'), valeurAcquisition: 5000, dureeAnnees: 5, factureId: null, note: null });
			const j = await getJournal(2019);
			expect(j.totalDepenses).toBe(0);
			expect(j.depenses.non_lettre).toBe(0);
			expect(j.patrimoine.garanties).toBe(1200);
			expect(j.patrimoine.biens.machines_propres).toBe(4000);
			expect(j.patrimoine.dureesBiens).toEqual([5]);

			await delettrer(l.id, { sub: 'system:test', label: 'Test' });
			expect((await getGarantie(g.id))!.evenements).toEqual([]);
		});
	});

	describe('lettrage en masse', () => {
		it('proposes the invoice a movement pays, and files others under a chosen heading', async () => {
			const t = await unTiers('Masse SRL');
			const brouillon = await createFacture({
				sens: 'emise', tiersId: t.id, dateEmission: day('2018-03-01'), dateEcheance: null, note: null, numero: null, cotisation: null,
				lignes: [{ libelle: 'Location', quantite: 1, prixUnitaire: 73.21 }]
			});
			const f = await validerFacture(brouillon.id);
			const paiement = await createMouvement({ compteId, dateValeur: day('2018-03-10'), montant: 73.21, libelle: 'VIREMENT', contrepartieNom: null, contrepartieIban: null, communication: null });
			const frais = await createMouvement({ compteId, dateValeur: day('2018-03-31'), montant: -4.5, libelle: 'FRAIS', contrepartieNom: null, contrepartieIban: null, communication: null });

			const { suggestions } = await mouvementsALettrer();
			expect(suggestions.get(paiement.id)).toMatchObject({ type: 'facture', cibleId: f.id, montant: 73.21 });
			expect(suggestions.has(frais.id)).toBe(false);

			await lettrer(frais.id, { type: 'autre', id: null, libelle: 'Frais bancaires', rubrique: 'services_biens_divers' }, 4.5);
			const j = await getJournal(2018);
			expect(j.depenses.services_biens_divers).toBe(4.5);
			expect(j.depenses.autres_depenses).toBe(0);
		});
	});

	describe('état du patrimoine à la clôture', () => {
		it('counts what was still owed on 31/12, even if paid since, and splits taxes from suppliers', async () => {
			const client = await unTiers('Client 2016');
			const emise = await validerFacture((await createFacture({
				sens: 'emise', tiersId: client.id, dateEmission: day('2016-11-15'), dateEcheance: null, note: null, numero: null, cotisation: null,
				lignes: [{ libelle: 'Location', quantite: 1, prixUnitaire: 300, categorie: null }]
			})).id);
			const fournisseur = await unTiers('Fournisseur 2016');
			// A received invoice is recorded as validated straight away.
			const recue = await createFacture({
				sens: 'recue', tiersId: fournisseur.id, dateEmission: day('2016-12-01'), dateEcheance: null, note: null, numero: 'F-2016-1', cotisation: null,
				lignes: [
					{ libelle: 'Matériel', quantite: 1, prixUnitaire: 80, categorie: 'materiel' },
					{ libelle: 'Taxe', quantite: 1, prixUnitaire: 20, categorie: 'taxes' }
				]
			});
			expect(recue.statut).toBe('validee');
			// Part paid before the closing day, the rest after it.
			const avant = await createMouvement({ compteId, dateValeur: day('2016-12-20'), montant: 100, libelle: 'VIR', contrepartieNom: null, contrepartieIban: null, communication: null });
			await lettrer(avant.id, { type: 'facture', id: emise.id }, 100);
			const apres = await createMouvement({ compteId, dateValeur: day('2017-01-10'), montant: 200, libelle: 'VIR', contrepartieNom: null, contrepartieIban: null, communication: null });
			await lettrer(apres.id, { type: 'facture', id: emise.id }, 200);
			const sortie = await createMouvement({ compteId, dateValeur: day('2017-01-12'), montant: -100, libelle: 'VIR', contrepartieNom: null, contrepartieIban: null, communication: null });
			await lettrer(sortie.id, { type: 'facture', id: recue.id }, 100);

			const j2016 = await getJournal(2016);
			expect(j2016.patrimoine.creances).toBe(200);
			expect(j2016.patrimoine.dettesFournisseurs).toBe(80);
			expect(j2016.patrimoine.dettesFiscales).toBe(20);
			const j2017 = await getJournal(2017);
			expect(j2017.patrimoine.creances).toBe(0);
			expect(j2017.patrimoine.dettesFournisseurs + j2017.patrimoine.dettesFiscales).toBe(0);
		});
	});

	describe('membre depuis et absences', () => {
		it('keeps the join date, and no longer counts an absent month as unpaid', async () => {
			const t = await unTiers('Absent');
			const updated = await updateTiers(t.id, { ...t, membreDepuis: day('2015-01-01') });
			expect(updated?.membreDepuis).toEqual(day('2015-01-01'));
			// Unrelated paths (sync, import) leave it as stored.
			const { membreDepuis: _, ...sansDate } = (await getTiers(t.id))!;
			await updateTiers(t.id, sansDate);
			expect((await getTiers(t.id))?.membreDepuis).toEqual(day('2015-01-01'));

			await createCotisation({ tiersId: t.id, type: 'libre', debut: day('2015-01-01'), fin: day('2015-02-01'), montant: 20, sieges: 1, statut: 'active', factureId: null, abonnementId: null, payeLe: day('2015-01-01'), note: null });
			await createCotisation({ tiersId: t.id, type: 'libre', debut: day('2015-05-01'), fin: day('2015-06-01'), montant: 20, sieges: 1, statut: 'active', factureId: null, abonnementId: null, payeLe: day('2015-05-01'), note: null });
			const avant = await getSituationForTiers((await getTiers(t.id))!, day('2015-05-15'));
			expect(avant.gaps.map((g) => g.start.toISOString().slice(0, 7))).toEqual(['2015-02', '2015-03', '2015-04']);
			await createAbsence({ tiersId: t.id, debut: day('2015-03-01'), fin: day('2015-05-01'), motif: null }, 'admin');
			const apres = await getSituationForTiers((await getTiers(t.id))!, day('2015-05-15'));
			expect(apres.gaps.map((g) => g.start.toISOString().slice(0, 7))).toEqual(['2015-02']);
		});
	});
});
