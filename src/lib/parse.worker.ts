/// <reference lib="webworker" />

import init, {
	LiteParse,
	OcriaNano,
	type PageError,
	type ParsedPage,
} from '@llamaindex/liteparse-wasm';
import wasmUrl from '@llamaindex/liteparse-wasm/liteparse_wasm_bg.wasm?url';
import type {
	PageSummary,
	ParseOptions,
	ParseSummary,
	WorkerEvent,
	WorkerRequest,
} from './protocol';

const ctx = self as unknown as DedicatedWorkerGlobalScope;

// Minimal valid `(module (func (result v128) (v128.const i32x4 0 0 0 0)))` probe.
const WASM_SIMD_PROBE = new Uint8Array([
	0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 22, 1, 20, 0, 253, 12, 0, 0,
	0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 11,
]);

function post(event: WorkerEvent) {
	ctx.postMessage(event);
}

let wasmReady: Promise<unknown> | null = null;

function ensureWasm() {
	if (typeof WebAssembly === 'undefined' || !WebAssembly.validate(WASM_SIMD_PROBE)) {
		throw new Error(
			'This WebView does not support WebAssembly SIMD. Update Android System WebView to run local OCR.',
		);
	}
	wasmReady ??= init({ module_or_path: wasmUrl });
	return wasmReady;
}

/**
 * Models are large and prepared once per download shape. Loading prepares every
 * model inside the handle, so keep the resolved handle and share it across
 * parsers instead of re-downloading on each file.
 */
const modelCache = new Map<string, Promise<OcriaNano>>();

async function loadModels(options: ParseOptions): Promise<OcriaNano> {
	if (options.latinOnly && !options.layout) {
		try {
			const localBaseUrl = new URL('/models/ocria-nano', self.location.origin).href;
			return await OcriaNano.fromUrl({
				baseUrl: localBaseUrl,
				scripts: ['latin'],
				layout: false,
				verify: true,
			});
		} catch {
			// Fall back to Hugging Face if local bundled weights are unavailable.
		}
	}

	return OcriaNano.fromUrl({
		scripts: options.latinOnly ? ['latin'] : ['latin', 'cjk', 'rtl', 'world'],
		layout: options.layout,
		verify: true,
	});
}

function getModels(options: ParseOptions): Promise<OcriaNano> {
	const key = `${options.latinOnly ? 'latin' : 'full'}-${options.layout ? 'layout' : 'plain'}`;
	let pending = modelCache.get(key);
	if (!pending) {
		const download = options.latinOnly
			? 'Loading bundled offline OCRia-nano (Latin, ~7 MB)…'
			: options.layout
				? 'Downloading OCRia-nano 1.5 models (~55 MB, cached after first run)…'
				: 'Downloading OCRia-nano 1.5 models without LayoutNet (~28 MB, cached after first run)…';
		post({ type: 'status', message: download });
		pending = loadModels(options).catch((error) => {
			// Do not cache a failed download; let the next parse retry it.
			modelCache.delete(key);
			throw error;
		});
		modelCache.set(key, pending);
	}
	return pending;
}

function summarizePage(page: ParsedPage): PageSummary {
	return {
		page: page.pageNum,
		label: page.pageLabel,
		width: Math.round(page.width),
		height: Math.round(page.height),
		items: page.textItems.length,
		chars: page.text.length,
	};
}

function buildSummary(
	name: string,
	totalPages: number,
	ocrPages: number,
	ms: number,
	markdown: string,
	text: string,
	pagesDetail: PageSummary[],
	pageErrors: PageError[],
): ParseSummary {
	return {
		name,
		pages: totalPages,
		chars: text.length,
		ms,
		ocrPages,
		markdown,
		text,
		json: JSON.stringify(
			{
				name,
				totalPages,
				ocrPages,
				charCount: text.length,
				elapsedMs: ms,
				pages: pagesDetail,
				pageErrors,
			},
			null,
			2,
		),
		pagesDetail,
	};
}

async function handleParse(request: WorkerRequest) {
	const started = performance.now();
	const { id, name, bytes, options } = request;
	let parser: LiteParse | null = null;

	try {
		post({ type: 'status', message: 'Starting the WebAssembly engine…' });
		await ensureWasm();

		const ocria = await getModels(options);

		let total: number | null = null;
		let done = 0;

		parser = LiteParse.withOcriaNano(
			{
				ocrEnabled: true,
				outputFormat: 'markdown',
				dpi: options.dpi,
				numWorkers: options.numWorkers ?? 2,
				continueOnPageError: true,
				onOcrPage: () => {
					done += 1;
					post({ type: 'progress', done, total });
				},
			},
			ocria,
		);

		const inputBytes = new Uint8Array(bytes);

		// `isComplex` is a cheap page-tree walk: it gives an exact page count for
		// the progress bar before OCR starts. Images are not PDFs, so ignore it.
		try {
			const stats = await parser.isComplex(inputBytes);
			total = stats.length;
			post({ type: 'progress', done: 0, total });
		} catch {
			post({ type: 'progress', done: 0, total: null });
		}

		const batchSize = options.batchSize ?? 15;
		post({ type: 'status', message: `Parsing ${name} locally…` });

		if (total !== null && total > batchSize) {
			const session = await parser.openBatchSession(inputBytes, batchSize);
			try {
				const pagesDetail: PageSummary[] = [];
				const pageErrors: PageError[] = [];
				const markdownParts: string[] = [];
				const textParts: string[] = [];

				while (true) {
					// oxlint-disable-next-line no-await-in-loop -- ParseSession.nextBatch() forbids concurrent calls.
					const batch = await session.nextBatch();
					if (!batch) break;
					const batchResult = batch.result;
					for (const page of batchResult.pages) {
						pagesDetail.push(summarizePage(page));
						const trimmed = page.text.trim();
						if (trimmed) textParts.push(trimmed);
					}
					if (batchResult.text.trim()) {
						markdownParts.push(batchResult.text.trim());
					}
					pageErrors.push(...batchResult.pageErrors);
					post({
						type: 'status',
						message: `Parsed pages ${batch.startPage}–${batch.endPage} of ${total}…`,
					});
				}

				const ms = Math.round(performance.now() - started);
				const summary = buildSummary(
					name,
					session.totalPages,
					done,
					ms,
					markdownParts.join('\n\n'),
					textParts.join('\n\n'),
					pagesDetail,
					pageErrors,
				);
				post({ type: 'result', id, summary });
				return;
			} finally {
				session.free();
			}
		}

		const result = await parser.parse(inputBytes);
		const ms = Math.round(performance.now() - started);

		const pagesDetail = result.pages.map(summarizePage);
		const text = result.pages
			.map((page) => page.text.trim())
			.filter(Boolean)
			.join('\n\n');
		const summary = buildSummary(
			name,
			result.totalPages,
			done,
			ms,
			result.text,
			text,
			pagesDetail,
			result.pageErrors,
		);

		post({ type: 'result', id, summary });
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		post({ type: 'error', id, message });
	} finally {
		parser?.free();
	}
}

ctx.addEventListener('message', (event: MessageEvent<WorkerRequest>) => {
	if (event.data.type === 'parse') {
		void handleParse(event.data);
	}
});
