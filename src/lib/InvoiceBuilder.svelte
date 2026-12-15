<script lang="ts">
	import {
		Badge,
		Banner,
		Button,
		Card,
		Divider,
		FormLayout,
		Grid,
		HStack,
		Heading,
		NumberInput,
		Switch,
		Text,
		TextArea,
		TextInput,
		VStack,
	} from '@astryx-svelte/core';
	import { onDestroy } from 'svelte';
	import QRCode from 'qrcode';
	import {
		hasAndroidBridge,
		isAndroidDevice,
		saveExportFile,
		shareExportFile,
	} from './android-bridge';
	import {
		emptyItem,
		invoiceTotals,
		lineTotal,
		money,
		sampleInvoice,
		type InvoiceData,
	} from './invoice';

	const DRAFT_STORAGE_KEY = 'ownlyst:invoice-draft';
	const DEFAULT_QR_URI = 'https://pay.example.com/inv/INV-2026-0042';

	function readStoredDraft(): { invoice: InvoiceData; qrUri: string } {
		const fallback = { invoice: sampleInvoice(), qrUri: DEFAULT_QR_URI };
		if (typeof window === 'undefined') return fallback;
		try {
			const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
			if (!raw) return fallback;
			const parsed = JSON.parse(raw) as Partial<{ invoice: InvoiceData; qrUri: string }>;
			if (
				!parsed.invoice ||
				typeof parsed.invoice.seller_name !== 'string' ||
				!Array.isArray(parsed.invoice.items) ||
				parsed.invoice.items.length === 0
			) {
				return fallback;
			}
			return {
				invoice: { ...fallback.invoice, ...parsed.invoice },
				qrUri: typeof parsed.qrUri === 'string' ? parsed.qrUri : DEFAULT_QR_URI,
			};
		} catch {
			return fallback;
		}
	}

	const initialDraft = readStoredDraft();
	let invoice = $state<InvoiceData>(initialDraft.invoice);
	let qrUri = $state(initialDraft.qrUri);

	$effect(() => {
		if (typeof window === 'undefined') return;
		try {
			window.localStorage.setItem(
				DRAFT_STORAGE_KEY,
				JSON.stringify({ invoice: $state.snapshot(invoice), qrUri }),
			);
		} catch {
			// Ignore storage quota or private-mode failures.
		}
	});

	function resetDraft() {
		invoice = sampleInvoice();
		qrUri = DEFAULT_QR_URI;
		revokePreviewUrls();
		pdfBytes = null;
		savedLocation = null;
		error = null;
	}

	let pdfUrl = $state<string | null>(null);
	let pdfBytes = $state<Uint8Array | null>(null);
	let previewSvgUrls = $state<string[]>([]);
	let savedLocation = $state<string | null>(null);
	let busy = $state(false);
	let error = $state<string | null>(null);

	const androidMode = isAndroidDevice();
	const canShare = hasAndroidBridge();
	const totals = $derived(invoiceTotals(invoice));
	const pdfFileName = $derived(
		`${invoice.invoice_number.replace(/[^A-Za-z0-9._-]+/g, '-') || 'invoice'}.pdf`,
	);

	function revokePreviewUrls() {
		if (pdfUrl) {
			URL.revokeObjectURL(pdfUrl);
			pdfUrl = null;
		}
		for (const url of previewSvgUrls) {
			URL.revokeObjectURL(url);
		}
		previewSvgUrls = [];
	}

	onDestroy(revokePreviewUrls);

	function isTauri() {
		return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
	}

	function updateItem(index: number, patch: Partial<InvoiceData['items'][number]>) {
		Object.assign(invoice.items[index], patch);
	}

	function addItem() {
		invoice.items.push(emptyItem());
	}

	function removeItem(index: number) {
		if (invoice.items.length > 1) invoice.items.splice(index, 1);
	}

	async function generatePdf() {
		if (busy) return;
		busy = true;
		error = null;
		try {
			if (!isTauri()) {
				throw new Error(
					'PDF generation runs in the Tauri backend. Start the desktop app with `npm run tauri dev` — the browser preview has no Rust runtime.',
				);
			}

			let qrSvg: string | null = null;
			if (invoice.has_qr && qrUri.trim()) {
				qrSvg = await QRCode.toString(qrUri.trim(), {
					type: 'svg',
					margin: 1,
					errorCorrectionLevel: 'M',
				});
			}

			const snapshot = $state.snapshot(invoice);
			const { invoke } = await import('@tauri-apps/api/core');
			const [result, svgPages] = await Promise.all([
				invoke<ArrayBuffer | Uint8Array | number[]>('generate_invoice', {
					invoice: snapshot,
					qrSvg,
				}),
				androidMode
					? invoke<string[]>('generate_invoice_preview', {
							invoice: snapshot,
							qrSvg,
						})
					: Promise.resolve<string[]>([]),
			]);

			const bytes =
				result instanceof ArrayBuffer
					? new Uint8Array(result)
					: ArrayBuffer.isView(result)
						? new Uint8Array(result.buffer, result.byteOffset, result.byteLength)
						: new Uint8Array(result);

			const blob = new Blob(
				[bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer],
				{
					type: 'application/pdf',
				},
			);
			revokePreviewUrls();
			pdfBytes = bytes;
			pdfUrl = URL.createObjectURL(blob);
			previewSvgUrls = svgPages.map((svg) =>
				URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })),
			);
			savedLocation = null;
		} catch (cause) {
			error = cause instanceof Error ? cause.message : String(cause);
		} finally {
			busy = false;
		}
	}

	function downloadPdf() {
		if (!pdfBytes) return;
		error = null;
		try {
			const { location } = saveExportFile(pdfFileName, 'application/pdf', pdfBytes);
			savedLocation = location;
		} catch (cause) {
			error = cause instanceof Error ? cause.message : String(cause);
		}
	}

	function sharePdf() {
		if (!pdfBytes) return;
		error = null;
		try {
			shareExportFile(pdfFileName, 'application/pdf', pdfBytes);
		} catch (cause) {
			error = cause instanceof Error ? cause.message : String(cause);
		}
	}
