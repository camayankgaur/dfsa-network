# DIFC Public Register records

Files in this folder are merged into the published network (and the DIFC / combined Excel
workbooks) every time the site is built — on each push and by the weekly workflow.

Put any of these here (any file name; `.json`, `.csv`, `.txt`):

* **Capture-tool exports** — `difc-records-YYYY-MM-DD.json` from the DIFC capture bookmarklet
  (open the explorer › Data › *DIFC capture tool*). Recommended: it records full company pages,
  including directors, shareholders, secretaries and former officers.
* **Pasted page text** — open a company page on difc.com, select all (Ctrl/Cmd+A), copy, and save
  the text as a `.txt` file. Several pages can go in one file.
* **CSV** — one row per entity. Recognised columns: `registered_number, name, status, category,
  type_of_license, legal_structure, trading_name, date_of_registration, date_of_dissolution,
  address, activities, directors, secretaries, shareholders, former_directors, officers, dfsa_ref`.
  Lists are separated with `;`. `officers` takes `Name (Role)` items. `dfsa_ref` (e.g. `F001234`)
  links the entity to its DFSA firm when the names differ.
  See `public/data/examples/difc-records-example.csv`.

The same record can appear in several files: entries are merged by registered number and a full
company page wins over a listing card.

Why no automatic scraper? The DIFC register page loads its data from `difc.com/api/…`, which the
site's robots.txt asks crawlers not to access, so this project does not crawl it. The capture tool
only records what you open in your own browser.
