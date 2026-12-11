# Design de Passport

À lire **avant** de créer ou de modifier une page, un composant ou un texte affiché. La référence est le code de `main`. En cas de doute, copie un modèle existant au lieu d'en inventer un.

## 1. Les règles à ne jamais enfreindre

1. **Noir, blanc, jaune LgHS.** Aucune autre couleur décorative. Le vert, le rouge et l'orange servent uniquement à indiquer un état.
2. **Angles droits.** Pas de `rounded`, `rounded-md` ou `rounded-lg`. `rounded-full` est réservé aux pastilles d'état, aux interrupteurs, aux avatars et aux boutons ronds du menu.
3. **Pas d'ombre.** Le relief vient des bordures noires. La seule ombre dure est celle du toast.
4. **Pas de nouveau style.** Pas de dégradé, de flou, de carte flottante, de mode sombre, de police, d'illustration ou de bibliothèque d'interface ou d'icônes. Les fondus au bord des listes défilantes existent déjà et restent la seule exception pour les dégradés.
5. **Une seule police**, Open Sans, en 400 et 700. Le `font-mono` sert aux identifiants et aux codes (UUID, IBAN, canal Mattermost).
6. **Tailwind dans le balisage.** N'ajoute rien à `src/app.css` et ne change pas la configuration sans accord.
7. **Ne touche pas à ce qui n'est pas demandé.** Corriger le mobile ne doit pas changer le bureau, et inversement.
8. **Tutoiement partout**, dans un français simple (section 9).

## 2. Jetons

| Rôle | Classe |
| --- | --- |
| Texte, bordures, bandeaux, bouton principal | `black` |
| Fond de page, texte sur noir | `white` |
| Accent : lien, page active, succès, pouvoir d'admin | `lghs-yellow` (`#ffd800`) |
| Texte secondaire | `text-gray-600` |
| Aide, compteur, métadonnée | `text-xs text-gray-500` |
| Fond d'information ou de liste vide | `bg-gray-100` |
| Texte d'exemple d'un champ | `placeholder:text-gray-300` |
| Erreur, action destructive | `text-red-700`, fond `bg-red-600` avec texte blanc |
| Succès, valeur positive | `text-green-700`, pastille `bg-green-600` |
| Blocage, avertissement | `text-orange-700` (pas `orange-600`) |
| Inconnu, inactif | pastille `bg-gray-400` |

Un état n'est jamais indiqué par la couleur seule : ajoute un texte, ou un `aria-label` si la pastille est seule.

| Texte | Classe |
| --- | --- |
| Titre de page et de section | `text-base font-bold uppercase` |
| Corps, champ, tableau, bouton | `text-sm` |
| Aide, petite action, étiquette | `text-xs` |
| Étiquette très compacte dans un tableau | `text-[10px] font-bold uppercase` |

Pas de `text-xl` ou plus dans une page ordinaire. Les grandes tailles sont réservées au code des pages d'erreur et aux initiales des avatars du trombinoscope.

**Bordures.** `border border-black` par défaut. `border-4 border-black` pour ce qui doit s'imposer : modale, alerte, zone de danger, toast.

**Espacements.** `mb-6` entre deux blocs, `mb-4` entre deux champs, `gap-4` dans une grille, `p-4` dans un bloc, `px-4 py-3` dans un bandeau.

## 3. Page

La mise en page (`+layout.svelte`) fournit déjà le menu, l'en-tête, le pied de page, les marges et la largeur `max-w-5xl`. Une page n'ajoute ni conteneur centré, ni largeur globale, ni `min-h-screen`. C'est la colonne de contenu qui défile, pas le `body`.

```svelte
<svelte:head>
	<title>Wishlist — Passport</title>
</svelte:head>

<h1 class="mb-6 bg-black px-4 py-3 text-base font-bold text-white uppercase">Wishlist</h1>
```

