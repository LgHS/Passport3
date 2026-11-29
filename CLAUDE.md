# Passport : règles de développement

Ces règles s'appliquent à toute modification du code. Le code de `main` fait référence. Les règles d'interface sont dans le document suivant, à lire avant de toucher à une page, un composant ou un texte affiché :

@docs/DESIGN.md

## 1. Audit : toute action doit être tracée

Toute action qui crée, modifie ou supprime une donnée appelle `logAuditEvent()` (`src/lib/server/auditLog.ts`). Cela vaut pour le compte d'un membre, les données d'administration, les réglages et les contenus partagés (tâches, wishlist, incidents, finances). Ajoute l'appel sans attendre qu'on te le demande : une action non tracée n'est pas terminée.

```ts
const mutation = await updateUserProfile(pk, { name: result.name, attributes: result.attributes });

if (mutation.changed) {
	await logAuditEvent(
		{ sub: user.sub, label: displayName(user) },
		'user',
		'profile.update',
		{ pk },
		{ before: mutation.before, after: mutation.after }
	);
}
```

1. **Côté serveur, après la réussite.** L'appel va dans l'action, une fois l'écriture faite. Jamais avant, jamais dans le navigateur, jamais si rien n'a changé.
2. **Auteur** : `{ sub: user.sub, label: displayName(user) }`.
3. **Source** : `'user'` si le membre agit sur ce qui est à lui, `'admin'` si un admin agit pour un autre. Si les deux peuvent utiliser la même action, calcule la source, par exemple `item.authorSub === user.sub ? 'user' : 'admin'`.
4. **Cible** : le membre concerné, `{ pk }`. Pour une action d'un membre sur lui-même, c'est son propre `pk`. Sans membre concerné, `{}`.
5. **Nom de l'action** : `domaine.verbe`, par exemple `wishlist.edit`. Ajoute aussitôt son libellé français dans `ACTION_LABELS` (`src/lib/auditDisplay.ts`), sinon le code brut s'affiche dans l'historique.
6. **Détails** : `{ before, after }` pour une modification, limités aux champs utiles. Prends les valeurs renvoyées par l'écriture elle-même, pas une seconde lecture.
7. **Ne l'entoure pas d'un `try/catch`.** La fonction ne lève jamais d'erreur : une trace qui échoue ne doit pas faire échouer une action réussie.

**Ce qui n'entre jamais dans l'audit.** Le journal est lu par tous les admins, et par le membre concerné sur `/profile`.

| Donnée | Ce qu'on trace |
| --- | --- |
| Contacts d'urgence | Le nombre avant et après, aucun nom ni téléphone |
| UUID d'un badge RFID | Le fait qu'il a changé, jamais sa valeur |
| IBAN | Les 4 derniers chiffres, avec `maskIban()` |
| Déclaration d'incident | Son id, son type, le nombre de photos, aucun contenu |
| Mot de passe, jeton, secret | Rien |

Pour toute autre donnée sensible, applique la même prudence et ajoute un cas à `tests/auditPrivacy.test.ts`.

