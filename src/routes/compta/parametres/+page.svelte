<script lang="ts">
	import { enhance } from '$app/forms';
	import { showToast } from '$lib/stores/toast.svelte';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	// Seeded once from the load/form result — the form owns its values once the treasurer types.
	// svelte-ignore state_referenced_locally
	let v = $state({ ...(form?.values ?? data.settings) });

	// One busy flag per block, like src/routes/admin/settings/+page.svelte.
	let savingAdhesions = $state(false);
	let savingFactures = $state(false);
	let savingRappels = $state(false);
	let savingReception = $state(false);
	let savingNotifications = $state(false);
	let connectingGmail = $state(false);
	let disconnectingGmail = $state(false);

	const SUCCES: Record<string, string> = {
		adhesions: 'Réglages des adhésions enregistrés.',
		factures: 'Réglages des factures enregistrés.',
		rappels: 'Réglages des rappels enregistrés.',
		reception: 'Réglages de la réception enregistrés.',
		notifications: 'Notifications enregistrées.'
	};

	$effect(() => {
		if (form?.error) showToast('error', form.error);
		else if (form?.gmailDeconnecte) showToast('success', 'Boîte Gmail déconnectée.');
		else if (form?.success && form.bloc) showToast('success', SUCCES[form.bloc] ?? 'Paramètres enregistrés.');
	});
	// Back from Google's consent screen.
	$effect(() => {
		if (data.gmail.resultat === 'ok') showToast('success', 'Boîte Gmail connectée.');
		else if (data.gmail.erreur) showToast('error', data.gmail.erreur);
	});

	const dateTimeFormat = new Intl.DateTimeFormat('fr-BE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Brussels' });

	const inputClass = 'w-full border border-black px-3 py-2 text-sm placeholder:text-gray-300';
	const numberClass = 'w-32 border border-black px-3 py-2 text-sm placeholder:text-gray-300';
	const labelClass = 'mb-1 block text-sm font-bold uppercase';
	const blockClass = 'mb-6 flex break-inside-avoid flex-col border border-black';
	const h2Class = 'bg-black px-4 py-3 text-base font-bold text-white uppercase';

	// Keeps a block's submit button busy for the form's round-trip.
	function busy(set: (v: boolean) => void) {
		return () => {
			set(true);
			return async ({ update }: { update: (opts?: { reset?: boolean }) => Promise<void> }) => {
				await update({ reset: false });
				set(false);
			};
		};
	}
</script>

