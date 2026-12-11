# E-Commerce Marketplace Data Platform

**Team:** Michael Amaya, Vanessa Quiroz, Jan Zika
**Course:** Azure + T-SQL Database Analysis
**Topic:** Sales performance, customer behavior, and trade route visualization for a large Brazilian e-commerce marketplace

**Database export (.bacpac, 49 MB):** [Download from GitHub Releases](https://github.com/jan-zika/marketplace-data-platform/releases/tag/v1.0)

---

## About the Dataset

Source: the Brazilian E-Commerce Public Dataset by Olist ([Kaggle](https://www.kaggle.com/datasets/olistbr/brazilian-ecommerce), CC BY-NC-SA 4.0), credited here as its license requires. It covers 2016–2018 with orders, customers, sellers, products, payments, and reviews across 11 tables and ~1.56 million rows.

| Table | Rows | Description |
|---|---|---|
| orders | 99,441 | Order headers with status and timestamps |
| order_items | 112,650 | Line items per order |
| order_payments | 103,886 | Payment method and installments |
| order_reviews | 99,224 | Customer review scores and comments |
| customers | 99,441 | Customer location data |
| sellers | 3,095 | Seller location data |
| products | 32,951 | Product dimensions and category |
| product_category_name_translation | 71 | Portuguese → English category names |
| geolocation | 1,000,163 | ZIP code lat/lng lookup |
| leads_qualified | 8,000 | Marketing qualified leads |
| leads_closed | 842 | Converted leads |

---

## Repository Structure

```
queries/
  01_queries_jan.sql         -- Sales & Revenue (Jan Zika)
  02_queries_michael.sql     -- Customer & Delivery (Michael Amaya)
  03_queries_vanessa.sql     -- Seller & Product Performance (Vanessa Quiroz)
  04_queries_bonus.sql       -- Geolocation analysis + vw_geo view (Jan Zika)
  verify_schema.sql          -- Schema verification (SQL Server)
  verify_schema_sqlite.sql   -- Schema verification (SQLite)

app/
  frontend/
    src/
      App.jsx                -- Root layout + state management (desktop and phone layouts)
      api.js                 -- Fetch wrappers (live backend or static JSON)
      theme.css              -- CSS variables (DF1 palette, dark theme) + phone rules
      useIsMobile.js         -- Breakpoint hook: below 1024 px the phone and tablet layout applies
      components/
        BrazilMap.jsx        -- Leaflet map: circles, route lines, tooltips
    public/
      cities.json            -- Pre-exported city data (513 KB, 1 674 cities; exported 2026-12-09)
      routes.json            -- Pre-exported route data (12.7 MB, 35 757 routes; exported 2026-12-09)
      favicon.*, logo/       -- DF1 brand kit favicons and the df1.io logo (header credit)
      _headers               -- Cache and security headers (Cloudflare and Netlify both read it)
    index.html
    package.json
    vite.config.js           -- Dev proxy: /api → localhost:8000
    .env.local.example       -- Documents VITE_API_URL for live backend mode

  backend/
    main.py                  -- FastAPI + pyodbc, /api/cities and /api/routes
    export_static.py         -- Writes cities.json and routes.json from the same functions
    check_exports.py         -- Checks both files against the base tables (fails on any difference)
    requirements.txt

  start.ps1                  -- PowerShell launcher (starts both services)

netlify.toml                 -- Netlify build config (base: app/frontend), live until the Cloudflare cutover
wrangler.jsonc               -- Cloudflare Worker (static assets only), prepared 2026-11-22
package.json                 -- Root tooling: pinned wrangler, build / dev:cf / deploy:cf scripts
```

---

## Analysis Goals

### Jan Zika — Sales & Revenue
- Revenue trend over time
- Most popular payment methods and average installment count
- States with highest average order value
- Product categories driving the most revenue

### Michael Amaya — Customer & Delivery Behavior
- On-time vs late delivery rate
- Customer review score distribution
- Repeat customer rate
- Order status breakdown

### Vanessa Quiroz — Seller & Product Performance
- Top-performing sellers by revenue
- Most popular product categories by volume
- Marketing lead conversion funnel
- Freight cost vs product weight correlation

### Bonus — Interactive Trade Route Map (Jan Zika)
- Interactive Leaflet map of Brazil with seller and buyer cities
- Seller → customer city routes with order counts, distances, and freight values
- `vw_geo`: reusable view that deduplicates geolocation and pre-computes seller-to-customer distance per order line (one row per item in `order_items`; join it on `order_id` and `order_item_id`)

---

## Interactive Map App

The `app/` folder contains a full-stack web app for exploring trade routes between cities.

### Features
- **Three view modes**: Seller (outgoing orders), Buyer (incoming orders), Both (combined GMV)
- **Four metric layers**: Order count, Order value (revenue/spend), Avg shipping distance, Avg freight cost
- **City circles** sized and colored by the active metric (log scale, blue → red gradient)
- **Route lines** between seller and buyer cities, thickness and color by active metric
- **City selection**: click cities on the map or search by name; multi-select supported
- **Show top routes** mode: displays the top N routes globally, independent of city selection
- **Left panel**: scrollable city tiles with per-city stats and individual deselect buttons
- **Resizable** panel/map split
- **Phones and tablets** (below 1024 px, rebuilt 2026-11-30): the app fills the screen and does not scroll as a
  page, so a drag always moves the map. Header, map, and a sheet at the bottom for the city panel (closed: one line
  with the selection; open: actions, search and city tiles, scrolling inside the sheet). View mode, metric and map
  theme are behind the menu button; the color scale is a chip on the map. Circles shrink with the zoom level so the
  country in view is not one blob, and the map frames the routes shown on every change of the selection. Controls
  are at least 44 px, text at least 12 px. Reason for the rebuild: the layout of 2026-11-22 was a scrolling page
  with the map in it, where the map and the page competed for the same drag, the country was cut off on opening
  and the circles merged.
- **The view is in the address** (`app/frontend/src/urlState.js`): `?view=seller|buyer|both`,
  `metric=count|value|distance|freight`, `cities=sao paulo|sp,rio de janeiro|rj`, `per=150` (routes per city),
  `top=50` (the country's top routes instead of cities), `theme=light`. A view can be linked and reloaded; the
  df1.io screenshots are captured from such addresses. Without parameters the app opens on the 150 largest routes
  of the largest seller city, framed to fit, so a visitor first sees routes and not a map of dots.
- **Log color scale** (2026-11-30): circle and route colors use the same log position as the circle sizes, and
  routes are scaled between the smallest and the largest route shown. On the earlier linear scale one city and one
  route took the top of the scale and everything else was the lowest blue. Stronger routes are drawn on top.
- **Branding:** DF1 palette, the DF1 brand kit favicon set and the df1.io logo linking to https://df1.io

### What the figures mean (corrected 2026-12-09)

All figures cover delivered orders whose customer and seller zip codes both have coordinates (109,661 order lines
in 96,002 orders on 2026-12-09). Order value is price plus freight, each order line counted once. Avg freight and
avg distance are averages per order line. Order count counts an order once per city or route; an order with
sellers in two cities counts for both seller cities and both routes. A city appears on the seller or buyer side
only if that side has at least 5 orders under one spelling of its name.

Correction of 2026-12-09: until then the three queries in `app/backend/main.py` joined `order_items` to `vw_geo`
again, although `vw_geo` already has one row per order line. An order with n lines was counted n times in order
value and weighted n times in the averages, and each line was paired with every seller of the order. The route
values added up to R$ 19,684,301.36 instead of R$ 15,346,765.47 (São Paulo as a seller city: R$ 4.11 million
instead of R$ 3.07 million). City order counts and coordinates did not change; avg distance and avg freight
changed for most cities; 2 route order counts changed and 2 routes were dropped (multi-seller orders where one
seller's zip code has no coordinates). The cause was in `vw_geo` itself: it had one row per order line but no line
number, and its comment said to join it on `order_id`. The view now carries `order_item_id` and its comment says to
join on `order_id` and `order_item_id`; the three queries read `vw_geo` joined to `order_items` on both keys, so the
view stays the one source of the map's geography. The example route query in `queries/04_queries_bonus.sql` is
corrected the same way. The submitted `queries/Final Project Code and Questions.sql` is left as submitted.
`app/backend/check_exports.py` rebuilds every city and route from the base tables without `vw_geo` and fails on any
difference.

### Live Demo

Served as static JSON (no backend required) by the Cloudflare Worker `marketplace-data-platform` since the cutover
of 2026-11-22 (see "Deploying to Cloudflare" below):
**[https://marketplace.df1.io](https://marketplace.df1.io)**

Deploys (manual, `npm run deploy:cf` from the Windows desktop):

- **2026-11-30 17:38 UTC**, Worker version `5f1c4de3`: the phone layout with the bottom sheet, the view in the
  address and the log color scale (commit `634517c`). Run by Jan from his terminal, because Claude Code's
  automatic safety check refuses a live deploy in an unattended session. Checked live the same day with
  df1-io's `.working/mkt/look.mjs` at 390x844 with touch (no sideways scroll, no control under 44 px, the sheet
  opens, top routes drawn, no console error) and `desktop.mjs` at 1440x900 (clear, search, view and metric
  switches, top routes, reload from the address, a malformed address falls back to defaults; no console error).
- **2026-12-11 00:23 UTC** (2026-12-10 19:23 ET), Worker version `0c78e68e`: the corrected `cities.json` and
  `routes.json` (see "What the figures mean"; PR 1, merge commit `a3bcc4e`). Run from an unattended desktop session
  after Jan's approval; `python app/backend/check_exports.py` printed OK before the deploy. Checked live the same
  day: `/`, `/cities.json` and `/routes.json` answer 200, the live `routes.json` is identical to the checked export
  (35,757 routes, values adding up to R$ 15,346,765.47). Still open: recapture the df1.io screenshots that show
  order value or freight.

---

## Running Locally

### Option A — Static JSON (no database needed)

The frontend reads pre-exported `cities.json` and `routes.json` from `app/frontend/public/`:

```bash
cd app/frontend
npm install
npm run dev
```

Open `http://localhost:5173`.

### Option B — Live backend (requires SQL Server connection)

1. Copy `.env.example` to `.env` in the project root and fill in your credentials:
   ```
   DB_SERVER=...
   DB_NAME=...
   DB_USER=...
   DB_PASSWORD=...
   ```
2. Copy `app/frontend/.env.local.example` to `app/frontend/.env.local` and uncomment `VITE_API_URL=http://localhost:8000`
3. Launch both services:
   ```powershell
   powershell -File app/start.ps1
   ```

Requires Python 3.11+, Node 18+, and [ODBC Driver 18 for SQL Server](https://learn.microsoft.com/en-us/sql/connect/odbc/download-odbc-driver-for-sql-server).

### Regenerating the static data

`app/backend/main.py` reads the local SQL Server database named by `LOCAL_DB_NAME` in `.env` (Windows
authentication). From the repo root, with the packages in `app/backend/requirements.txt` installed:

```bash
python app/backend/export_static.py   # writes app/frontend/public/cities.json and routes.json
python app/backend/check_exports.py   # compares every city and route with the base tables; exit code 1 on any difference
```

Run the check after every export and before every deploy of new data.

---

## Database Setup

The full database is available as a `.bacpac` export (49 MB) in the [GitHub Releases](../../releases). Import it into SQL Server or Azure SQL using SSMS: **Tasks → Import Data-tier Application**.

The v1.0 export predates the 2026-12-09 correction: its `vw_geo` has no `order_item_id`, and the app's queries need
that column. After importing, run the `CREATE OR ALTER VIEW vw_geo` batch from `queries/04_queries_bonus.sql` once
(it changes only the view, no data). Running `queries/Final Project Code and Questions.sql` (the file as submitted)
redefines `vw_geo` without that column, so rerun the batch from `04_queries_bonus.sql` after it.

For local development the app also works without any database — see Option A above.

---

## Deploying to Netlify

The repo includes a `netlify.toml` at the root. Connect the repo in Netlify and it will automatically build from `app/frontend/` and publish `dist/`.

No environment variables are needed for static JSON mode. To point at a live API, set `VITE_API_URL` in Netlify's environment settings.

---

## Deploying to Cloudflare (prepared and cut over 2026-11-22)

The site can move from Netlify to a Cloudflare Worker named `marketplace-data-platform` that serves the Vite build
as static assets (free plan; static asset requests are free and do not count as Worker requests). Config:
`wrangler.jsonc`; tooling: the root `package.json` (wrangler 4.125.0, pinned, with `package-lock.json`).

What `netlify.toml` does and where it goes:

| Netlify | Cloudflare |
|---|---|
| Build in `app/frontend`, publish `dist` | `npm run build` at the repo root; `assets.directory` is `./app/frontend/dist` |
| 301 `olist-db.df1.io/*` to `marketplace.df1.io/:splat` | A Redirect Rule in the `df1.io` zone (cutover step 4). A host-based redirect cannot live in the Worker without running its script on every request, because static assets are served before the script. |
| 301 `olist-db.janzika.com/*` to `marketplace.df1.io/:splat` | Already a Cloudflare rule in the `janzika.com` zone (it points at `olist-db.df1.io`); optionally point it straight at `marketplace.df1.io` |
| No functions, proxies, custom headers or SPA fallback | None needed: no Worker script and no `run_worker_first`; unknown paths return 404 as on Netlify. `app/frontend/public/_headers` adds a one-year cache for the content-hashed `/assets/*` files. |

Check locally (no Cloudflare account needed), from the repo root:

```bash
npm ci            # installs wrangler
npm run dev:cf    # builds the app, then runs wrangler dev on http://localhost:8787
```

Expect `/`, `/cities.json`, `/routes.json` and `/favicon.svg` to answer 200, an unknown path 404, and `/assets/*` to
carry `Cache-Control: public, max-age=31536000, immutable`.

Cutover (needs `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in the environment; nothing deploys from GitHub):

1. **Deploy:** `npm run deploy:cf`. With `workers_dev: false` and no routes, the Worker is not reachable yet.
2. **Free the hostname:** Cloudflare dashboard, zone `df1.io`, DNS: delete the DNS-only CNAME `marketplace` that
   points to Netlify. The site is offline from here until step 3 finishes (about a minute).
3. **Attach the domain:** add `"routes": [{ "pattern": "marketplace.df1.io", "custom_domain": true }]` to
   `wrangler.jsonc` and run `npm run deploy:cf` again; Cloudflare creates the DNS record and the certificate.
4. **Old hostname:** zone `df1.io`: replace the CNAME `olist-db` (to Netlify) with a proxied placeholder record
   (`AAAA olist-db 100::`, proxied). Then Rules, Redirect Rules, new rule: hostname equals `olist-db.df1.io`, dynamic
   redirect to `concat("https://marketplace.df1.io", http.request.uri.path)`, status 301, preserve query string.
5. **Verify:** `curl -sI https://marketplace.df1.io/` answers 200 with `server: cloudflare`;
   `curl -sI https://olist-db.df1.io/x` and `curl -sI https://olist-db.janzika.com/x` answer 301 to
   `https://marketplace.df1.io/x`; the map loads on a phone and on a desktop. Then update the ops registry entry
   (`jan-zika/ops`, `src/shared/registry.ts`: platform and console link) and `docs/infrastructure/README.md` in
   `jan-zika/df1-io`.
6. **Retire Netlify:** after a week without problems, delete the Netlify site `marketplace-data-platform`, then
   remove `netlify.toml` from the repo.
