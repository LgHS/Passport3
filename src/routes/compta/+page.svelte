<script lang="ts">
	import type { PageData } from './$types';
	import { pluriel } from '$lib/compta';
	import { COTISATION_STATUS_COLOR, COTISATION_STATUS_LABEL, type CotisationStatus } from '$lib/types';

	let { data }: { data: PageData } = $props();

	const dateFormat = new Intl.DateTimeFormat('fr-BE', { dateStyle: 'medium', timeZone: 'UTC' });

	const STATUS_ORDER: CotisationStatus[] = ['a_jour', 'en_grace', 'en_attente', 'expiree', 'non_applicable'];

	// Click a counter to filter the list to that status; click it again to clear.
	let filter = $state<CotisationStatus | null>(null);
	const shown = $derived(filter ? data.membres.filter((m) => m.status === filter) : data.membres);

	const aRelancer = $derived(data.societes.filter((s) => s.status === 'en_grace' || s.status === 'expiree').length);
</script>

<svelte:head>
	<title>Compta — Passport</title>
</svelte:head>

<section>
	<h1 class="mb-2 bg-black px-4 py-3 text-base font-bold text-white uppercase">Compta</h1>
	<p class="mb-6 text-sm text-gray-600">
		Où en sont les cotisations des membres et des sociétés. Clique sur un compteur pour ne voir que ce statut ; les fiches
		se gèrent dans <a href="/compta/tiers">Tiers</a>.
	</p>

	<div class="mb-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
		{#each STATUS_ORDER as status (status)}
			<button
				type="button"
				onclick={() => (filter = filter === status ? null : status)}
				aria-pressed={filter === status}
				class="border border-black p-3 text-left transition-colors {filter === status
					? 'bg-black text-white'
					: 'hover:bg-black hover:text-white'}"
			>
				<p class="flex items-center gap-2 text-base font-bold">
					<span
						class="inline-block h-2 w-2 shrink-0 rounded-full"
						style="background-color: {COTISATION_STATUS_COLOR[status]};"
						aria-hidden="true"
					></span>
					{data.counts[status]}
				</p>
				<p class="mt-1 text-xs uppercase">{COTISATION_STATUS_LABEL[status]}</p>
			</button>
		{/each}
	</div>

	<h2 class="mb-4 bg-black px-4 py-3 text-base font-bold text-white uppercase">
		Membres{filter ? ` : ${COTISATION_STATUS_LABEL[filter]}` : ''}
	</h2>

	<div class="mb-6">
		{#if shown.length > 0}
			<!-- Mobile: stacked cards, no horizontal scroll. From sm: a real table instead. -->
			<div class="space-y-2 sm:hidden">
				{#each shown as m (m.id)}
					<a
						href="/compta/tiers/{m.id}"
						class="no-underline-fx block border border-black p-3 text-sm transition-colors hover:bg-black hover:text-white"
					>
						<p class="font-bold">{m.nom}</p>
						{#if m.email}<p class="mt-1 opacity-70">{m.email}</p>{/if}
						<p class="mt-1 flex items-center gap-1.5 text-xs font-bold uppercase">
							<span
								class="inline-block h-2 w-2 shrink-0 rounded-full"
								style="background-color: {COTISATION_STATUS_COLOR[m.status]};"
								aria-hidden="true"
							></span>
							{COTISATION_STATUS_LABEL[m.status]}
						</p>
						{#if m.datefin}
							<p class="mt-1 opacity-70">Couvert jusqu'au {dateFormat.format(m.datefin)}</p>
						{/if}
						{#if m.via}<p class="mt-1 opacity-70">Via {m.via}</p>{/if}
						<p class="mt-1 opacity-70">{m.hasAccount ? 'Compte Passport lié' : 'Aucun compte Passport lié'}</p>
					</a>
				{/each}
			</div>

			<div class="hidden overflow-x-auto sm:block">
				<table class="w-full border-collapse text-sm">
					<thead>
						<tr class="bg-black text-white uppercase">
							<th class="border border-black px-3 py-2 text-left">Nom</th>
							<th class="border border-black px-3 py-2 text-left">Email</th>
							<th class="border border-black px-3 py-2 text-left">Statut</th>
							<th class="border border-black px-3 py-2 text-left">Couvert jusqu'au</th>
							<th class="border border-black px-3 py-2 text-left">Via</th>
							<th class="border border-black px-3 py-2 text-left">Compte Passport</th>
						</tr>
					</thead>
					<tbody>
						{#each shown as m (m.id)}
							<tr class="group">
								<td class="border border-black p-0">
									<a
										href="/compta/tiers/{m.id}"
										class="no-underline-fx block px-3 py-2 transition-colors group-hover:bg-black group-hover:text-white"
									>
										{m.nom}
									</a>
								</td>
								<td class="border border-black p-0">
									<a
										href="/compta/tiers/{m.id}"
										class="no-underline-fx block px-3 py-2 transition-colors group-hover:bg-black group-hover:text-white"
									>
										{m.email ?? '—'}
									</a>
								</td>
								<td class="border border-black p-0">
									<a
										href="/compta/tiers/{m.id}"
										class="no-underline-fx flex items-center gap-2 px-3 py-2 transition-colors group-hover:bg-black group-hover:text-white"
									>
										<span
											class="inline-block h-2 w-2 shrink-0 rounded-full"
											style="background-color: {COTISATION_STATUS_COLOR[m.status]};"
											aria-hidden="true"
										></span>
										{COTISATION_STATUS_LABEL[m.status]}
									</a>
								</td>
								<td class="border border-black p-0">
									<a
										href="/compta/tiers/{m.id}"
										class="no-underline-fx block px-3 py-2 transition-colors group-hover:bg-black group-hover:text-white"
									>
										{m.datefin ? dateFormat.format(m.datefin) : '—'}
									</a>
								</td>
								<td class="border border-black p-0">
									<a
										href="/compta/tiers/{m.id}"
										class="no-underline-fx block px-3 py-2 transition-colors group-hover:bg-black group-hover:text-white"
									>
										{m.via ?? '—'}
									</a>
								</td>
								<td class="border border-black p-0">
									<a
										href="/compta/tiers/{m.id}"
										class="no-underline-fx block px-3 py-2 transition-colors group-hover:bg-black group-hover:text-white"
									>
										{m.hasAccount ? 'Lié' : 'Aucun'}
									</a>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{:else}
			<p class="border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">
				{data.membres.length === 0
					? 'Aucun tiers pour le moment. Crée-en un depuis la page Tiers.'
					: 'Aucun membre dans ce statut.'}
			</p>
		{/if}
	</div>

	<h2 class="mb-4 bg-black px-4 py-3 text-base font-bold text-white uppercase">Sociétés et sponsors</h2>
	<p class="mb-4 text-sm text-gray-600">
		{#if aRelancer > 0}{pluriel(aRelancer, 'société')} à relancer.{/if}
		<a href="/compta/tiers?nature=personne_morale">{pluriel(data.organisations, 'société active', 'sociétés actives')} en tout</a>.
	</p>

	{#if data.societes.length > 0}
		<div class="space-y-2 sm:hidden">
			{#each data.societes as s (s.id)}
				<a
					href="/compta/tiers/{s.id}"
					class="no-underline-fx block border border-black p-3 text-sm transition-colors hover:bg-black hover:text-white"
				>
					<p class="font-bold">{s.nom}</p>
					<p class="mt-1 opacity-70">{s.formule === 'sponsoring' ? 'Sponsoring' : 'Société adhérente'}</p>
					<p class="mt-1 flex items-center gap-1.5 text-xs font-bold uppercase">
						<span
							class="inline-block h-2 w-2 shrink-0 rounded-full"
							style="background-color: {COTISATION_STATUS_COLOR[s.status]};"
							aria-hidden="true"
						></span>
						{COTISATION_STATUS_LABEL[s.status]}
					</p>
					{#if s.datefin}
						<p class="mt-1 opacity-70">Couvert jusqu'au {dateFormat.format(s.datefin)}</p>
					{/if}
					<p class="mt-1 opacity-70">Membres couverts : {s.membresCouverts}</p>
					{#if s.email}<p class="mt-1 opacity-70">{s.email}</p>{/if}
				</a>
			{/each}
		</div>

		<div class="hidden overflow-x-auto sm:block">
			<table class="w-full border-collapse text-sm">
				<thead>
					<tr class="bg-black text-white uppercase">
						<th class="border border-black px-3 py-2 text-left">Société</th>
						<th class="border border-black px-3 py-2 text-left">Formule</th>
						<th class="border border-black px-3 py-2 text-left">Statut</th>
						<th class="border border-black px-3 py-2 text-left">Couvert jusqu'au</th>
						<th class="border border-black px-3 py-2 text-right">Membres couverts</th>
						<th class="border border-black px-3 py-2 text-left">Email</th>
					</tr>
				</thead>
				<tbody>
					{#each data.societes as s (s.id)}
						<tr class="group">
							<td class="border border-black p-0">
								<a
									href="/compta/tiers/{s.id}"
									class="no-underline-fx block px-3 py-2 transition-colors group-hover:bg-black group-hover:text-white"
								>
									{s.nom}
								</a>
							</td>
							<td class="border border-black p-0">
								<a
									href="/compta/tiers/{s.id}"
									class="no-underline-fx block px-3 py-2 transition-colors group-hover:bg-black group-hover:text-white"
								>
									{s.formule === 'sponsoring' ? 'Sponsoring' : 'Société adhérente'}
								</a>
							</td>
							<td class="border border-black p-0">
								<a
									href="/compta/tiers/{s.id}"
									class="no-underline-fx flex items-center gap-2 px-3 py-2 transition-colors group-hover:bg-black group-hover:text-white"
								>
									<span
										class="inline-block h-2 w-2 shrink-0 rounded-full"
										style="background-color: {COTISATION_STATUS_COLOR[s.status]};"
										aria-hidden="true"
									></span>
									{COTISATION_STATUS_LABEL[s.status]}
								</a>
							</td>
							<td class="border border-black p-0">
								<a
									href="/compta/tiers/{s.id}"
									class="no-underline-fx block px-3 py-2 transition-colors group-hover:bg-black group-hover:text-white"
								>
									{s.datefin ? dateFormat.format(s.datefin) : '—'}
								</a>
							</td>
							<td class="border border-black p-0">
								<a
									href="/compta/tiers/{s.id}"
									class="no-underline-fx block px-3 py-2 text-right transition-colors group-hover:bg-black group-hover:text-white"
								>
									{s.membresCouverts}
								</a>
							</td>
							<td class="border border-black p-0">
								<a
									href="/compta/tiers/{s.id}"
									class="no-underline-fx block px-3 py-2 transition-colors group-hover:bg-black group-hover:text-white"
								>
									{s.email ?? '—'}
								</a>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else}
		<p class="border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">
			Aucune société avec une cotisation ou un sponsoring pour le moment.
		</p>
	{/if}
</section>