- Page d'administration : `<title>Membres — Administration — Passport</title>`.
- `mb-2` au lieu de `mb-6` si une introduction suit, en `mb-6 text-sm text-gray-600`.
- Section : même bandeau noir, en `<h2>` avec `mb-4`.
- Une nouvelle entrée de menu reprend les classes de `Sidebar.svelte`. Si sa section est repliable, son chemin va aussi dans `SECTION_PATHS`.

## 4. Boutons et liens

```svelte
<!-- Action principale -->
<button type="submit" class="btn-primary px-4 py-2 text-sm disabled:opacity-50">Enregistrer</button>

<!-- Lien qui a l'apparence d'un bouton -->
<a href="/github" class="no-underline-fx btn-primary inline-block px-4 py-2 text-sm">Continuer</a>

<!-- Annuler -->
<button type="button" class="text-sm underline">Annuler</button>

<!-- Petites actions, en bas d'un bloc ou d'une modale -->
<button type="button" class="text-xs font-bold uppercase underline">Modifier</button>
<button type="submit" class="text-xs font-bold text-red-700 uppercase underline">Supprimer</button>

<!-- Possible seulement grâce au rôle d'admin, sur une page de membre -->
<button type="submit" class="border border-black bg-lghs-yellow px-3 py-1.5 text-xs font-bold uppercase">
	Exaucer
</button>
```

- Pendant l'envoi, le bouton est désactivé et son texte change : « Enregistrer » devient « Enregistrement… ».
- Un filtre actif est en `bg-black text-white`, un filtre inactif en `hover:bg-black hover:text-white`.
- Un lien dans du texte n'a besoin d'aucune classe : le soulignement jaune est automatique.
- `no-underline-fx` sert aux liens qui contiennent un bloc, une image ou un bouton.
- Un nom de membre passe par `MemberName`, jamais par un lien écrit à la main.

## 5. Formulaires

```svelte
<div class="mb-4">
	<label class="mb-1 block text-sm font-bold uppercase" for="link">
		Lien <span class="text-xs font-normal normal-case">(optionnel)</span>
	</label>
	<input
		id="link"
		name="link"
		type="url"
		placeholder="https://…"
		class="w-full border border-black px-3 py-2 text-sm placeholder:text-gray-300"
	/>
	<p class="mt-1 text-xs text-gray-500">Texte d'aide.</p>
</div>
```

