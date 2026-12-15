//! Render structured invoice data to PDF bytes with an embedded Typst template.
//!
//! Everything the compiler needs — template, fonts, and optional virtual assets
//! such as a QR code — is embedded in the binary. No filesystem, external
//! `typst` process, or network access is involved, so the same code path runs
//! in the Tauri backend and (with the `wasm` feature) in the browser.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::OnceLock;
use typst::diag::{FileError, FileResult};
use typst::foundations::{Bytes, Datetime, Dict, Value};
use typst::layout::PagedDocument;
use typst::syntax::{FileId, Source, VirtualPath};
use typst::text::{Font, FontBook};
use typst::utils::LazyHash;
use typst::{Library, World};
use typst_pdf::PdfOptions;

const INVOICE_TEMPLATE: &str = include_str!("../templates/invoice.typ");
const FONT_SORA_REGULAR: &[u8] = include_bytes!("../assets/fonts/Sora-Regular.ttf");
const FONT_SORA_BOLD: &[u8] = include_bytes!("../assets/fonts/Sora-Bold.ttf");
const FONT_INTER_REGULAR: &[u8] = include_bytes!("../assets/fonts/Inter-Regular.ttf");
const FONT_INTER_BOLD: &[u8] = include_bytes!("../assets/fonts/Inter-Bold.ttf");

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InvoiceItem {
    pub description: String,
    #[serde(default)]
    pub hsn_sac: Option<String>,
    pub quantity: f64,
    pub unit_price: f64,
    pub tax_rate: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InvoiceData {
    pub invoice_number: String,
    pub issue_date: String,
    pub due_date: String,
    pub currency_symbol: String,
    pub seller_name: String,
    #[serde(default)]
    pub seller_tax_id: Option<String>,
    pub seller_address: String,
    pub buyer_name: String,
    #[serde(default)]
    pub buyer_tax_id: Option<String>,
    pub buyer_address: String,
    pub items: Vec<InvoiceItem>,
    #[serde(default)]
    pub notes: Option<String>,
    #[serde(default)]
    pub has_qr: bool,
}

struct FontCache {
    book: LazyHash<FontBook>,
    fonts: Vec<Font>,
}

fn global_fonts() -> &'static FontCache {
    static CACHE: OnceLock<FontCache> = OnceLock::new();
    CACHE.get_or_init(|| {
        let mut book = FontBook::new();
        let mut fonts = Vec::new();
        for raw in [
            FONT_SORA_REGULAR,
            FONT_SORA_BOLD,
            FONT_INTER_REGULAR,
            FONT_INTER_BOLD,
        ] {
            for font in Font::iter(Bytes::new(raw)) {
                book.push(font.info().clone());
                fonts.push(font);
            }
        }
        FontCache {
            book: LazyHash::new(book),
            fonts,
        }
    })
}

struct InvoiceWorld {
    library: LazyHash<Library>,
    main_id: FileId,
    source: Source,
    virtual_files: HashMap<FileId, Bytes>,
}

impl InvoiceWorld {
    fn new(invoice_json: String, assets: HashMap<String, Vec<u8>>) -> Self {
        let mut inputs = Dict::new();
        inputs.insert("invoice".into(), Value::Str(invoice_json.into()));

        let library = Library::builder().with_inputs(inputs).build();
        let main_id = FileId::new(None, VirtualPath::new("invoice.typ"));
        let source = Source::new(main_id, INVOICE_TEMPLATE.into());

        let virtual_files = assets
            .into_iter()
            .map(|(path, bytes)| {
                let id = FileId::new(None, VirtualPath::new(&path));
                (id, Bytes::new(bytes))
            })
            .collect();

        Self {
            library: LazyHash::new(library),
            main_id,
            source,
            virtual_files,
        }
    }
}

impl World for InvoiceWorld {
    fn library(&self) -> &LazyHash<Library> {
        &self.library
    }

    fn book(&self) -> &LazyHash<FontBook> {
        &global_fonts().book
    }

    fn main(&self) -> FileId {
        self.main_id
    }

    fn source(&self, id: FileId) -> FileResult<Source> {
        if id == self.main_id {
            Ok(self.source.clone())
        } else {
            Err(FileError::NotFound(
                id.vpath().as_rootless_path().display().to_string().into(),
            ))
        }
    }

