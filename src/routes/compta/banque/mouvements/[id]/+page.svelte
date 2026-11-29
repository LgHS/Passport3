<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { showToast } from '$lib/stores/toast.svelte';
	import { RUBRIQUE_LABEL, RUBRIQUES_DEPENSES, RUBRIQUES_RECETTES } from '$lib/rubriques';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const m = $derived(data.mouvement);
	const dateFormat = new Intl.DateTimeFormat('fr-BE', { dateStyle: 'medium', timeZone: 'UTC' });
	const amountFormat = new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR' });
	const fmt = (d: Date) => dateFormat.format(d);

	$effect(() => {
		if (form?.success) showToast('success', form.success);
		else if (form?.error) showToast('error', form.error);
	});

	let editing = $state(false);
	$effect(() => {
		if (form?.success) editing = false;
	});
	const isoDate = (d: Date) => d.toISOString().slice(0, 10);
	const smallBtn = 'text-xs font-bold uppercase underline';
	const dangerBtn = 'text-xs font-bold text-red-700 uppercase underline';

	// Which allocation form is open: an invoice, a free-amount dues payment, or "something else".
	// A member's payment with a cotisation to propose opens on that tab, unless an invoice of theirs
	// is waiting to be paid.
	// The initial tab only: seeded once from the load, then the treasurer's clicks own it.
	const ongletInitial = (d: PageData) => (d.proposition && !d.factures.some((f) => f.tiersId === d.tiersSuggere?.id) ? 'cotisation' : 'facture');
	let mode = $state<'facture' | 'cotisation' | 'note_de_frais' | 'autre'>(untrack(() => ongletInitial(data)));
	let noteId = $state<number | null>(null);
	const noteChoisie = $derived(data.notes.find((n) => n.id === noteId) ?? null);
	let factureId = $state<number | null>(null);
	const factureChoisie = $derived(data.factures.find((f) => f.id === factureId) ?? null);
	// Default allocation: what's left on the movement, capped by what the invoice still owes.
	const montantDefaut = $derived(factureChoisie ? Math.min(m.reste, Math.abs(factureChoisie.total)) : m.reste);

	// First day of the movement's month — the usual period a monthly payment is for.
	const debutDefaut = $derived(data.proposition ? data.proposition.debut.toISOString().slice(0, 10) : m.dateValeur.toISOString().slice(0, 8) + '01');

	const inputClass = 'w-full border border-black px-3 py-2 text-sm placeholder:text-gray-300';
	const labelClass = 'mb-1 block text-sm font-bold uppercase';
	const h2Class = 'mb-4 bg-black px-4 py-3 text-base font-bold text-white uppercase';
	const tab = 'shrink-0 px-4 py-2 font-bold whitespace-nowrap uppercase transition-colors';
	const tabState = (actif: boolean) => (actif ? 'bg-black text-white' : 'hover:bg-black hover:text-white');
</script>

<svelte:head>
	<title>Mouvement du {fmt(m.dateValeur)} — Compta — Passport</title>
</svelte:head>

