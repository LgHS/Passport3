<script lang="ts">
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '@sveltejs/kit';
	import { showToast } from '$lib/stores/toast.svelte';
	import GarantieForm from '$lib/components/compta/GarantieForm.svelte';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();
	const g = $derived(data.garantie);

	// svelte-ignore state_referenced_locally
	let editing = $state(!!form && 'values' in form && !!form.values);
	let pending = $state<Record<string, boolean>>({});

	$effect(() => {
		if (form?.success) {
			showToast('success', form.success);
			editing = false;
		} else if (form?.error) showToast('error', form.error);
	});

	function envoi(nom: string, confirmation: string | null = null, reset = false): SubmitFunction {
		return ({ cancel }) => {
			if (confirmation && !confirm(confirmation)) {
				cancel();
				return;
			}
			pending[nom] = true;
			return async ({ update }) => {
				await update({ reset });
				pending[nom] = false;
			};
		};
	}

	const dateFormat = new Intl.DateTimeFormat('fr-BE', { dateStyle: 'medium', timeZone: 'UTC' });
	const amountFormat = new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR' });
	const h2 = 'mb-4 bg-black px-4 py-3 text-base font-bold text-white uppercase';
	const labelClass = 'mb-1 block text-sm font-bold uppercase';
	const inputClass = 'w-full border border-black px-3 py-2 text-sm placeholder:text-gray-300';
	const typeLabel = (t: string) => (t === 'donnee' ? 'Donnée' : 'Récupérée');
</script>

<svelte:head>
	<title>{g.objet} — Garanties — Compta — Passport</title>
</svelte:head>

