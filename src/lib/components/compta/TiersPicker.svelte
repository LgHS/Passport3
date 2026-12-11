<script lang="ts">
	import { rechercherTiers, type TiersChoix } from '$lib/tiersRecherche';

	// A list of tiers searched by typing a name or an enterprise number (BCE), instead of a <select>
	// to scroll through. The choice is submitted through a hidden input under `name`, so the server
	// reads the same field as before. The label is the caller's, tied to the text field by `id`.
	let {
		id,
		name,
		tiers,
		value = '',
		sansChoix = null,
		vide = 'Aucun tiers ne correspond. Crée-le d’abord dans Tiers.'
	}: {
		id: string;
		name: string;
		tiers: TiersChoix[];
		// The chosen tiers' id, as the form sends it back after a failed submission.
		value?: string;
		// What happens if nothing is chosen, when that's allowed (« Créer « Fournil SRL » »…).
		sansChoix?: string | null;
		// What the list says when nothing matches.
		vide?: string;
	} = $props();

	// The list never shows more than this: past it, the treasurer narrows the search.
	const MAX = 8;

	// svelte-ignore state_referenced_locally
	let choisi = $state<TiersChoix | null>(tiers.find((t) => String(t.id) === value) ?? null);
	// svelte-ignore state_referenced_locally
	let recherche = $state(choisi?.nom ?? '');
	let ouvert = $state(false);
	let actif = $state(0);

	const resultats = $derived(rechercherTiers(tiers, choisi && recherche === choisi.nom ? '' : recherche));
	const affiches = $derived(resultats.slice(0, MAX));

	function choisir(t: TiersChoix) {
		choisi = t;
		recherche = t.nom;
		ouvert = false;
	}

	function saisir(texte: string) {
		recherche = texte;
		// Typing again means looking for someone else: the previous choice is dropped.
		if (choisi && texte !== choisi.nom) choisi = null;
		ouvert = true;
		actif = 0;
	}

	function touche(event: KeyboardEvent) {
		if (event.key === 'ArrowDown') {
			event.preventDefault();
			ouvert = true;
			actif = Math.min(actif + 1, affiches.length - 1);
		} else if (event.key === 'ArrowUp') {
			event.preventDefault();
			actif = Math.max(actif - 1, 0);
		} else if (event.key === 'Enter' && ouvert && affiches[actif]) {
			// Picks the highlighted tiers instead of submitting the whole form.
			event.preventDefault();
			choisir(affiches[actif]);
		} else if (event.key === 'Escape') {
			ouvert = false;
		}
	}
</script>

<input
	{id}
	type="text"
	role="combobox"
	autocomplete="off"
	aria-autocomplete="list"
	aria-expanded={ouvert}
	aria-controls="{id}-liste"
	aria-activedescendant={ouvert && affiches[actif] ? `${id}-${affiches[actif].id}` : undefined}
	placeholder="Nom ou numéro d'entreprise (BCE)"
	value={recherche}
	oninput={(e) => saisir(e.currentTarget.value)}
	onfocus={() => (ouvert = true)}
	onblur={() => (ouvert = false)}
	onkeydown={touche}
	class="w-full border border-black px-3 py-2 text-sm placeholder:text-gray-300"
/>
<input type="hidden" {name} value={choisi?.id ?? ''} />

{#if ouvert}
	<ul id="{id}-liste" role="listbox" class="max-h-72 overflow-y-auto border border-t-0 border-black text-sm">
		{#each affiches as t, i (t.id)}
			<!-- mousedown, not click: the text field's blur would close the list before a click lands. -->
			<li
				id="{id}-{t.id}"
				role="option"
				aria-selected={i === actif}
				onmousedown={(e) => {
					e.preventDefault();
					choisir(t);
				}}
				onmouseenter={() => (actif = i)}
				class="cursor-pointer px-3 py-2 transition-colors {i === actif ? 'bg-black text-white' : ''}"
			>
				{t.nom}
				{#if t.numeroEntreprise}<span class="block font-mono text-xs opacity-70">BCE {t.numeroEntreprise}</span>{/if}
			</li>
		{:else}
			<li class="bg-gray-100 px-3 py-2 text-gray-600">{vide}</li>
		{/each}
		{#if resultats.length > MAX}
			<li class="px-3 py-2 text-xs text-gray-500">Et {resultats.length - MAX} autres : précise ta recherche.</li>
		{/if}
	</ul>
{/if}

{#if choisi?.numeroEntreprise && !ouvert}
	<p class="mt-1 font-mono text-xs text-gray-500">BCE {choisi.numeroEntreprise}</p>
{:else if !choisi && sansChoix}
	<p class="mt-1 text-xs text-gray-500">Sans choix : {sansChoix}</p>
{/if}
