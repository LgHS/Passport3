<script lang="ts">
	import { enhance } from '$app/forms';
	import { showToast } from '$lib/stores/toast.svelte';
	import MouvementsLies from '$lib/components/compta/MouvementsLies.svelte';
	import { NOTE_DE_FRAIS_STATUT_LABEL } from '$lib/compta';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const dateFormat = new Intl.DateTimeFormat('fr-BE', { dateStyle: 'medium', timeZone: 'UTC' });
	const amountFormat = new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR' });

	$effect(() => {
		if (form?.success) showToast('success', form.success);
		else if (form?.error) showToast('error', form.error);
	});

	const STATUTS = ['soumise', 'acceptee', 'refusee', 'remboursee'] as const;
	// The filters name a set of claims; a claim's own status is in the singular.
	const FILTRE = { soumise: 'À traiter', acceptee: 'À rembourser', refusee: 'Refusées', remboursee: 'Remboursées' } as const;
	const STATUT = NOTE_DE_FRAIS_STATUT_LABEL;
	const CLS = { soumise: 'text-orange-700', acceptee: '', refusee: 'text-red-700', remboursee: 'text-green-700' } as const;
	const tab = 'no-underline-fx shrink-0 border border-black px-3 py-1.5 font-bold uppercase transition-colors';
	const btn = 'text-xs font-bold uppercase underline disabled:opacity-50';
	const inputClass = 'w-full border border-black px-3 py-2 text-sm placeholder:text-gray-300';
	const labelClass = 'mb-1 block text-sm font-bold uppercase';

	// Which claim has its refusal form open (a refusal needs a reason). Seeded once from a failed
	// submission so the form reopens on the same claim.
	// svelte-ignore state_referenced_locally
	let refusing = $state<number | null>(form?.noteId ?? null);
	let correcting = $state<number | null>(null);
	$effect(() => {
		if (form?.success) correcting = null;
	});
	// The form being sent, as "<action>-<note id>": one at a time, its button says so.
	let pending = $state<string | null>(null);
	function busy(key: string, confirmation?: string) {
		return ({ cancel }: { cancel: () => void }) => {
			if (confirmation && !confirm(confirmation)) {
				cancel();
				return;
			}
			pending = key;
			return async ({ update }: { update: () => Promise<void> }) => {
				await update();
				pending = null;
			};
		};
	}
	const isoDate = (d: Date) => d.toISOString().slice(0, 10);
	const aRembourser = $derived(data.notes.filter((n) => n.statut === 'acceptee').reduce((a, n) => a + n.montant, 0));
</script>

<svelte:head>
	<title>Notes de frais — Compta — Passport</title>
</svelte:head>

