/// <reference lib="webworker" />

import init, { LiteParse, OcriaNano, type ParsedPage } from '@llamaindex/liteparse-wasm';
import wasmUrl from '@llamaindex/liteparse-wasm/liteparse_wasm_bg.wasm?url';
import type {
	PageSummary,
	ParseOptions,
	ParseSummary,
	WorkerEvent,
	WorkerRequest,
} from './protocol';

const ctx = self as unknown as DedicatedWorkerGlobalScope;

function post(event: WorkerEvent) {
	ctx.postMessage(event);
}

let wasmReady: Promise<unknown> | null = null;

function ensureWasm() {
	wasmReady ??= init({ module_or_path: wasmUrl });
	return wasmReady;
}

/**
 * Models are large and prepared once per download shape. Loading prepares every
 * model inside the handle, so keep the resolved handle and share it across
 * parsers instead of re-downloading on each file.
 */
const modelCache = new Map<string, Promise<OcriaNano>>();

function getModels(options: ParseOptions): Promise<OcriaNano> {
	const key = `${options.latinOnly ? 'latin' : 'full'}-${options.layout ? 'layout' : 'plain'}`;
	let pending = modelCache.get(key);
	if (!pending) {
		const download = options.latinOnly
			? 'Loading OCRia-nano (Latin only, ~7 MB, cached after first run)…'
			: options.layout
				? 'Downloading OCRia-nano 1.5 models (~55 MB, cached after first run)…'
				: 'Downloading OCRia-nano 1.5 models without LayoutNet (~28 MB, cached after first run)…';
		post({ type: 'status', message: download });
		pending = OcriaNano.fromUrl({
			scripts: options.latinOnly ? ['latin'] : ['latin', 'cjk', 'rtl', 'world'],
			layout: options.layout,
			verify: true,
		}).catch((error) => {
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

async function handleParse(request: WorkerRequest) {
	const started = performance.now();
	const { id, name, bytes, options } = request;

	try {
		post({ type: 'status', message: 'Starting the WebAssembly engine…' });
		await ensureWasm();

		const ocria = await getModels(options);

		let total: number | null = null;
		let done = 0;

		const parser = LiteParse.withOcriaNano(
			{
				ocrEnabled: true,
				outputFormat: 'markdown',
				dpi: options.dpi,
				numWorkers: 2,
				continueOnPageError: true,
				onOcrPage: () => {
					done += 1;
					post({ type: 'progress', done, total });
				},
			},
			ocria,
		);

		// `isComplex` is a cheap page-tree walk: it gives an exact page count for
		// the progress bar before OCR starts. Images are not PDFs, so ignore it.
		try {
			const stats = await parser.isComplex(new Uint8Array(bytes));
			total = stats.length;
			post({ type: 'progress', done: 0, total });
		} catch {
			post({ type: 'progress', done: 0, total: null });
		}

		post({ type: 'status', message: `Parsing ${name} locally…` });
		const result = await parser.parse(new Uint8Array(bytes));
		const ms = Math.round(performance.now() - started);

		const pagesDetail = result.pages.map(summarizePage);
		const text = result.pages
			.map((page) => page.text.trim())
			.filter(Boolean)
			.join('\n\n');
		const summary: ParseSummary = {
			name,
			pages: result.totalPages,
			chars: text.length,
			ms,
			ocrPages: done,
			markdown: result.text,
			text,
			json: JSON.stringify(
				{
					name,
					totalPages: result.totalPages,
					ocrPages: done,
					charCount: text.length,
					elapsedMs: ms,
					pages: pagesDetail,
					pageErrors: result.pageErrors,
				},
				null,
				2,
			),
			pagesDetail,
		};

		post({ type: 'result', id, summary });
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		post({ type: 'error', id, message });
	}
}

ctx.addEventListener('message', (event: MessageEvent<WorkerRequest>) => {
	if (event.data.type === 'parse') {
		void handleParse(event.data);
	}
});
