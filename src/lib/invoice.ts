/** Shape mirrors `invoice_pdf::InvoiceData` (serde field names stay snake_case). */

export interface InvoiceItem {
	description: string;
	hsn_sac: string | null;
	quantity: number;
	unit_price: number;
	tax_rate: number;
}

export interface InvoiceData {
	invoice_number: string;
	issue_date: string;
	due_date: string;
	currency_symbol: string;
	seller_name: string;
	seller_tax_id: string | null;
	seller_address: string;
	buyer_name: string;
	buyer_tax_id: string | null;
	buyer_address: string;
	items: InvoiceItem[];
	notes: string | null;
	has_qr: boolean;
}

function isoDate(offsetDays = 0) {
	const date = new Date();
	date.setDate(date.getDate() + offsetDays);
	return date.toISOString().slice(0, 10);
}

export function emptyItem(): InvoiceItem {
	return {
		description: '',
		hsn_sac: null,
		quantity: 1,
		unit_price: 0,
		tax_rate: 0,
	};
}

export function sampleInvoice(): InvoiceData {
	return {
		invoice_number: 'INV-2026-0042',
		issue_date: isoDate(),
		due_date: isoDate(30),
		currency_symbol: '$',
		seller_name: 'Northwind Studio',
		seller_tax_id: 'US-1234567',
		seller_address: '1 Main Street\nSpringfield',
		buyer_name: 'Acme Corp',
		buyer_tax_id: null,
		buyer_address: '500 Market Street\nMetropolis',
		items: [
			{
				description: 'Design system audit',
				hsn_sac: 'SVC-01',
				quantity: 2,
				unit_price: 450,
				tax_rate: 8.5,
			},
			{
				description: 'Implementation support',
				hsn_sac: null,
				quantity: 1.5,
				unit_price: 320,
				tax_rate: 8.5,
			},
		],
		notes: 'Payable within 30 days.',
		has_qr: false,
	};
}

export function lineBase(item: InvoiceItem) {
	return item.quantity * item.unit_price;
}

export function lineTotal(item: InvoiceItem) {
	return lineBase(item) * (1 + item.tax_rate / 100);
}

export function invoiceTotals(invoice: InvoiceData) {
	let subtotal = 0;
	let tax = 0;
	for (const item of invoice.items) {
		const base = lineBase(item);
		subtotal += base;
		tax += base * (item.tax_rate / 100);
	}
	return { subtotal, tax, total: subtotal + tax };
}

export function money(amount: number, symbol: string) {
	const rounded = Math.round(amount * 100) / 100;
	return `${symbol}${rounded.toLocaleString(undefined, {
		minimumFractionDigits: 2,
		maximumFractionDigits: 2,
	})}`;
}
