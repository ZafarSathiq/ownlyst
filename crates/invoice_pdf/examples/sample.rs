//! Renders a sample invoice to `invoice-sample.pdf` for manual inspection:
//! `cargo run --example sample`.

use invoice_pdf::{build_invoice_pdf, InvoiceData, InvoiceItem};
use std::collections::HashMap;

fn main() {
    let invoice = InvoiceData {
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
    };

    let pdf = build_invoice_pdf(&invoice, HashMap::new()).expect("invoice compiles");
    std::fs::write("invoice-sample.pdf", &pdf).expect("write sample");
    println!("wrote invoice-sample.pdf ({} bytes)", pdf.len());
}
