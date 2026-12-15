interface AndroidBridgeResult {
	ok: boolean;
	location?: string;
	error?: string;
}

interface IncomingAndroidFilePayload {
	name: string;
	mimeType: string;
	base64: string;
}

interface OwnlystAndroidBridge {
	saveFile(fileName: string, mimeType: string, base64Data: string): string;
	shareFile(fileName: string, mimeType: string, base64Data: string): string;
	copyText(text: string): string;
	setBackIntercept(enabled: boolean): void;
	consumeIncomingFile(): string | null;
}

declare global {
	interface Window {
		OwnlystAndroid?: OwnlystAndroidBridge;
	}
}

export function hasAndroidBridge(): boolean {
	return typeof window !== 'undefined' && typeof window.OwnlystAndroid !== 'undefined';
}

export function isAndroidDevice(): boolean {
	return (
		hasAndroidBridge() || (typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent))
	);
}

function toUint8Array(data: Uint8Array | string): Uint8Array {
	return typeof data === 'string' ? new TextEncoder().encode(data) : data;
}

function bytesToBase64(bytes: Uint8Array): string {
	const chunkSize = 0x8000;
	const parts: string[] = [];
	for (let offset = 0; offset < bytes.length; offset += chunkSize) {
		const chunk = bytes.subarray(offset, offset + chunkSize);
		parts.push(String.fromCharCode(...chunk));
	}
	return btoa(parts.join(''));
}

function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
	const binary = atob(base64);
	const bytes = new Uint8Array(new ArrayBuffer(binary.length));
	for (let index = 0; index < binary.length; index += 1) {
		bytes[index] = binary.charCodeAt(index);
	}
	return bytes;
}

function parseBridgeResult(raw: string): AndroidBridgeResult {
	try {
		return JSON.parse(raw) as AndroidBridgeResult;
	} catch {
		return { ok: true, location: raw || undefined };
	}
}

function triggerBrowserDownload(filename: string, mimeType: string, bytes: Uint8Array) {
	const buffer = bytes.buffer.slice(
		bytes.byteOffset,
		bytes.byteOffset + bytes.byteLength,
	) as ArrayBuffer;
	const url = URL.createObjectURL(new Blob([buffer], { type: mimeType }));
	const anchor = document.createElement('a');
	anchor.href = url;
	anchor.download = filename;
	anchor.click();
	URL.revokeObjectURL(url);
}

export function saveExportFile(
	filename: string,
	mimeType: string,
	data: Uint8Array | string,
): { location: string | null } {
	const bytes = toUint8Array(data);
	const bridge = typeof window !== 'undefined' ? window.OwnlystAndroid : undefined;
	if (!bridge) {
		triggerBrowserDownload(filename, mimeType, bytes);
		return { location: null };
	}

	const result = parseBridgeResult(bridge.saveFile(filename, mimeType, bytesToBase64(bytes)));
	if (!result.ok) {
		throw new Error(result.error || 'Could not save the file on Android.');
	}
	return { location: result.location ?? `Downloads/${filename}` };
}

export function shareExportFile(filename: string, mimeType: string, data: Uint8Array | string) {
	const bridge = typeof window !== 'undefined' ? window.OwnlystAndroid : undefined;
	if (!bridge) {
		throw new Error('Sharing is only available on Android.');
	}
	const result = parseBridgeResult(
		bridge.shareFile(filename, mimeType, bytesToBase64(toUint8Array(data))),
	);
	if (!result.ok) {
		throw new Error(result.error || 'Could not share the file.');
	}
}

export async function copyTextToClipboard(text: string): Promise<void> {
	const bridge = typeof window !== 'undefined' ? window.OwnlystAndroid : undefined;
	if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
		try {
			await navigator.clipboard.writeText(text);
			return;
		} catch (error) {
			if (!bridge?.copyText) throw error;
		}
	}

	if (!bridge?.copyText) {
		throw new Error('Clipboard access is unavailable.');
	}
	const result = parseBridgeResult(bridge.copyText(text));
	if (!result.ok) {
		throw new Error(result.error || 'Could not copy text to clipboard.');
	}
}

export function setAndroidBackIntercept(enabled: boolean) {
	if (typeof window === 'undefined') return;
	window.OwnlystAndroid?.setBackIntercept(enabled);
}

export function consumeIncomingAndroidFile(): File | null {
	const bridge = typeof window !== 'undefined' ? window.OwnlystAndroid : undefined;
	const raw = bridge?.consumeIncomingFile();
	if (!raw) return null;

	const parsed = JSON.parse(raw) as IncomingAndroidFilePayload & { error?: string };
	if (parsed.error) {
		throw new Error(parsed.error);
	}
	const bytes = base64ToBytes(parsed.base64);
	return new File([bytes], parsed.name, {
		type: parsed.mimeType || 'application/octet-stream',
	});
}
