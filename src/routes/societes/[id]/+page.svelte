<script lang="ts">
	import { enhance } from '$app/forms';
	import CotisationStatusBlock from '$lib/components/CotisationStatusBlock.svelte';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();
	const o = $derived(data.organisation);

	const dateFormat = new Intl.DateTimeFormat('fr-BE', { dateStyle: 'medium', timeZone: 'UTC' });
	const amountFormat = new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR' });
	const fmt = (d: Date | null) => (d ? dateFormat.format(d) : '—');

	let submitting = $state(false);
	// Seeded once — the input owns its value once the administrator starts typing.
	// svelte-ignore state_referenced_locally
	let ibanValue = $state(form?.iban ?? data.organisation.iban ?? '');
	function formatIbanInput(raw: string): string {
		const clean = raw.replace(/\s+/g, '').toUpperCase();
		return (clean.match(/.{1,4}/g) ?? []).join(' ');
	}

	function invoiceStatusLabel(i: { paid: boolean; abandoned: boolean }): string {
		return i.abandoned ? 'Annulée' : i.paid ? 'Payée' : 'À payer';
	}
	function invoiceStatusColor(i: { paid: boolean; abandoned: boolean }): string {
		return i.abandoned ? 'text-gray-500' : i.paid ? 'text-green-700' : 'text-red-700';
	}
	const h2Class = 'mb-4 bg-black px-4 py-3 text-base font-bold text-white uppercase';
</script>

