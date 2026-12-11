import type { AuditSource } from '$lib/server/auditLog';

export const ACTION_LABELS: Record<string, string> = {
	'invitation.create': 'Invitation créée',
	'profile.update': 'Profil modifié',
	'avatar.update': 'Photo de profil modifiée',
	'avatar.delete': 'Photo de profil supprimée',
	'avatars.pregenerate': 'Avatars générés en masse',
	'profile.username.update': "Nom d'utilisateur modifié",
	'trombinoscope.optin.update': 'Visibilité trombinoscope modifiée',
	'trombinoscope.tag.update': 'Tag trombinoscope modifié',
	'emergencyContacts.update': "Contacts d'urgence modifiés",
	'github.invite': 'Invitation GitHub envoyée',
	'github.disconnect': 'Compte GitHub déconnecté',
	'session.revoke': 'Session révoquée',
	'mfaDevice.delete': 'Appareil MFA supprimé',
	'bankInfo.update': 'Coordonnées bancaires modifiées',
	'badge.regenerate': 'Badge RFID régénéré',
	'incident.create': 'Incident déclaré',
	// Retirée, pas supprimée : la déclaration reste en base et consultable (migration 28).
	'incident.delete': 'Déclaration d’incident retirée de la liste',
	'incident.restore': 'Déclaration d’incident remise dans la liste',
	'wishlist.create': 'Proposition wishlist créée',
	'wishlist.edit': 'Proposition wishlist modifiée',
	'wishlist.delete': 'Proposition wishlist supprimée',
	'wishlist.resolve': 'Statut de la proposition wishlist changé',
	'settings.birthday.update': 'Réglages des anniversaires modifiés',
	'settings.wishlist.update': 'Réglages de la wishlist modifiés',
	'settings.tasks.update': 'Réglages de la todolist modifiés',
	'task.create': 'Tâche créée',
	'task.edit': 'Tâche modifiée',
	'task.delete': 'Tâche supprimée',
	'task.join': 'Participation à une tâche',
	'task.leave': "Retrait d'une tâche",
	'task.assign': 'Membre assigné à une tâche',
	'task.removeMember': "Membre retiré d'une tâche",
	'task.setLeader': "Leader d'une tâche changé",
	'task.start': 'Tâche démarrée',
	'task.unstart': 'Tâche remise à faire',
	'task.block': 'Tâche bloquée',
	'task.unblock': 'Tâche débloquée',
	'task.done': 'Tâche terminée',
	'task.reopen': 'Tâche rouverte',
	'task.comment': 'Commentaire sur une tâche',
	'task.remindDueSoon': 'Rappel : tâche bientôt échue',
	'task.remindOverdue': 'Rappel : tâche en retard',

	// Côté membre de la compta.
	'noteDeFrais.soumettre': 'Note de frais soumise',
	'noteDeFrais.retirer': 'Note de frais retirée',
	'societe.iban.update': 'IBAN de société modifié',

	// Trésorerie (/compta).
	'compta.tiers.create': 'Tiers créé',
	'compta.tiers.update': 'Tiers modifié',
	'compta.lien.create': 'Lien personne ↔ société créé',
	'compta.lien.update': 'Lien personne ↔ société modifié',
	'compta.lien.close': 'Lien personne ↔ société clos',
	'compta.lien.reopen': 'Lien personne ↔ société rouvert',
	'compta.lien.delete': 'Lien personne ↔ société supprimé',
	'compta.cotisation.create': 'Cotisation créée',
	'compta.cotisation.update': 'Cotisation modifiée',
	'compta.cotisation.delete': 'Cotisation supprimée',
	'compta.cotisation.statut': 'Statut de cotisation changé',
	'compta.cotisation.libre': 'Cotisation créée depuis un paiement',
	'compta.cotisation.rappel': 'Membre prévenu de la fin de sa cotisation',
	'compta.abonnement.create': 'Abonnement créé',
	'compta.abonnement.update': 'Abonnement modifié',
	'compta.abonnement.toggle': 'Abonnement suspendu ou réactivé',
	'compta.abonnement.delete': 'Abonnement supprimé',
	'compta.adhesion.desactiver': 'Compte désactivé (cotisation expirée)',
	'compta.adhesion.reactiver': 'Compte réactivé (cotisation en ordre)',
	'compta.facture.create': 'Facture créée',
	'compta.facture.importUbl': 'Facture importée depuis un UBL',
	'compta.facture.update': 'Brouillon de facture modifié',
	'compta.facture.corriger': 'Facture reçue corrigée',
	'compta.facture.supprimer': 'Facture reçue supprimée',
	'compta.facture.valider': 'Facture validée',
	'compta.facture.envoyer': 'Facture envoyée par email',
	'compta.facture.payee': 'Facture marquée payée',
	'compta.facture.annulerPaiement': 'Paiement de facture annulé',
	'compta.facture.annuler': 'Brouillon de facture annulé',
	'compta.facture.noteDeCredit': 'Note de crédit émise',
	'compta.facture.pdf': 'PDF joint à une facture',
	'compta.facture.categories': 'Catégories des lignes d’une facture changées',
	'compta.rappel.envoyer': 'Rappel de paiement envoyé',
	'compta.rubrique.update': 'Rubrique des comptes annuels changée',
	'compta.reception.relever': 'Boîte mail relevée (Doccle)',
	'compta.reception.importer': 'Facture reçue par Doccle enregistrée',
	'compta.reception.ecarter': 'Document Doccle écarté',
	'compta.reception.retablir': 'Document Doccle rétabli',
	'compta.compte.create': 'Compte bancaire ou caisse créé',
	'compta.compte.update': 'Compte bancaire ou caisse modifié',
	'compta.banque.import': 'Relevé bancaire importé',
	'compta.mouvement.create': 'Mouvement bancaire saisi',
	'compta.mouvement.update': 'Mouvement bancaire modifié',
	'compta.mouvement.delete': 'Mouvement bancaire supprimé',
	'compta.virement': 'Virement interne enregistré',
	'compta.bien.create': 'Bien ajouté au registre',
	'compta.bien.update': 'Bien modifié',
	'compta.bien.sortie': 'Sortie d’un bien enregistrée',
	'compta.bien.retour': 'Bien remis en service',
	'compta.bien.delete': 'Bien retiré du registre',
	'compta.garantie.create': 'Garantie créée',
	'compta.garantie.update': 'Garantie modifiée',
	'compta.garantie.delete': 'Garantie supprimée',
	'membre.depuis.update': 'Date « membre depuis » modifiée',
	'compta.absence.create': 'Absence notée (pas de cotisation due)',
	'compta.absence.delete': 'Absence retirée',
	'compta.garantie.evenement.create': 'Garantie donnée ou récupérée',
	'compta.garantie.evenement.delete': 'Événement de garantie supprimé',
	'compta.lettrage.create': 'Paiement rattaché',
	'compta.lettrage.delete': 'Paiement détaché',
	'compta.noteDeFrais.accepter': 'Note de frais acceptée',
	'compta.noteDeFrais.refuser': 'Note de frais refusée',
	'compta.noteDeFrais.corriger': 'Note de frais corrigée',
	'compta.noteDeFrais.reouvrir': 'Note de frais rouverte',
	'compta.comptesAnnuels.update': 'Comptes annuels modifiés',
	'compta.settings.update': 'Paramètres de la compta modifiés',
	'compta.notifications.update': 'Notifications de la compta modifiées',
	'compta.gmail.connect': 'Boîte Gmail connectée',
	'compta.gmail.disconnect': 'Boîte Gmail déconnectée',
	'compta.import.dolibarr': 'Reprise Dolibarr appliquée',
	// Écritures faites par Passport lui-même ou en marge d'une autre action.
	'compta.tiers.lier': 'Fiche compta rattachée au compte',
	'compta.facture.note': 'Note interne ajoutée à une facture',
	'compta.facture.emettre': 'Facture d’abonnement émise',
	'compta.facture.annuleeParNoteDeCredit': 'Facture annulée par une note de crédit',
	'compta.lettrage.auto': 'Paiement rattaché automatiquement',
	'compta.reception.releveAuto': 'Boîte mail relevée automatiquement (Doccle)'
};

