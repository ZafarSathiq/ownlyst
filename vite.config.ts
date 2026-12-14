import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

// Tauri expects a fixed port and must not watch its own build output.
export default defineConfig({
	plugins: [svelte()],
	clearScreen: false,
	server: {
		port: 1420,
		strictPort: true,
		watch: { ignored: ['**/src-tauri/**'] },
	},
	// The wasm-bindgen bundle resolves its .wasm next to the JS module at
	// runtime; pre-bundling would rewrite that path, so leave it alone.
	optimizeDeps: { exclude: ['@llamaindex/liteparse-wasm'] },
	worker: { format: 'es' },
	build: { target: 'esnext' },
});
