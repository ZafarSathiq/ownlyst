use invoice_pdf::{build_invoice_pdf, InvoiceData};
use std::collections::HashMap;

/// Compile an invoice with the embedded Typst template. Raw bytes avoid the
/// JSON-array overhead of a `Vec<u8>` return value.
#[tauri::command]
fn generate_invoice(
    invoice: InvoiceData,
    qr_svg: Option<String>,
) -> Result<tauri::ipc::Response, String> {
    let mut assets = HashMap::new();
    if let Some(svg) = qr_svg {
        assets.insert("qr.svg".to_string(), svg.into_bytes());
    }
    let pdf = build_invoice_pdf(&invoice, assets)?;
    Ok(tauri::ipc::Response::new(pdf))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![generate_invoice])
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