<!-- The switch of src/routes/admin/settings/+page.svelte. The track follows the checkbox through
     `peer-checked`, so it also works for the Mattermost events, whose checkboxes have no state. -->
{#snippet toggle(name: string, checked: boolean, label: string, onchange?: (v: boolean) => void)}
	<label class="flex w-fit cursor-pointer items-center gap-3 text-sm">
		<span class="relative inline-block h-6 w-11 shrink-0">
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
		{label}
	</label>
{/snippet}

{#snippet submit(pending: boolean, idle: string, working: string)}
	<button type="submit" disabled={pending} class="btn-primary w-fit px-4 py-2 text-sm disabled:opacity-50">
		{pending ? working : idle}
	</button>
{/snippet}

<!-- Coming back to this page from Google's consent screen with the browser's back button restores
     it as it was left, busy button included. -->
<svelte:window onpageshow={() => (connectingGmail = false)} />

<svelte:head>
	<title>Paramètres — Compta — Passport</title>
</svelte:head>

<section>
	<h1 class="mb-6 bg-black px-4 py-3 text-base font-bold text-white uppercase">Paramètres compta</h1>

	<!-- Two columns, masonry-style: each block keeps its own height instead of matching its row neighbour. -->
	<div class="gap-6 md:columns-2">
		<form method="POST" action="?/update" class={blockClass} use:enhance={busy((b) => (savingAdhesions = b))}>
			<input type="hidden" name="bloc" value="adhesions" />
			<h2 class={h2Class}>Adhésions</h2>
			<div class="flex flex-1 flex-col gap-4 p-4">
				<div>
					<label class={labelClass} for="delaiGraceJours">Délai de grâce (jours)</label>
					<input id="delaiGraceJours" name="delaiGraceJours" type="number" min="0" max="365" bind:value={v.delaiGraceJours} class={numberClass} />
					<p class="mt-1 text-xs text-gray-500">
						Nombre de jours pendant lesquels un membre garde son accès après la fin de sa dernière cotisation (statut
						« Cotisation à renouveler »). Passé ce délai, la cotisation est expirée et le compte est considéré comme
						inactif.
					</p>
				</div>
				<div>
					{@render toggle('desactivationAuto', v.desactivationAuto, 'Désactiver les comptes expirés', (c) => (v.desactivationAuto = c))}
					<p class="mt-1 text-xs text-gray-500">
						Le compte Passport d'un membre dont la cotisation est expirée (délai de grâce dépassé) est désactivé, puis
						réactivé dès qu'il est à nouveau en ordre. Vérifié toutes les six heures. Les admins et les trésoriers ne
						sont jamais désactivés, et chaque action est notée dans l'historique.
					</p>
				</div>
				<div>
					{@render toggle('rappelCotisationAuto', v.rappelCotisationAuto, 'Prévenir les membres par email', (c) => (v.rappelCotisationAuto = c))}
					<p class="mt-1 text-xs text-gray-500">
						Quand la cotisation d'un membre a pris fin (statut « Cotisation à renouveler »), une seule fois par fin de
						cotisation, avec l'IBAN et le lien vers sa page Cotisation. Envoyé depuis la boîte Gmail connectée. Un
						membre couvert par une société n'est pas prévenu : c'est la société qui reçoit la facture.
					</p>
				</div>
				{@render submit(savingAdhesions, 'Enregistrer', 'Enregistrement…')}
			</div>
		</form>

		<form method="POST" action="?/update" class={blockClass} use:enhance={busy((b) => (savingFactures = b))}>
			<input type="hidden" name="bloc" value="factures" />
			<h2 class={h2Class}>Factures émises</h2>
			<div class="flex flex-1 flex-col gap-4 p-4">
				<div>
					<label class={labelClass} for="emetteurNom">Émetteur</label>
					<input id="emetteurNom" name="emetteurNom" type="text" required bind:value={v.emetteurNom} class={inputClass} />
				</div>
				<div>
					<label class={labelClass} for="emetteurNumeroEntreprise">
						Numéro d'entreprise <span class="text-xs font-normal normal-case">(optionnel)</span>
					</label>
					<input id="emetteurNumeroEntreprise" name="emetteurNumeroEntreprise" type="text" bind:value={v.emetteurNumeroEntreprise} class="{inputClass} font-mono" />
				</div>
				<div>
					<label class={labelClass} for="emetteurAdresse">
						Adresse <span class="text-xs font-normal normal-case">(optionnel)</span>
					</label>
					<textarea id="emetteurAdresse" name="emetteurAdresse" rows="3" bind:value={v.emetteurAdresse} class={inputClass}></textarea>
					<p class="mt-1 text-xs text-gray-500">Une ligne par ligne d'adresse, comme sur la facture.</p>
				</div>
				<div>
					<label class={labelClass} for="emetteurEmail">
						Email <span class="text-xs font-normal normal-case">(optionnel)</span>
					</label>
					<input id="emetteurEmail" name="emetteurEmail" type="email" bind:value={v.emetteurEmail} class={inputClass} />
				</div>
				<div>
					<label class={labelClass} for="emetteurIban">
						IBAN à payer <span class="text-xs font-normal normal-case">(optionnel)</span>
					</label>
					<input id="emetteurIban" name="emetteurIban" type="text" bind:value={v.emetteurIban} class="{inputClass} font-mono uppercase" />
				</div>
				<div>
					<label class={labelClass} for="emetteurBanque">
						Banque <span class="text-xs font-normal normal-case">(optionnel)</span>
					</label>
					<input id="emetteurBanque" name="emetteurBanque" type="text" placeholder="Belfius" bind:value={v.emetteurBanque} class={inputClass} />
				</div>
				<div>
					<label class={labelClass} for="emetteurBic">
						Code BIC <span class="text-xs font-normal normal-case">(optionnel)</span>
					</label>
					<input id="emetteurBic" name="emetteurBic" type="text" placeholder="GKCCBEBB" bind:value={v.emetteurBic} class="{inputClass} font-mono uppercase" />
				</div>
				<div>
					<label class={labelClass} for="emetteurTelephone">
						Téléphone <span class="text-xs font-normal normal-case">(optionnel)</span>
					</label>
					<input id="emetteurTelephone" name="emetteurTelephone" type="tel" placeholder="+32 4 287 32 26" bind:value={v.emetteurTelephone} class={inputClass} />
				</div>
				<div>
					<label class={labelClass} for="emetteurSite">
						Site web <span class="text-xs font-normal normal-case">(optionnel)</span>
					</label>
					<input id="emetteurSite" name="emetteurSite" type="text" placeholder="lghs.be" bind:value={v.emetteurSite} class={inputClass} />
				</div>
				<div>
					<label class={labelClass} for="delaiPaiementJours">Délai de paiement par défaut (jours)</label>
					<input id="delaiPaiementJours" name="delaiPaiementJours" type="number" min="0" max="365" bind:value={v.delaiPaiementJours} class={numberClass} />
				</div>
				<div>
					<label class={labelClass} for="mentionTva">Mention TVA</label>
					<input id="mentionTva" name="mentionTva" type="text" required bind:value={v.mentionTva} class={inputClass} />
					<p class="mt-1 text-xs text-gray-500">Imprimée sur chaque facture.</p>
				</div>
				{@render submit(savingFactures, 'Enregistrer', 'Enregistrement…')}
			</div>
		</form>

		<form method="POST" action="?/update" class={blockClass} use:enhance={busy((b) => (savingRappels = b))}>
			<input type="hidden" name="bloc" value="rappels" />
			<h2 class={h2Class}>Rappels de paiement</h2>
			<div class="flex flex-1 flex-col gap-4 p-4">
				<div>
					<label class={labelClass} for="rappelDelaiJours">Délai avant rappel (jours)</label>
					<input id="rappelDelaiJours" name="rappelDelaiJours" type="number" min="0" max="365" bind:value={v.rappelDelaiJours} class={numberClass} />
					<p class="mt-1 text-xs text-gray-500">
						Une facture émise est proposée au rappel ce nombre de jours après son échéance, puis à nouveau le même
						nombre de jours après chaque rappel. Rien ne part sans qu'un trésorier l'ait choisi
						(<a href="/compta/rappels">Rappels</a>).
					</p>
				</div>
				{@render submit(savingRappels, 'Enregistrer', 'Enregistrement…')}
			</div>
		</form>

		<form method="POST" action="?/update" class={blockClass} use:enhance={busy((b) => (savingReception = b))}>
			<input type="hidden" name="bloc" value="reception" />
			<h2 class={h2Class}>Réception des factures (Doccle)</h2>
			<div class="flex flex-1 flex-col gap-4 p-4">
				<p class="text-sm text-gray-600">
					Les mails reçus de ces domaines dans la boîte Gmail connectée sont relevés, avec leurs pièces jointes (PDF,
					UBL), dans <a href="/compta/reception">Réception Doccle</a>. Un mail dont l'origine n'est pas prouvée est
					signalé, et rien n'entre dans les factures sans validation.
				</p>
				<div>
					<label class={labelClass} for="receptionDomaines">Domaines d'expéditeur acceptés</label>
					<input id="receptionDomaines" name="receptionDomaines" type="text" bind:value={v.receptionDomaines} class="{inputClass} font-mono" />
					<p class="mt-1 text-xs text-gray-500">Séparés par des virgules, par exemple doccle.be.</p>
				</div>
				<div>
					{@render toggle('receptionAuto', v.receptionAuto, 'Relever la boîte automatiquement', (c) => (v.receptionAuto = c))}
					<p class="mt-1 text-xs text-gray-500">Toutes les heures. Sinon, le relevé se fait à la demande.</p>
				</div>
				{@render submit(savingReception, 'Enregistrer', 'Enregistrement…')}
			</div>
		</form>

		<form method="POST" action="?/notifications" class={blockClass} use:enhance={busy((b) => (savingNotifications = b))}>
			<h2 class={h2Class}>Notifications Mattermost</h2>
			<div class="flex flex-1 flex-col gap-4 p-4">
				<p class="text-sm text-gray-600">
					Ce que le bot annonce dans le canal de la trésorerie. Un message dit qu'il y a quelque chose à traiter et
					renvoie vers Passport. Il ne contient ni coordonnées bancaires ni détail d'une dépense.
				</p>
				{#if !data.notifications.botConfigured}
					<p class="border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">
						Le bot Mattermost n'est pas configuré sur le serveur : rien ne sera annoncé. Préviens un admin.
					</p>
				{/if}
				{#each data.notifications.evenements as e (e.id)}
					{@render toggle(e.id, e.actif, e.label)}
				{/each}
				<div>
					<label class={labelClass} for="channel">Canal Mattermost</label>
					<input
						id="channel"
						name="channel"
						value={data.notifications.channel}
						placeholder="Identifiant du canal (26 caractères)"
						class="{inputClass} font-mono"
					/>
					<p class="mt-1 text-xs text-gray-500">
						Menu du canal → « Afficher les infos », en bas de la fenêtre. Le bot doit être membre du canal.
					</p>
				</div>
				{@render submit(savingNotifications, 'Enregistrer', 'Enregistrement…')}
			</div>
		</form>

		<section id="gmail" class={blockClass}>
			<h2 class={h2Class}>Boîte Gmail</h2>
			<div class="flex flex-1 flex-col gap-4 p-4 text-sm">
				<p class="text-gray-600">
					La boîte de la trésorerie : les factures et les rappels en partent, et les factures envoyées par Doccle y
					sont lues. Passport peut envoyer et lire, jamais modifier ni supprimer un mail.
				</p>
				{#if !data.gmail.clientConfigured}
					<p class="border border-black bg-gray-100 px-4 py-3 text-gray-600">
						La connexion à Gmail n'est pas configurée sur le serveur : préviens un admin.
					</p>
				{:else if data.gmail.connexion}
					<p>
						<span class="font-bold uppercase">Connectée :</span> {data.gmail.connexion.email}
						<span class="text-gray-600">
							(par {data.gmail.connexion.connectePar}, le {dateTimeFormat.format(data.gmail.connexion.connecteLe)})
						</span>
					</p>
					<!-- No use:enhance: the action redirects to Google, a full page navigation. -->
					<form method="POST" action="?/connecterGmail" onsubmit={() => (connectingGmail = true)}>
						{@render submit(connectingGmail, 'Reconnecter', 'Connexion…')}
					</form>
					<form
						method="POST"
						action="?/deconnecterGmail"
						class="border-t border-black pt-4"
						use:enhance={({ cancel }) => {
							if (!confirm('Déconnecter la boîte Gmail ? Plus aucun email ne partira et plus aucune facture ne sera relevée.')) {
								cancel();
								return;
							}
							disconnectingGmail = true;
							return async ({ update }) => {
								await update({ reset: false });
								disconnectingGmail = false;
							};
						}}
					>
						<button type="submit" disabled={disconnectingGmail} class="text-xs font-bold text-red-700 uppercase underline disabled:opacity-50">
							{disconnectingGmail ? 'Déconnexion…' : 'Déconnecter'}
						</button>
					</form>
				{:else}
					<p>Aucune boîte connectée : aucun email ne part, aucune facture n'est relevée.</p>
					<!-- No use:enhance: the action redirects to Google, a full page navigation. -->
					<form method="POST" action="?/connecterGmail" onsubmit={() => (connectingGmail = true)}>
						{@render submit(connectingGmail, 'Connecter Gmail', 'Connexion…')}
					</form>
					<p class="text-xs text-gray-500">
						URI de redirection à déclarer dans la console Google : <code class="break-all">{data.gmail.redirectUri}</code>
					</p>
				{/if}
			</div>
		</section>
	</div>
</section>
