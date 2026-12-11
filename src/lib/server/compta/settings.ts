import { getDb } from '$lib/server/db';

// The compta_settings table (one row, id = 1) is created and seeded by migration 20 in
// src/lib/server/migrations.ts; the invoice fields were added by migration 21,
// the reception and reminder ones by migrations 25 and 26, the member dues reminder by 29, the issuer's phone, website, bank and BIC by 31.

export interface ComptaSettings {
	// Days after coverage ends during which a member keeps access (status `en_grace`) before being
	// considered expired and deactivated — see docs/compta.md, "Droit de membre".
	delaiGraceJours: number;
	// What issued invoices print about the ASBL.
	emetteurNom: string;
	emetteurAdresse: string;
	emetteurNumeroEntreprise: string;
	emetteurEmail: string;
	emetteurIban: string;
	// Optional, printed on the invoice: phone and website in the issuer's block, bank and BIC
	// under the transfer details.
	emetteurTelephone: string;
	emetteurSite: string;
	emetteurBanque: string;
	emetteurBic: string;
	// Printed on every invoice — the franchise regime wording (art. 56bis CTVA).
	mentionTva: string;
	// Default due date = issue date + this many days.
	delaiPaiementJours: number;
	// Whether adhesionSync.ts may deactivate/reactivate Authentik accounts — see migration 24.
	desactivationAuto: boolean;
	// Sender domains accepted as Doccle's when collecting supplier invoices from the mailbox
	// (reception.ts), comma-separated; and whether the mailbox is collected every hour by itself.
	receptionDomaines: string;
	receptionAuto: boolean;
	// Days past the due date before a first reminder is proposed, and between two reminders.
	rappelDelaiJours: number;
	// Whether members whose own cotisation ended get an email by themselves (rappelsCotisation.ts).
	rappelCotisationAuto: boolean;
}

interface SettingsRow {
	delai_grace_jours: number;
	emetteur_nom: string;
	emetteur_adresse: string;
	emetteur_numero_entreprise: string;
	emetteur_email: string;
	emetteur_iban: string;
	emetteur_telephone: string;
	emetteur_site: string;
	emetteur_banque: string;
	emetteur_bic: string;
	mention_tva: string;
	delai_paiement_jours: number;
	desactivation_auto: boolean;
	reception_domaines: string;
	reception_auto: boolean;
	rappel_delai_jours: number;
	rappel_cotisation_auto: boolean;
}

export async function getComptaSettings(): Promise<ComptaSettings> {
	const sql = await getDb();
	const [r] = await sql<SettingsRow[]>`
		SELECT delai_grace_jours, emetteur_nom, emetteur_adresse, emetteur_numero_entreprise, emetteur_email,
		       emetteur_iban, emetteur_telephone, emetteur_site, emetteur_banque, emetteur_bic, mention_tva, delai_paiement_jours, desactivation_auto,
		       reception_domaines, reception_auto, rappel_delai_jours, rappel_cotisation_auto
		FROM compta_settings WHERE id = 1
	`;
	return {
		delaiGraceJours: r.delai_grace_jours,
		emetteurNom: r.emetteur_nom,
		emetteurAdresse: r.emetteur_adresse,
		emetteurNumeroEntreprise: r.emetteur_numero_entreprise,
		emetteurEmail: r.emetteur_email,
		emetteurIban: r.emetteur_iban,
		emetteurTelephone: r.emetteur_telephone,
		emetteurSite: r.emetteur_site,
		emetteurBanque: r.emetteur_banque,
		emetteurBic: r.emetteur_bic,
		mentionTva: r.mention_tva,
		delaiPaiementJours: r.delai_paiement_jours,
		desactivationAuto: r.desactivation_auto,
		receptionDomaines: r.reception_domaines,
		receptionAuto: r.reception_auto,
		rappelDelaiJours: r.rappel_delai_jours,
		rappelCotisationAuto: r.rappel_cotisation_auto
	};
}

export async function updateComptaSettings(s: ComptaSettings): Promise<void> {
	const sql = await getDb();
	await sql`
		UPDATE compta_settings SET
			delai_grace_jours = ${s.delaiGraceJours}, emetteur_nom = ${s.emetteurNom}, emetteur_adresse = ${s.emetteurAdresse},
			emetteur_numero_entreprise = ${s.emetteurNumeroEntreprise}, emetteur_email = ${s.emetteurEmail},
			emetteur_iban = ${s.emetteurIban}, emetteur_telephone = ${s.emetteurTelephone}, emetteur_site = ${s.emetteurSite},
			emetteur_banque = ${s.emetteurBanque}, emetteur_bic = ${s.emetteurBic}, mention_tva = ${s.mentionTva}, delai_paiement_jours = ${s.delaiPaiementJours},
			desactivation_auto = ${s.desactivationAuto}, reception_domaines = ${s.receptionDomaines},
			reception_auto = ${s.receptionAuto}, rappel_delai_jours = ${s.rappelDelaiJours},
			rappel_cotisation_auto = ${s.rappelCotisationAuto}
		WHERE id = 1
	`;
}
