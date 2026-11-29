<script lang="ts">
	import { enhance } from '$app/forms';
	import { showToast } from '$lib/stores/toast.svelte';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const dateFormat = new Intl.DateTimeFormat('fr-BE', { dateStyle: 'medium', timeZone: 'UTC' });
	const amountFormat = new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR' });
	let submitting = $state(false);
	// The claim being withdrawn, if any.
	let retrait = $state<number | null>(null);
	// The receipt picked, shown in the drop zone.
	let fichier = $state<string | null>(null);

	$effect(() => {
		if (form?.success) showToast('success', form.success);
		else if (form?.error) showToast('error', form.error);
	});

	const STATUT = {
		soumise: { label: 'En attente', cls: 'text-orange-700' },
		acceptee: { label: 'Acceptée, remboursement en cours', cls: 'text-green-700' },
		refusee: { label: 'Refusée', cls: 'text-red-700' },
		remboursee: { label: 'Remboursée', cls: 'text-green-700' }
	} as const;

	const v = (key: 'date' | 'libelle' | 'montant') => form?.values?.[key] ?? '';
	const inputClass = 'w-full border border-black px-3 py-2 text-sm placeholder:text-gray-300';
	const labelClass = 'mb-1 block text-sm font-bold uppercase';
</script>

<svelte:head>
	<title>Notes de frais — Passport</title>
</svelte:head>

<div class="flex flex-col gap-6 md:flex-row md:items-start">
	<section class="w-full md:w-2/3">
		<h1 class="mb-6 bg-black px-4 py-3 text-base font-bold text-white uppercase">Mes notes de frais</h1>

		{#if data.tiers === null}
			<p class="border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">
				Nous n'avons pas trouvé ta fiche dans la comptabilité. Contacte la trésorerie via
				<a href="mailto:compta@lghs.be">compta@lghs.be</a>.
			</p>
		{:else if data.notes.length > 0}
			<div class="space-y-2">
				{#each data.notes as n (n.id)}
					<div class="border border-black p-3 text-sm">
						<div class="flex flex-wrap items-start justify-between gap-2">
							<div>
								<p class="font-bold">{n.libelle}</p>
								<p class="text-gray-600">{dateFormat.format(n.date)} · {amountFormat.format(n.montant)}</p>
							</div>
							<p class="font-bold {STATUT[n.statut].cls}">{STATUT[n.statut].label}</p>
						</div>
						{#if n.statut === 'refusee' && n.motif}
							<p class="mt-2 text-red-700">Motif : {n.motif}</p>
						{/if}
						{#if n.statut === 'remboursee' && n.rembourseeLe}
							<p class="mt-1 text-gray-600">Remboursée le {dateFormat.format(n.rembourseeLe)}.</p>
						{/if}
						<div class="mt-2 flex flex-wrap gap-3">
							{#if n.hasJustificatif}
								<a href="/notes-de-frais/{n.id}/justificatif" class="text-xs">Justificatif</a>
							{/if}
							{#if n.statut === 'soumise'}
								<form
									method="POST"
									action="?/retirer"
									use:enhance={({ cancel }) => {
										if (!confirm('Retirer cette note de frais ? Elle ne sera pas remboursée.')) {
											cancel();
											return;
										}
										retrait = n.id;
										return async ({ update }) => {
											await update();
											retrait = null;
										};
									}}
								>
									<input type="hidden" name="noteId" value={n.id} />
									<button type="submit" disabled={retrait !== null} class="text-xs font-bold text-red-700 uppercase underline disabled:opacity-50">
										{retrait === n.id ? 'Retrait…' : 'Retirer'}
									</button>
								</form>
							{/if}
						</div>
					</div>
				{/each}
			</div>
		{:else}
			<p class="border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">Aucune note de frais.</p>
		{/if}
	</section>

	{#if data.tiers}
		<section class="w-full md:w-1/3">
			<h2 class="mb-4 bg-black px-4 py-3 text-base font-bold text-white uppercase">Nouvelle note</h2>
			<p class="mb-4 text-sm leading-relaxed text-gray-600">
				Une dépense avancée pour le hackerspace, avec son ticket ou sa facture. La trésorerie la valide, puis
				rembourse sur ton IBAN{#if data.tiers.iban}&nbsp;(<span class="font-mono">{data.tiers.iban}</span>){/if}.
				{#if !data.tiers.iban}
					<a href="/cotisation">Renseigne ton IBAN</a> pour être remboursé·e.
				{/if}
			</p>
			<form
				method="POST"
				action="?/soumettre"
				enctype="multipart/form-data"
				class="border border-black p-4"
				use:enhance={() => {
					submitting = true;
					return async ({ update }) => {
						await update({ reset: true });
						submitting = false;
						fichier = null;
					};
				}}
			>
				<div class="mb-4">
					<label class={labelClass} for="date">Date de la dépense</label>
					<input id="date" name="date" type="date" max={data.today} value={v('date') || data.today} required class={inputClass} />
				</div>
				<div class="mb-4">
					<label class={labelClass} for="libelle">Dépense</label>
					<input id="libelle" name="libelle" type="text" required placeholder="Câbles pour l'atelier" value={v('libelle')} class={inputClass} />
				</div>
				<div class="mb-4">
					<label class={labelClass} for="montant">Montant (€)</label>
					<input id="montant" name="montant" type="text" inputmode="decimal" required placeholder="12,50" value={v('montant')} class={inputClass} />
				</div>
				<div class="mb-4">
					<label class={labelClass} for="justificatif">Justificatif</label>
					<!-- The input covers its drop zone rather than being hidden: see src/routes/incidents/+page.svelte. -->
					<div
						class="relative flex min-h-16 items-center justify-center border border-dashed border-black px-3 py-2 text-center text-xs break-all focus-within:bg-gray-100 hover:bg-gray-100"
					>
						{fichier ?? '+ Choisir un fichier'}
						<input
							id="justificatif"
							name="justificatif"
							type="file"
							accept="application/pdf,image/*"
							required
							onchange={(e) => (fichier = e.currentTarget.files?.[0]?.name ?? null)}
							class="absolute inset-0 h-full w-full cursor-pointer opacity-0"
						/>
					</div>
					<p class="mt-1 text-xs text-gray-500">Un PDF ou une photo du ticket, 10 Mo au plus.</p>
				</div>
				<button type="submit" disabled={submitting} class="btn-primary px-4 py-2 text-sm disabled:opacity-50">
					{submitting ? 'Envoi…' : 'Envoyer'}
				</button>
			</form>
		</section>
	{/if}
</div>
