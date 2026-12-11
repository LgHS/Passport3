<script lang="ts">
	import { enhance } from '$app/forms';
	import { showToast } from '$lib/stores/toast.svelte';
	import { pluriel } from '$lib/compta';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const dateFormat = new Intl.DateTimeFormat('fr-BE', { dateStyle: 'medium', timeZone: 'UTC' });
	const dateTimeFormat = new Intl.DateTimeFormat('fr-BE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Brussels' });
	const amountFormat = new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR' });

	// Nothing is ticked to begin with: sending is a decision, not a default.
	let selection = $state<number[]>([]);
	let submitting = $state(false);
	let complement = $state('');

	const envoyables = $derived(data.factures.filter((f) => f.to.length > 0));
	const totalSelection = $derived(data.factures.filter((f) => selection.includes(f.id)).reduce((a, f) => a + f.reste, 0));

	// "1 rappel envoyé", "3 rappels envoyés".
	const envoyesTexte = (n: number) => `${pluriel(n, 'rappel')} envoyé${n >= 2 ? 's' : ''}`;

	// What left is a brief confirmation; what didn't stays on screen until the next send, since
	// the treasurer has to act on it (docs/DESIGN.md, « Bandeaux persistants »).
	const resultat = $derived(
		form?.envoyes && form.echecs && form.nonEnregistres ? { envoyes: form.envoyes, echecs: form.echecs, nonEnregistres: form.nonEnregistres } : null
	);
	const problemes = $derived(resultat ? [...resultat.echecs, ...resultat.nonEnregistres] : []);
	// "2 rappels envoyés (dont 1 rappel pas enregistré), 1 rappel non parti".
	function resume(r: { envoyes: unknown[]; echecs: string[]; nonEnregistres: string[] }): string {
		const accord = (n: number, mot: string) => `${mot}${n >= 2 ? 's' : ''}`;
		let texte = envoyesTexte(r.envoyes.length);
		if (r.nonEnregistres.length > 0) texte += ` (dont ${pluriel(r.nonEnregistres.length, 'rappel')} pas ${accord(r.nonEnregistres.length, 'enregistré')})`;
		if (r.echecs.length > 0) texte += `, ${pluriel(r.echecs.length, 'rappel')} non ${accord(r.echecs.length, 'parti')}`;
		return texte;
	}
	$effect(() => {
		if (!form) return;
		if (form.error) showToast('error', form.error);
		else if (form.envoyes && form.envoyes.length > 0) showToast('success', `${envoyesTexte(form.envoyes.length)}.`);
	});

	const RANG = ['', '1er rappel', '2e rappel', 'Dernier rappel'];
	const rang = (n: number) => RANG[Math.min(n, 3)];
	const h2 = 'mb-4 bg-black px-4 py-3 text-base font-bold text-white uppercase';
	const th = 'border border-black px-3 py-2 text-left';
	const td = 'border border-black px-3 py-2 align-top';
</script>

<svelte:head>
	<title>Rappels — Compta — Passport</title>
</svelte:head>