Quelques actions anciennes ou anodines ne sont pas tracées (vote de la wishlist, couleur de l'avatar, préférence de notification). Elles ne servent pas de modèle.

## 2. Droits et sécurité

- **Le serveur décide.** Masquer un bouton ne protège rien : chaque action vérifie elle-même les droits.
- Une action admin commence par `requireAdminUser(locals)`. Une action de formulaire ne passe pas par les vérifications des `+layout.server.ts`.
- Les règles d'autorisation sont des fonctions pures et testées, comme `src/lib/wishlistRules.ts` et `src/lib/taskRules.ts`. La page et l'action utilisent les mêmes.
- Une donnée interdite n'est pas envoyée au navigateur, même cachée. Le `load` renvoie `null` à qui n'y a pas droit.
- Les données reçues d'un formulaire sont toujours validées côté serveur, dans un fichier `*Validation.ts`.
- `{@html}` uniquement avec un texte échappé, via `renderMiniMarkdown()`. Les requêtes SQL passent par les paramètres de `postgres`, jamais par une chaîne concaténée.
- Une action irréversible qui touche un accès physique demande une confirmation vérifiée aussi côté serveur.
- Un nom d'utilisateur reste en ASCII, pour éviter les sosies entre alphabets.

## 3. Vie privée

- Contacts d'urgence et liste des incidents : réservés aux admins.
- Trombinoscope : un membre y figure seulement s'il l'a choisi. Un lien vers sa fiche passe par `MemberName` et `visibleUsernames`, qui respectent ce choix.
- Aucune donnée personnelle dans un message d'erreur, un log ou une URL.
- Aucun appel à Gravatar : Passport fournit ses propres avatars (`src/lib/server/avatars.ts`). Si l'email d'un membre change, appelle `renameAvatar()`, car le fichier est nommé d'après l'email.

## 4. Pannes et services externes

- Tout `fetch` externe a un délai maximal avec `AbortSignal.timeout`, lecture de la réponse comprise.
- **Une panne n'est pas une liste vide.** Le repli est `null` (inconnu), pas `[]` ni `false`, dès que la différence peut changer une conclusion ou une décision. La page dit que l'information est indisponible. La checklist de l'accueil fait exception : elle masque ce qu'elle n'a pas pu vérifier.
- Distingue la panne (réseau, délai, 5xx) de l'erreur de requête (4xx), comme `AuthentikUnavailableError` et `AuthentikRequestError`.
- Une classe d'erreur qui n'est interceptée nulle part ne sert à rien : vérifie que chaque route concernée l'attrape.
- L'utilisateur voit un message français clair, jamais le message technique, qui va dans `console.error`.
- Une panne d'Authentik ne déconnecte personne. Une panne de Postgres ne casse pas les pages qui n'en dépendent pas.
- Si une opération réussit à moitié, dis exactement ce qui a été enregistré et ce qui ne l'a pas été.

## 5. Données

- **Par membre** : attributs Authentik. **Réglages de l'application** : table `app_settings`, via `SETTING_KEYS` et `getSetting()` (`src/lib/server/appSettings.ts`), modifiables sur `/admin/settings`. **Contenus** : Postgres.
- Un attribut Authentik se modifie avec les fonctions de `authentikAdmin.ts`, qui lisent, fusionnent puis écrivent. N'écrase jamais l'objet `attributes` entier.
- Toute table ou colonne passe par une nouvelle migration numérotée dans `src/lib/server/migrations.ts`. Pas de `CREATE TABLE` dans un module.
- Une migration existante n'est jamais modifiée, déplacée ni supprimée. Une erreur se corrige par une nouvelle migration. Choisis un numéro qu'aucun autre travail en cours n'utilise.
- Plusieurs écritures qui vont ensemble sont dans une transaction.
- Un membre est identifié par `sub` ou `pk`, jamais par son nom ou son pseudo, qui peuvent changer.
- Dates saisies ou affichées : heure de Bruxelles, via `src/lib/brusselsTime.ts`. Ne te fie pas au fuseau du serveur.

## 6. Notifications Mattermost

- Passe par `src/lib/server/mattermostBot.ts`. Un envoi raté ne fait jamais échouer une action : ces fonctions renvoient `false` et journalisent.
- Le canal et l'activation viennent de `/admin/settings`, jamais du code.
- Un message privé respecte la préférence du membre, lue avec `getNotificationPreferences()`. Les messages des tâches ne la lisent pas encore : ne les prends pas comme modèle.
- Un message public ne contient aucune donnée réservée aux admins.
- N'annonce qu'un vrai changement, pas le même statut enregistré deux fois.

## 7. Code

- Cherche d'abord ce qui existe et réutilise-le. Suis exactement le style du fichier voisin, sans le réinventer.
- Fais ce qui est demandé, rien de plus. Pas de refactor, de dépendance ou de réglage ajouté au passage.
- Svelte 5 avec les runes (`$state`, `$derived`, `$props`). TypeScript sans `any` ni `!` évitables.
- Les modules qui touchent aux secrets ou à la base restent dans `src/lib/server`.
- Un commentaire explique pourquoi, et reste vrai. Avant d'écrire « comme dans tel fichier », ouvre ce fichier.
- Un texte français fourni par quelqu'un : corrige seulement les vraies fautes, ne le reformule pas.

## 8. Avant de dire que c'est terminé

Compiler ne prouve pas que ça marche. Vérifie que :

- [ ] chaque nouvelle fonction, erreur ou option est réellement utilisée, par une recherche dans le code ;
- [ ] chaque action qui écrit est tracée, avec son libellé dans `ACTION_LABELS` ;
- [ ] les droits sont vérifiés côté serveur, y compris pour un membre qui appelle l'action directement ;
- [ ] la panne de chaque service externe donne un message clair ;
- [ ] une règle d'autorisation ou une validation nouvelle a ses tests dans `tests/` ;
- [ ] la page respecte `docs/DESIGN.md`, sur mobile et sur grand écran ;
- [ ] les commentaires décrivent le code tel qu'il est.

Annonce ce que tu n'as pas pu vérifier.
