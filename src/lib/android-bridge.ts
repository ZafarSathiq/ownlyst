interface AndroidBridgeResult {
	ok: boolean;
	location?: string;
	error?: string;
}

interface OwnlystAndroidBridge {
	saveFile(fileName: string, mimeType: string, base64Data: string): string;
	shareFile(fileName: string, mimeType: string, base64Data: string): string;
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
