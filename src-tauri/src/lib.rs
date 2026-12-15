use invoice_pdf::{build_invoice_pdf, build_invoice_svg_pages, InvoiceData};
use std::collections::HashMap;

fn collect_assets(qr_svg: Option<String>) -> HashMap<String, Vec<u8>> {
    let mut assets = HashMap::new();
    if let Some(svg) = qr_svg {
        assets.insert("qr.svg".to_string(), svg.into_bytes());
    }
    assets
}

/// Compile an invoice with the embedded Typst template. Raw bytes avoid the
/// JSON-array overhead of a `Vec<u8>` return value.
#[tauri::command]
fn generate_invoice(
    invoice: InvoiceData,
    qr_svg: Option<String>,
) -> Result<tauri::ipc::Response, String> {
    let pdf = build_invoice_pdf(&invoice, collect_assets(qr_svg))?;
    Ok(tauri::ipc::Response::new(pdf))
}

/// Compile an invoice into per-page SVG markup for platforms (such as Android
/// WebView) that cannot render PDFs inline inside an `<iframe>`.
#[tauri::command]
fn generate_invoice_preview(
    invoice: InvoiceData,
    qr_svg: Option<String>,
) -> Result<Vec<String>, String> {
    build_invoice_svg_pages(&invoice, collect_assets(qr_svg))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            generate_invoice,
            generate_invoice_preview
        ])
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}
