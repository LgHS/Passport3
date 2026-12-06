<script lang="ts">
	import type { MouvementLie } from '$lib/compta';

	// The movements that paid (or refunded) a document, each linking to its movement page.
	let { mouvements }: { mouvements: MouvementLie[] } = $props();

	// Calendar days pinned to UTC midnight by the server — formatted in UTC, see compta/dates.ts.
	const dateFormat = new Intl.DateTimeFormat('fr-BE', { dateStyle: 'medium', timeZone: 'UTC' });
	const amountFormat = new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR' });
</script>

{#if mouvements.length > 0}
	<ul class="mt-1 space-y-0.5 text-xs">
		{#each mouvements as m (m.lettrageId)}
			<li>
				<a href="/compta/banque/mouvements/{m.mouvementId}">
					{m.entree ? 'Reçu' : 'Payé'} {amountFormat.format(m.montant)} le {dateFormat.format(m.date)}
				</a>
				<span class="text-gray-500">({m.compteNom})</span>
			</li>
		{/each}
	</ul>
{/if}
