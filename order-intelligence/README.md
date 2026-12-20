# WOLF Order Intelligence — public demo

Live: `/order-intelligence/` · Product page: `/buy/order-intelligence/`

This folder is the **public interactive demo** only:

- `app.js`, `i18n.js`, `styles.css` — the same interface as the installed product.
- `engine.js` — the browser port of the Revenue Shield rules and product matching. A parity
  test in the private product repository runs the same orders through the installed (Python)
  engine and this file and compares every finding and amount.
- `demo-adapter.js` — replaces the local server with synthetic data stored in your browser
  (`localStorage`). There is no server, no network call and no OCR in the demo.
- `demo-data.js` — synthetic sample orders that were **read in advance by the installed
  engine** (text PDFs, an Excel file, a CSV, a saved email and one scanned image). The browser
  itself only reads CSV files you import.
- `samples/` — the synthetic sample files (invented companies, products and prices).

Not in this repository: the installable application, its document readers and OCR worker,
the database layer, the release ZIP, audit material and any customer data. Those are delivered
privately to licensed buyers.

© 2026 WOLF Solutions. Published for evaluation. No licence to copy, modify or redistribute
this code is granted.
