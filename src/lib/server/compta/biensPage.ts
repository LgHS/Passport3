import { listFactures } from './factures';

// The received invoices an asset may have been bought with, newest first, for the register's form.
export async function facturesAchat(): Promise<{ id: number; label: string }[]> {
	const factures = await listFactures({ sens: 'recue' });
	const amount = new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR' });
	return factures
		.filter((f) => f.statut === 'validee' || f.statut === 'payee')
		.map((f) => ({ id: f.id, label: `${f.numero ?? `#${f.id}`} · ${f.tiers.nom} · ${amount.format(f.total)}` }));
}