export function actionLabel(action: string): string {
	return ACTION_LABELS[action] ?? action;
}

// What a compta event is about, when it targets no member account: the tiers, invoice, movement,
// account or expense claim its details name — with a link to it.
export function comptaTarget(details: Record<string, unknown> | null): { label: string; href: string } | null {
	if (!details) return null;
	const id = (key: string) => (typeof details[key] === 'number' ? (details[key] as number) : null);
	const factureId = id('factureId');
	if (factureId) return { label: `Facture ${typeof details.numero === 'string' ? details.numero : `#${factureId}`}`, href: `/compta/factures/${factureId}` };
	const noteId = id('noteId');
	if (noteId) {
		const membre = (details.before as Record<string, unknown> | undefined)?.membre ?? details.membre;
		return { label: `Note de frais #${noteId}${typeof membre === 'string' ? ` de ${membre}` : ''}`, href: '/compta/notes-de-frais' };
	}
	const mouvementId = id('mouvementId');
	if (mouvementId) return { label: `Mouvement #${mouvementId}`, href: `/compta/banque/mouvements/${mouvementId}` };
	const tiersId = id('tiersId') ?? id('organisationId');
	if (tiersId) return { label: typeof details.nom === 'string' ? details.nom : `Tiers #${tiersId}`, href: `/compta/tiers/${tiersId}` };
	const compteId = id('compteId');
	if (compteId) return { label: `Compte #${compteId}`, href: `/compta/banque/${compteId}` };
	return null;
}

export function sourceLabel(source: AuditSource): string {
	return source === 'admin' ? 'Admin' : 'Membre';
}

// --- Detail rendering: before/after actions get a GitHub-style diff (only fields that actually
// changed are highlighted red/green — a same-valued field stays plain, otherwise changing just
// `tag` would also highlight an unrelated, unchanged `tagColor`). Flat-details actions
// (invitation.create has nothing to diff against) just list their fields as-is. ---

export type DetailRow =
	| { kind: 'same'; path: string; value: string }
	| { kind: 'changed'; path: string; before: string; after: string }
	| { kind: 'added'; path: string; after: string }
	| { kind: 'removed'; path: string; before: string };

export function flattenObject(
	obj: Record<string, unknown> | null | undefined,
	prefix = ''
): Map<string, string> {
	const map = new Map<string, string>();
	if (!obj) return map;
	for (const [key, value] of Object.entries(obj)) {
		const path = prefix ? `${prefix}.${key}` : key;
		if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
			for (const [k, v] of flattenObject(value as Record<string, unknown>, path)) map.set(k, v);
		} else {
			map.set(path, String(value));
		}
	}
	return map;
}