</script>

<VStack gap={5}>
	<VStack gap={1} maxWidth={720}>
		<Heading level={1}>Invoice builder</Heading>
		<Text color="secondary" maxLines={0} textWrap="pretty">
			The invoice is compiled to PDF in memory by Typst inside the Tauri backend. Sora and Inter are
			embedded in the binary, so the document renders identically offline.
		</Text>
	</VStack>

	{#if error}
		<Banner
			status="error"
			title="Could not generate the PDF"
			description={error}
			isDismissable
			onDismiss={() => (error = null)}
		/>
	{/if}

	<Grid columns={{ minWidth: 420, max: 2 }} gap={5} align="start">
		<Card padding={5} elevation="low">
			<VStack gap={3}>
				<Heading level={2}>Parties</Heading>
				<Divider isFullBleed />
				<FormLayout direction="vertical">
					<TextInput
						label="Seller name"
						value={invoice.seller_name}
						isRequired
						onChange={(value) => (invoice.seller_name = value)}
					/>
					<TextInput
						label="Seller tax ID"
						value={invoice.seller_tax_id ?? ''}
						isOptional
						onChange={(value) => (invoice.seller_tax_id = value || null)}
					/>
					<TextArea
						label="Seller address"
						rows={2}
						value={invoice.seller_address}
						onChange={(value) => (invoice.seller_address = value)}
					/>
					<Divider />
					<TextInput
						label="Buyer name"
						value={invoice.buyer_name}
						isRequired
						onChange={(value) => (invoice.buyer_name = value)}
					/>
					<TextInput
						label="Buyer tax ID"
						value={invoice.buyer_tax_id ?? ''}
						isOptional
						onChange={(value) => (invoice.buyer_tax_id = value || null)}
					/>
					<TextArea
						label="Buyer address"
						rows={2}
						value={invoice.buyer_address}
						onChange={(value) => (invoice.buyer_address = value)}
					/>
				</FormLayout>
			</VStack>
		</Card>

		<Card padding={5} elevation="low">
			<VStack gap={3}>
				<Heading level={2}>Details</Heading>
				<Divider isFullBleed />
				<Grid columns={{ minWidth: 150, max: 2 }} gap={3}>
					<TextInput
						label="Invoice number"
						value={invoice.invoice_number}
						onChange={(value) => (invoice.invoice_number = value)}
					/>
					<TextInput
						label="Currency symbol"
						value={invoice.currency_symbol}
						onChange={(value) => (invoice.currency_symbol = value)}
					/>
					<TextInput
						label="Issue date"
						value={invoice.issue_date}
						placeholder="2026-12-14"
						onChange={(value) => (invoice.issue_date = value)}
					/>
					<TextInput
						label="Due date"
						value={invoice.due_date}
						placeholder="2027-01-13"
						onChange={(value) => (invoice.due_date = value)}
					/>
				</Grid>
				<TextArea
					label="Notes"
					rows={3}
					value={invoice.notes ?? ''}
					isOptional
					onChange={(value) => (invoice.notes = value || null)}
				/>
				<Switch
					label="Payment QR"
					description="Embeds a QR code generated from the payment link."
					value={invoice.has_qr}
					onChange={(checked) => (invoice.has_qr = checked)}
				/>
				<TextInput
					label="Payment link"
					value={qrUri}
					isDisabled={!invoice.has_qr}
					description="A URL or UPI-style payment URI. Rendered as an SVG asset inside the PDF."
					onChange={(value) => (qrUri = value)}
				/>
			</VStack>
		</Card>
	</Grid>

	<Card padding={5} elevation="low">
		<VStack gap={3}>
			<HStack hAlign="between" align="center">
				<Heading level={2}>Line items</Heading>
				<Button label="Add item" variant="secondary" size="sm" onclick={addItem} />
			</HStack>
			<Divider isFullBleed />

			{#each invoice.items as item, index}
				<VStack gap={2}>
					<HStack gap={2} align="end">
						<TextInput
							label={`Description ${index + 1}`}
							value={item.description}
							width="100%"
							onChange={(value) => updateItem(index, { description: value })}
						/>
						<Button
							label="Remove"
							variant="ghost"
							size="sm"
							isDisabled={invoice.items.length === 1}
							onclick={() => removeItem(index)}
						/>
					</HStack>
					<Grid columns={{ minWidth: 140, max: 5 }} gap={2}>
						<NumberInput
							label="Quantity"
							value={item.quantity}
							min={0}
							onChange={(value: number | null) => updateItem(index, { quantity: value ?? 0 })}
						/>
						<NumberInput
							label="Unit price"
							value={item.unit_price}
							min={0}
							onChange={(value: number | null) => updateItem(index, { unit_price: value ?? 0 })}
						/>
						<NumberInput
							label="Tax %"
							value={item.tax_rate}
							min={0}
							onChange={(value: number | null) => updateItem(index, { tax_rate: value ?? 0 })}
						/>
						<TextInput
							label="HSN/SAC"
							value={item.hsn_sac ?? ''}
							isOptional
							onChange={(value) => updateItem(index, { hsn_sac: value || null })}
						/>
						<VStack gap={1} justify="end">
							<Text type="supporting" color="secondary">Line total</Text>
							<Text weight="semibold">
								{money(lineTotal(item), invoice.currency_symbol)}
							</Text>
						</VStack>
					</Grid>
					{#if index < invoice.items.length - 1}
						<Divider />
					{/if}
				</VStack>
			{/each}

			<HStack hAlign="end">
				<VStack gap={1} width={260}>
					<HStack hAlign="between">
						<Text color="secondary">Subtotal</Text>
						<Text>{money(totals.subtotal, invoice.currency_symbol)}</Text>
					</HStack>
					<HStack hAlign="between">
						<Text color="secondary">Tax</Text>
						<Text>{money(totals.tax, invoice.currency_symbol)}</Text>
					</HStack>
					<Divider />
					<HStack hAlign="between">
						<Text weight="semibold">Total</Text>
						<Text weight="semibold">{money(totals.total, invoice.currency_symbol)}</Text>
					</HStack>
				</VStack>
			</HStack>
		</VStack>
	</Card>

	<HStack hAlign="end" gap={2} align="center" wrap="wrap">
		{#if pdfUrl}
			<Badge variant="success" label="PDF ready" />
		{/if}
		<Button label="Reset sample" variant="ghost" size="sm" isDisabled={busy} onclick={resetDraft} />
		{#if canShare}
			<Button label="Share PDF" variant="secondary" isDisabled={!pdfBytes} onclick={sharePdf} />
		{/if}
		<Button
			label={androidMode ? 'Save PDF' : 'Download PDF'}
			variant="secondary"
			isDisabled={!pdfBytes}
			onclick={downloadPdf}
		/>
		<Button
			label={busy ? 'Compiling…' : 'Generate PDF'}
			variant="primary"
			isLoading={busy}
			onclick={generatePdf}
		/>
	</HStack>

	{#if savedLocation}
		<Banner
			status="success"
			title="Invoice PDF saved"
			description={`Saved to ${savedLocation}`}
			isDismissable
			onDismiss={() => (savedLocation = null)}
		/>
	{/if}

	{#if pdfUrl}
		<Card padding={5} elevation="low">
			<VStack gap={3}>
				<Heading level={2}>Preview</Heading>
				<Divider isFullBleed />
				{#if previewSvgUrls.length > 0}
					<VStack gap={3} width="100%">
						{#each previewSvgUrls as pageUrl, index}
							<img
								src={pageUrl}
								alt={`Invoice page ${index + 1}`}
								style="width: 100%; height: auto; display: block; border-radius: var(--radius-element); border: var(--border-width) solid var(--color-border);"
							/>
						{/each}
					</VStack>
				{:else}
					<iframe title="Invoice PDF preview" src={pdfUrl} width="100%" height={760}></iframe>
				{/if}
			</VStack>
		</Card>
	{/if}
</VStack>