    fn file(&self, id: FileId) -> FileResult<Bytes> {
        self.virtual_files.get(&id).cloned().ok_or_else(|| {
            FileError::NotFound(id.vpath().as_rootless_path().display().to_string().into())
        })
    }

    fn font(&self, index: usize) -> Option<Font> {
        global_fonts().fonts.get(index).cloned()
    }

    fn today(&self, _offset: Option<i64>) -> Option<Datetime> {
        // Dates come from the invoice data, not the wall clock, so output is
        // reproducible and needs no platform clock (including wasm).
        None
    }
}

fn validate(invoice: &InvoiceData) -> Result<(), String> {
    if invoice.items.is_empty() {
        return Err("An invoice needs at least one line item.".into());
    }
    if invoice.seller_name.trim().is_empty() {
        return Err("Seller name is required.".into());
    }
    if invoice.buyer_name.trim().is_empty() {
        return Err("Buyer name is required.".into());
    }
    for (index, item) in invoice.items.iter().enumerate() {
        if item.description.trim().is_empty() {
            return Err(format!("Line {} has no description.", index + 1));
        }
        let numbers = [item.quantity, item.unit_price, item.tax_rate];
        if numbers.iter().any(|value| !value.is_finite() || *value < 0.0) {
            return Err(format!("Line {} has a negative or invalid number.", index + 1));
        }
    }
    Ok(())
}

fn validate_asset_path(path: &str) -> Result<(), String> {
    let invalid = path.is_empty()
        || path.starts_with('/')
        || path.split('/').any(|part| part == "..")
        || path.contains('\\');
    if invalid {
        Err(format!("Invalid embedded asset path: {path}"))
    } else {
        Ok(())
    }
}

/// Compiles structured invoice data plus optional virtual assets (for example
/// `qr.svg`) into a paged Typst document.
///
/// The QR block is only drawn when `has_qr` is set **and** a `qr.svg` asset was
/// supplied; this keeps a missing image from turning into a compile error.
fn compile_invoice_document(
    invoice: &InvoiceData,
    assets: HashMap<String, Vec<u8>>,
) -> Result<PagedDocument, String> {
    validate(invoice)?;
    for path in assets.keys() {
        validate_asset_path(path)?;
    }

    let mut invoice = invoice.clone();
    invoice.has_qr = invoice.has_qr && assets.contains_key("qr.svg");

    let json = serde_json::to_string(&invoice).map_err(|error| error.to_string())?;
    let world = InvoiceWorld::new(json, assets);

    let compiled = typst::compile::<PagedDocument>(&world);
    compiled.output.map_err(|errors| {
        let source = world.source(world.main()).ok();
        errors
            .into_iter()
            .map(|diagnostic| {
                let hints = diagnostic
                    .hints
                    .iter()
                    .map(|hint| hint.to_string())
                    .collect::<Vec<_>>()
                    .join("; ");
                let location = source
                    .as_ref()
                    .and_then(|source| source.range(diagnostic.span))
                    .map(|range| {
                        let line = source
                            .as_ref()
                            .and_then(|source| source.byte_to_line(range.start))
                            .unwrap_or(0)
                            + 1;
                        let column = source
                            .as_ref()
                            .and_then(|source| source.byte_to_column(range.start))
                            .unwrap_or(0)
                            + 1;
                        format!(" at line {line}:{column}")
                    })
                    .unwrap_or_default();
                let message = diagnostic.message.to_string();
                if hints.is_empty() {
                    format!("{message}{location}")
                } else {
                    format!("{message}{location} ({hints})")
                }
            })
            .collect::<Vec<_>>()
            .join("; ")
    })
}

/// Compiles structured invoice data plus optional virtual assets (for example
/// `qr.svg`) into PDF bytes.
pub fn build_invoice_pdf(
    invoice: &InvoiceData,
    assets: HashMap<String, Vec<u8>>,
) -> Result<Vec<u8>, String> {
    let document = compile_invoice_document(invoice, assets)?;
    typst_pdf::pdf(&document, &PdfOptions::default()).map_err(|errors| {
        errors
            .into_iter()
            .map(|diagnostic| diagnostic.message.to_string())
            .collect::<Vec<_>>()
            .join("; ")
    })
}