<section>
	<div class="mb-6 flex flex-wrap items-center justify-between gap-4">
		<h1 class="bg-black px-4 py-3 text-base font-bold text-white uppercase">Mouvement du {fmt(m.dateValeur)}</h1>
		<a href="/compta/banque/{m.compteId}" class="text-sm">← {m.compteNom}</a>
	</div>

	{#if editing}
		<form method="POST" action="?/modifier" class="mb-6 grid grid-cols-1 gap-4 border border-black p-4 md:grid-cols-3" use:enhance>
			{#if data.importe}
				<p class="text-sm text-gray-600 md:col-span-3">
					Ce mouvement vient d'un extrait : sa date et son montant sont ceux de la banque et ne se modifient pas.
				</p>
			{:else}
				<div>
					<label class={labelClass} for="dateValeur">Date</label>
					<input id="dateValeur" name="dateValeur" type="date" required value={isoDate(m.dateValeur)} class={inputClass} />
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
			<div class="md:col-span-3">
				<label class={labelClass} for="libelle-edit">Libellé</label>
				<input id="libelle-edit" name="libelle" type="text" required value={m.libelle} class={inputClass} />
			</div>
			{#if m.transfertId === null}
				<div>
					<label class={labelClass} for="contrepartieNom">Contrepartie</label>
					<input id="contrepartieNom" name="contrepartieNom" type="text" value={m.contrepartieNom ?? ''} class={inputClass} />
				</div>
				<div>
					<label class={labelClass} for="contrepartieIban">IBAN de la contrepartie</label>
					<input id="contrepartieIban" name="contrepartieIban" type="text" value={m.contrepartieIban ?? ''} class="{inputClass} font-mono uppercase" />
				</div>
				<div>
					<label class={labelClass} for="communication">Communication</label>
					<input id="communication" name="communication" type="text" value={m.communication ?? ''} class={inputClass} />
				</div>
			{:else}
				<p class="text-sm text-gray-600 md:col-span-3">Virement interne : l'autre compte est corrigé en même temps.</p>
			{/if}
			<div class="flex items-center gap-4 md:col-span-3">
				<button type="submit" class="btn-primary px-4 py-2 text-sm disabled:opacity-50">Enregistrer</button>
				<button type="button" onclick={() => (editing = false)} class="text-sm underline">Annuler</button>
			</div>
		</form>
	{:else}
		<div class="mb-4 flex flex-wrap gap-4">
			<button type="button" onclick={() => (editing = true)} class={smallBtn}>Corriger</button>
			<form
				method="POST"
				action="?/supprimer"
				use:enhance={({ cancel }) => {
					const quoi = m.transfertId !== null ? 'ce virement interne (ses deux écritures)' : 'ce mouvement';
					if (!confirm(`Supprimer ${quoi} ?${data.importe ? ' Il vient d’un extrait : le solde ne correspondra plus à celui de la banque.' : ''}`)) cancel();
					return async ({ update }) => update();
				}}
			>
				<button type="submit" disabled={m.lettre > 0} title={m.lettre > 0 ? 'Délettre d’abord ce mouvement' : ''} class="{dangerBtn} disabled:opacity-50">Supprimer</button>
			</form>
		</div>
	{/if}

	<dl class="mb-6 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 border border-black p-4 text-sm">
		<dt class="font-bold uppercase">Montant</dt>
		<dd class="text-base font-bold {m.montant < 0 ? 'text-red-700' : 'text-green-700'}">{amountFormat.format(m.montant)}</dd>
		<dt class="font-bold uppercase">Libellé</dt><dd>{m.libelle}</dd>
		<dt class="font-bold uppercase">Contrepartie</dt>
		<dd>
			{m.contrepartieNom ?? '—'}{m.contrepartieIban ? ` · ${m.contrepartieIban}` : ''}
			{#if data.tiersSuggere}
				→ <a href="/compta/tiers/{data.tiersSuggere.id}">{data.tiersSuggere.nom}</a>
			{/if}
		</dd>
		<dt class="font-bold uppercase">Communication</dt><dd class="font-mono">{m.communication ?? '—'}</dd>
		<dt class="font-bold uppercase">Reste à lettrer</dt>
		<dd class="font-bold {m.reste > 0 ? 'text-orange-700' : 'text-green-700'}">{amountFormat.format(m.reste)}{m.transfertId !== null ? ' (virement interne)' : ''}</dd>
	</dl>

	<h2 class={h2Class}>Lettrages</h2>
	{#if data.lettrages.length > 0}
		{#snippet rubriqueSelect(l: (typeof data.lettrages)[number], selectClass: string)}
			<form method="POST" action="?/rubrique" use:enhance>
				<input type="hidden" name="lettrageId" value={l.id} />
				<select name="rubrique" aria-label="Rubrique" onchange={(e) => e.currentTarget.form?.requestSubmit()} class={selectClass}>
					{#if !l.rubriqueChoisie}<option value="" selected>{RUBRIQUE_LABEL[l.rubrique]} (par défaut)</option>{/if}
					{#each l.rubriqueSens === 'recette' ? RUBRIQUES_RECETTES : RUBRIQUES_DEPENSES as r (r)}
						<option value={r} selected={l.rubriqueChoisie && l.rubrique === r}>{RUBRIQUE_LABEL[r]}</option>
					{/each}
					{#if l.rubriqueChoisie}<option value="">Revenir à la rubrique par défaut</option>{/if}
				</select>
			</form>
		{/snippet}
		{#snippet retirer(l: (typeof data.lettrages)[number])}
			<form method="POST" action="?/delettrer" use:enhance>
				<input type="hidden" name="lettrageId" value={l.id} />
				<button type="submit" class={dangerBtn}>Retirer</button>
			</form>
		{/snippet}

		<!-- Mobile: stacked cards, no horizontal scroll. From sm: a real table instead. -->
		<div class="mb-6 space-y-2 sm:hidden">
			{#each data.lettrages as l (l.id)}
				<div class="border border-black p-3 text-sm">
					<p class="font-bold">{#if l.cibleHref}<a href={l.cibleHref}>{l.cibleLabel}</a>{:else}{l.cibleLabel}{/if}</p>
					<p class="mt-1"><span class="text-xs font-bold text-gray-600 uppercase">Montant :</span> {amountFormat.format(l.montant)}</p>
					<p class="mt-2 mb-1 text-xs font-bold text-gray-600 uppercase">Rubrique des comptes annuels</p>
					{@render rubriqueSelect(l, inputClass)}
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
								{@render rubriqueSelect(l, 'border border-black px-2 py-1 text-sm')}
							</td>
							<td class="border border-black px-3 py-2 text-right">{amountFormat.format(l.montant)}</td>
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
		<div class="no-scrollbar mb-4 flex flex-nowrap overflow-x-auto border-b-4 border-black text-sm">
			<button type="button" onclick={() => (mode = 'facture')} aria-pressed={mode === 'facture'} class="{tab} {tabState(mode === 'facture')}">Facture</button>
			{#if m.montant > 0}
				<button type="button" onclick={() => (mode = 'cotisation')} aria-pressed={mode === 'cotisation'} class="{tab} {tabState(mode === 'cotisation')}">Cotisation libre</button>
			{:else if data.notes.length > 0}
				<button type="button" onclick={() => (mode = 'note_de_frais')} aria-pressed={mode === 'note_de_frais'} class="{tab} {tabState(mode === 'note_de_frais')}">Note de frais</button>
			{/if}
			<button type="button" onclick={() => (mode = 'autre')} aria-pressed={mode === 'autre'} class="{tab} {tabState(mode === 'autre')}">Autre</button>
		</div>

		{#if mode === 'facture'}
			<form method="POST" action="?/lettrer" class="grid grid-cols-1 gap-4 border border-black p-4 md:grid-cols-3" use:enhance>
				<input type="hidden" name="cibleType" value="facture" />
				<div class="md:col-span-2">
					<label class={labelClass} for="cibleId">{m.montant > 0 ? 'Facture émise à payer' : 'Facture reçue à payer'}</label>
					<select id="cibleId" name="cibleId" required bind:value={factureId} class={inputClass}>
						<option value={null}>—</option>
						{#each data.factures as f (f.id)}
							<option value={f.id}>
								{f.numero}{f.type === 'note_de_credit' ? ' (NC)' : ''} · {f.tiersNom} · {amountFormat.format(f.total)}{data.tiersSuggere && f.tiersId === data.tiersSuggere.id ? ' ★' : ''}
							</option>
						{/each}
					</select>
				</div>
				<div>
					<label class={labelClass} for="montant">Montant (€)</label>
					<input id="montant" name="montant" type="text" inputmode="decimal" value={montantDefaut.toFixed(2)} class={inputClass} />
				</div>
				<div class="md:col-span-3"><button type="submit" class="btn-primary px-4 py-2 text-sm disabled:opacity-50">Lettrer</button></div>
			</form>
		{:else if mode === 'note_de_frais'}
			<form method="POST" action="?/lettrer" class="grid grid-cols-1 gap-4 border border-black p-4 md:grid-cols-3" use:enhance>
				<input type="hidden" name="cibleType" value="note_de_frais" />
				<div class="md:col-span-2">
					<label class={labelClass} for="note-cible">Note de frais acceptée</label>
					<select id="note-cible" name="cibleId" required bind:value={noteId} class={inputClass}>
						<option value={null}>—</option>
						{#each data.notes as n (n.id)}
							<option value={n.id}>{n.tiersNom} · {n.libelle} · {amountFormat.format(n.montant)}{data.tiersSuggere && n.tiersId === data.tiersSuggere.id ? ' ★' : ''}</option>
						{/each}
					</select>
				</div>
				<div>
					<label class={labelClass} for="montant-note">Montant (€)</label>
					<input id="montant-note" name="montant" type="text" inputmode="decimal" value={(noteChoisie ? Math.min(m.reste, noteChoisie.montant) : m.reste).toFixed(2)} class={inputClass} />
				</div>
				<div class="md:col-span-3"><button type="submit" class="btn-primary px-4 py-2 text-sm disabled:opacity-50">Lettrer</button></div>
			</form>
		{:else if mode === 'cotisation'}
			<form method="POST" action="?/cotisationLibre" class="grid grid-cols-1 gap-4 border border-black p-4 md:grid-cols-2" use:enhance>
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
					<input id="debut" name="debut" type="date" required value={debutDefaut} class={inputClass} />
				</div>
				<div>
					<label class={labelClass} for="duree">Durée</label>
					<select id="duree" name="duree" class={inputClass}>
						<option value="mois" selected={data.proposition?.duree === 'mois'}>1 mois</option>
						<option value="annee" selected={data.proposition?.duree === 'annee'}>1 an</option>
					</select>
				</div>
				<div class="md:col-span-2">
					<label class={labelClass} for="note">Note <span class="text-xs font-normal normal-case">(optionnel)</span></label>
					<input id="note" name="note" type="text" value={m.communication ?? ''} class={inputClass} />
				</div>
				<div class="md:col-span-2"><button type="submit" class="btn-primary px-4 py-2 text-sm disabled:opacity-50">Créer la cotisation</button></div>
			</form>
		{:else}
			<form method="POST" action="?/lettrer" class="grid grid-cols-1 gap-4 border border-black p-4 md:grid-cols-3" use:enhance>
				<input type="hidden" name="cibleType" value="autre" />
				<div class="md:col-span-2">
					<label class={labelClass} for="libelle">À quoi correspond ce mouvement</label>
					<input id="libelle" name="libelle" type="text" required placeholder="Frais bancaires, don, …" class={inputClass} />
				</div>
				<div>
					<label class={labelClass} for="montant-autre">Montant (€)</label>
					<input id="montant-autre" name="montant" type="text" inputmode="decimal" value={m.reste.toFixed(2)} class={inputClass} />
				</div>
				<div class="md:col-span-3"><button type="submit" class="btn-primary px-4 py-2 text-sm disabled:opacity-50">Lettrer</button></div>
			</form>
		{/if}
	{/if}
</section>
