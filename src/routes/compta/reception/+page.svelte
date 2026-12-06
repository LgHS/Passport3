<script lang="ts">
	import { enhance } from '$app/forms';
	import { showToast } from '$lib/stores/toast.svelte';
	import { pluriel } from '$lib/compta';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const dateTimeFormat = new Intl.DateTimeFormat('fr-BE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Brussels' });
	const amountFormat = new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR' });

	let releveEnCours = $state(false);

	$effect(() => {
		if (form?.error) showToast('error', form.error);
		else if (form?.releve) {
			const r = form.releve;
			if (r.erreurs.length > 0) {
				showToast(
					'error',
					`${r.erreurs.length === 1 ? 'Un mail n’a pas pu être relevé : il sera repris' : `${r.erreurs.length} mails n’ont pas pu être relevés : ils seront repris`} au prochain relevé. Si ça se reproduit, reconnecte la boîte dans les paramètres.`
				);
			} else if (r.messages === 0) showToast('success', 'Aucun nouveau mail.');
			else showToast('success', `Relevé : ${pluriel(r.messages, 'mail')}, ${pluriel(r.documents, 'facture')} à valider.`);
		}
	});

	const TABS = [
		{ statut: 'a_traiter', label: 'À valider' },
		{ statut: 'importe', label: 'Importées' },
		{ statut: 'ignore', label: 'Écartées' }
	] as const;
	const tabClass = 'no-underline-fx shrink-0 border border-black px-3 py-1.5 font-bold uppercase transition-colors';
	const th = 'border border-black px-3 py-2 text-left';
	// Every cell is the row's link, like src/routes/admin/+page.svelte.
	const cellLink = 'no-underline-fx block px-3 py-2 transition-colors group-hover:bg-black group-hover:text-white';
	const VIDE: Record<string, string> = {
		a_traiter: 'Aucune facture à valider.',
		importe: 'Aucune facture importée.',
		ignore: 'Aucune facture écartée.'
	};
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

	<div class="mb-6 flex flex-wrap gap-2 text-sm" role="group" aria-label="Statut des documents">
		{#each TABS as t (t.statut)}
			<a
				href="/compta/reception?statut={t.statut}"
				aria-current={data.statut === t.statut ? 'true' : undefined}
				class="{tabClass} {data.statut === t.statut ? 'bg-black text-white' : 'hover:bg-black hover:text-white'}">{t.label}</a
			>
		{/each}
	</div>

	{#if data.documents.length > 0}
		<!-- Mobile : cartes empilées. À partir de sm : un vrai tableau. -->
		<div class="space-y-2 sm:hidden">
			{#each data.documents as d (d.id)}
				<a
					href="/compta/reception/{d.id}"
					class="group no-underline-fx block border border-black p-3 text-sm transition-colors hover:bg-black hover:text-white"
				>
					<p class="font-bold">{d.fournisseur ?? '—'}</p>
					<p class="mt-1 opacity-70">{d.sujet}</p>
					<p class="mt-1 opacity-70">
						{dateTimeFormat.format(d.recuLe)}{#if d.numero}, n° {d.numero}{/if}
					</p>
					<p class="mt-1 font-bold">{d.total === null ? '—' : amountFormat.format(d.total)}</p>
					<p class="mt-1 opacity-70">{[d.pdf && 'PDF', d.ubl && 'UBL'].filter(Boolean).join(' + ')}</p>
					<p class="mt-1 text-xs font-bold uppercase {d.verifie ? '' : 'text-orange-700 group-hover:text-white'}">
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
					</tr>
				</thead>
				<tbody>
					{#each data.documents as d (d.id)}
						<tr class="group">
							<td class="border border-black p-0 transition-colors group-hover:bg-black group-hover:text-white"><a href="/compta/reception/{d.id}" class={cellLink}>{dateTimeFormat.format(d.recuLe)}</a></td>
							<td class="border border-black p-0 transition-colors group-hover:bg-black group-hover:text-white">
								<a href="/compta/reception/{d.id}" class={cellLink}>
									{d.fournisseur ?? '—'}
									<span class="block text-xs opacity-70">{d.sujet}</span>
								</a>
							</td>
							<td class="border border-black p-0 transition-colors group-hover:bg-black group-hover:text-white"><a href="/compta/reception/{d.id}" class={cellLink}>{d.numero ?? '—'}</a></td>
							<td class="border border-black p-0 transition-colors group-hover:bg-black group-hover:text-white">
								<a href="/compta/reception/{d.id}" class="{cellLink} text-right">{d.total === null ? '—' : amountFormat.format(d.total)}</a>
							</td>
							<td class="border border-black p-0 transition-colors group-hover:bg-black group-hover:text-white">
								<a href="/compta/reception/{d.id}" class={cellLink}>{[d.pdf && 'PDF', d.ubl && 'UBL'].filter(Boolean).join(' + ')}</a>
							</td>
							<td class="border border-black p-0 transition-colors group-hover:bg-black group-hover:text-white">
								<a href="/compta/reception/{d.id}" class={cellLink}>
									<span class="text-xs font-bold uppercase {d.verifie ? '' : 'text-orange-700 group-hover:text-white'}">
										{d.verifie ? 'Prouvée' : 'Non prouvée'}
									</span>
									<span class="block text-xs opacity-70">{d.expediteur}</span>
								</a>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else}
		<p class="border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">{VIDE[data.statut]}</p>
	{/if}
</section>
