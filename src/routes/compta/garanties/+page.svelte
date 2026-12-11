<script lang="ts">
	import { showToast } from '$lib/stores/toast.svelte';
	import GarantieForm from '$lib/components/compta/GarantieForm.svelte';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	// svelte-ignore state_referenced_locally
	let creating = $state(!!form?.error);

	$effect(() => {
		if (form?.error) showToast('error', form.error);
	});

	const dateFormat = new Intl.DateTimeFormat('fr-BE', { dateStyle: 'medium', timeZone: 'UTC' });
	const amountFormat = new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR' });
	const date = $derived(new Date(`${data.dateIso}T00:00:00Z`));
	const cell = 'border border-black p-0 transition-colors group-hover:bg-black group-hover:text-white';
	const cellLink = 'no-underline-fx block px-3 py-2 transition-colors group-hover:bg-black group-hover:text-white';
	const dernier = (g: PageData['garanties'][number]) =>
		g.dernier ? `${g.dernier.type === 'donnee' ? 'Donnée' : 'Récupérée'} le ${dateFormat.format(g.dernier.date)}` : 'Rien encore';
</script>

<svelte:head>
	<title>Garanties — Compta — Passport</title>
</svelte:head>

<section>
	<div class="mb-2 flex flex-wrap items-center justify-between gap-4">
		<h1 class="bg-black px-4 py-3 text-base font-bold text-white uppercase">Garanties données</h1>
		{#if !creating}
			<button type="button" onclick={() => (creating = true)} class="btn-primary px-4 py-2 text-sm">Nouvelle garantie</button>
		{/if}
	</div>
	<p class="mb-6 text-sm text-gray-600">
		Cautions et garanties données par l'association. Chacune garde son historique daté. Un virement se lettre sur une
		garantie depuis la page du mouvement : il s'ajoute à l'historique et ne compte ni en recette ni en dépense. Le montant en
		cours au 31 décembre va seul dans les engagements des comptes annuels.
	</p>

	{#if creating}
		<div class="mb-6">
			<GarantieForm
				action="?/create"
				values={form?.values ?? {}}
				tiers={data.tiers}
				submitLabel="Créer"
				workingLabel="Création…"
				oncancel={() => (creating = false)}
			/>
		</div>
	{/if}

	<form method="GET" class="mb-6 flex flex-wrap items-end gap-4">
		<div>
			<label class="mb-1 block text-sm font-bold uppercase" for="date">En cours au</label>
			<input id="date" name="date" type="date" value={data.dateIso} class="border border-black px-3 py-2 text-sm" />
		</div>
		<button type="submit" class="btn-primary px-4 py-2 text-sm">Afficher</button>
		<p class="text-sm font-bold">Total en cours : {amountFormat.format(data.total)}</p>
	</form>

	{#if data.garanties.length === 0}
		<p class="border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">Aucune garantie.</p>
	{:else}
		<!-- Mobile: stacked cards, no horizontal scroll. From sm: a real table instead. -->
		<div class="space-y-2 sm:hidden">
			{#each data.garanties as g (g.id)}
				<a href="/compta/garanties/{g.id}" class="no-underline-fx block border border-black p-3 text-sm transition-colors hover:bg-black hover:text-white">
					<p class="font-bold">{g.objet}</p>
					<p class="mt-1 opacity-70">{g.tiersNom}</p>
					<p class="mt-1 font-bold">En cours : {amountFormat.format(g.encours)}</p>
					<p class="mt-1 text-xs">{dernier(g)}</p>
				</a>
			{/each}
		</div>
		<div class="hidden overflow-x-auto sm:block">
			<table class="w-full border-collapse text-sm">
				<thead>
					<tr class="bg-black text-white uppercase">
						<th class="border border-black px-3 py-2 text-left">Objet</th>
						<th class="border border-black px-3 py-2 text-left">Bénéficiaire</th>
						<th class="border border-black px-3 py-2 text-left">Dernier mouvement</th>
						<th class="border border-black px-3 py-2 text-right">En cours au {dateFormat.format(date)}</th>
					</tr>
				</thead>
				<tbody>
					{#each data.garanties as g (g.id)}
						{@const href = `/compta/garanties/${g.id}`}
						<tr class="group">
							<td class={cell}><a {href} class={cellLink}>{g.objet}</a></td>
							<td class={cell}><a {href} class={cellLink}>{g.tiersNom}</a></td>
							<td class={cell}><a {href} class={cellLink}>{dernier(g)}</a></td>
							<td class={cell}><a {href} class="{cellLink} text-right font-bold">{amountFormat.format(g.encours)}</a></td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</section>