<section>
	<h1 class="mb-2 bg-black px-4 py-3 text-base font-bold text-white uppercase">Rappels de paiement</h1>
	<p class="mb-6 text-sm text-gray-600">
		Factures émises échues et non payées. Une facture est proposée au rappel {pluriel(data.delai, 'jour')} après son échéance,
		puis {pluriel(data.delai, 'jour')} après chaque rappel (<a href="/compta/parametres">paramètres</a>). Aucun rappel ne part
		sans être coché ici.
	</p>

	{#if !data.mailConfigured}
		<p class="mb-6 border-4 border-black px-4 py-3 text-sm font-bold text-orange-700">
			Aucune boîte Gmail connectée : <a href="/compta/parametres#gmail">connecte-la</a> pour pouvoir envoyer.
		</p>
	{/if}

	{#if resultat && problemes.length > 0}
		<div class="mb-6 border-4 border-black bg-red-600 px-4 py-3 text-sm font-bold text-white">
			<p>{resume(resultat)} :</p>
			<ul class="mt-2 list-inside list-disc">
				{#each problemes as message, i (i)}<li>{message}</li>{/each}
			</ul>
		</div>
	{/if}

	{#if data.factures.length > 0}
		<form
			method="POST"
			action="?/envoyer"
			use:enhance={({ cancel }) => {
				if (!confirm(`Envoyer ${pluriel(selection.length, 'rappel')} par email ?`)) return cancel();
				submitting = true;
				return async ({ update }) => {
					await update();
					submitting = false;
					selection = [];
				};
			}}
		>
			<!-- Mobile: stacked cards, no horizontal scroll. From sm: a real table instead. -->
			<div class="mb-4 space-y-2 sm:hidden">
				{#each data.factures as f (f.id)}
					<div class="border border-black p-3 text-sm {f.aRelancer ? '' : 'text-gray-600'}">
						<p class="font-bold"><a href="/compta/factures/{f.id}">{f.numero}</a></p>
						<p class="mt-1"><a href="/compta/tiers/{f.tiersId}">{f.tiersNom}</a></p>
						<p class="mt-2">
							<span class="text-xs font-bold text-gray-600 uppercase">Échéance :</span>
							{dateFormat.format(f.dateEcheance)}
							<span class="block text-xs font-bold text-orange-700">{pluriel(f.joursRetard, 'jour')} de retard</span>
						</p>
						<p class="mt-1">
							<span class="text-xs font-bold text-gray-600 uppercase">Reste dû :</span>
							<span class="font-bold">{amountFormat.format(f.reste)}</span>
							{#if f.reste < f.total}<span class="block text-xs text-gray-600">sur {amountFormat.format(f.total)}</span>{/if}
						</p>
						<p class="mt-1">
							<span class="text-xs font-bold text-gray-600 uppercase">Rappels :</span>
							{f.rappelsEnvoyes === 0 ? 'Aucun' : envoyesTexte(f.rappelsEnvoyes)}
							{#if f.dernierRappel}<span class="block text-xs text-gray-600">dernier le {dateFormat.format(f.dernierRappel)}</span>{/if}
							{#if !f.aRelancer && f.prochainRappel}
								<span class="block text-xs text-gray-600">proposé à partir du {dateFormat.format(f.prochainRappel)}</span>
							{/if}
						</p>
						<div class="mt-2 [overflow-wrap:anywhere]">
							{#if f.to.length === 0}
								<span class="font-bold text-orange-700">Aucune adresse email</span>
							{:else}
								<details>
									<summary class="cursor-pointer font-bold">{rang(f.niveau)} → {f.to.join(', ')}</summary>
									<p class="mt-2 text-xs font-bold">{f.subject}</p>
									<p class="mt-1 border border-black bg-gray-100 p-3 text-xs whitespace-pre-wrap">{f.text}</p>
								</details>
							{/if}
						</div>
						<!-- Same name as the table's checkbox: both follow `selection`, and the server dedupes the ids. -->
						<label class="mt-3 flex items-center gap-2 text-sm font-bold">
							<input type="checkbox" name="factureId" value={f.id} bind:group={selection} disabled={f.to.length === 0} />
							Envoyer ce rappel
						</label>
					</div>
				{/each}
			</div>

			<div class="mb-4 hidden overflow-x-auto sm:block">
				<table class="w-full border-collapse text-sm">
					<thead>
						<tr class="bg-black text-white uppercase">
							<th class="{th} w-10"><span class="sr-only">Envoyer</span></th>
							<th class={th}>Facture</th>
							<th class={th}>Client</th>
							<th class={th}>Échéance</th>
							<th class="{th} text-right">Reste dû</th>
							<th class={th}>Rappels</th>
							<th class={th}>À envoyer</th>
						</tr>
					</thead>
					<tbody>
						{#each data.factures as f (f.id)}
							<tr class={f.aRelancer ? '' : 'text-gray-600'}>
								<td class="{td} text-center">
									<input
										type="checkbox"
										name="factureId"
										value={f.id}
										bind:group={selection}
										disabled={f.to.length === 0}
										aria-label="Envoyer un rappel pour {f.numero}"
									/>
								</td>
								<td class={td}><a href="/compta/factures/{f.id}" class="font-bold">{f.numero}</a></td>
								<td class={td}><a href="/compta/tiers/{f.tiersId}">{f.tiersNom}</a></td>
								<td class={td}>
									{dateFormat.format(f.dateEcheance)}
									<span class="block text-xs font-bold text-orange-700">{pluriel(f.joursRetard, 'jour')} de retard</span>
								</td>
								<td class="{td} text-right">
									<span class="font-bold">{amountFormat.format(f.reste)}</span>
									{#if f.reste < f.total}<span class="block text-xs text-gray-600">sur {amountFormat.format(f.total)}</span>{/if}
								</td>
								<td class={td}>
									{f.rappelsEnvoyes === 0 ? 'Aucun' : envoyesTexte(f.rappelsEnvoyes)}
									{#if f.dernierRappel}<span class="block text-xs text-gray-600">dernier le {dateFormat.format(f.dernierRappel)}</span>{/if}
									{#if !f.aRelancer && f.prochainRappel}
										<span class="block text-xs text-gray-600">proposé à partir du {dateFormat.format(f.prochainRappel)}</span>
									{/if}
								</td>
								<td class="{td} [overflow-wrap:anywhere]">
									{#if f.to.length === 0}
										<span class="font-bold text-orange-700">Aucune adresse email</span>
									{:else}
										<details>
											<summary class="cursor-pointer font-bold">{rang(f.niveau)} → {f.to.join(', ')}</summary>
											<p class="mt-2 text-xs font-bold">{f.subject}</p>
											<p class="mt-1 border border-black bg-gray-100 p-3 text-xs whitespace-pre-wrap">{f.text}</p>
										</details>
									{/if}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>

			<div class="mb-6 border border-black p-4">
				<div class="mb-4 flex flex-wrap gap-4">
					<button type="button" class="text-xs font-bold uppercase underline" onclick={() => (selection = envoyables.filter((f) => f.aRelancer).map((f) => f.id))}>
						Cocher les factures à relancer ({envoyables.filter((f) => f.aRelancer).length})
					</button>
					<button type="button" class="text-xs font-bold uppercase underline" onclick={() => (selection = [])}>Tout décocher</button>
				</div>
				<div class="mb-4">
					<label class="mb-1 block text-sm font-bold uppercase" for="complement">
						Message complémentaire <span class="text-xs font-normal normal-case">(optionnel)</span>
					</label>
					<textarea id="complement" name="complement" rows="3" maxlength="2000" bind:value={complement} class="w-full border border-black px-3 py-2 text-sm placeholder:text-gray-300"></textarea>
					<p class="mt-1 text-xs text-gray-500">Ajouté à chaque rappel envoyé.</p>
				</div>
				<button type="submit" disabled={submitting || selection.length === 0 || !data.mailConfigured} class="btn-primary px-4 py-2 text-sm disabled:opacity-50">
					{submitting ? 'Envoi…' : `Envoyer ${pluriel(selection.length, 'rappel')} (${amountFormat.format(totalSelection)})`}
				</button>
				{#if !data.mailConfigured}
					<p class="mt-1 text-xs text-orange-700">Connecte une boîte Gmail pour pouvoir envoyer.</p>
				{:else if selection.length === 0}
					<p class="mt-1 text-xs text-gray-500">Coche les factures à relancer.</p>
				{/if}
			</div>
		</form>
	{:else}
		<p class="mb-6 border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">Aucune facture échue.</p>
	{/if}

	<h2 class={h2}>Rappels envoyés</h2>
	{#if data.rappels.length > 0}
		<div class="space-y-2 sm:hidden">
			{#each data.rappels as r (r.id)}
				<div class="border border-black p-3 text-sm">
					<p class="font-bold"><a href="/compta/factures/{r.factureId}">{r.factureNumero}</a> · {r.tiersNom}</p>
					<p class="mt-1 text-gray-600">{dateTimeFormat.format(r.envoyeLe)}, par {r.envoyePar}</p>
					<p class="mt-1">
						<span class="text-xs font-bold text-gray-600 uppercase">Restait dû :</span>
						{amountFormat.format(r.reste)}
					</p>
					<p class="mt-1 break-all">
						<span class="text-xs font-bold text-gray-600 uppercase">Destinataires :</span>
						{r.envoyeA}
					</p>
					<details class="mt-2">
						<summary class="cursor-pointer">{rang(r.niveau)}</summary>
						<p class="mt-1 border border-black bg-gray-100 p-3 text-left text-xs whitespace-pre-wrap">{r.message}</p>
					</details>
				</div>
			{/each}
		</div>

		<div class="hidden overflow-x-auto sm:block">
			<table class="w-full border-collapse text-sm">
				<thead>
					<tr class="bg-black text-white uppercase">
						<th class={th}>Envoyé le</th>
						<th class={th}>Facture</th>
						<th class={th}>Client</th>
						<th class={th}>Rang</th>
						<th class="{th} text-right">Restait dû</th>
						<th class={th}>Destinataires</th>
						<th class={th}>Par</th>
					</tr>
				</thead>
				<tbody>
					{#each data.rappels as r (r.id)}
						<tr>
							<td class={td}>{dateTimeFormat.format(r.envoyeLe)}</td>
							<td class={td}><a href="/compta/factures/{r.factureId}">{r.factureNumero}</a></td>
							<td class={td}>{r.tiersNom}</td>
							<td class={td}>
								<details>
									<summary class="cursor-pointer">{rang(r.niveau)}</summary>
									<p class="mt-1 border border-black bg-gray-100 p-3 text-left text-xs whitespace-pre-wrap">{r.message}</p>
								</details>
							</td>
							<td class="{td} text-right">{amountFormat.format(r.reste)}</td>
							<td class="{td} break-all">{r.envoyeA}</td>
							<td class={td}>{r.envoyePar}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else}
		<p class="border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">Aucun rappel envoyé.</p>
	{/if}
</section>
