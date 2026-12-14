import type { ParseOptions, ParseSummary, WorkerEvent } from './protocol';

export interface ParseCallbacks {
	onStatus?: (message: string) => void;
	onProgress?: (done: number, total: number | null) => void;
}

let worker: Worker | null = null;
let nextId = 1;

interface Pending {
	resolve: (summary: ParseSummary) => void;
	reject: (error: Error) => void;
	callbacks: ParseCallbacks;
}

const pending = new Map<number, Pending>();

function getWorker(): Worker {
	if (!worker) {
		worker = new Worker(new URL('./parse.worker.ts', import.meta.url), {
			type: 'module',
			name: 'liteparse',
		});
		worker.addEventListener('message', (event: MessageEvent<WorkerEvent>) => {
			const message = event.data;
			if (message.type === 'result') {
				const call = pending.get(message.id);
				pending.delete(message.id);
				call?.resolve(message.summary);
				return;
			}
			if (message.type === 'error') {
				const failed = message.id === null ? [...pending.values()] : [pending.get(message.id)];
				if (message.id !== null) pending.delete(message.id);
				for (const call of failed) call?.reject(new Error(message.message));
				return;
			}
			// Status and progress are broadcast: only one parse runs at a time.
			for (const call of pending.values()) {
				if (message.type === 'status') call.callbacks.onStatus?.(message.message);
				else call.callbacks.onProgress?.(message.done, message.total);
			}
		});
		worker.addEventListener('error', (event) => {
			const error = new Error(event.message || 'The parsing worker crashed.');
			for (const call of pending.values()) call.reject(error);
			pending.clear();
			// A crashed worker cannot be reused; let the next parse spawn a fresh one.
			worker?.terminate();
			worker = null;
		});
	}
	return worker;
}

export function parseInWorker(
	name: string,
	bytes: ArrayBuffer,
	options: ParseOptions,
	callbacks: ParseCallbacks = {},
): Promise<ParseSummary> {
	const id = nextId++;
	const target = getWorker();
	return new Promise<ParseSummary>((resolve, reject) => {
		pending.set(id, { resolve, reject, callbacks });
		target.postMessage({ type: 'parse', id, name, bytes, options }, [bytes]);
	});
}

export function disposeWorker() {
	worker?.terminate();
	worker = null;
	pending.clear();
}