<section>
	<a href="/compta/garanties" class="mb-4 inline-block text-sm">← Retour aux garanties</a>
	<h1 class="mb-6 bg-black px-4 py-3 text-base font-bold break-words text-white uppercase">{g.objet}</h1>

	{#if editing}
		<div class="mb-6">
			<GarantieForm
				action="?/update"
				values={(form && 'values' in form ? form.values : null) ?? data.values}
				tiers={data.tiers}
				submitLabel="Enregistrer"
				workingLabel="Enregistrement…"
				oncancel={() => (editing = false)}
			/>
		</div>
	{:else}
		<div class="mb-6 border border-black p-4 text-sm">
			<dl class="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-[auto_1fr]">
				<dt class="font-bold uppercase">Bénéficiaire</dt>
				<dd><a href="/compta/tiers/{g.tiersId}">{g.tiersNom}</a></dd>
				<dt class="font-bold uppercase">En cours aujourd'hui</dt>
				<dd class="font-bold">{amountFormat.format(data.encours)}</dd>
				{#if g.note}
					<dt class="font-bold uppercase">Note</dt>
					<dd class="whitespace-pre-line">{g.note}</dd>
				{/if}
			</dl>
			<div class="mt-4 flex flex-wrap gap-4 border-t border-black pt-3">
				<button type="button" onclick={() => (editing = true)} class="text-xs font-bold uppercase underline">Modifier</button>
				<form method="POST" action="?/delete" use:enhance={envoi('delete', `Supprimer la garantie « ${g.objet} » et tout son historique ?`)}>
					<button type="submit" disabled={pending.delete} class="text-xs font-bold text-red-700 uppercase underline disabled:opacity-50">
						{pending.delete ? 'Suppression…' : 'Supprimer'}
					</button>
				</form>
			</div>
		</div>
	{/if}

	<h2 class={h2}>Historique</h2>
	{#if data.historique.length === 0}
		<p class="mb-6 border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">
			Rien encore. Lettre le virement de la caution sur cette garantie depuis la page du mouvement, ou ajoute-le ci-dessous.
		</p>
	{:else}
		<!-- Mobile: stacked cards, no horizontal scroll. From sm: a real table instead. -->
		<div class="mb-6 space-y-2 sm:hidden">
			{#each data.historique as e (e.id)}
				<div class="border border-black p-3 text-sm">
					<p class="font-bold">{dateFormat.format(e.date)} · {typeLabel(e.type)}</p>
					<p class="mt-1">{amountFormat.format(e.montant)}{e.note ? ` · ${e.note}` : ''}</p>
					<p class="mt-1 text-xs text-gray-500">En cours ensuite : {amountFormat.format(e.apres)}</p>
					{@render source(e)}
				</div>
			{/each}
		</div>
		<div class="mb-6 hidden overflow-x-auto sm:block">
			<table class="w-full border-collapse text-sm">
				<thead>
					<tr class="bg-black text-white uppercase">
						<th class="border border-black px-3 py-2 text-left">Date</th>
						<th class="border border-black px-3 py-2 text-left">Mouvement</th>
						<th class="border border-black px-3 py-2 text-right">Montant</th>
						<th class="border border-black px-3 py-2 text-right">En cours ensuite</th>
						<th class="border border-black px-3 py-2 text-left">Origine</th>
					</tr>
				</thead>
				<tbody>
					{#each data.historique as e (e.id)}
						<tr>
							<td class="border border-black px-3 py-2">{dateFormat.format(e.date)}</td>
							<td class="border border-black px-3 py-2">
								{typeLabel(e.type)}
								{#if e.note}<span class="block text-xs text-gray-500">{e.note}</span>{/if}
							</td>
							<td class="border border-black px-3 py-2 text-right">{amountFormat.format(e.montant)}</td>
							<td class="border border-black px-3 py-2 text-right font-bold">{amountFormat.format(e.apres)}</td>
							<td class="border border-black px-3 py-2">{@render source(e)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}

	{#snippet source(e: (typeof data.historique)[number])}
		{#if e.mouvementId}
			<a href="/compta/banque/mouvements/{e.mouvementId}" class="text-xs">Mouvement bancaire</a>
		{:else}
			<form
				method="POST"
				action="?/supprimerEvenement"
				use:enhance={envoi(`ev-${e.id}`, `Supprimer cet événement (${typeLabel(e.type).toLowerCase()}, ${amountFormat.format(e.montant)}) ?`)}
			>
				<span class="text-xs text-gray-500">Saisi à la main ·</span>
				<input type="hidden" name="evenementId" value={e.id} />
				<button type="submit" disabled={pending[`ev-${e.id}`]} class="text-xs font-bold text-red-700 uppercase underline disabled:opacity-50">
					{pending[`ev-${e.id}`] ? 'Suppression…' : 'Supprimer'}
				</button>
			</form>
		{/if}
	{/snippet}

	<h2 class={h2}>Ajouter à l'historique</h2>
	<form method="POST" action="?/evenement" class="mb-6 grid grid-cols-1 gap-4 border border-black p-4 md:grid-cols-2" use:enhance={envoi('evenement', null, true)}>
		<p class="text-sm text-gray-600 md:col-span-2">
			Pour une garantie payée hors de nos comptes (en liquide, ou avant Passport). Un virement se lettre plutôt depuis sa page
			dans Banque &amp; caisse.
		</p>
		<div>
			<label class={labelClass} for="ev-type">Mouvement</label>
			<select id="ev-type" name="type" class={inputClass}>
				<option value="donnee">Garantie donnée</option>
				<option value="recuperee">Garantie récupérée</option>
			</select>
		</div>
		<div>
			<label class={labelClass} for="ev-date">Date</label>
			<input id="ev-date" name="date" type="date" required value={data.todayIso} class={inputClass} />
		</div>
		<div>
			<label class={labelClass} for="ev-montant">Montant (€)</label>
			<input id="ev-montant" name="montant" type="text" inputmode="decimal" required placeholder="0,00" class={inputClass} />
		</div>
		<div>
			<label class={labelClass} for="ev-note">Note <span class="text-xs font-normal normal-case">(optionnel)</span></label>
			<input id="ev-note" name="note" type="text" class={inputClass} />
		</div>
		<div class="md:col-span-2">
			<button type="submit" disabled={pending.evenement} class="btn-primary px-4 py-2 text-sm disabled:opacity-50">
				{pending.evenement ? 'Ajout…' : 'Ajouter'}
			</button>
		</div>
	</form>
</section>
