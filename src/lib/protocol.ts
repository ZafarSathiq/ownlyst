/** Messages exchanged between the app and the parsing Web Worker. */

export interface ParseOptions {
	/** Fetch only the Latin recognizer and skip LayoutNet (~7 MB instead of ~55 MB). */
	latinOnly: boolean;
	/** Download and run LayoutNet for learned table / layout reconstruction. */
	layout: boolean;
	/** Render DPI for OCR rasters. */
	dpi: number;
	/** Concurrent OCR raster workers (keep 1 on memory-constrained mobile WebViews). */
	numWorkers?: number;
	/** Page batch size when parsing multi-page PDFs with bounded memory. */
	batchSize?: number;
}

export interface ParseRequest {
	type: 'parse';
	id: number;
	name: string;
	bytes: ArrayBuffer;
	options: ParseOptions;
}

export type WorkerRequest = ParseRequest;

export interface PageSummary {
	page: number;
	label?: string;
	width: number;
	height: number;
	items: number;
	chars: number;
}

export interface ParseSummary {
	name: string;
	/** Pages reported by the document. */
	pages: number;
	chars: number;
	ms: number;
	/** OCR pages that returned a result (scanned pages only). */
	ocrPages: number;
	markdown: string;
	text: string;
	/** Sanitized, JSON-safe view of the parse result (no raster/binary payloads). */
	json: string;
	pagesDetail: PageSummary[];
}

export type WorkerEvent =
	| { type: 'status'; message: string }
	| { type: 'progress'; done: number; total: number | null }
	| { type: 'result'; id: number; summary: ParseSummary }
	| { type: 'error'; id: number | null; message: string };
