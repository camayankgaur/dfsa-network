# DFSA Network Explorer

An interactive network map of the **DFSA Public Register**: firms, Authorised Individuals, funds, passported funds, prohibited and restricted individuals, and the relationships between them. You search for an entity to place a seed, then **explode** it hop by hop. A firm opens into its officers and funds, and each officer opens into every other firm where they hold or held a function. The layout recalculates automatically as you go.

It is a static site with no server and no build step, ready for GitHub Pages. A scheduled GitHub Action refreshes the dataset from the register each week.

> **Data notice.** Data comes from the public DFSA Register (https://www.dfsa.ae/public-register/) and is shown for research and visualisation only. It is not an official record. Derived links (shared officers, shared addresses) are inferred and can be wrong. Always check the official entry, which each node links to.

---

## Quick start

```bash
npm ci               # installs cheerio (used only by the scraper)
npm run build        # copies public/ → docs/ and writes data/manifest.json
npm run serve        # serves docs/ at http://localhost:3000
```

The repo ships with **`public/data/dfsa-sample.json`**, a fictitious, interconnected sample dataset. It includes firms sharing directors and compliance officers, an umbrella fund with sub-funds, passported funds with appointed agents, and a prohibited individual linked by reference number. The app works with it straight away. Every sample entity is invented, uses reference numbers that don't exist on the register (F9…, I9…, C9…), and the UI labels the dataset as sample data.

> Opening `index.html` straight from disk won't load the data, because browsers block `fetch()` on `file://`. Use `npm run serve` or any static server.

## Deploy to GitHub Pages

1. Push this repository to GitHub.
2. Go to **Settings › Pages › Build and deployment › Deploy from a branch**, and choose **`main` / `/docs`**.
3. Go to **Settings › Actions › General › Workflow permissions** and choose **Read and write permissions**, so the update workflow can commit data.
4. Go to **Actions › Update DFSA register data › Run workflow**, and enter **limit = 5** for a first test run. It fetches 5 profiles per category and uploads the result as a workflow artifact without committing anything. Download that artifact and check the parsed output (see *Tuning the scraper* below).
5. Run the workflow again with **limit left blank**. This fetches the whole register, writes `public/data/dfsa-graph.json`, rebuilds `docs/` and commits. After that it runs every **Monday at 01:23 UTC** (05:23 Dubai).

The site is served at `https://<user>.github.io/<repo>/`. All paths are relative, so it also works under a custom domain or a sub-path.

## How the data pipeline works

```
dfsa.ae public register ──▶ scripts/fetch-dfsa.mjs ──▶ .cache/dfsa-raw.json (raw records)
                                                         │
                         public/js/dfsa-normalize.js ◀───┘  (same code runs in the browser)
                                                         │
                         public/data/dfsa-graph.json ◀───┘ ──▶ scripts/build.mjs ──▶ docs/
```

- **Discovery.** The register's listings stop at page 100 (1,000 results), and the default view hides withdrawn records. Keyword search matches reference numbers, so the scraper searches by reference prefix (`F0…`, `I0…`, `C0…`) and splits a prefix into ten narrower ones whenever it hits the cap. This covers the whole register: about 2,100 firms, 11,000 individuals and 420 funds, including withdrawn ones.
- **Profiles opened.** The scraper opens every firm, fund and passported-fund page, and the pages of **current** individuals (about 4,200). Withdrawn individuals are recorded from the listing, and their links to firms come from each firm's Individuals tab. Tick **all_individuals** when you run the workflow (or pass `--all-individuals`) to open their pages as well. That adds about 7,000 pages and roughly 2½ hours.
- **Politeness.** It checks `robots.txt` first and sends one request at a time, 1.5 s apart by default, with jitter. It backs off exponentially on 429 and 5xx responses, honours `Retry-After`, and sends a User-Agent that names the repository. It caches pages, so a failed run resumes where it stopped.
- **Parsing** (`scripts/lib/parse.mjs`). The register pages are label/value blocks ("DFSA Reference Number" → `F006541`) plus simple tables. The parsers read the visible text lines first, which keeps them working through cosmetic markup changes, then use `<table>` rows and links where they exist.
- **Normalising** (`public/js/dfsa-normalize.js`). This turns raw records into graph nodes and edges, merges duplicates, resolves fund managers and appointed agents by reference number or name, and computes the derived links.
- **Safety checks.** If fewer than 50 firms are parsed, which usually means the site changed, the run fails and does **not** overwrite the live dataset. The previous file is kept as `dfsa-graph.previous.json`. A summary of every run appears on the Actions page.

A default full run is about 8,000 pages, roughly 3 hours at the default 1.2 s delay. The workflow timeout is 5½ hours.

### Scraper options

```bash
node scripts/fetch-dfsa.mjs --limit 5 --debug-html      # test run; saves raw HTML to .cache/debug/
node scripts/fetch-dfsa.mjs --only firm,passported_fund # some categories only
node scripts/fetch-dfsa.mjs --skip-individuals          # faster; roles then lack function names
node scripts/fetch-dfsa.mjs --delay 2500 --cache-hours 20
```

### Tuning the scraper

The parsers were checked against the live register in December 2026, and `test/fixtures/live-*.html` reproduces that markup:

- **Listings** paginate at `<listing>?page=N`, 10 entries per page. The browser shows them as infinite scroll. Each row is an `a.table-row` holding `.col` cells, and on the firms listing the last cell is the firm type (Authorised Firms, DNFBP, …).
- **Firm pages** have three tab panes: `#firms` (details, then the list of financial services), `#individuals` (name · reference · type · effective date · withdrawal date) and `#regulatory` (title · category · date). Notices are read **only** from `#regulatory`, never from the site menus.
- **Individual pages** have one block per firm in `#individuals` (Firm Name, Individual type, Functions, Effective Date, Withdrawal Date), plus a `#firms` table of references. Functions are matched to firms **by firm name**, because the two lists come in different orders.
- **Fund pages** have a details pane (Fund Type = Public / Exempt / QIF, "Fund Manager Name - F001118", Jurisdiction) and a pane listing sub-funds or the umbrella fund.
- **Prohibited / restricted list**: each entry is an `a.table-row` with three cells (date `dd-mm-yyyy`, name, Ongoing/Past). It links to the decision-notice PDF and has no profile page.

If the DFSA changes its pages:

1. Run `npm run fetch:test`, which fetches 5 profiles per category and saves the HTML to `.cache/debug/`.
2. Check `.cache/dfsa-raw.json`.
3. Adjust `scripts/lib/parse.mjs`: the `LABELS` list and the `parse*Live` functions.
4. Add the new page to `test/fixtures/` and run `npm test`.

## Data model (`dfsa-graph.json`)

```jsonc
{
  "schema": "dfsa-graph/1",
  "lastUpdated": "2026-12-07T03:10:00Z",
  "source": "https://www.dfsa.ae/public-register/",
  "sample": false,
  "counts": { "firm": 0, "individual": 0, "...": 0 },
  "nodes": [ /* see below */ ],
  "edges": [ /* see below */ ]
}
```

| Node `type` | Key fields |
|---|---|
| `firm` | `ref` (F…), `name`, `tradingName`, `firmType` (Authorised Firm · Registered Auditor · DNFBP · Authorised Market Institution · External entity), `legalStatus`, `licensedOn`, `address`, `endorsements[]`, `activities[]`, `status`, `url` |
| `individual` | `ref` (I…), `name`, `status` (Authorised / Withdrawn), `restriction`, `url` |
| `fund` | `ref` (C…, sub-funds C…A), `name`, `fundType` (Registered Fund · Sub Fund · Passported Fund), `category` (Public · Exempt · Qualified Investor Fund), `passported`, `domestic`, `domicile`, `passportedTo[]`, `publicPrivate`, `url` |
| `prohibited` | `name`, `status` (Prohibited / Restricted), `restriction`, `decisionRef`, `date`, `pendingReview`, `individualRef` |
| `notice` | `name`, `noticeKind` (Waiver · Modification · Regulatory Action), `date`, `url` |

Firms named on the register but not regulated by the DFSA, such as external fund managers and appointed agents, become `firm` nodes with `external: true` and ids like `X-<slug>`.

| Edge `type` | Direction | Notes |
|---|---|---|
| `HOLDS_ROLE_AT` | Individual → Firm | `functions[]` (Licensed Director, Senior Executive Officer, Finance Officer, Compliance Officer, MLRO, Senior Manager, Licensed Partner, Audit Principal), `status` current/withdrawn, `from`, `to` |
| `MANAGES_FUND` | Firm → Fund | |
| `HAS_SUB_FUND` | Umbrella → Sub-fund | from the register, or inferred from `C000123A` → `C000123` |
| `APPOINTED_AGENT` | Firm → Passported fund | |
| `RELATED_ENTITY` | varies | `basis`: `notice` (firm → notice), `register reference` (prohibited → individual, **only** when the reference number matches), `decision notice`, or `shared officers` (firm ↔ firm, derived: `count`, `current`, `via[]`) |
| `SHARED_ADDRESS` | Firm ↔ Firm | derived from normalised registered addresses. Groups larger than 8 firms, such as business-centre addresses, are skipped. |

Derived edges are recomputed whenever data is loaded, so imported data gets them too.

**Prohibited and restricted individuals** are linked to an individual record **only by DFSA reference number**, never by name alone. A name match is not good enough evidence to connect a named person to a prohibition.

## Loading your own data in the app

Use **Data › Load file** or **Data › Paste records**. The app accepts:

- a `dfsa-graph.json` file (for example one downloaded from another deployment);
- raw records: `{ "firms": [...], "individuals": [...], "funds": [...], "passportedFunds": [...], "prohibited": [...] }`. See `public/data/examples/raw-records-example.json`;
- a CSV export. Each row can be an entity and/or a role. Recognised columns are `type, ref, name, firm_ref, firm_name, functions, status, effective_date, withdrawal_date, address, firm_type, legal_status, endorsements, fund_manager, appointed_agent, parent_ref, fund_category`. Use `;` to separate several functions. See `public/data/examples/register-export-example.csv`.

Uploaded data stays in your browser (in localStorage when it fits). Choose **Data › Use published register data** to switch back.

## Excel export

There are two ways to get the data into Excel:

1. **Full register workbook.** Choose **Data › Download full register workbook (.xlsx)** in the app, or open `https://<user>.github.io/<repo>/data/dfsa-register.xlsx` directly.
   - It is rebuilt by `npm run build` every time the dataset refreshes, including the weekly GitHub Action.
   - Sheets: About · Firms · Individuals · Roles · Funds · Prohibited-Restricted · Notices · Bridges · Shared officers (derived) · Shared address (derived).
   - Every sheet has a frozen header and filters. Dates are real Excel dates, withdrawn rows are greyed out, and each row links to its official register entry or decision notice.
2. **Export current view to Excel** (**Data** menu). This saves exactly what is on the canvas, with your filters applied, as an *Entities* sheet and a *Relationships* sheet, plus an *About* sheet that records the filters. It runs in the browser and loads the SheetJS library from jsDelivr the first time you use it.

From the command line:

```bash
npm run excel                                   # live dataset (or sample) → docs/data/dfsa-register.xlsx
node scripts/export-excel.mjs my-graph.json out.xlsx
```

## Using the explorer

| Action | How |
|---|---|
| Seed | Search by name, trading name or reference (`/` to focus). **Enter** adds the entity; **Shift+Enter** adds it and explodes it. A link such as `…/#F006541` opens straight on that entity. |
| Explode | Double-click a node, click its mint **+N** badge, or press **E**. Firms show officers, funds and notices; individuals show every firm (current and historical); funds show their manager, agent, umbrella and sub-funds. Asks first when there are more than 40 new connections. |
| Related firms | **R**, or the button in the panel: firms that share officers or a registered address. |
| Collapse | **X**, or the **−** badge. Folds a branch without losing it. |
| Bridges | **B**, or the toolbar button: highlights individuals at 2+ firms and firms linked to other firms, and lists the most connected in the whole dataset. |
| Shortest path | **P** then click two nodes, or select one node and **Shift+click** another. Uses only real register links, not derived ones, and respects filters. |
| Filters | Role types (with presets such as *Directors & SEO* or *Hide Compliance / MLRO*), withdrawn on/off, firm type, endorsements, node types, derived links. The layout recalculates on every change. |
| Layouts | **1** Organic (force-directed, drag to pin), **2** Tree, **3** Radial around the focused node. **F** fits the view, **G** centres it, **L** re-runs the layout. |
| Export | **Data ›** view as JSON, SVG or PNG (each image carries a source line), or the full dataset. |
| Undo | **Ctrl+Z / Ctrl+Shift+Z** |

## Responsible use

- **Terms of use.** Read the DFSA website's terms of use before you schedule the scraper, keep the request delay generous, and credit the DFSA wherever the output appears. The scraper respects `robots.txt` (the public-register paths are not disallowed at the time of writing).
- **Personal data.** The register lists named individuals. A GitHub Pages site is public even when the repository is private, unless your organisation uses GitHub Enterprise Cloud's access-controlled Pages. Think about whether a public, cross-referenced copy of individuals' roles suits your purpose, and about your DIFC Data Protection Law obligations. If not, run the explorer locally or behind access control.
- **Accuracy.** Register pages change and parsers can misread them, and derived links are inferences. The app says so in its footer and links every node to its official entry. Keep it that way if you change the UI.

## Repository layout

```
public/                     ← site source (edit here)
  index.html  css/app.css  js/app.js
  js/dfsa-normalize.js      ← shared normaliser (browser + Node)
  data/dfsa-sample.json     ← fictitious sample (npm run sample regenerates it)
  data/dfsa-graph.json      ← live dataset (written by the workflow)
  data/examples/            ← raw-record and CSV import examples
docs/                       ← built site served by GitHub Pages (generated)
scripts/
  fetch-dfsa.mjs            ← register scraper
  lib/parse.mjs  lib/http.mjs  lib/normalize.mjs
  build.mjs  validate-graph.mjs  make-sample.mjs
test/                       ← parser and normaliser tests (npm test)
.github/workflows/
  update-dfsa-data.yml      ← weekly refresh + manual dispatch
  ci.yml                    ← tests on push / PR
```