<section>
	<h1 class="mb-6 bg-black px-4 py-3 text-base font-bold text-white uppercase">Notes de frais</h1>

	<div class="mb-6 flex flex-wrap gap-2 text-sm" role="group" aria-label="Statut des notes de frais">
		<a
			href="/compta/notes-de-frais"
			aria-current={data.statut === null && !data.seule ? 'true' : undefined}
			class="{tab} {data.statut === null && !data.seule ? 'bg-black text-white' : 'hover:bg-black hover:text-white'}">Toutes</a
		>
		{#each STATUTS as s (s)}
			<a
				href="/compta/notes-de-frais?statut={s}"
				aria-current={data.statut === s ? 'true' : undefined}
				class="{tab} {data.statut === s ? 'bg-black text-white' : 'hover:bg-black hover:text-white'}">{FILTRE[s]}</a
			>
		{/each}
	</div>
	{#if data.seule}
		<p class="mb-4 text-sm text-gray-600">Une seule note affichée. <a href="/compta/notes-de-frais">Voir toutes les notes</a></p>
	{:else if data.statut === null || data.statut === 'acceptee'}
		<p class="mb-4 text-sm text-gray-600">À rembourser : <span class="font-bold text-black">{amountFormat.format(aRembourser)}</span></p>
	{/if}

	{#if data.notes.length > 0}
		<!-- Rendered twice (mobile card, table row): `cote` keeps the field ids apart. -->
		{#snippet actions(n: (typeof data.notes)[number], cote: string)}
			{#if correcting === n.id}
				<form method="POST" action="?/corriger" class="grid gap-4" use:enhance={busy(`corriger-${n.id}`)}>
					<input type="hidden" name="noteId" value={n.id} />
					<div>
						<label class={labelClass} for="date-{cote}-{n.id}">Date</label>
						<input id="date-{cote}-{n.id}" type="date" name="date" required value={isoDate(n.date)} class={inputClass} />
					</div>
					<div>
						<label class={labelClass} for="libelle-{cote}-{n.id}">Dépense</label>
						<input id="libelle-{cote}-{n.id}" type="text" name="libelle" required value={n.libelle} class={inputClass} />
					</div>
					<div>
						<label class={labelClass} for="montant-{cote}-{n.id}">Montant</label>
						<input id="montant-{cote}-{n.id}" type="text" name="montant" inputmode="decimal" required value={n.montant.toFixed(2)} class={inputClass} />
					</div>
					<div class="flex items-center gap-4">
						<button type="submit" disabled={pending !== null} class="btn-primary px-4 py-2 text-sm disabled:opacity-50">
							{pending === `corriger-${n.id}` ? 'Enregistrement…' : 'Enregistrer'}
						</button>
						<button type="button" onclick={() => (correcting = null)} class="text-sm underline">Annuler</button>
					</div>
				</form>
			{:else if n.statut === 'soumise' && refusing === n.id}
				<form method="POST" action="?/decider" class="grid gap-4" use:enhance={busy(`refuser-${n.id}`)}>
					<input type="hidden" name="noteId" value={n.id} />
					<input type="hidden" name="decision" value="refuser" />
					<div>
						<label class={labelClass} for="motif-{cote}-{n.id}">Motif du refus</label>
						<input id="motif-{cote}-{n.id}" type="text" name="motif" required class={inputClass} />
						<p class="mt-1 text-xs text-gray-500">Le membre le lit sur sa page Notes de frais.</p>
					</div>
					<div class="flex items-center gap-4">
						<button type="submit" disabled={pending !== null} class="text-xs font-bold text-red-700 uppercase underline disabled:opacity-50">
							{pending === `refuser-${n.id}` ? 'Refus…' : 'Refuser'}
						</button>
						<button type="button" onclick={() => (refusing = null)} class="text-sm underline">Annuler</button>
					</div>
				</form>
			{:else}
				<div class="flex flex-wrap items-center gap-3">
					{#if n.statut === 'soumise'}
						<form method="POST" action="?/decider" use:enhance={busy(`accepter-${n.id}`)}>
							<input type="hidden" name="noteId" value={n.id} />
							<input type="hidden" name="decision" value="accepter" />
							<button type="submit" disabled={pending !== null} class={btn}>
								{pending === `accepter-${n.id}` ? 'Acceptation…' : 'Accepter'}
							</button>
						</form>
						<button type="button" onclick={() => (refusing = n.id)} class="text-xs font-bold text-red-700 uppercase underline">Refuser</button>
					{:else if n.statut === 'acceptee'}
						<a href="/compta/banque" class="text-xs">Lettrer le virement</a>
					{/if}
					{#if n.statut === 'acceptee' || n.statut === 'refusee'}
						<form
							method="POST"
							action="?/reouvrir"
							use:enhance={busy(
								`reouvrir-${n.id}`,
								n.statut === 'acceptee'
									? 'Annuler l’acceptation de cette note ? Elle attendra à nouveau une décision.'
									: 'Annuler le refus de cette note ? Elle attendra à nouveau une décision, et son motif sera effacé.'
							)}
						>
							<input type="hidden" name="noteId" value={n.id} />
							<button type="submit" disabled={pending !== null} class={btn}>
								{pending === `reouvrir-${n.id}` ? 'Annulation…' : 'Annuler la décision'}
							</button>
						</form>
					{/if}
					<button type="button" onclick={() => (correcting = n.id)} class={btn}>Modifier</button>
				</div>
			{/if}
		{/snippet}

		<!-- Mobile : cartes empilées. À partir de sm : un vrai tableau. -->
		<div class="space-y-2 sm:hidden">
			{#each data.notes as n (n.id)}
				<div class="border border-black p-3 text-sm">
					<p class="font-bold">
						<a href="/compta/tiers/{n.tiersId}">{n.tiersNom}</a>
						{#if !n.tiersIban}<span class="text-xs font-normal text-orange-700">· pas d'IBAN sur la fiche</span>{/if}
					</p>
					<p class="mt-1">
						{n.libelle}
						{#if n.hasJustificatif}<a href="/compta/notes-de-frais/{n.id}/justificatif" class="ml-1 text-xs">justificatif</a>{/if}
					</p>
					{#if n.motif}<p class="mt-1 text-xs text-gray-600">Motif : {n.motif}</p>{/if}
					<p class="mt-1 text-gray-600">{dateFormat.format(n.date)}, <span class="font-bold text-black">{amountFormat.format(n.montant)}</span></p>
					<p class="mt-1 text-xs font-bold uppercase {CLS[n.statut]}">
						{STATUT[n.statut]}
						{#if n.decisionPar && n.statut !== 'soumise'}<span class="font-normal text-gray-500 normal-case">par {n.decisionPar}</span>{/if}
					</p>
					<MouvementsLies mouvements={data.remboursements[n.id] ?? []} />
					<div class="mt-3 border-t border-black pt-3">{@render actions(n, 'm')}</div>
				</div>
			{/each}
		</div>

		<div class="hidden overflow-x-auto sm:block">
			<table class="w-full border-collapse text-sm">
				<thead>
					<tr class="bg-black text-white uppercase">
						<th class="border border-black px-3 py-2 text-left">Date</th>
						<th class="border border-black px-3 py-2 text-left">Membre</th>
						<th class="border border-black px-3 py-2 text-left">Dépense</th>
						<th class="border border-black px-3 py-2 text-right">Montant</th>
						<th class="border border-black px-3 py-2 text-left">Statut</th>
						<th class="border border-black px-3 py-2"><span class="sr-only">Actions</span></th>
					</tr>
				</thead>
				<tbody>
					{#each data.notes as n (n.id)}
						<tr>
							<td class="border border-black px-3 py-2 whitespace-nowrap">{dateFormat.format(n.date)}</td>
							<td class="border border-black px-3 py-2">
								<a href="/compta/tiers/{n.tiersId}">{n.tiersNom}</a>
								{#if !n.tiersIban}<span class="block text-xs text-orange-700">Pas d'IBAN sur la fiche</span>{/if}
							</td>
							<td class="border border-black px-3 py-2">
								{n.libelle}
								{#if n.hasJustificatif}<a href="/compta/notes-de-frais/{n.id}/justificatif" class="ml-1 text-xs">justificatif</a>{/if}
								{#if n.motif}<p class="text-xs text-gray-600">Motif : {n.motif}</p>{/if}
							</td>
							<td class="border border-black px-3 py-2 text-right">{amountFormat.format(n.montant)}</td>
							<td class="border border-black px-3 py-2">
								<span class={CLS[n.statut]}>{STATUT[n.statut]}</span>
								{#if n.decisionPar && n.statut !== 'soumise'}<span class="block text-xs text-gray-500">par {n.decisionPar}</span>{/if}
								<MouvementsLies mouvements={data.remboursements[n.id] ?? []} />
							</td>
							<td class="border border-black px-3 py-2">{@render actions(n, 'd')}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else}
		<p class="border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">{data.seule ? 'Cette note de frais n’existe plus.' : 'Aucune note de frais.'}</p>
	{/if}
</section>