function hasBeforeAfterShape(
	details: Record<string, unknown>
): details is { before: Record<string, unknown> | null; after: Record<string, unknown> } {
	return 'before' in details && 'after' in details;
}

export function detailRows(details: Record<string, unknown> | null): DetailRow[] {
	if (!details) return [];

	if (hasBeforeAfterShape(details)) {
		const beforeMap = flattenObject(details.before);
		const afterMap = flattenObject(details.after);
		const paths = [...new Set([...beforeMap.keys(), ...afterMap.keys()])].sort();

		// Only what actually changed — an unchanged field next to it added noise without adding
		// information, since "before" already tells you the field existed.
		return paths.flatMap((path): DetailRow[] => {
			const beforeVal = beforeMap.get(path);
			const afterVal = afterMap.get(path);
			if (beforeVal === undefined) return [{ kind: 'added', path, after: afterVal ?? '' }];
			if (afterVal === undefined) return [{ kind: 'removed', path, before: beforeVal }];
			if (beforeVal === afterVal) return [];
			return [{ kind: 'changed', path, before: beforeVal, after: afterVal }];
		});
	}

	// Flat details (e.g. invitation.create) — nothing to diff against, just show as-is.
	return [...flattenObject(details)].map(([path, value]) => ({ kind: 'same' as const, path, value }));
}
