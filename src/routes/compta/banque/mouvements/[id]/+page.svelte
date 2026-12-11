<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '@sveltejs/kit';
	import { showToast } from '$lib/stores/toast.svelte';
	import { RUBRIQUE_LABEL, RUBRIQUES_DEPENSES, RUBRIQUES_RECETTES } from '$lib/rubriques';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	type Lettrage = PageData['lettrages'][number];

	const m = $derived(data.mouvement);
	const dateFormat = new Intl.DateTimeFormat('fr-BE', { dateStyle: 'medium', timeZone: 'UTC' });
	const amountFormat = new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR' });
	const fmt = (d: Date) => dateFormat.format(d);

	$effect(() => {
		if (form?.success) showToast('success', form.success);
		else if (form?.error) showToast('error', form.error);
	});

	let editing = $state(false);
	let savingEdit = $state(false);
	let deleting = $state(false);
	let lettrant = $state(false);
	let creatingCotisation = $state(false);
	// One allocation at a time: the id of the one whose heading or removal is being sent.
	let rubriqueEnCours = $state<number | null>(null);
	let retraitEnCours = $state<number | null>(null);

	// Keeps a form's submit button busy for the round-trip; `close` runs once it worked.
	function busy(set: (v: boolean) => void, close?: () => void): SubmitFunction {
		return () => {
			set(true);
			return async ({ result, update }) => {
				await update({ reset: false });
				set(false);
				if (result.type === 'success') close?.();
			};
		};
	}

	const smallBtn = 'text-xs font-bold uppercase underline';
	const dangerBtn = 'text-xs font-bold text-red-700 uppercase underline';

	// Which allocation form is open: an invoice, a free-amount dues payment, or "something else".
	// A member's payment with a cotisation to propose opens on that tab, unless an invoice of theirs
	// is waiting to be paid.
	// The initial tab only: seeded once from the load, then the treasurer's clicks own it.
	const ongletInitial = (d: PageData) => (d.proposition && !d.factures.some((f) => f.tiersId === d.tiersSuggere?.id) ? 'cotisation' : 'facture');
	// The free cotisation's length: this many months, quarters, half-years or years.
	let dureeNombre = $state(1);
	let mode = $state<'facture' | 'cotisation' | 'note_de_frais' | 'autre' | 'garantie'>(untrack(() => ongletInitial(data)));
	let noteId = $state<number | null>(null);
	const noteChoisie = $derived(data.notes.find((n) => n.id === noteId) ?? null);
	let factureId = $state<number | null>(null);
	const factureChoisie = $derived(data.factures.find((f) => f.id === factureId) ?? null);
	// Default allocation: what's left on the movement, capped by what the invoice still owes.
	const montantDefaut = $derived(factureChoisie ? Math.min(m.reste, Math.abs(factureChoisie.total)) : m.reste);

	// Only a structured communication (+++123/4567/89012+++) is a code, shown in font-mono; a free
	// one is text.
	const communicationStructuree = $derived(/^[+*]{0,3}\s*\d{3}\/?\d{4}\/?\d{5}\s*[+*]{0,3}$/.test(m.communication ?? ''));

	// What removing an allocation undoes, said in the confirmation.
	const consequenceRetrait = (l: Lettrage) =>
		l.cibleType === 'facture'
			? 'La facture redeviendra à payer.'
			: l.cibleType === 'cotisation'
				? 'La cotisation redeviendra en attente de paiement.'
				: l.cibleType === 'note_de_frais'
					? 'La note de frais redeviendra à rembourser.'
					: 'Le mouvement redeviendra à lettrer.';

	const inputClass = 'w-full border border-black px-3 py-2 text-sm placeholder:text-gray-300';
	const labelClass = 'mb-1 block text-sm font-bold uppercase';
	const h2Class = 'mb-4 bg-black px-4 py-3 text-base font-bold text-white uppercase';
	const tab = 'shrink-0 px-4 py-2 font-bold whitespace-nowrap uppercase transition-colors';
	const tabState = (actif: boolean) => (actif ? 'bg-black text-white' : 'hover:bg-black hover:text-white');

	// Edge fades on the scrollable tab strip, only on the side(s) with more to reveal (profile model).
	let tabScrollEl = $state<HTMLDivElement | null>(null);
	let canScrollTabsLeft = $state(false);
	let canScrollTabsRight = $state(false);

	function updateTabScrollFade() {
		const el = tabScrollEl;
		if (!el) return;
		canScrollTabsLeft = el.scrollLeft > 0;
		// -1px tolerance for sub-pixel rounding.
		canScrollTabsRight = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
	}

	$effect(() => {
		const el = tabScrollEl;
		if (!el) return;
		updateTabScrollFade();
		el.addEventListener('scroll', updateTabScrollFade, { passive: true });
		window.addEventListener('resize', updateTabScrollFade);
		return () => {
			el.removeEventListener('scroll', updateTabScrollFade);
			window.removeEventListener('resize', updateTabScrollFade);
		};
	});
