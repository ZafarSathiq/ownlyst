<script lang="ts">
	import { onMount } from 'svelte';
	import {
		AppShell,
		Badge,
		Banner,
		Button,
		Card,
		Center,
		CodeBlock,
		Divider,
		EmptyState,
		FileInput,
		Grid,
		GridSpan,
		HStack,
		Heading,
		Icon,
		Markdown,
		NavIcon,
		ProgressBar,
		SegmentedControl,
		SegmentedControlItem,
		Selector,
		StackItem,
		StatusDot,
		Switch,
		Text,
		Theme,
		TopNav,
		TopNavHeading,
		VStack,
		useMediaQuery,
		type ThemeMode,
	} from '@astryx-svelte/core';

	import {
		consumeIncomingAndroidFile,
		copyTextToClipboard,
		isAndroidDevice,
		saveExportFile,
		setAndroidBackIntercept,
	} from './lib/android-bridge';
	import type { ParseSummary } from './lib/protocol';
	import { parseInWorker } from './lib/worker-client';
	import InvoiceBuilder from './lib/InvoiceBuilder.svelte';
	import {
		ASTRYX_THEMES,
		ASTRYX_THEME_OPTIONS,
		DEFAULT_THEME_ID,
		getAstryxTheme,
		type AstryxThemeId,
	} from './themes';

	type View = 'markdown' | 'text' | 'json';
	type ModelTier = 'full' | 'latin';
	type Page = 'parse' | 'invoice';

	const THEME_STORAGE_KEY = 'ownlyst:astryx-theme';
	const MODE_STORAGE_KEY = 'ownlyst:theme-mode';

	function readStoredThemeId(): AstryxThemeId {
		if (typeof window === 'undefined') return DEFAULT_THEME_ID;
		try {
			const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
			return ASTRYX_THEMES.some((entry) => entry.id === saved)
				? (saved as AstryxThemeId)
				: DEFAULT_THEME_ID;
		} catch {
			return DEFAULT_THEME_ID;
		}
	}

	function readStoredThemeMode(): ThemeMode {
		if (typeof window === 'undefined') return 'system';
		try {
			const saved = window.localStorage.getItem(MODE_STORAGE_KEY);
			return saved === 'light' || saved === 'dark' || saved === 'system' ? saved : 'system';
		} catch {
			return 'system';
		}
	}

	let page = $state<Page>('parse');
	let themeId = $state<AstryxThemeId>(readStoredThemeId());
	let themeMode = $state<ThemeMode>(readStoredThemeMode());
	const activeTheme = $derived(getAstryxTheme(themeId));
	const effectiveThemeMode = $derived<ThemeMode>(
		activeTheme.supportsLightMode ? themeMode : 'dark',
	);
	const isStacked = useMediaQuery(() => '(max-width: 900px)');
	const isCompactHeader = useMediaQuery(() => '(max-width: 680px)');
	const isNarrowHeader = useMediaQuery(() => '(max-width: 480px)');

	function setThemeId(next: string) {
		const entry = getAstryxTheme(next);
		themeId = entry.id;
		if (typeof window !== 'undefined') {
			try {
				window.localStorage.setItem(THEME_STORAGE_KEY, entry.id);
			} catch {
				// Ignore storage failures in restricted browser contexts.
			}
		}
	}

	function setThemeMode(next: ThemeMode) {
		themeMode = next;
		if (typeof window !== 'undefined') {
			try {
				window.localStorage.setItem(MODE_STORAGE_KEY, next);
			} catch {
				// Ignore storage failures in restricted browser contexts.
			}
		}
	}

	const androidMode = isAndroidDevice();
	let file = $state<File | null>(null);
	let tier = $state<ModelTier>(androidMode ? 'latin' : 'full');
	let layout = $state(!androidMode);
	let view = $state<View>('markdown');
	let busy = $state(false);
	let status = $state('');
	let error = $state<string | null>(null);
	let result = $state<ParseSummary | null>(null);
	let progress = $state<{ done: number; total: number | null } | null>(null);
	let copied = $state(false);
	let savedNotice = $state<string | null>(null);
	let cameraInput = $state<HTMLInputElement | null>(null);

	const accept = '.pdf,.png,.jpg,.jpeg,.webp,.tif,.tiff,.bmp,.gif,.svg,application/pdf,image/*';

	const fileName = $derived(result?.name ?? file?.name ?? '');
	const baseName = $derived(fileName.replace(/\.[^.]+$/, '') || 'document');

	function onFiles(files: File | File[] | null) {
		file = Array.isArray(files) ? (files[0] ?? null) : files;
		result = null;
		error = null;
		progress = null;
		status = '';
		savedNotice = null;
	}

	function onCameraChange(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const captured = input.files?.[0] ?? null;
		input.value = '';
		if (captured) {
			onFiles(captured);
		}
	}

	function handleIncomingAndroidFile() {
		try {
			const incoming = consumeIncomingAndroidFile();
			if (!incoming) return;
			page = 'parse';
			onFiles(incoming);
			void runParse();
		} catch (cause) {
			error = cause instanceof Error ? cause.message : String(cause);
		}
	}

	function onAndroidBack() {
		if (page === 'invoice') {
			page = 'parse';
		}
	}

	$effect(() => {
		setAndroidBackIntercept(page === 'invoice');
	});

	onMount(() => {
		handleIncomingAndroidFile();

		window.addEventListener('ownlyst:open-file', handleIncomingAndroidFile);
		window.addEventListener('ownlyst:back', onAndroidBack);
		return () => {
			setAndroidBackIntercept(false);
			window.removeEventListener('ownlyst:open-file', handleIncomingAndroidFile);
			window.removeEventListener('ownlyst:back', onAndroidBack);
		};
	});

	async function runParse() {
		if (!file || busy) return;
		busy = true;
		error = null;
		result = null;
		progress = null;
		status = 'Reading the file…';
		copied = false;
		savedNotice = null;

		try {
			const bytes = await file.arrayBuffer();
			result = await parseInWorker(
				file.name,
				bytes,
				{
					latinOnly: tier === 'latin',
					layout: tier === 'latin' ? false : layout,
					dpi: 150,
					numWorkers: androidMode ? 1 : 2,
					batchSize: androidMode ? 5 : 15,
				},
				{
					onStatus: (message) => (status = message),
					onProgress: (done, total) => (progress = { done, total }),
				},
			);
			view = 'markdown';
		} catch (cause) {
			error = cause instanceof Error ? cause.message : String(cause);
		} finally {
			busy = false;
			status = '';
		}
	}

	async function copyOutput() {
		if (!result) return;
		const text =
			view === 'markdown' ? result.markdown : view === 'json' ? result.json : result.text;
		try {
			await copyTextToClipboard(text);
			copied = true;
			setTimeout(() => (copied = false), 2000);
		} catch {
			error = 'Clipboard access was blocked. Select the text and copy it manually.';
		}
	}

	function downloadOutput() {
		if (!result) return;
		const text =
			view === 'markdown' ? result.markdown : view === 'json' ? result.json : result.text;
		const extension = view === 'markdown' ? 'md' : view === 'json' ? 'json' : 'txt';
		const type =
			view === 'markdown' ? 'text/markdown' : view === 'json' ? 'application/json' : 'text/plain';
		try {
			const { location } = saveExportFile(`${baseName}.${extension}`, type, text);
			savedNotice = location;
		} catch (cause) {
			error = cause instanceof Error ? cause.message : String(cause);
		}
	}

	function formatDuration(ms: number) {
		return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
	}

	const progressValue = $derived(
		progress && progress.total ? Math.min(progress.done, progress.total) : 0,
	);
	const progressLabel = $derived(
		progress
			? progress.total
				? `OCR page ${Math.min(progress.done, progress.total)} of ${progress.total}`
				: progress.done > 0
					? `OCR page ${progress.done}…`
					: 'Preparing pages…'
			: 'Working…',
	);
