#let inv = json.decode(sys.inputs.invoice)
#let cur = inv.currency_symbol
#let has-notes = inv.notes != none and inv.notes != ""

// Sora for the document, Inter as a glyph fallback.
#set page(
  paper: "a4",
  fill: white,
  margin: (x: 18mm, top: 16mm, bottom: 18mm),
  footer: [
    #set text(size: 7pt, fill: rgb("#9ca3af"))
    #grid(
      columns: (1fr, auto),
      [Generated locally with Ownlyst],
      [#inv.invoice_number],
    )
  ],
)
#set text(font: ("Sora", "Inter"), size: 9.5pt, fill: rgb("#111827"), lang: "en")
#set par(leading: 0.62em)

#let ink = rgb("#111827")
#let muted = rgb("#6b7280")
#let rule = rgb("#e5e7eb")
#let accent = rgb("#0f766e")
#let zebra = rgb("#f8fafc")

#let group-whole(digits) = {
  let len = digits.len()
  if len <= 3 {
    digits
  } else {
    group-whole(digits.slice(0, len - 3)) + "," + digits.slice(len - 3)
  }
}

#let fixed(value) = {
  let rounded = calc.round(value, digits: 2)
  let parts = str(rounded).split(".")
  let whole = group-whole(parts.at(0))
  let decimals = if parts.len() > 1 { parts.at(1) } else { "" }
  if decimals.len() == 0 {
    whole + ".00"
  } else if decimals.len() == 1 {
    whole + "." + decimals + "0"
  } else {
    whole + "." + decimals
  }
}

#let money(value) = cur + fixed(value)

#let percent(value) = fixed(value) + "%"

// ---------------------------------------------------------------- header
#grid(
  columns: (1fr, auto),
  column-gutter: 14mm,
  [
    #text(size: 15pt, weight: "bold")[#inv.seller_name] \
    #v(1.5mm)
    #if inv.seller_tax_id != none [
      #text(size: 8pt, fill: muted)[Tax ID · #inv.seller_tax_id] \
    ]
    #text(size: 8pt, fill: muted)[#inv.seller_address]
  ],
  align(right)[
    #text(size: 23pt, weight: "bold", tracking: 0.04em, fill: accent)[INVOICE] \
    #v(2.5mm)
    #grid(
      columns: (auto, auto),
      column-gutter: 6mm,
      row-gutter: 1.2mm,
      align: (left, right),
      text(size: 8pt, fill: muted)[Number],
      text(size: 8pt, weight: "bold")[#inv.invoice_number],
      text(size: 8pt, fill: muted)[Issued],
      text(size: 8pt)[#inv.issue_date],
      text(size: 8pt, fill: muted)[Due],
      text(size: 8pt)[#inv.due_date],
    )
  ],
)

#v(7mm)
#line(length: 100%, stroke: 0.6pt + rule)
#v(6mm)

// ------------------------------------------------------- bill to + QR
#grid(
  columns: (1fr, auto),
  column-gutter: 12mm,
  align: (left, right),
  [
    #text(size: 7.5pt, weight: "bold", tracking: 0.08em, fill: muted)[BILL TO] \
    #v(2mm)
    #text(size: 11pt, weight: "bold")[#inv.buyer_name] \
    #if inv.buyer_tax_id != none [
      #text(size: 8pt, fill: muted)[Tax ID · #inv.buyer_tax_id] \
    ]
    #text(size: 8pt, fill: muted)[#inv.buyer_address]
  ],
  if inv.has_qr {
    image("qr.svg", width: 24mm)
  },
)

#v(9mm)

// ---------------------------------------------------------- line items
#let totals = {
  let subtotal = 0.0
  let tax-total = 0.0
  let rows = ()
  for item in inv.items {
    let base = item.quantity * item.unit_price
    let tax = base * item.tax_rate / 100.0
    subtotal += base
    tax-total += tax
    rows.push((
      [#item.description],
      [#if item.hsn_sac != none { item.hsn_sac } else { "—" }],
      [#fixed(item.quantity)],
      [#money(item.unit_price)],
      [#percent(item.tax_rate)],
      [#money(base + tax)],
    ))
  }
  (rows: rows, subtotal: subtotal, tax: tax-total)
}

#show table.cell: set block(breakable: false)

#table(
  columns: (1fr, 20mm, 14mm, 24mm, 14mm, 26mm),
  inset: (x: 2.5mm, y: 2.6mm),
  stroke: none,
  align: (left, left, right, right, right, right),
  fill: (column, row) => if calc.rem(row, 2) == 1 { zebra } else { white },
  table.header(
    ..(
      "Description",
      "HSN/SAC",
      "Qty",
      "Rate",
      "Tax",
      "Amount",
    ).map(label => table.cell(
      fill: ink,
      inset: (x: 2.5mm, y: 2.6mm),
      text(size: 7.5pt, weight: "bold", fill: white, tracking: 0.04em, upper(label)),
    )),
  ),
  ..totals.rows.flatten(),
)

#v(6mm)

// -------------------------------------------------------------- totals
#block(breakable: false)[
  #grid(
    columns: (1fr, auto),
    column-gutter: 10mm,
    [
      #if has-notes [
        #text(size: 7.5pt, weight: "bold", tracking: 0.08em, fill: muted)[NOTES] \
        #v(1.5mm)
        #text(size: 8.5pt, fill: muted)[#inv.notes]
      ]
    ],
    align(right)[
      #box(width: 62mm)[
        #grid(
          columns: (1fr, auto),
          column-gutter: 8mm,
          row-gutter: 2.4mm,
          align: (left, right),
          [Subtotal], [#money(totals.subtotal)],
          [Tax], [#money(totals.tax)],
          grid.hline(start: 0, end: 2, stroke: 0.6pt + rgb("#d1d5db")),
          [*Total*], [*#money(totals.subtotal + totals.tax)*],
        )
      ]
    ],
  )
]
