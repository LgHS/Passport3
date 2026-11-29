<script lang="ts">
	import { enhance } from '$app/forms';
	import { showToast } from '$lib/stores/toast.svelte';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let submitting = $state(false);
	// Seeded once from the load/form result — the form owns its values once the treasurer types.
	// svelte-ignore state_referenced_locally
	let v = $state({ ...(form?.values ?? data.settings) });

	$effect(() => {
		if (form?.success) showToast('success', form.gmailDeconnecte ? 'Boîte Gmail déconnectée.' : form.notifications ? 'Notifications enregistrées.' : 'Paramètres enregistrés.');
		else if (form?.error) showToast('error', form.error);
	});
	// Back from Google's consent screen.
	$effect(() => {
		if (data.gmail.resultat === 'ok') showToast('success', 'Boîte Gmail connectée.');
		else if (data.gmail.resultat === 'erreur') showToast('error', data.gmail.raison ?? 'Connexion Gmail impossible.');
	});

	const dateTimeFormat = new Intl.DateTimeFormat('fr-BE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Brussels' });

	const inputClass = 'w-full border border-black px-3 py-2 text-sm placeholder:text-gray-300';
	const labelClass = 'mb-1 block text-sm font-bold uppercase';
</script>

<!-- The switch of src/routes/admin/settings/+page.svelte. The track follows the checkbox through
     `peer-checked`, so it also works for the Mattermost events, whose checkboxes have no state. -->
{#snippet toggle(name: string, checked: boolean, onchange?: (v: boolean) => void)}
	<span class="relative mt-0.5 inline-block h-6 w-11 shrink-0">
		<input
			type="checkbox"
			{name}
			{checked}
			onchange={(e) => onchange?.(e.currentTarget.checked)}
			class="peer absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
		/>
		<span
			class="pointer-events-none absolute inset-0 rounded-full bg-gray-300 transition-colors peer-checked:bg-black peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-black"
		></span>
		<span
			class="pointer-events-none absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white transition-transform peer-checked:translate-x-5"
		></span>
	</span>
{/snippet}

<svelte:head>
	<title>Paramètres — Compta — Passport</title>
</svelte:head>

<section>
	<h1 class="mb-6 bg-black px-4 py-3 text-base font-bold text-white uppercase">Paramètres compta</h1>

	<form
		method="POST"
		action="?/update"
		class="mb-6"
		use:enhance={() => {
			submitting = true;
			return async ({ update }) => {
				await update({ reset: false });
				submitting = false;
			};
		}}
	>
		<h2 class="mb-4 bg-black px-4 py-3 text-base font-bold text-white uppercase">Adhésions</h2>
		<div class="mb-6 border border-black p-4">
			<p class="mb-4 text-sm text-gray-600">
				Nombre de jours pendant lesquels un membre garde son accès après la fin de sa dernière cotisation
				(statut « Cotisation à renouveler »). Passé ce délai, la cotisation est « expirée » et le compte est
				considéré comme inactif.
			</p>
			<label class={labelClass} for="delaiGraceJours">Délai de grâce (jours)</label>
			<input id="delaiGraceJours" name="delaiGraceJours" type="number" min="0" max="365" bind:value={v.delaiGraceJours} class="w-32 border border-black px-3 py-2 text-sm placeholder:text-gray-300" />

			<label class="mt-4 flex cursor-pointer items-start gap-3 text-sm">
				{@render toggle('desactivationAuto', v.desactivationAuto, (c) => (v.desactivationAuto = c))}
				<span>
					<span class="font-bold">Désactiver automatiquement le compte Authentik</span> des membres dont la cotisation est
					expirée (délai de grâce dépassé), et le réactiver dès qu'ils sont à nouveau en ordre. Vérifié toutes les six
					heures ; les admins et trésoriers ne sont jamais désactivés ; chaque action est journalisée dans l'audit.
				</span>
			</label>

			<label class="mt-4 flex cursor-pointer items-start gap-3 text-sm">
				{@render toggle('rappelCotisationAuto', v.rappelCotisationAuto, (c) => (v.rappelCotisationAuto = c))}
				<span>
					<span class="font-bold">Prévenir les membres par email</span> quand leur propre cotisation a pris fin (statut
					« Cotisation à renouveler ») : une seule fois par fin de cotisation, avec l'IBAN et le lien vers
					<span class="font-mono">/cotisation</span>. Envoyé depuis la boîte Gmail connectée ; un membre couvert par
					une société n'est pas prévenu, c'est la société qui reçoit la facture.
				</span>
			</label>
		</div>

		<h2 class="mb-4 bg-black px-4 py-3 text-base font-bold text-white uppercase">Factures émises</h2>
		<div class="mb-6 grid grid-cols-1 gap-4 border border-black p-4 md:grid-cols-2">
			<div>
				<label class={labelClass} for="emetteurNom">Émetteur</label>
				<input id="emetteurNom" name="emetteurNom" type="text" required bind:value={v.emetteurNom} class={inputClass} />
			</div>
			<div>
				<label class={labelClass} for="emetteurNumeroEntreprise">N° d'entreprise <span class="text-xs font-normal normal-case">(optionnel)</span></label>
				<input id="emetteurNumeroEntreprise" name="emetteurNumeroEntreprise" type="text" bind:value={v.emetteurNumeroEntreprise} class={inputClass} />
			</div>
			<div class="md:col-span-2">
				<label class={labelClass} for="emetteurAdresse">Adresse (une ligne par ligne d'adresse)</label>
				<textarea id="emetteurAdresse" name="emetteurAdresse" rows="3" bind:value={v.emetteurAdresse} class={inputClass}></textarea>
			</div>
			<div>
				<label class={labelClass} for="emetteurEmail">Email</label>
				<input id="emetteurEmail" name="emetteurEmail" type="email" bind:value={v.emetteurEmail} class={inputClass} />
			</div>
			<div>
				<label class={labelClass} for="emetteurIban">IBAN à payer</label>
				<input id="emetteurIban" name="emetteurIban" type="text" bind:value={v.emetteurIban} class="{inputClass} font-mono uppercase" />
			</div>
			<div>
				<label class={labelClass} for="delaiPaiementJours">Délai de paiement par défaut (jours)</label>
				<input id="delaiPaiementJours" name="delaiPaiementJours" type="number" min="0" max="365" bind:value={v.delaiPaiementJours} class={inputClass} />
			</div>
			<div class="md:col-span-2">
				<label class={labelClass} for="mentionTva">Mention TVA (imprimée sur chaque facture)</label>
				<input id="mentionTva" name="mentionTva" type="text" required bind:value={v.mentionTva} class={inputClass} />
			</div>
		</div>

		<h2 class="mb-4 bg-black px-4 py-3 text-base font-bold text-white uppercase">Rappels de paiement</h2>
		<div class="mb-6 border border-black p-4">
			<p class="mb-4 text-sm text-gray-600">
				Une facture émise est proposée au rappel ce nombre de jours après son échéance, puis à nouveau le même
				nombre de jours après chaque rappel. Rien ne part sans qu'un trésorier l'ait choisi
				(<a href="/compta/rappels">Rappels</a>).
			</p>
			<label class={labelClass} for="rappelDelaiJours">Délai avant rappel (jours)</label>
			<input id="rappelDelaiJours" name="rappelDelaiJours" type="number" min="0" max="365" bind:value={v.rappelDelaiJours} class="w-32 border border-black px-3 py-2 text-sm placeholder:text-gray-300" />
		</div>

		<h2 class="mb-4 bg-black px-4 py-3 text-base font-bold text-white uppercase">Réception des factures (Doccle)</h2>
		<div class="mb-6 border border-black p-4">
			<p class="mb-4 text-sm text-gray-600">
				Les mails reçus de ces domaines dans la boîte Gmail connectée sont relevés, avec leurs pièces jointes
				(PDF, UBL), dans <a href="/compta/reception">Réception Doccle</a>. Un mail dont l'origine n'est pas prouvée
				(DKIM / DMARC) est signalé, et rien n'entre dans les factures sans validation.
			</p>
			<label class={labelClass} for="receptionDomaines">Domaines d'expéditeur acceptés (séparés par des virgules)</label>
			<input id="receptionDomaines" name="receptionDomaines" type="text" bind:value={v.receptionDomaines} class="{inputClass} font-mono" />
			<label class="mt-4 flex cursor-pointer items-start gap-3 text-sm">
				{@render toggle('receptionAuto', v.receptionAuto, (c) => (v.receptionAuto = c))}
				<span><span class="font-bold">Relever la boîte automatiquement</span> toutes les heures. Sinon, le relevé se fait à la demande.</span>
			</label>
		</div>

		<button type="submit" disabled={submitting} class="btn-primary px-4 py-2 text-sm disabled:opacity-50">
			{submitting ? 'Enregistrement…' : 'Enregistrer'}
		</button>
	</form>

	<h2 class="mb-4 bg-black px-4 py-3 text-base font-bold text-white uppercase">Notifications Mattermost</h2>
	<form method="POST" action="?/notifications" class="mb-6 border border-black p-4 text-sm" use:enhance={() => async ({ update }) => update({ reset: false })}>
		<p class="mb-4 text-gray-600">
			Ce que le bot annonce dans le canal de la trésorerie. Un message dit qu'il y a quelque chose à traiter et renvoie
			vers Passport ; il ne contient ni coordonnées bancaires ni détail d'une dépense.
		</p>
		{#if !data.notifications.botConfigured}
			<p class="mb-4 border border-black bg-gray-100 px-4 py-3 text-gray-600">
				Le bot Mattermost n'est pas configuré (<code>MATTERMOST_URL</code>, <code>MATTERMOST_BOT_TOKEN</code>) : rien ne sera
				annoncé.
			</p>
		{/if}
		<label class={labelClass} for="channel">Identifiant du canal</label>
		<input id="channel" name="channel" type="text" value={data.notifications.channel} placeholder="26 caractères" class="{inputClass} mb-4 max-w-md font-mono" />
		<div class="mb-4 grid gap-2">
			{#each data.notifications.evenements as e (e.id)}
				<label class="flex cursor-pointer items-start gap-3">
					{@render toggle(e.id, e.actif)}
					<span>{e.label}</span>
				</label>
			{/each}
		</div>
		<button type="submit" class="btn-primary px-4 py-2 text-sm disabled:opacity-50">Enregistrer les notifications</button>
	</form>

	<h2 id="gmail" class="mb-4 bg-black px-4 py-3 text-base font-bold text-white uppercase">Boîte Gmail</h2>
	<div class="border border-black p-4 text-sm">
		<p class="mb-4 text-gray-600">
			La boîte de la trésorerie : les factures et les rappels en partent, et les factures envoyées par Doccle y sont
			lues. Passport peut envoyer et lire, jamais modifier ni supprimer un mail.
		</p>
		{#if !data.gmail.clientConfigured}
			<p class="border border-black bg-gray-100 px-4 py-3 text-gray-600">
				Le client OAuth n'est pas configuré : renseigne <code>GMAIL_CLIENT_ID</code> et
				<code>GMAIL_CLIENT_SECRET</code> dans l'environnement (voir <code>.env.example</code>), avec pour URI de
				redirection autorisée <code class="break-all">{data.gmail.redirectUri}</code>.
			</p>
		{:else if data.gmail.connexion}
			<p class="mb-4">
				Connectée : <span class="font-bold">{data.gmail.connexion.email}</span>
				<span class="text-gray-600">
					(par {data.gmail.connexion.connectePar}, le {dateTimeFormat.format(data.gmail.connexion.connecteLe)})
				</span>
			</p>
			<div class="flex flex-wrap gap-3">
				<form method="POST" action="?/connecterGmail">
					<button type="submit" class="btn-primary px-4 py-2 text-sm">Reconnecter</button>
				</form>
				<form method="POST" action="?/deconnecterGmail" use:enhance>
					<button type="submit" class="border border-black px-4 py-2 text-sm font-bold uppercase transition-colors hover:bg-black hover:text-white">Déconnecter</button>
				</form>
			</div>
		{:else}
			<p class="mb-4">Aucune boîte connectée : aucun email ne part, aucune facture n'est relevée.</p>
			<!-- No use:enhance: the action redirects to Google, a full page navigation. -->
			<form method="POST" action="?/connecterGmail">
				<button type="submit" class="btn-primary px-4 py-2 text-sm">Connecter Gmail</button>
			</form>
			<p class="mt-3 text-xs text-gray-500">
				URI de redirection à déclarer dans la console Google : <code class="break-all">{data.gmail.redirectUri}</code>
			</p>
		{/if}
	</div>
</section>