/// Compiles structured invoice data into per-page SVG strings for environments
/// (such as Android WebView) without an inline PDF viewer.
pub fn build_invoice_svg_pages(
    invoice: &InvoiceData,
    assets: HashMap<String, Vec<u8>>,
) -> Result<Vec<String>, String> {
    let document = compile_invoice_document(invoice, assets)?;
    Ok(document.pages.iter().map(typst_svg::svg).collect())
}

#[cfg(feature = "wasm")]
mod wasm {
    use super::{build_invoice_pdf, InvoiceData};
    use std::collections::HashMap;
    use wasm_bindgen::prelude::*;

    /// Browser entry point: `build_invoice_pdf_json(json, qrSvg?) -> Uint8Array`.
    #[wasm_bindgen]
    pub fn build_invoice_pdf_json(
        invoice_json: &str,
        qr_svg: Option<String>,
    ) -> Result<Vec<u8>, JsValue> {
        let invoice: InvoiceData =
            serde_json::from_str(invoice_json).map_err(|error| JsValue::from_str(&error.to_string()))?;
        let mut assets = HashMap::new();
        if let Some(svg) = qr_svg {
            assets.insert("qr.svg".to_string(), svg.into_bytes());
        }
        build_invoice_pdf(&invoice, assets).map_err(|error| JsValue::from_str(&error))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> InvoiceData {
        InvoiceData {
            invoice_number: "INV-2026-0042".into(),
            issue_date: "2026-12-14".into(),
            due_date: "2027-01-13".into(),
            currency_symbol: "$".into(),
            seller_name: "Northwind Studio".into(),
            seller_tax_id: Some("US-1234567".into()),
            seller_address: "1 Main Street\nSpringfield".into(),
            buyer_name: "Acme Corp".into(),
            buyer_tax_id: None,
            buyer_address: "500 Market Street\nMetropolis".into(),
            items: vec![
                InvoiceItem {
                    description: "Design system audit".into(),
                    hsn_sac: Some("SVC-01".into()),
                    quantity: 2.0,
                    unit_price: 450.0,
                    tax_rate: 8.5,
                },
                InvoiceItem {
                    description: "Implementation support".into(),
                    hsn_sac: None,
                    quantity: 1.5,
                    unit_price: 320.0,
                    tax_rate: 8.5,
                },
            ],
            notes: Some("Payable within 30 days.".into()),
            has_qr: false,
        }
    }

    #[test]
    fn renders_valid_pdf_bytes() {
        let pdf = build_invoice_pdf(&sample(), HashMap::new()).expect("compiles");
        assert!(pdf.starts_with(b"%PDF-"), "missing PDF header");
        assert!(pdf.len() > 1_000, "suspiciously small PDF: {}", pdf.len());
    }

    #[test]
    fn draws_qr_only_when_asset_is_present() {
        let mut invoice = sample();
        invoice.has_qr = true;
        let pdf = build_invoice_pdf(&invoice, HashMap::new()).expect("missing QR is tolerated");
        assert!(pdf.starts_with(b"%PDF-"));

        let svg = br#"<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="black"/></svg>"#;
        let pdf = build_invoice_pdf(
            &invoice,
            HashMap::from([("qr.svg".to_string(), svg.to_vec())]),
        )
        .expect("QR asset compiles");
        assert!(pdf.starts_with(b"%PDF-"));
    }

    #[test]
    fn rejects_empty_invoices() {
        let mut invoice = sample();
        invoice.items.clear();
        assert!(build_invoice_pdf(&invoice, HashMap::new()).is_err());
    }

    #[test]
    fn rejects_traversal_asset_paths() {
        let invoice = sample();
        let assets = HashMap::from([("../secret".to_string(), Vec::new())]);
        assert!(build_invoice_pdf(&invoice, assets).is_err());
    }

    #[test]
    fn renders_svg_preview_pages() {
        let pages = build_invoice_svg_pages(&sample(), HashMap::new()).expect("compiles svg");
        assert!(!pages.is_empty(), "expected at least one SVG page");
        assert!(pages[0].contains("<svg"), "expected SVG markup");
    }
}