</script>

{#snippet submit(pending: boolean, idle: string, working: string)}
	<button type="submit" disabled={pending} class="btn-primary px-4 py-2 text-sm disabled:opacity-50">
		{pending ? working : idle}
	</button>
{/snippet}

<svelte:head>
	<title>Mouvement du {fmt(m.dateValeur)} — Compta — Passport</title>
</svelte:head>

<section>
	<a href="/compta/banque/{m.compteId}" class="mb-4 inline-block text-sm">← Retour à {m.compteNom}</a>
	<h1 class="mb-6 bg-black px-4 py-3 text-base font-bold text-white uppercase">Mouvement du {fmt(m.dateValeur)}</h1>

	<div class="mb-6 border border-black p-4 text-sm">
		<p><span class="font-bold uppercase">Montant :</span> <span class="font-bold">{amountFormat.format(m.montant)}</span></p>
		<p class="mt-1"><span class="font-bold uppercase">Libellé :</span> {m.libelle}</p>
		<p class="mt-1">
			<span class="font-bold uppercase">Contrepartie :</span>
			{m.contrepartieNom ?? '—'}{#if m.contrepartieIban}{' · '}<span class="font-mono">{m.contrepartieIban}</span>{/if}
			{#if data.tiersSuggere}
				→ <a href="/compta/tiers/{data.tiersSuggere.id}">{data.tiersSuggere.nom}</a>
			{/if}
		</p>
		<p class="mt-1">
			<span class="font-bold uppercase">Communication :</span>
			<span class={communicationStructuree ? 'font-mono' : ''}>{m.communication ?? '—'}</span>
		</p>
		<p class="mt-1 {m.reste > 0 ? 'text-orange-700' : ''}">
			<span class="font-bold uppercase">Reste à lettrer :</span>
			{amountFormat.format(m.reste)}{m.transfertId !== null ? ' (virement interne)' : ''}
		</p>

		{#if !editing}
			<div class="mt-4 flex flex-wrap items-center gap-4">
				<button type="button" onclick={() => (editing = true)} class={smallBtn}>Modifier</button>
				<form
					method="POST"
					action="?/supprimer"
					use:enhance={({ cancel }) => {
						const quoi = m.transfertId !== null ? 'ce virement interne (ses deux écritures)' : 'ce mouvement';
						if (!confirm(`Supprimer ${quoi} ?${data.importe ? ' Il vient d’un extrait : le solde ne correspondra plus à celui de la banque.' : ''}`)) {
							cancel();
							return;
						}
						deleting = true;
						return async ({ update }) => {
							await update();
							deleting = false;
						};
					}}
				>
					<button type="submit" disabled={m.lettre > 0 || deleting} class="{dangerBtn} disabled:opacity-50">
						{deleting ? 'Suppression…' : 'Supprimer'}
					</button>
				</form>
				{#if m.lettre > 0}
					<span class="text-xs text-gray-500">Retire d'abord ses lettrages pour pouvoir le supprimer.</span>
				{/if}
			</div>
		{/if}
	</div>

	{#if editing}
		<form
			method="POST"
			action="?/modifier"
			class="mb-6 border border-black p-4"
			use:enhance={busy((b) => (savingEdit = b), () => (editing = false))}
		>
			<h3 class="mb-4 text-sm font-bold uppercase">Modifier le mouvement</h3>
			<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
				{#if data.importe}
					<p class="text-sm text-gray-600 md:col-span-2">
						Ce mouvement vient d'un extrait : sa date et son montant sont ceux de la banque et ne se modifient pas.
					</p>
				{:else}
					<div>
						<label class={labelClass} for="dateValeur">Date</label>
						<input id="dateValeur" name="dateValeur" type="date" required value={data.dateValeurIso} class={inputClass} />
					</div>
					{#if m.transfertId === null}
						<div>
							<label class={labelClass} for="sens">Sens</label>
							<select id="sens" name="sens" class={inputClass}>
								<option value="entree" selected={m.montant > 0}>Entrée</option>
								<option value="sortie" selected={m.montant < 0}>Sortie</option>
							</select>
						</div>
					{/if}
					<div>
						<label class={labelClass} for="montant-edit">Montant (€)</label>
						<input id="montant-edit" name="montant" type="text" inputmode="decimal" required value={Math.abs(m.montant).toFixed(2)} class={inputClass} />
					</div>
				{/if}
				<div class="md:col-span-2">
					<label class={labelClass} for="libelle-edit">Libellé</label>
					<input id="libelle-edit" name="libelle" type="text" required value={m.libelle} class={inputClass} />
				</div>
				{#if m.transfertId === null}
					<div>
						<label class={labelClass} for="contrepartieNom">Contrepartie <span class="text-xs font-normal normal-case">(optionnel)</span></label>
						<input id="contrepartieNom" name="contrepartieNom" type="text" value={m.contrepartieNom ?? ''} class={inputClass} />
					</div>
					<div>
						<label class={labelClass} for="contrepartieIban">IBAN de la contrepartie <span class="text-xs font-normal normal-case">(optionnel)</span></label>
						<input id="contrepartieIban" name="contrepartieIban" type="text" value={m.contrepartieIban ?? ''} class="{inputClass} font-mono uppercase" />
					</div>
					<div class="md:col-span-2">
						<label class={labelClass} for="communication">Communication <span class="text-xs font-normal normal-case">(optionnel)</span></label>
						<input id="communication" name="communication" type="text" value={m.communication ?? ''} class={inputClass} />
					</div>
				{:else}
					<p class="text-sm text-gray-600 md:col-span-2">Virement interne : l'autre compte est modifié en même temps.</p>
				{/if}
				<div class="flex flex-wrap items-center gap-4 md:col-span-2">
					{@render submit(savingEdit, 'Enregistrer', 'Enregistrement…')}
					<button type="button" onclick={() => (editing = false)} class="text-sm underline">Annuler</button>
				</div>
			</div>
		</form>
	{/if}

	<h2 class={h2Class}>Lettrages</h2>
	{#if data.lettrages.length > 0}
		{#snippet rubriqueDuLettrage(l: Lettrage, id: string, mobile: boolean)}
			{#if l.horsResultat}
				{#if mobile}<p class={labelClass}>Rubrique des comptes annuels</p>{/if}
				<p class="text-sm {mobile ? '' : 'py-1'}">
					Aucune
					<span class="block text-xs text-gray-500">Une garantie n'est ni une recette ni une dépense.</span>
				</p>
			{:else if l.cibleType === 'facture'}
				<!-- An invoice's heading is the invoice's, whatever paid it: it's chosen on its page. -->
				{#if mobile}<p class={labelClass}>Rubrique des comptes annuels</p>{/if}
				<p class="text-sm {mobile ? '' : 'py-1'}">
					{RUBRIQUE_LABEL[l.rubrique]}{l.rubriqueChoisie ? '' : ' (par défaut)'}
					<span class="block text-xs text-gray-500">définie sur <a href={l.cibleHref}>la facture</a></span>
				</p>
			{:else}
				<form method="POST" action="?/rubrique" use:enhance={busy((b) => (rubriqueEnCours = b ? l.id : null))}>
					<input type="hidden" name="lettrageId" value={l.id} />
					<label class={mobile ? labelClass : 'sr-only'} for={id}>Rubrique des comptes annuels</label>
					<div class="flex flex-wrap items-center gap-x-4 gap-y-2">
						<select {id} name="rubrique" class={mobile ? inputClass : 'border border-black px-2 py-1 text-sm'}>
							{#if !l.rubriqueChoisie}<option value="" selected>{RUBRIQUE_LABEL[l.rubrique]} (par défaut)</option>{/if}
							{#each l.rubriqueSens === 'recette' ? RUBRIQUES_RECETTES : RUBRIQUES_DEPENSES as r (r)}
								<option value={r} selected={l.rubriqueChoisie && l.rubrique === r}>{RUBRIQUE_LABEL[r]}</option>
							{/each}
							{#if l.rubriqueChoisie}<option value="">Revenir à la rubrique par défaut</option>{/if}
						</select>
						<button type="submit" disabled={rubriqueEnCours === l.id} class="{smallBtn} disabled:opacity-50">
							{rubriqueEnCours === l.id ? 'Enregistrement…' : 'Enregistrer'}
						</button>
					</div>
				</form>
			{/if}
		{/snippet}
		{#snippet retirer(l: Lettrage)}
			<form
				method="POST"
				action="?/delettrer"
				use:enhance={({ cancel }) => {
					if (!confirm(`Retirer ce paiement ? ${consequenceRetrait(l)}`)) {
						cancel();
						return;
					}
					retraitEnCours = l.id;
					return async ({ update }) => {
						await update({ reset: false });
						retraitEnCours = null;
					};
				}}
			>
				<input type="hidden" name="lettrageId" value={l.id} />
				<button type="submit" disabled={retraitEnCours === l.id} class="{dangerBtn} disabled:opacity-50">
					{retraitEnCours === l.id ? 'Retrait…' : 'Retirer'}
				</button>
			</form>
		{/snippet}

		<!-- Mobile: stacked cards, no horizontal scroll. From sm: a real table instead. -->
		<div class="mb-6 space-y-2 sm:hidden">
			{#each data.lettrages as l (l.id)}
				<div class="border border-black p-3 text-sm">
					<p class="font-bold">{#if l.cibleHref}<a href={l.cibleHref}>{l.cibleLabel}</a>{:else}{l.cibleLabel}{/if}</p>
					<p class="mt-1 mb-3"><span class="font-bold uppercase">Montant :</span> {amountFormat.format(l.montant)}</p>
					{@render rubriqueDuLettrage(l, `rubrique-m-${l.id}`, true)}
					<div class="mt-3">{@render retirer(l)}</div>
				</div>
			{/each}
		</div>

		<div class="mb-6 hidden overflow-x-auto sm:block">
			<table class="w-full border-collapse text-sm">
				<thead>
					<tr class="bg-black text-white uppercase">
						<th class="border border-black px-3 py-2 text-left">Lettré sur</th>
						<th class="border border-black px-3 py-2 text-left">Rubrique des comptes annuels</th>
						<th class="border border-black px-3 py-2 text-right">Montant</th>
						<th class="border border-black px-3 py-2"><span class="sr-only">Actions</span></th>
					</tr>
				</thead>
				<tbody>
					{#each data.lettrages as l (l.id)}
						<tr>
							<td class="border border-black px-3 py-2">
								{#if l.cibleHref}<a href={l.cibleHref}>{l.cibleLabel}</a>{:else}{l.cibleLabel}{/if}
							</td>
							<td class="border border-black px-3 py-1">
								{@render rubriqueDuLettrage(l, `rubrique-d-${l.id}`, false)}
							</td>
							<td class="border border-black px-3 py-2 text-right whitespace-nowrap">{amountFormat.format(l.montant)}</td>
							<td class="border border-black px-3 py-2 text-right">{@render retirer(l)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else}
		<p class="mb-6 border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">Aucun lettrage.</p>
	{/if}

	{#if m.reste > 0 && m.transfertId === null}
		<h2 class={h2Class}>Lettrer {amountFormat.format(m.reste)}</h2>
		<div class="relative mb-6">
			<div bind:this={tabScrollEl} class="no-scrollbar flex flex-nowrap overflow-x-auto border-b-4 border-black text-sm">
				<button type="button" onclick={() => (mode = 'facture')} class="{tab} {tabState(mode === 'facture')}">Facture</button>
				{#if m.montant > 0}
					<button type="button" onclick={() => (mode = 'cotisation')} class="{tab} {tabState(mode === 'cotisation')}">Cotisation libre</button>
				{:else if data.notes.length > 0}
					<button type="button" onclick={() => (mode = 'note_de_frais')} class="{tab} {tabState(mode === 'note_de_frais')}">Note de frais</button>
				{/if}
				{#if data.garanties.length > 0}
					<button type="button" onclick={() => (mode = 'garantie')} class="{tab} {tabState(mode === 'garantie')}">Garantie</button>
				{/if}
				<button type="button" onclick={() => (mode = 'autre')} class="{tab} {tabState(mode === 'autre')}">Autre</button>
			</div>
			{#if canScrollTabsLeft}
				<div class="pointer-events-none absolute top-0 left-0 bottom-1 w-8 bg-gradient-to-r from-white to-transparent" aria-hidden="true"></div>
			{/if}
			{#if canScrollTabsRight}
				<div class="pointer-events-none absolute top-0 right-0 bottom-1 w-8 bg-gradient-to-l from-white to-transparent" aria-hidden="true"></div>
			{/if}
		</div>

		{#if mode === 'facture'}
			<form method="POST" action="?/lettrer" class="grid grid-cols-1 gap-4 border border-black p-4 md:grid-cols-2" use:enhance={busy((b) => (lettrant = b))}>
				<input type="hidden" name="cibleType" value="facture" />
				<div>
					<label class={labelClass} for="cibleId">{m.montant > 0 ? 'Facture émise à payer' : 'Facture reçue à payer'}</label>
					<select id="cibleId" name="cibleId" required bind:value={factureId} class={inputClass}>
						<option value={null}>—</option>
						{#each data.factures as f (f.id)}
							<option value={f.id}>
								{f.numero}{f.type === 'note_de_credit' ? ' (note de crédit)' : ''} · {f.tiersNom} · {amountFormat.format(f.total)}{data.tiersSuggere && f.tiersId === data.tiersSuggere.id ? ' (suggérée)' : ''}
							</option>
						{/each}
					</select>
				</div>
				<div>
					<label class={labelClass} for="montant">Montant (€)</label>
					<input id="montant" name="montant" type="text" inputmode="decimal" value={montantDefaut.toFixed(2)} class={inputClass} />
				</div>
				<div class="md:col-span-2">{@render submit(lettrant, 'Lettrer', 'Lettrage…')}</div>
			</form>
		{:else if mode === 'note_de_frais'}
			<form method="POST" action="?/lettrer" class="grid grid-cols-1 gap-4 border border-black p-4 md:grid-cols-2" use:enhance={busy((b) => (lettrant = b))}>
				<input type="hidden" name="cibleType" value="note_de_frais" />
				<div>
					<label class={labelClass} for="note-cible">Note de frais acceptée</label>
					<select id="note-cible" name="cibleId" required bind:value={noteId} class={inputClass}>
						<option value={null}>—</option>
						{#each data.notes as n (n.id)}
							<option value={n.id}>{n.tiersNom} · {n.libelle} · {amountFormat.format(n.montant)}{data.tiersSuggere && n.tiersId === data.tiersSuggere.id ? ' (suggérée)' : ''}</option>
						{/each}
					</select>
				</div>
				<div>
					<label class={labelClass} for="montant-note">Montant (€)</label>
					<input id="montant-note" name="montant" type="text" inputmode="decimal" value={(noteChoisie ? Math.min(m.reste, noteChoisie.montant) : m.reste).toFixed(2)} class={inputClass} />
				</div>
				<div class="md:col-span-2">{@render submit(lettrant, 'Lettrer', 'Lettrage…')}</div>
			</form>
		{:else if mode === 'cotisation'}
			<form
				method="POST"
				action="?/cotisationLibre"
				class="grid grid-cols-1 gap-4 border border-black p-4 md:grid-cols-2"
				use:enhance={busy((b) => (creatingCotisation = b))}
			>
				<p class="text-sm text-gray-600 md:col-span-2">
					Crée une cotisation « libre » de {amountFormat.format(m.reste)} pour la personne, payée par ce mouvement. La
					durée est ta décision d'après la communication, le montant ou ce que le membre a dit.
				</p>
				{#if data.proposition}
					<p class="border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600 md:col-span-2">
						Proposé pour {data.tiersSuggere?.nom} : {data.proposition.duree === 'annee' ? '1 an' : '1 mois'} à partir du
						{dateFormat.format(data.proposition.debut)}. {data.proposition.raison} Vérifie, puis crée la cotisation.
					</p>
				{/if}
				<div class="md:col-span-2">
					<label class={labelClass} for="tiersId">Personne</label>
					<select id="tiersId" name="tiersId" required class={inputClass}>
						<option value="">—</option>
						{#each data.personnes as p (p.id)}
							<option value={p.id} selected={data.tiersSuggere?.id === p.id}>{p.nom}</option>
						{/each}
					</select>
				</div>
				<div>
					<label class={labelClass} for="debut">Du</label>
					<input id="debut" name="debut" type="date" required value={data.debutDefaut} class={inputClass} />
				</div>
				<div>
					<span class={labelClass} id="duree-label">Durée</span>
					<div class="flex gap-2" role="group" aria-labelledby="duree-label">
						<input id="duree" name="dureeNombre" type="number" min="1" max="60" required bind:value={dureeNombre} aria-label="Nombre" class="w-20 border border-black px-3 py-2 text-sm" />
						<select name="dureeUnite" aria-label="Unité" class={inputClass}>
							<option value="mois" selected={data.proposition?.duree !== 'annee'}>mois</option>
							<option value="trimestre">{dureeNombre > 1 ? 'trimestres' : 'trimestre'}</option>
							<option value="semestre">{dureeNombre > 1 ? 'semestres' : 'semestre'}</option>
							<option value="annee" selected={data.proposition?.duree === 'annee'}>{dureeNombre > 1 ? 'ans' : 'an'}</option>
						</select>
					</div>
				</div>
				<div class="md:col-span-2">
					<label class={labelClass} for="note">Note <span class="text-xs font-normal normal-case">(optionnel)</span></label>
					<input id="note" name="note" type="text" value={m.communication ?? ''} class={inputClass} />
				</div>
				<div class="md:col-span-2">{@render submit(creatingCotisation, 'Créer la cotisation', 'Création…')}</div>
			</form>
		{:else if mode === 'garantie'}
			<form method="POST" action="?/lettrer" class="grid grid-cols-1 gap-4 border border-black p-4 md:grid-cols-2" use:enhance={busy((b) => (lettrant = b))}>
				<input type="hidden" name="cibleType" value="garantie" />
				<p class="text-sm text-gray-600 md:col-span-2">
					{m.montant < 0 ? 'Une garantie donnée' : 'Une garantie récupérée'} : le mouvement s'ajoute à son historique, et ne compte ni
					en recette ni en dépense. Pour une nouvelle garantie, crée-la d'abord dans <a href="/compta/garanties">Garanties</a>.
				</p>
				<div>
					<label class={labelClass} for="garantie-cible">Garantie</label>
					<select id="garantie-cible" name="cibleId" required class={inputClass}>
						<option value="">—</option>
						{#each data.garanties as g (g.id)}
							<option value={g.id}>{g.objet} · {g.tiersNom} · en cours {amountFormat.format(g.encours)}</option>
						{/each}
					</select>
				</div>
				<div>
					<label class={labelClass} for="montant-garantie">Montant (€)</label>
					<input id="montant-garantie" name="montant" type="text" inputmode="decimal" value={m.reste.toFixed(2)} class={inputClass} />
				</div>
				<div class="md:col-span-2">{@render submit(lettrant, 'Lettrer', 'Lettrage…')}</div>
			</form>
		{:else}
			<form method="POST" action="?/lettrer" class="grid grid-cols-1 gap-4 border border-black p-4 md:grid-cols-2" use:enhance={busy((b) => (lettrant = b))}>
				<input type="hidden" name="cibleType" value="autre" />
				<div>
					<label class={labelClass} for="libelle">À quoi correspond ce mouvement</label>
					<input id="libelle" name="libelle" type="text" required placeholder="Frais bancaires, don, …" class={inputClass} />
				</div>
				<div>
					<label class={labelClass} for="montant-autre">Montant (€)</label>
					<input id="montant-autre" name="montant" type="text" inputmode="decimal" value={m.reste.toFixed(2)} class={inputClass} />
				</div>
				<div class="md:col-span-2">{@render submit(lettrant, 'Lettrer', 'Lettrage…')}</div>
			</form>
		{/if}
	{/if}
</section>
