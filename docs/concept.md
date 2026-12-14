# Running LiteParse + OCRia-nano 1.5 in the browser

Use the WebAssembly package `@llamaindex/liteparse-wasm`. It runs completely
client-side via WebAssembly SIMD and an embedded WASM ONNX engine (`tract`), with
zero backend server calls.

## 1. Set up a local web project

Browsers block WebAssembly streaming compilation and model `fetch()` calls over
`file://` URLs, so serve the app from a local HTTP server (Vite or `npx serve`).

1. **Install the WASM package** (2.23+ supports the OCRia-nano-1.5 weights):

   ```bash
   npm install @llamaindex/liteparse-wasm
   ```

   *Verification:* `@llamaindex/liteparse-wasm` appears in `package.json`.

2. **Configure Vite:** exclude the package from dependency pre-bundling so Vite
   serves the `.wasm` binary with the correct MIME type:

   ```javascript
   export default {
     optimizeDeps: {
       exclude: ["@llamaindex/liteparse-wasm"],
     },
   };
   ```

## 2. Initialize WASM and load OCRia-nano 1.5

On first run, `OcriaNano.fromUrl()` fetches the ONNX weights (~55 MB for the full
multilingual + LayoutNet bundle) from Hugging Face, verifies their SHA-256 hashes,
and caches them in the browser.

```javascript
import init, { LiteParse, OcriaNano } from "@llamaindex/liteparse-wasm";

async function parseFileInBrowser(file) {
  await init();

  const ocria = await OcriaNano.fromUrl();

  const parser = LiteParse.withOcriaNano(
    {
      ocrEnabled: true,
      outputFormat: "markdown", // "markdown" | "json" | "text"
    },
    ocria
  );

  const bytes = new Uint8Array(await file.arrayBuffer());
  const result = await parser.parse(bytes);

  console.log(result.text); // extracted Markdown/text
  console.log(result.pages); // per-page items, layout blocks, bounding boxes
  return result;
}
```

*Verification:* in DevTools → Network, `.wasm` and `.onnx`/`.bin` files download
once, then `result.text` logs extracted text with no document upload request.

## 3. Shrink the download or run offline

- **~7 MB instead of ~55 MB** (Latin text, no LayoutNet):

  ```javascript
  const ocria = await OcriaNano.fromUrl({
    scripts: ["latin"],
    layout: false,
  });
  ```

- **Air-gapped hosting:** mirror the model files (`det.onnx`, `det.meta.json`,
  `router.onnx`, `rec_*.onnx`, `tablenet.bin`) from
  `huggingface.co/llamaindex/OCRia-nano` into `public/models/ocria-nano/` and
  point `baseUrl` at the local server:

  ```javascript
  const ocria = await OcriaNano.fromUrl({
    baseUrl: "http://localhost:5173/models/ocria-nano",
  });
  ```

  Alternatively pass pre-fetched `Uint8Array` buffers to
  `OcriaNano.load({ det, detMeta, router, ... })`.

## Browser constraints

- **Run inside a Web Worker.** WASM OCR runs single-threaded at roughly 1–4 s
  per scanned page; parsing on the main thread freezes the UI.
- **Supported inputs:** PDFs and images (PNG, JPEG, TIFF, WebP, BMP, GIF, SVG).
  Office files (`.docx`, `.xlsx`, `.pptx`) need LibreOffice and are not supported
  in WASM.
- **Requires WebAssembly SIMD**, available in all current Chrome, Firefox,
  Safari, and Edge.
