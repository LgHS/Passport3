<script lang="ts">
	import { COTISATION_STATUS_LABEL, COTISATION_STATUS_COLOR, type CotisationStatus } from '$lib/types';

	let {
		status,
		datefin,
		finGrace = null,
		isInactive = false,
		nonPercus = 0,
		nonPercusHref = null,
		onVoirNonPercus
	}: {
		status: CotisationStatus | null;
		datefin: Date | null;
		// Last day access stays open after coverage ended — only meaningful with status en_grace.
		finGrace?: Date | null;
		isInactive?: boolean;
		// Earlier months still unpaid: up to date for this month doesn't mean nothing is owed.
		nonPercus?: number;
		// Where those months are listed, if on the same page.
		nonPercusHref?: string | null;
		// Called on that link, e.g. to show the year those months are in.
		onVoirNonPercus?: () => void;
	} = $props();

	const dateFormat = new Intl.DateTimeFormat('fr-BE', { dateStyle: 'medium' });
	function formatDate(date: Date | null): string {
		return date ? dateFormat.format(date) : '—';
	}

	function statusExplanation(status: CotisationStatus, datefin: Date | null): string {
		switch (status) {
			case 'a_jour':
				return `Ta cotisation est valide jusqu'au ${formatDate(datefin)}.`;
			case 'en_grace':
				return `Ta cotisation a expiré le ${formatDate(datefin)}. Ton accès reste ouvert jusqu'au ${formatDate(finGrace)} pour te laisser le temps de la renouveler. Si tu as déjà payé ou si tu as un ordre permanent, compte quelques jours pour que ce soit traité.`;
			case 'expiree':
				return datefin
					? `Ta cotisation a expiré le ${formatDate(datefin)}. Merci de la renouveler. Si tu as déjà payé ou si tu as un ordre permanent, compte quelques jours pour que ce soit traité. Généralement le 1er mercredi du mois si cela ne passe pas automatiquement.`
					: 'Ton adhésion est résiliée.';
			case 'en_attente':
				return "Aucune cotisation n'a encore été enregistrée pour ton compte. Si tu viens de payer, compte quelques jours pour que ce soit traité. Généralement le 1er mercredi du mois si cela ne passe pas automatiquement.";
			case 'non_applicable':
				return "En tant que membre d'honneur, tu n'es pas soumis·e à cotisation.";
		}
	}
</script>

{#if status === null}
	<div class="flex items-start gap-3 border border-black bg-gray-100 px-4 py-3">
		<span class="mt-1 inline-block h-3 w-3 shrink-0 rounded-full bg-gray-400" aria-hidden="true"
		></span>
		<div>
			<p class="text-sm font-bold uppercase">Compte introuvable</p>
			<p class="text-sm text-gray-600">
				Nous n'avons pas trouvé de compte correspondant à ton adresse email dans l'outil de
				gestion des membres. Cela peut simplement vouloir dire que ton inscription n'a pas
				encore été synchronisée, ou provenir d'une erreur. Si ça persiste, contacte une personne
				en charge de la trésorerie ou du registre des membres, via le canal #support du chat ou
				par email : <a href="mailto:ping@lghs.be">ping@lghs.be</a>.
			</p>
		</div>
	</div>
{:else}
	<div class="flex items-start gap-3 border border-black bg-gray-100 px-4 py-3">
		<span
			class="mt-1 inline-block h-3 w-3 shrink-0 rounded-full"
			style="background-color: {COTISATION_STATUS_COLOR[status]};"
			aria-hidden="true"
		></span>
		<div>
			<p class="text-sm font-bold uppercase">{COTISATION_STATUS_LABEL[status]}</p>
			<p class="text-sm text-gray-600">{statusExplanation(status, datefin)}</p>
			{#if nonPercus > 0 && (status === 'a_jour' || status === 'en_grace')}
				<p class="mt-2 text-sm font-bold text-orange-700">
					{nonPercus === 1 ? 'Un mois précédent n’est pas perçu.' : `${nonPercus} mois précédents ne sont pas perçus.`}
					{#if nonPercusHref}<a href={nonPercusHref} onclick={() => onVoirNonPercus?.()} class="font-normal">Voir le détail</a>{/if}
				</p>
			{/if}
			{#if isInactive}
				<p class="mt-2 text-sm font-bold">
					Le délai de renouvellement est dépassé : ton compte est considéré comme inactif.
				</p>
			{/if}
		</div>
	</div>
{/if}
