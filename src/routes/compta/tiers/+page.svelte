<script lang="ts">
	import { showToast } from '$lib/stores/toast.svelte';
	import TiersForm from '$lib/components/compta/TiersForm.svelte';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const PAGE_SIZE = 20;

	let query = $state('');
	let page = $state(1);
	// svelte-ignore state_referenced_locally
	let creating = $state(!!form?.error);

	const filtered = $derived(
		data.tiers.filter((t) => {
			const q = query.trim().toLowerCase();
			if (!q) return true;
			return (
				t.displayName.toLowerCase().includes(q) ||
				(t.email ?? '').toLowerCase().includes(q) ||
				(t.numeroEntreprise ?? '').toLowerCase().includes(q)
			);
		})
	);

	const pageCount = $derived(Math.max(1, Math.ceil(filtered.length / PAGE_SIZE)));
	const paged = $derived(filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE));

	function onSearch(value: string) {
		query = value;
		page = 1;
	}

	// A nature filter is a link: the page stays mounted, so the pagination goes back to page 1 here.
	$effect(() => {
		void data.nature;
		page = 1;
	});

	$effect(() => {
		if (form?.error) showToast('error', form.error);
	});

	const FILTRES = [
		{ href: '/compta/tiers', nature: null, label: 'Tous' },
		{ href: '/compta/tiers?nature=personne_physique', nature: 'personne_physique', label: 'Personnes' },
		{ href: '/compta/tiers?nature=personne_morale', nature: 'personne_morale', label: 'Sociétés' }
	] as const;

	function roles(t: PageData['tiers'][number]): string {
		const r: string[] = [];
		if (t.estClient) r.push('client');
		if (t.estFournisseur) r.push('fournisseur');
		if (t.exempteCotisation) r.push("membre d'honneur");
		if (!t.actif) r.push('inactif');
		return r.join(', ') || '—';
	}
</script>

<svelte:head>
	<title>Tiers — Compta — Passport</title>
</svelte:head>

<section>
	<div class="mb-6 flex flex-wrap items-center justify-between gap-4">
		<h1 class="bg-black px-4 py-3 text-base font-bold text-white uppercase">Tiers</h1>
		{#if !creating}
			<button type="button" onclick={() => (creating = true)} class="btn-primary px-4 py-2 text-sm">Nouveau tiers</button>
		{/if}
	</div>

	{#if creating}
		<div class="mb-6">
			<TiersForm
				action="?/create"
				values={form?.values ?? {}}
				submitLabel="Créer"
				workingLabel="Création…"
				oncancel={() => (creating = false)}
			/>
		</div>
	{/if}

	<div class="mb-6 flex flex-wrap gap-2 text-sm" role="group" aria-label="Filtrer par nature">
		{#each FILTRES as f (f.href)}
			<a
				href={f.href}
				aria-current={data.nature === f.nature ? 'true' : undefined}
				class="no-underline-fx shrink-0 border border-black px-3 py-1.5 font-bold uppercase transition-colors {data.nature === f.nature
					? 'bg-black text-white'
					: 'hover:bg-black hover:text-white'}"
			>
				{f.label}
			</a>
		{/each}
	</div>

	<input
		type="search"
		value={query}
		oninput={(e) => onSearch(e.currentTarget.value)}
		aria-label="Rechercher un tiers"
		placeholder="Rechercher par nom, email ou n° d'entreprise…"
		class="mb-4 w-full border border-black px-3 py-2 text-sm placeholder:text-gray-300"
	/>

	{#if paged.length > 0}
		<!-- Mobile: stacked cards, no horizontal scroll. From sm: a real table instead. -->
		<div class="space-y-2 sm:hidden">
			{#each paged as t (t.id)}
				<a
					href="/compta/tiers/{t.id}"
					class="no-underline-fx block border border-black p-3 text-sm transition-colors hover:bg-black hover:text-white {t.actif
						? ''
						: 'text-gray-500'}"
				>
					<p class="font-bold">{t.displayName}</p>
					<p class="mt-1 opacity-70">{t.nature === 'personne_morale' ? 'Société' : 'Personne'}</p>
					{#if t.email}<p class="mt-1 opacity-70">{t.email}</p>{/if}
					<p class="mt-1 text-xs font-bold uppercase">{roles(t)}</p>
					{#if t.iban}<p class="mt-1 font-mono text-xs opacity-70">IBAN ••••{t.iban.slice(-4)}</p>{/if}
				</a>
			{/each}
		</div>

		<div class="hidden overflow-x-auto sm:block">
			<table class="w-full border-collapse text-sm">
				<thead>
					<tr class="bg-black text-white uppercase">
						<th class="border border-black px-3 py-2 text-left">Nom</th>
						<th class="border border-black px-3 py-2 text-left">Nature</th>
						<th class="border border-black px-3 py-2 text-left">Email</th>
						<th class="border border-black px-3 py-2 text-left">Rôles</th>
						<th class="border border-black px-3 py-2 text-left">IBAN</th>
					</tr>
				</thead>
				<tbody>
					{#each paged as t (t.id)}
						<tr class="group {t.actif ? '' : 'text-gray-500'}">
							<td class="border border-black p-0">
								<a
									href="/compta/tiers/{t.id}"
									class="no-underline-fx block px-3 py-2 transition-colors group-hover:bg-black group-hover:text-white"
								>
									{t.displayName}
								</a>
							</td>
							<td class="border border-black p-0">
								<a
									href="/compta/tiers/{t.id}"
									class="no-underline-fx block px-3 py-2 transition-colors group-hover:bg-black group-hover:text-white"
								>
									{t.nature === 'personne_morale' ? 'Société' : 'Personne'}
								</a>
							</td>
							<td class="border border-black p-0">
								<a
									href="/compta/tiers/{t.id}"
									class="no-underline-fx block px-3 py-2 transition-colors group-hover:bg-black group-hover:text-white"
								>
									{t.email ?? '—'}
								</a>
							</td>
							<td class="border border-black p-0">
								<a
									href="/compta/tiers/{t.id}"
									class="no-underline-fx block px-3 py-2 transition-colors group-hover:bg-black group-hover:text-white"
								>
									{roles(t)}
								</a>
							</td>
							<td class="border border-black p-0">
								<a
									href="/compta/tiers/{t.id}"
									class="no-underline-fx block px-3 py-2 font-mono text-xs transition-colors group-hover:bg-black group-hover:text-white"
								>
									{t.iban ? `••••${t.iban.slice(-4)}` : '—'}
								</a>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>

		{#if pageCount > 1}
			<div class="mt-4 flex items-center justify-between gap-4 text-sm">
				<button
					type="button"
					disabled={page <= 1}
					onclick={() => (page -= 1)}
					class="btn-primary px-4 py-2 disabled:opacity-50"
				>
					Précédent
				</button>
				<span>Page {page} / {pageCount}</span>
				<button
					type="button"
					disabled={page >= pageCount}
					onclick={() => (page += 1)}
					class="btn-primary px-4 py-2 disabled:opacity-50"
				>
					Suivant
				</button>
			</div>
		{/if}
	{:else}
		<p class="border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">
			{query.trim() || data.nature ? 'Aucun résultat.' : 'Aucun tiers.'}
		</p>
	{/if}
</section>