<!-- The download icon of /cotisation's invoices. -->
{#snippet downloadIcon()}
	<svg viewBox="0 0 20 20" class="h-5 w-5" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true">
		<path d="M10 3v10.5m0 0-3.25-3.25M10 13.5l3.25-3.25" stroke-linecap="round" stroke-linejoin="round" />
		<path d="M4 14.5v1A1.5 1.5 0 0 0 5.5 17h9a1.5 1.5 0 0 0 1.5-1.5v-1" stroke-linecap="round" stroke-linejoin="round" />
	</svg>
{/snippet}

{#snippet subscriptionNote(statut: string)}
	{#if statut === 'attendue'}<span class="text-orange-700">(en attente de paiement)</span>
	{:else if statut === 'annulee'}<span class="text-gray-500">(annulée)</span>{/if}
{/snippet}

<svelte:head>
	<title>{o.nom} — Passport</title>
</svelte:head>

<div class="flex flex-col gap-6 md:flex-row md:items-start">
	<section class="w-full md:w-2/3">
		<a href="/cotisation" class="mb-4 inline-block text-sm">← Retour à ma cotisation</a>
		<h1 class="mb-6 bg-black px-4 py-3 text-base font-bold text-white uppercase">{o.nom}</h1>

		<div class="mb-6 space-y-1 border border-black p-4 text-sm">
			{#if o.numeroEntreprise}
				<p><span class="font-bold uppercase">Numéro d'entreprise :</span> <span class="font-mono">{o.numeroEntreprise}</span></p>
			{/if}
			{#if o.adresse}<p><span class="font-bold uppercase">Adresse :</span> {o.adresse}</p>{/if}
			{#if o.email}<p class="break-all"><span class="font-bold uppercase">Email :</span> {o.email}</p>{/if}
			<p><span class="font-bold uppercase">Sièges occupés :</span> {data.sieges.utilises} sur {data.sieges.total}</p>
		</div>
		<p class="mb-6 text-sm text-gray-600">
			Pour modifier la fiche de la société (adresse, contacts, personnes liées), contacte
			<a href="mailto:compta@lghs.be">compta@lghs.be</a>.
		</p>

		<h2 class={h2Class}>Cotisation de la société</h2>
		<div class="mb-6">
			<CotisationStatusBlock
				status={data.situation.status}
				datefin={data.situation.datefin}
				finGrace={data.situation.finGrace}
				isInactive={data.situation.isInactive}
			/>
		</div>
		{#if data.situation.subscriptions.length > 0}
			<!-- Mobile : cartes empilées. À partir de sm : un vrai tableau. -->
			<div class="mb-6 space-y-2 sm:hidden">
				{#each data.situation.subscriptions as s (s.id)}
					<div class="border border-black p-3 text-sm">
						<p class="font-bold">{fmt(s.start)} — {fmt(s.end)}</p>
						<p class="mt-1 text-gray-600">
							{amountFormat.format(s.amount)}
							{@render subscriptionNote(s.statut)}
						</p>
					</div>
				{/each}
			</div>

			<div class="mb-6 hidden overflow-x-auto sm:block">
				<table class="w-full border-collapse text-sm">
					<thead>
						<tr class="bg-black text-white uppercase">
							<th class="border border-black px-3 py-2 text-left">Début</th>
							<th class="border border-black px-3 py-2 text-left">Fin</th>
							<th class="border border-black px-3 py-2 text-left">Montant</th>
						</tr>
					</thead>
					<tbody>
						{#each data.situation.subscriptions as s (s.id)}
							<tr>
								<td class="border border-black px-3 py-2">{fmt(s.start)}</td>
								<td class="border border-black px-3 py-2">{fmt(s.end)}</td>
								<td class="border border-black px-3 py-2">
									{amountFormat.format(s.amount)}
									{@render subscriptionNote(s.statut)}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}

		<h2 class={h2Class}>Personnes liées</h2>
		{#if data.personnes.length === 0}
			<p class="mb-6 border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">
				Aucune personne n'est liée à la société aujourd'hui.
			</p>
		{:else}
			<div class="mb-6 space-y-2 sm:hidden">
				{#each data.personnes as p (p.id)}
					<div class="border border-black p-3 text-sm">
						<p class="font-bold">{p.nom}</p>
						{#if p.email}<p class="mt-1 break-all text-gray-600">{p.email}</p>{/if}
						<p class="mt-1"><span class="font-bold uppercase">Rôles :</span> {p.roles.join(', ') || '—'}</p>
						<p class="mt-1"><span class="font-bold uppercase">Membre via la société :</span> {p.membre ? 'Oui' : 'Non'}</p>
					</div>
				{/each}
			</div>

			<div class="mb-6 hidden overflow-x-auto sm:block">
				<table class="w-full border-collapse text-sm">
					<thead>
						<tr class="bg-black text-white uppercase">
							<th class="border border-black px-3 py-2 text-left">Nom</th>
							<th class="border border-black px-3 py-2 text-left">Rôles</th>
							<th class="border border-black px-3 py-2 text-center">Membre via la société</th>
						</tr>
					</thead>
					<tbody>
						{#each data.personnes as p (p.id)}
							<tr>
								<td class="border border-black px-3 py-2">{p.nom}{p.email ? ` · ${p.email}` : ''}</td>
								<td class="border border-black px-3 py-2">{p.roles.join(', ') || '—'}</td>
								<td class="border border-black px-3 py-2 text-center">{p.membre ? 'Oui' : 'Non'}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}

		<h2 class={h2Class}>Factures</h2>
		{#if data.invoices.length > 0}
			<div class="space-y-2 sm:hidden">
				{#each data.invoices as i (i.id)}
					<div class="border border-black p-3 text-sm">
						<div class="flex items-center justify-between gap-2">
							<p class="font-bold">{i.ref} <span class="text-gray-600">({i.type})</span></p>
							{#if i.downloadable}
								<a
									href="/cotisation/invoice/{i.id}"
									aria-label="Télécharger la facture {i.ref}"
									title="Télécharger"
									class="no-underline-fx shrink-0 text-gray-600 hover:text-black"
								>
									{@render downloadIcon()}
								</a>
							{:else}
								<span title="Document indisponible" class="shrink-0 text-gray-400">{@render downloadIcon()}</span>
							{/if}
						</div>
						<p class="mt-1 text-gray-600">{fmt(i.date)}</p>
						<p class="mt-1 font-bold {invoiceStatusColor(i)}">{amountFormat.format(i.amount)} ({invoiceStatusLabel(i)})</p>
					</div>
				{/each}
			</div>

			<div class="hidden overflow-x-auto sm:block">
				<table class="w-full border-collapse text-sm">
					<thead>
						<tr class="bg-black text-white uppercase">
							<th class="border border-black px-3 py-2 text-left">Référence</th>
							<th class="border border-black px-3 py-2 text-left">Type</th>
							<th class="border border-black px-3 py-2 text-left">Date</th>
							<th class="border border-black px-3 py-2 text-left">Montant</th>
							<th class="border border-black px-3 py-2"><span class="sr-only">Télécharger</span></th>
						</tr>
					</thead>
					<tbody>
						{#each data.invoices as i (i.id)}
							<tr>
								<td class="border border-black px-3 py-2">{i.ref}</td>
								<td class="border border-black px-3 py-2">{i.type}</td>
								<td class="border border-black px-3 py-2">{fmt(i.date)}</td>
								<td class="border border-black px-3 py-2 font-bold {invoiceStatusColor(i)}">{amountFormat.format(i.amount)} ({invoiceStatusLabel(i)})</td>
								<td class="border border-black px-3 py-2 text-center">
									{#if i.downloadable}
										<a
											href="/cotisation/invoice/{i.id}"
											aria-label="Télécharger la facture {i.ref}"
											title="Télécharger"
											class="no-underline-fx inline-flex text-gray-600 hover:text-black"
										>
											{@render downloadIcon()}
										</a>
									{:else}
										—
									{/if}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{:else}
			<p class="border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">Aucune facture.</p>
		{/if}
	</section>

	<section class="w-full md:w-1/3">
		<h2 class={h2Class}>IBAN de la société</h2>
		<p class="mb-4 text-sm leading-relaxed text-gray-600">
			Compte avec lequel {o.nom} paie ses cotisations et factures au hackerspace. Il sert à reconnaître ses paiements.
		</p>
		<!-- Persistent, like /cotisation's IBAN: the administrator checks what was saved. -->
		{#if form?.success}
			<p class="mb-6 border-4 border-black bg-lghs-yellow px-4 py-3 text-sm font-bold">L'IBAN de la société a été mis à jour.</p>
		{/if}
		{#if form?.error}
			<div class="mb-6 border-4 border-black bg-red-600 px-4 py-3 text-white">
				<p class="text-sm font-bold">{form.error}</p>
				{#if form.error === 'Cet IBAN est déjà utilisé.'}
					<p class="mt-1 text-sm">
						Contacte <a href="mailto:compta@lghs.be" class="no-underline-fx underline">compta@lghs.be</a>.
					</p>
				{/if}
			</div>
		{/if}
		<form
			method="POST"
			action="?/updateIban"
			class="border border-black p-4"
			use:enhance={() => {
				submitting = true;
				return async ({ update }) => {
					try {
						await update({ reset: false });
					} finally {
						submitting = false;
					}
				};
			}}
		>
			<label class="mb-1 block text-sm font-bold uppercase" for="iban">IBAN</label>
			<input
				id="iban"
				name="iban"
				type="text"
				placeholder="BE71 0961 2345 6769"
				value={ibanValue}
				oninput={(e) => (ibanValue = formatIbanInput(e.currentTarget.value))}
				class="w-full border border-black px-3 py-2 font-mono text-sm uppercase placeholder:text-gray-300 placeholder:normal-case"
			/>
			<button type="submit" disabled={submitting} class="btn-primary mt-4 px-4 py-2 text-sm disabled:opacity-50">
				{submitting ? 'Enregistrement…' : 'Enregistrer'}
			</button>
		</form>
	</section>
</div>