- Le libellé est toujours visible et relié au champ par `for` et `id`. Il est en `text-sm`, pas en `text-xs`.
- Mêmes classes pour `select` et `textarea`.
- Deux colonnes : `grid grid-cols-1 gap-4 md:grid-cols-2`.
- Case ou bouton radio : `flex items-center gap-2 text-sm` sur le `label`.
- Réglage oui/non : l'interrupteur `toggle` de `src/routes/admin/settings/+page.svelte`.
- Choix dans une longue liste (un tiers parmi des dizaines) : un champ texte qui filtre, avec la liste juste en dessous, dans le flux de la page (pas de menu flottant ni d'ombre) et l'élément actif en `bg-black text-white`. Modèle : `src/lib/components/compta/TiersPicker.svelte`. Une courte liste reste un `select`.
- Champ fichier : zone en pointillés qui affiche le nom du fichier choisi, modèle de `src/routes/incidents/+page.svelte`. Dans un formulaire en pleine largeur, la zone prend toute la largeur (`h-24 w-full border border-dashed border-black`), modèle : l'import CSV de `src/routes/compta/banque/[id]/+page.svelte`.
- Formulaires SvelteKit avec `use:enhance`. Utilise `update({ reset: false })` si les valeurs doivent rester affichées.

## 6. Blocs et messages

```svelte
<!-- Bloc -->
<div class="border border-black p-4">…</div>

<!-- Bloc titré -->
<section class="border border-black">
	<h2 class="bg-black px-4 py-3 text-base font-bold text-white uppercase">Anniversaires</h2>
	<div class="p-4">…</div>
</section>

<!-- Information ou liste vide -->
<p class="border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">Aucun résultat.</p>

<!-- Succès persistant, puis erreur persistante -->
<p class="mb-6 border-4 border-black bg-lghs-yellow px-4 py-3 text-sm font-bold">…</p>
<p class="mb-6 border-4 border-black bg-red-600 px-4 py-3 text-sm font-bold text-white">…</p>

<!-- Pastille d'état -->
<span class="inline-block h-2 w-2 shrink-0 rounded-full bg-green-600" aria-hidden="true"></span>

<!-- Étiquette -->
<span class="inline-flex border border-black px-2 py-0.5 text-xs font-bold uppercase">Achat</span>
```

- **Toast** pour un retour bref : `showToast('success', 'Proposition ajoutée.')`.
- **Bandeau persistant** si la personne doit lire, copier ou agir. `/badge` et l'IBAN de `/cotisation` le gardent volontairement : ne les convertis pas en toast.
- **Vide et indisponible sont deux choses.** Une lecture en échec ne s'affiche jamais comme « Aucun résultat ».
- **Suppression courante** : `confirm()` avec la conséquence écrite, par exemple « Supprimer cette tâche ? ».
- **Action irréversible** : bloc `border-4 border-black` entre deux bandes `hazard-stripes h-2`, avec une case à cocher avant le bouton. Modèle : `src/routes/badge/+page.svelte`.
- **Onglets** : modèle de `src/routes/profile/+page.svelte`, défilables sur mobile.

## 7. Modales

Une nouvelle modale utilise un `<dialog>` natif ouvert avec `showModal()`. Modèle : `src/routes/tasks/+page.svelte`.

```svelte
<dialog
	bind:this={dialog}
	onclick={(event) => {
		if (event.target === dialog) dialog.close();
	}}
	aria-labelledby="task-title"
	class="m-auto max-h-[85vh] w-[calc(100%-2rem)] max-w-4xl overflow-y-auto border-4 border-black bg-white p-4 text-left backdrop:bg-black/50"
>
	<div class="mb-3 flex items-start justify-between gap-4">
		<h2 id="task-title" class="text-base font-bold break-words uppercase">…</h2>
		<button
			type="button"
			onclick={() => dialog?.close()}
			aria-label="Fermer"
			class="shrink-0 px-2 text-lg leading-none font-bold"
		>
			×
		</button>
	</div>
</dialog>
```

- Sections séparées par `border-t border-black pt-3`. Les liens Modifier et Supprimer sont en bas.
- `max-w-4xl` pour un contenu détaillé, `max-w-lg` pour un contenu court.
- Les modales en `<div role="dialog">` de la wishlist, de l'audit, du profil et de l'avatar sont plus anciennes : ne les prends pas comme modèle, et ne les convertis pas sans demande.

## 8. Tableaux et mobile

```svelte
<!-- Mobile : cartes empilées -->
<div class="space-y-2 sm:hidden">
	{#each rows as row (row.id)}
		<div class="border border-black p-3 text-sm">…</div>
	{/each}
</div>

<!-- À partir de sm : vrai tableau -->
<div class="hidden overflow-x-auto sm:block">
	<table class="w-full border-collapse text-sm">
		<thead>
			<tr class="bg-black text-white uppercase">
				<th class="border border-black px-3 py-2 text-left">Date</th>
			</tr>
		</thead>
		<tbody>
			{#each rows as row (row.id)}
				<tr><td class="border border-black px-3 py-2">…</td></tr>
			{/each}
		</tbody>
	</table>
</div>
```

- Aucun défilement horizontal de la page sur mobile.
- Si la **disposition** change entre mobile et bureau, écris deux blocs (`sm:hidden` et `hidden sm:block`). Si seule une **taille** change, une classe comme `md:grid-cols-2` suffit.
- Ligne entièrement cliquable : modèle de `src/routes/admin/+page.svelte`, avec `group-hover:bg-black group-hover:text-white`. Si les cellules n'ont pas toutes la même hauteur (une ligne de détail sous un libellé), mets aussi `transition-colors group-hover:bg-black group-hover:text-white` sur le `td`, sinon des bandes blanches restent au survol. Modèle : `src/routes/compta/banque/[id]/+page.svelte`.
- Pagination : « Précédent », « Page 1 / 3 », « Suivant ». Modèle : `src/routes/admin/audit/+page.svelte`.
- **Tableau dont les cellules sont des champs de formulaire.** Les deux blocs ne conviennent pas : chaque champ existerait deux fois dans la page, et la copie cachée serait envoyée aussi. Un seul tableau, qui devient une pile de cartes sous `sm` : `tbody` en `block space-y-2 sm:table-row-group sm:space-y-0`, chaque `tr` en `block border border-black p-3 sm:table-row sm:border-0 sm:p-0`, chaque `td` en `block sm:table-cell sm:border sm:border-black sm:px-3 sm:py-2`, et le libellé de chaque champ visible seulement sous `sm`. Modèle : l'annexe de `src/routes/compta/journal/+page.svelte`.

## 9. Textes

- **Tu, ton, tes.** Jamais « vous » pour s'adresser à un membre.
- Le bouton nomme l'action : « Ajouter », « Copier le lien ». Pas « OK » ni « Valider ».
- Un retour est une phrase courte au passé : « Proposition modifiée. »
- Une erreur dit ce qui a échoué et quoi faire. Elle ne montre jamais de message technique.
- Pas de tiret cadratin pour une incise. Utilise un point, une virgule ou des parenthèses. Les séparateurs des balises `<title>` restent.
- Les majuscules viennent de la classe `uppercase`, pas du texte.
- Ne coupe jamais un texte au milieu d'une phrase.
- Dates et montants avec `Intl` en `fr-BE`.
- Les emojis servent seulement à repérer un type ou un statut déjà défini dans un fichier comme `wishlistDisplay.ts`. Pas d'emoji dans un titre.

## 10. Accessibilité et mouvement

- Un bouton sans texte a un `aria-label`. Une icône décorative a `aria-hidden="true"`.
- Un bloc repliable a `aria-expanded`.
- Ne supprime pas le contour de focus.
- Mouvements courts : `transition-colors` au survol, environ 150 à 250 ms. Respecte `prefers-reduced-motion`.

## 11. À réutiliser

| Besoin | Fichier |
| --- | --- |
| Toast | `src/lib/stores/toast.svelte.ts` |
| Nom d'un membre | `src/lib/components/MemberName.svelte` |
| Auteur d'un événement d'audit | `src/lib/components/AuditActor.svelte` |
| Saisie d'étiquettes | `src/lib/components/TagInput.svelte` |
| Statut de cotisation | `src/lib/components/CotisationStatusBlock.svelte` |
| Libellés et couleurs de cotisation | `src/lib/types.ts` |
| Texte avec gras, italique, souligné | `src/lib/renderMiniMarkdown.ts` |

## 12. Avant de terminer

- [ ] Je peux citer la page existante qui m'a servi de modèle.
- [ ] Aucune couleur, ombre, police ou forme nouvelle, aucun angle arrondi.
- [ ] Titres, boutons, champs et tableaux ont les classes de ce document.
- [ ] J'ai regardé la page à 375 px et sur grand écran.
- [ ] Les états vide, erreur, envoi en cours et désactivé sont prévus.
- [ ] Les textes tutoient.
- [ ] Ma modification ne change pas l'apparence d'une page qu'on ne m'a pas demandé de modifier.

S'il faut vraiment un nouveau modèle, explique pourquoi aucun modèle existant ne convient, et ajoute-le ici en même temps.