</script>

{#snippet brandIcon()}
	<Icon icon="checkDouble" size="sm" />
{/snippet}

{#snippet brandLogo()}
	<NavIcon icon={brandIcon} />
{/snippet}

<Theme theme={activeTheme.theme} mode={effectiveThemeMode}>
	<AppShell height="fill" contentPadding={5} variant="wash">
		{#snippet topNav()}
			<TopNav label="Application">
				{#snippet heading()}
					<TopNavHeading
						heading="Ownlyst"
						subheading={isCompactHeader.matches ? undefined : 'On-device suite'}
						logo={brandLogo}
					/>
				{/snippet}
				{#snippet endContent()}
					<HStack
						gap={isNarrowHeader.matches ? 1.5 : isCompactHeader.matches ? 2 : 3}
						align="center"
					>
						{#if !isNarrowHeader.matches}
							<HStack gap={1.5} align="center">
								<StatusDot variant="success" label="On-device · LiteParse + OCRia-nano 1.5" />
								{#if !isCompactHeader.matches}
									<Text type="supporting" color="secondary">On-device</Text>
								{/if}
							</HStack>
						{/if}
						<Selector
							label="Theme"
							isLabelHidden
							size="sm"
							width={isNarrowHeader.matches ? 104 : isCompactHeader.matches ? 124 : 148}
							placement="below"
							options={ASTRYX_THEME_OPTIONS}
							value={themeId}
							onChange={setThemeId}
						/>
						<SegmentedControl
							label="Color mode"
							value={effectiveThemeMode}
							onChange={(value) => setThemeMode(value as ThemeMode)}
							size="sm"
						>
							<SegmentedControlItem
								value="system"
								label="Auto"
								isDisabled={!activeTheme.supportsLightMode}
							/>
							<SegmentedControlItem
								value="light"
								label="Light"
								isDisabled={!activeTheme.supportsLightMode}
							/>
							<SegmentedControlItem value="dark" label="Dark" />
						</SegmentedControl>
					</HStack>
				{/snippet}
			</TopNav>
		{/snippet}

		<Center axis="horizontal" width="100%">
			<VStack gap={5} width="100%" maxWidth={1180}>
				<HStack hAlign="between" align="center" wrap="wrap" gap={2}>
					<SegmentedControl
						label="Workspace"
						value={page}
						onChange={(value) => (page = value as Page)}
						size="sm"
					>
						<SegmentedControlItem value="parse" label="Parse documents" />
						<SegmentedControlItem value="invoice" label="Invoice builder" />
					</SegmentedControl>
					<Text type="supporting" color="secondary">
						{page === 'parse' ? 'WebAssembly OCR · OCRia-nano 1.5' : 'Typst → PDF · Local backend'}
					</Text>
				</HStack>

				{#if page === 'parse'}
					<VStack gap={1} maxWidth={720}>
						<Heading level={1}>Local document parsing</Heading>
						<Text color="secondary" maxLines={0} textWrap="pretty">
							Drop a PDF or image and extract Markdown, text, or structured JSON. The OCRia-nano 1.5
							models run inside a WebAssembly worker — files never leave this device.
						</Text>
					</VStack>

					{#if error}
						<Banner
							status="error"
							title="Parsing failed"
							description={error}
							isDismissable
							onDismiss={() => (error = null)}
						/>
					{/if}

					{#if savedNotice}
						<Banner
							status="success"
							title="Export saved"
							description={`Saved to ${savedNotice}`}
							isDismissable
							onDismiss={() => (savedNotice = null)}
						/>
					{/if}

					<Grid columns={isStacked.matches ? 1 : 12} gap={5} align="start">
						<GridSpan columns={isStacked.matches ? 1 : 5}>
							<Card padding={5} elevation="low">
								<VStack gap={4}>
									<VStack gap={3}>
										<VStack gap={1}>
											<Heading level={2}>Document</Heading>
											<Text type="supporting" color="secondary">
												PDFs and images are supported. Office files need a native converter, so they
												are not available in the browser runtime.
											</Text>
										</VStack>
										<FileInput
											label="File"
											description="PDF, PNG, JPEG, TIFF, WebP, BMP, GIF, or SVG"
											placeholder="Choose a document"
											{accept}
											mode="dropzone"
											value={file}
											onChange={onFiles}
											isDisabled={busy}
										/>
										{#if androidMode}
											<input
												hidden
												bind:this={cameraInput}
												type="file"
												accept="image/*"
												capture="environment"
												onchange={onCameraChange}
											/>
											<Button
												label="Scan with camera"
												variant="secondary"
												width="100%"
												isDisabled={busy}
												onclick={() => cameraInput?.click()}
											/>
										{/if}
									</VStack>

									<Divider isFullBleed />

									<VStack gap={3}>
										<Heading level={2}>OCR model</Heading>
										<SegmentedControl
											label="Model bundle"
											value={tier}
											onChange={(value) => {
												tier = value as ModelTier;
												if (tier === 'latin') layout = false;
											}}
											layout="fill"
											isDisabled={busy}
										>
											<SegmentedControlItem value="full" label="Full (55 MB)" />
											<SegmentedControlItem value="latin" label="Fast (7 MB)" />
										</SegmentedControl>
										<Text type="supporting" color="secondary">
											Full downloads every script recognizer plus LayoutNet; Fast uses the bundled
											offline Latin recognizer and skips table reconstruction.
										</Text>
										<Switch
											label="Layout & tables"
											description="Run LayoutNet to rebuild tables and reading order (~27 MB)."
											value={layout}
											onChange={(checked) => (layout = checked)}
											isDisabled={busy || tier === 'latin'}
										/>
									</VStack>

									<Divider isFullBleed />

									<VStack gap={2}>
										<Button
											label={busy ? 'Parsing…' : 'Parse locally'}
											variant="primary"
											width="100%"
											isLoading={busy}
											isDisabled={!file}
											onclick={runParse}
										/>
										{#if busy}
											<ProgressBar
												label={progressLabel}
												value={progressValue}
												max={progress?.total ?? 100}
												hasValueLabel={Boolean(progress?.total)}
												isIndeterminate={!progress?.total}
											/>
											<Text type="supporting" color="secondary">{status}</Text>
										{/if}
									</VStack>
								</VStack>
							</Card>
						</GridSpan>

						<GridSpan columns={isStacked.matches ? 1 : 7}>
							<Card padding={5} elevation="low" minHeight={560}>
								<VStack gap={3} width="100%">
									<HStack hAlign="between" align="center" wrap="wrap" gap={2}>
										<Heading level={2}>Result</Heading>
										{#if result}
											<HStack gap={2} align="center" wrap="wrap">
												<Text type="supporting" color="secondary">
													{result.pages} page{result.pages === 1 ? '' : 's'} ·{' '}
													{result.chars.toLocaleString()} chars · {formatDuration(result.ms)}
												</Text>
												{#if result.ocrPages > 0}
													<Badge variant="purple" label={`${result.ocrPages} OCR`} />
												{/if}
											</HStack>
										{/if}
									</HStack>

									<Divider isFullBleed />

									{#if result}
										<HStack hAlign="between" align="center" wrap="wrap" gap={2}>
											<StackItem size={isCompactHeader.matches ? undefined : 'fill'}>
												<Text type="supporting" color="secondary" maxLines={1} hasTruncateTooltip>
													{fileName}
												</Text>
											</StackItem>
											<StackItem>
												<HStack gap={2} wrap="wrap">
													<SegmentedControl
														label="Output format"
														value={view}
														onChange={(value) => (view = value as View)}
														size="sm"
													>
														<SegmentedControlItem value="markdown" label="Markdown" />
														<SegmentedControlItem value="text" label="Text" />
														<SegmentedControlItem value="json" label="JSON" />
													</SegmentedControl>
													<Button
														label={copied ? 'Copied' : 'Copy'}
														variant="secondary"
														size="sm"
														onclick={copyOutput}
													/>
													<Button
														label="Download"
														variant="secondary"
														size="sm"
														onclick={downloadOutput}
													/>
												</HStack>
											</StackItem>
										</HStack>

										<VStack height={520} isScrollable width="100%">
											{#if view === 'markdown'}
												<Markdown
													children={result.markdown}
													contentWidth="100%"
													headingLevelStart={2}
													density="compact"
												/>
											{:else if view === 'text'}
												<CodeBlock
													code={result.text}
													language="plaintext"
													title={`${baseName}.txt`}
													maxHeight={520}
													isWrapped
												/>
											{:else}
												<CodeBlock
													code={result.json}
													language="json"
													title={`${baseName}.json`}
													maxHeight={520}
												/>
											{/if}
										</VStack>
									{:else}
										<Center minHeight={440}>
											<EmptyState
												title="No document parsed yet"
												description="Choose a file, then parse it to see the extracted content here."
												isCompact
											>
												{#snippet icon()}
													<Icon icon="viewColumns" size="lg" color="secondary" />
												{/snippet}
											</EmptyState>
										</Center>
									{/if}
								</VStack>
							</Card>
						</GridSpan>
					</Grid>
				{:else}
					<InvoiceBuilder />
				{/if}
			</VStack>
		</Center>
	</AppShell>
</Theme>
