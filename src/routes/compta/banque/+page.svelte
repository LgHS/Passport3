<script lang="ts">
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '@sveltejs/kit';
	import { showToast } from '$lib/stores/toast.svelte';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const dateFormat = new Intl.DateTimeFormat('fr-BE', { dateStyle: 'medium', timeZone: 'UTC' });
	const amountFormat = new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR' });

	// svelte-ignore state_referenced_locally
	let compteFormOpen = $state(form?.section === 'compte' && !!form.error);
	// svelte-ignore state_referenced_locally
	let virementFormOpen = $state(form?.section === 'virement' && !!form.error);
	let creatingCompte = $state(false);
	let savingVirement = $state(false);

	$effect(() => {
		if (form?.success) showToast('success', form.success);
		else if (form?.error) showToast('error', form.error);
	});

	// Keeps a form's submit button busy for the round-trip, and closes the form once it worked.
	function busy(set: (v: boolean) => void, close: () => void): SubmitFunction {
		return () => {
			set(true);
			return async ({ result, update }) => {
				await update({ reset: false });
				set(false);
				if (result.type === 'success') close();
			};
		};
	}

	const v = (key: string) => form?.values?.[key] ?? '';
	const inputClass = 'w-full border border-black px-3 py-2 text-sm placeholder:text-gray-300';
	const labelClass = 'mb-1 block text-sm font-bold uppercase';
	const h2Class = 'mb-4 bg-black px-4 py-3 text-base font-bold text-white uppercase';
	const smallBtn = 'text-xs font-bold uppercase underline';
	const actifs = $derived(data.comptes.filter((c) => c.actif));
	const total = $derived(actifs.reduce((a, c) => a + c.solde, 0));
	const cellLink = 'no-underline-fx block px-3 py-2 transition-colors group-hover:bg-black group-hover:text-white';
</script>

