<script lang="ts">
	import { enhance } from '$app/forms';
	import { showToast } from '$lib/stores/toast.svelte';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const dateTimeFormat = new Intl.DateTimeFormat('fr-BE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Brussels' });
	const amountFormat = new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR' });

	let releveEnCours = $state(false);

	$effect(() => {
		if (form?.error) showToast('error', form.error);
		else if (form?.releve) {
			const r = form.releve;
			if (r.erreurs.length > 0) showToast('error', `${r.erreurs.length} mail(s) n'ont pas pu être relevés.`);
			else if (r.messages === 0) showToast('success', 'Aucun nouveau mail.');
			else showToast('success', `${r.messages} mail(s) relevé(s), ${r.documents} facture(s) trouvée(s).`);
		}
	});

	const TABS = [
		{ statut: 'a_traiter', label: 'À valider' },
		{ statut: 'importe', label: 'Importées' },
		{ statut: 'ignore', label: 'Écartées' }
	] as const;
	const tabClass = 'no-underline-fx border border-black px-3 py-2 text-sm transition-colors';
	const th = 'border border-black px-3 py-2 text-left';
	const td = 'border border-black px-3 py-2';
</script>

<svelte:head>
	<title>Réception Doccle — Compta — Passport</title>
</svelte:head>

<section>
	<div class="mb-6 flex flex-wrap items-center justify-between gap-4">
		<h1 class="bg-black px-4 py-3 text-base font-bold text-white uppercase">Réception Doccle</h1>
		<form
			method="POST"
			action="?/relever"
			use:enhance={() => {
				releveEnCours = true;
				return async ({ update }) => {
					await update();
					releveEnCours = false;
				};
			}}
		>
			<button type="submit" disabled={releveEnCours || !data.boite} class="btn-primary px-4 py-2 text-sm disabled:opacity-50">
				{releveEnCours ? 'Relevé en cours…' : 'Relever la boîte'}
			</button>
		</form>
	</div>

	<p class="mb-6 border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">
		{#if data.boite}
			Boîte <span class="font-bold">{data.boite}</span> : mails de <span class="font-mono">{data.domaines}</span>, relevé
			{data.auto ? 'automatique toutes les heures' : 'à la demande'}. Rien n'entre dans les factures sans validation.
		{:else}
			Aucune boîte Gmail connectée : <a href="/compta/parametres#gmail">connecte-la dans les paramètres</a>.
		{/if}
	</p>

	<nav class="mb-4 flex gap-1">
		{#each TABS as t (t.statut)}
			<a href="/compta/reception?statut={t.statut}" class="{tabClass} {data.statut === t.statut ? 'bg-black text-white' : 'hover:bg-black hover:text-white'}">{t.label}</a>
		{/each}
	</nav>

	{#if data.documents.length > 0}
		<!-- Mobile : cartes empilées. À partir de sm : un vrai tableau. -->
		<div class="space-y-2 sm:hidden">
			{#each data.documents as d (d.id)}
				<a
					href="/compta/reception/{d.id}"
					class="no-underline-fx block border border-black p-3 text-sm transition-colors hover:bg-black hover:text-white"
				>
					<p class="font-bold">{d.fournisseur ?? '—'}</p>
					<p class="mt-1 opacity-70">{d.sujet}</p>
					<p class="mt-1 opacity-70">
						{dateTimeFormat.format(d.recuLe)}{#if d.numero}, n° {d.numero}{/if}
					</p>
					<p class="mt-1 font-bold">{d.total === null ? '—' : amountFormat.format(d.total)}</p>
					<p class="mt-1 opacity-70">{[d.pdf && 'PDF', d.ubl && 'UBL'].filter(Boolean).join(' + ')}</p>
					<p class="mt-1 text-xs font-bold uppercase">
						{d.verifie ? 'Origine prouvée' : 'Origine non prouvée'}
					</p>
					<p class="mt-1 text-xs opacity-70">{d.expediteur}</p>
					<p class="mt-2 text-xs font-bold uppercase underline">{data.statut === 'a_traiter' ? 'Vérifier' : 'Voir'}</p>
				</a>
			{/each}
		</div>

		<div class="hidden overflow-x-auto sm:block">
			<table class="w-full border-collapse text-sm">
				<thead>
					<tr class="bg-black text-white uppercase">
						<th class={th}>Reçu le</th>
						<th class={th}>Fournisseur</th>
						<th class={th}>Numéro</th>
						<th class="{th} text-right">Montant</th>
						<th class={th}>Pièces</th>
						<th class={th}>Origine</th>
						<th class={th}><span class="sr-only">Action</span></th>
					</tr>
				</thead>
				<tbody>
					{#each data.documents as d (d.id)}
						<tr>
							<td class={td}>{dateTimeFormat.format(d.recuLe)}</td>
							<td class={td}>
								{d.fournisseur ?? '—'}
								<span class="block text-xs text-gray-600">{d.sujet}</span>
							</td>
							<td class={td}>{d.numero ?? '—'}</td>
							<td class="{td} text-right">{d.total === null ? '—' : amountFormat.format(d.total)}</td>
							<td class={td}>{[d.pdf && 'PDF', d.ubl && 'UBL'].filter(Boolean).join(' + ')}</td>
							<td class={td}>
								{#if d.verifie}
									<span class="font-bold text-green-700">Prouvée</span>
								{:else}
									<span class="font-bold text-red-700">Non prouvée</span>
								{/if}
								<span class="block text-xs text-gray-600">{d.expediteur}</span>
							</td>
							<td class="{td} text-center">
								<a href="/compta/reception/{d.id}" class="font-bold">{data.statut === 'a_traiter' ? 'Vérifier' : 'Voir'}</a>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else}
		<p class="border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">
			{data.statut === 'a_traiter' ? 'Aucune facture à valider.' : 'Rien ici.'}
		</p>
	{/if}
</section>