{#snippet submit(pending: boolean, idle: string, working: string)}
	<button type="submit" disabled={pending} class="btn-primary px-4 py-2 text-sm disabled:opacity-50">
		{pending ? working : idle}
	</button>
{/snippet}

<svelte:head>
	<title>Banque &amp; caisse — Compta — Passport</title>
</svelte:head>

<section>
	<h1 class="mb-6 bg-black px-4 py-3 text-base font-bold text-white uppercase">Banque &amp; caisse</h1>

	<h2 class={h2Class}>Comptes</h2>
	{#if data.comptes.length > 0}
		<p class="mb-4 text-sm text-gray-600">Total des comptes actifs : {amountFormat.format(total)}</p>

		<!-- Mobile: stacked cards, no horizontal scroll. From sm: a real table instead. -->
		<div class="mb-4 space-y-2 sm:hidden">
			{#each data.comptes as c (c.id)}
				<a
					href="/compta/banque/{c.id}"
					class="no-underline-fx block border border-black p-3 text-sm transition-colors hover:bg-black hover:text-white {c.actif ? '' : 'text-gray-500'}"
				>
					<p class="font-bold">{c.nom}{c.actif ? '' : ' (inactif)'}</p>
					<p class="mt-1">{{ banque: 'Banque', caisse: 'Caisse', placement: 'Placement' }[c.type]}</p>
					{#if c.iban}<p class="mt-1 font-mono text-xs">{c.iban}</p>{/if}
					<p class="mt-1"><span class="font-bold uppercase">Solde :</span> <span class="font-bold">{amountFormat.format(c.solde)}</span></p>
					<p class="mt-1 {c.nonLettres > 0 ? 'text-orange-700' : ''}"><span class="font-bold uppercase">À lettrer :</span> {c.nonLettres}</p>
				</a>
			{/each}
		</div>

		<div class="mb-4 hidden overflow-x-auto sm:block">
			<table class="w-full border-collapse text-sm">
				<thead>
					<tr class="bg-black text-white uppercase">
						<th class="border border-black px-3 py-2 text-left">Compte</th>
						<th class="border border-black px-3 py-2 text-left">Type</th>
						<th class="border border-black px-3 py-2 text-left">IBAN</th>
						<th class="border border-black px-3 py-2 text-right">Solde</th>
						<th class="border border-black px-3 py-2 text-right">À lettrer</th>
					</tr>
				</thead>
				<tbody>
					{#each data.comptes as c (c.id)}
						<tr class="group {c.actif ? '' : 'text-gray-500'}">
							<td class="border border-black p-0 transition-colors group-hover:bg-black group-hover:text-white">
								<a href="/compta/banque/{c.id}" class={cellLink}>{c.nom}{c.actif ? '' : ' (inactif)'}</a>
							</td>
							<td class="border border-black p-0 transition-colors group-hover:bg-black group-hover:text-white">
								<a href="/compta/banque/{c.id}" class={cellLink}>{{ banque: 'Banque', caisse: 'Caisse', placement: 'Placement' }[c.type]}</a>
							</td>
							<td class="border border-black p-0 transition-colors group-hover:bg-black group-hover:text-white">
								<a href="/compta/banque/{c.id}" class="{cellLink} font-mono text-xs">{c.iban ?? '—'}</a>
							</td>
							<td class="border border-black p-0 transition-colors group-hover:bg-black group-hover:text-white">
								<a href="/compta/banque/{c.id}" class="{cellLink} text-right font-bold">{amountFormat.format(c.solde)}</a>
							</td>
							<td class="border border-black p-0 transition-colors group-hover:bg-black group-hover:text-white">
								<a href="/compta/banque/{c.id}" class="{cellLink} text-right {c.nonLettres > 0 ? 'text-orange-700' : ''}">{c.nonLettres}</a>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else}
		<p class="mb-4 border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">Aucun compte.</p>
	{/if}

	{#if compteFormOpen}
		<form
			method="POST"
			action="?/createCompte"
			class="mb-4 border border-black p-4"
			use:enhance={busy((b) => (creatingCompte = b), () => (compteFormOpen = false))}
		>
			<h3 class="mb-4 text-sm font-bold uppercase">Nouveau compte</h3>
			<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
				<div>
					<label class={labelClass} for="type">Type</label>
					<select id="type" name="type" class={inputClass}>
						<option value="banque" selected={v('type') !== 'caisse' && v('type') !== 'placement'}>Banque</option>
						<option value="caisse" selected={v('type') === 'caisse'}>Caisse</option>
						<option value="placement" selected={v('type') === 'placement'}>Placement (épargne, compte à terme)</option>
					</select>
				</div>
				<div>
					<label class={labelClass} for="nom">Nom</label>
					<input id="nom" name="nom" type="text" required value={v('nom')} class={inputClass} />
				</div>
				<div>
					<label class={labelClass} for="iban">IBAN <span class="text-xs font-normal normal-case">(optionnel)</span></label>
					<input id="iban" name="iban" type="text" value={v('iban')} class="{inputClass} font-mono uppercase" />
					<p class="mt-1 text-xs text-gray-500">Pour un compte bancaire. Une caisse n'en a pas.</p>
				</div>
				<div>
					<label class={labelClass} for="soldeOuverture">Solde d'ouverture (€)</label>
					<input id="soldeOuverture" name="soldeOuverture" type="text" inputmode="decimal" value={v('soldeOuverture') || '0'} class={inputClass} />
				</div>
				<div>
					<label class={labelClass} for="dateOuverture">Date d'ouverture</label>
					<input id="dateOuverture" name="dateOuverture" type="date" value={v('dateOuverture') || data.today} class={inputClass} />
				</div>
				<div class="flex flex-wrap items-center gap-4 md:col-span-2">
					{@render submit(creatingCompte, 'Créer', 'Création…')}
					<button type="button" onclick={() => (compteFormOpen = false)} class="text-sm underline">Annuler</button>
				</div>
			</div>
		</form>
	{/if}

	{#if virementFormOpen}
		<form
			method="POST"
			action="?/virement"
			class="mb-4 border border-black p-4"
			use:enhance={busy((b) => (savingVirement = b), () => (virementFormOpen = false))}
		>
			<h3 class="mb-4 text-sm font-bold uppercase">Virement interne</h3>
			<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
				<div>
					<label class={labelClass} for="deId">De</label>
					<select id="deId" name="deId" required class={inputClass}>
						{#each actifs as c (c.id)}<option value={c.id} selected={v('deId') === String(c.id)}>{c.nom}</option>{/each}
					</select>
				</div>
				<div>
					<label class={labelClass} for="versId">Vers</label>
					<select id="versId" name="versId" required class={inputClass}>
						{#each actifs as c (c.id)}<option value={c.id} selected={v('versId') === String(c.id)}>{c.nom}</option>{/each}
					</select>
				</div>
				<div>
					<label class={labelClass} for="montant">Montant (€)</label>
					<input id="montant" name="montant" type="text" inputmode="decimal" required value={v('montant')} class={inputClass} />
				</div>
				<div>
					<label class={labelClass} for="dateValeur">Date</label>
					<input id="dateValeur" name="dateValeur" type="date" value={v('dateValeur') || data.today} class={inputClass} />
				</div>
				<div>
					<label class={labelClass} for="libelle">Libellé <span class="text-xs font-normal normal-case">(optionnel)</span></label>
					<input id="libelle" name="libelle" type="text" placeholder="Dépôt caisse" value={v('libelle')} class={inputClass} />
				</div>
				<div class="flex flex-wrap items-center gap-4 md:col-span-2">
					{@render submit(savingVirement, 'Enregistrer le virement', 'Enregistrement…')}
					<button type="button" onclick={() => (virementFormOpen = false)} class="text-sm underline">Annuler</button>
				</div>
			</div>
		</form>
	{/if}

	<!-- Section actions, at the bottom of the block (DESIGN.md). Each one disappears while its form is
	     open, which has its own « Annuler ». An internal transfer needs two active accounts. -->
	<div class="mb-6 flex flex-wrap gap-4">
		{#if !compteFormOpen}
			<button type="button" onclick={() => (compteFormOpen = true)} class={smallBtn}>Nouveau compte</button>
		{/if}
		{#if !virementFormOpen && actifs.length >= 2}
			<button type="button" onclick={() => (virementFormOpen = true)} class={smallBtn}>Virement interne</button>
		{/if}
	</div>

	<h2 class={h2Class}>Mouvements à lettrer</h2>
	{#if data.nonLettres.length > 0}
		<p class="mb-4">
			<a href="/compta/banque/a-lettrer" class="no-underline-fx btn-primary inline-block px-4 py-2 text-sm">Lettrer plusieurs mouvements à la fois</a>
		</p>
		<div class="space-y-2 sm:hidden">
			{#each data.nonLettres as m (m.id)}
				<a
					href="/compta/banque/mouvements/{m.id}"
					class="no-underline-fx block border border-black p-3 text-sm transition-colors hover:bg-black hover:text-white"
				>
					<p class="font-bold">{dateFormat.format(m.dateValeur)} · {m.compteNom}</p>
					<p class="mt-1">{m.libelle}</p>
					{#if m.communication}<p class="mt-1 text-xs opacity-70">{m.communication}</p>{/if}
					<p class="mt-1 opacity-70">{m.contrepartieNom ?? m.contrepartieIban ?? '—'}</p>
					<p class="mt-1"><span class="font-bold uppercase">Montant :</span> {amountFormat.format(m.montant)}</p>
					<p class="mt-1"><span class="font-bold uppercase">Reste :</span> {amountFormat.format(m.reste)}</p>
				</a>
			{/each}
		</div>

		<div class="hidden overflow-x-auto sm:block">
			<table class="w-full border-collapse text-sm">
				<thead>
					<tr class="bg-black text-white uppercase">
						<th class="border border-black px-3 py-2 text-left">Date</th>
						<th class="border border-black px-3 py-2 text-left">Compte</th>
						<th class="border border-black px-3 py-2 text-left">Libellé</th>
						<th class="border border-black px-3 py-2 text-left">Contrepartie</th>
						<th class="border border-black px-3 py-2 text-right">Montant</th>
						<th class="border border-black px-3 py-2 text-right">Reste</th>
					</tr>
				</thead>
				<tbody>
					{#each data.nonLettres as m (m.id)}
						<tr class="group">
							<td class="border border-black p-0 transition-colors group-hover:bg-black group-hover:text-white">
								<a href="/compta/banque/mouvements/{m.id}" class="{cellLink} whitespace-nowrap">{dateFormat.format(m.dateValeur)}</a>
							</td>
							<td class="border border-black p-0 transition-colors group-hover:bg-black group-hover:text-white">
								<a href="/compta/banque/mouvements/{m.id}" class={cellLink}>{m.compteNom}</a>
							</td>
							<td class="border border-black p-0 transition-colors group-hover:bg-black group-hover:text-white">
								<a href="/compta/banque/mouvements/{m.id}" class={cellLink}>
									{m.libelle}
									{#if m.communication}<span class="block text-xs opacity-70">{m.communication}</span>{/if}
								</a>
							</td>
							<td class="border border-black p-0 transition-colors group-hover:bg-black group-hover:text-white">
								<a href="/compta/banque/mouvements/{m.id}" class={cellLink}>{m.contrepartieNom ?? m.contrepartieIban ?? '—'}</a>
							</td>
							<td class="border border-black p-0 transition-colors group-hover:bg-black group-hover:text-white">
								<a href="/compta/banque/mouvements/{m.id}" class="{cellLink} text-right">{amountFormat.format(m.montant)}</a>
							</td>
							<td class="border border-black p-0 transition-colors group-hover:bg-black group-hover:text-white">
								<a href="/compta/banque/mouvements/{m.id}" class="{cellLink} text-right">{amountFormat.format(m.reste)}</a>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else}
		<p class="border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">Tout est lettré.</p>
	{/if}
</section>
