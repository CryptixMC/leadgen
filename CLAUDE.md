# CLAUDE.md

This file provides guidance to Claude Code when working with code in this repository.

## Project Overview

Internal lead generation and CRM tool for Liam Nicholson Business Tech Consulting.
Pulls small business leads from Google Places API + Yelp, scores them automatically,
and presents them in a SvelteKit dashboard. Includes AI-powered email generation via
Gemini and outreach tracking.

Goal: ranked, actionable cold outreach leads with zero manual data entry.

---

## Commands

```bash
# Install dependencies
npm install

# Run dev server (SvelteKit on :5173)
npm run dev

# Type-check
npm run check

# Build for production
npm run build
```

---

## Repo Structure

```
leadgen/
├── src/
│   ├── lib/
│   │   ├── api.ts                  # client-side fetch wrappers + Lead/Client types
│   │   ├── supabase.js             # Supabase browser client (SSR-safe, null during SSR)
│   │   ├── emailTemplates.ts       # email template definitions
│   │   ├── index.ts                # barrel export
│   │   ├── assets/                 # static images/icons
│   │   ├── components/             # shared Svelte components
│   │   │   ├── LeadsTable.svelte   # List view — table + mobile card list, sorting, checkboxes
│   │   │   ├── LeadsKanban.svelte  # Kanban view — drag-and-drop status board
│   │   │   └── LeadsMap.svelte     # Map view — Leaflet pins, route planning, lasso/click select
│   │   └── server/                 # server-only modules (never imported client-side)
│   │       ├── auth.ts             # JWT validation helper
│   │       ├── db.ts               # Supabase admin client singleton
│   │       ├── enrichment.ts       # enrichment pipeline (PageSpeed, Yelp, DuckDuckGo)
│   │       ├── scraper.ts          # Google Places API scraper
│   │       ├── scoring.ts          # lead scoring — single source of truth
│   │       ├── email.ts            # Nodemailer setup
│   │       ├── gemini.ts           # Gemini AI email draft generation
│   │       ├── utils.ts            # URL validation helpers
│   │       ├── leadOperations.ts   # shared lead business logic (HTTP routes + MCP tools)
│   │       ├── clientOperations.ts # shared client query logic
│   │       └── mcpTools.ts         # MCP tool registrations
│   ├── routes/
│   │   ├── +layout.server.ts       # auth guard — redirects to /login if no session
│   │   ├── +layout.svelte          # nav + global styles
│   │   ├── +page.svelte            # Leads hub — shared filters/selection/bulk actions, renders
│   │   │                           # List/Kanban/Map view via `?view=` (list|kanban|map)
│   │   ├── +page.ts                # load leads on mount
│   │   ├── api/                    # SvelteKit API routes (server-only)
│   │   │   ├── health/             # GET /api/health — no auth required
│   │   │   ├── leads/              # GET/POST /api/leads, batch DELETE
│   │   │   │   ├── [id]/           # GET/PATCH/DELETE /api/leads/[id]
│   │   │   │   │   ├── enrich/     # POST — run enrichment pipeline
│   │   │   │   │   ├── generate-email/  # POST — Gemini draft
│   │   │   │   │   └── send-email/ # POST — send via SMTP
│   │   │   │   ├── export/         # GET — TSV download
│   │   │   │   ├── geocode-missing/# POST — fill missing lat/lng
│   │   │   │   └── rescore/        # POST — re-enrich + rescore all
│   │   │   ├── scrapes/            # POST /api/scrapes — trigger Places scrape
│   │   │   └── mcp/                # GET/POST/DELETE /api/mcp — remote MCP server
│   │   ├── leads/[id]/             # lead detail page, status/notes/edit-lead editing
│   │   ├── clients/                # clients list + individual client pages
│   │   ├── map/                    # redirects to /?view=map (old bookmark compatibility)
│   │   ├── analytics/              # dashboard stats + charts
│   │   ├── pipeline/               # redirects to /?view=kanban (old bookmark compatibility)
│   │   ├── scraper/                # UI to trigger scrapes
│   │   └── login/                  # Supabase email/password sign-in
│   └── app.html                    # root HTML template
├── supabase/
│   └── migrations/                 # SQL migrations (apply in filename order)
├── static/                         # public assets
├── .claude/                        # Claude Code config
│   ├── skills/run-lead-generator/  # skill: start + smoke-test the app
│   └── settings.json               # project-level Claude permissions
├── .mcp.json                       # MCP servers (root-level — required by Claude Code)
├── .env.example                    # env var template
├── flake.nix                       # Nix dev shell (Node.js 22)
├── package.json
├── svelte.config.js
├── vite.config.ts
└── tsconfig.json
```

---

## Stack

| Layer | Tool | Notes |
|---|---|---|
| Database | Supabase (Postgres) | Hosted, free tier |
| App | SvelteKit (Svelte 5 + TypeScript) | Hosted on Vercel |
| Scraping | Google Places API | Text + nearby search, page-token pagination |
| Enrichment | Google PageSpeed Insights + Yelp Fusion + DuckDuckGo | |
| Email | Nodemailer (Proton Mail SMTP) | smtp.proton.me:587, no Bridge needed |
| AI | Gemini 2.0 Flash | Email draft generation |

---

## Authentication

All `/api/*` routes (except `/api/health`) require a `Bearer` token validated in
`src/lib/server/auth.ts` against Supabase.

Frontend flow: `+layout.server.ts` reads the `sb_access_token` cookie on every SSR load
and redirects to `/login` if absent. Client-side calls use `getClientToken()` from
`src/lib/api.ts` to read the cookie.

The Supabase browser client in `src/lib/supabase.js` returns `null` during SSR —
never call it in server modules.

---

## Database Schema

### `leads`

```sql
id                   uuid primary key
business_name        text
address              text
phone                text
website_url          text nullable
google_place_id      text unique
google_rating        float
review_count         int
has_gbp              boolean        -- has Google Business Profile
has_website          boolean
has_https            boolean
pagespeed_mobile     int            -- 0–100
pagespeed_desktop    int            -- 0–100
pagespeed_seo        int            -- 0–100
pagespeed_best_practices int        -- 0–100
mobile_friendly      boolean
website_inferred     boolean        -- true if URL was discovered, not from GBP
website_screenshot   text nullable  -- base64 data URI from PageSpeed final-screenshot
email                text nullable
email_unverified     boolean        -- true if email came from the Google-search-results scrape fallback (no LLM), not a direct page fetch
possible_bad_fit     boolean        -- true if leads' emails/domains/names suggest a franchise or multi-location chain
bad_fit_reason       text nullable  -- human-readable reason set alongside possible_bad_fit
contact_flagged      boolean        -- broader "contact may be inaccurate" flag (superset of email_unverified)
contact_flag_reason  text nullable  -- human-readable reason set alongside contact_flagged
site_age_estimate    text
also_on_yelp         boolean
yelp_url             text nullable
facebook_url         text nullable
instagram_url        text nullable
twitter_url          text nullable
linkedin_url         text nullable
tiktok_url           text nullable
youtube_url          text nullable
latitude             float nullable
longitude            float nullable
lead_score           int            -- 0–100, higher = better prospect
priority             text           -- 'high' | 'medium' | 'low'
status               text           -- 'cold' | 'contacted' | 'proposal' | 'closed_won' | 'closed_lost'
notes                text nullable
created_at           timestamptz
last_updated         timestamptz
```

### `clients`

```sql
id               uuid primary key
lead_id          uuid references leads(id) on delete set null
business_name    text
contact_name     text
phone            text
email            text
address          text
service_website  boolean
service_tools    boolean
service_hosting  boolean
mrr              numeric(8,2)
project_value    numeric(8,2)
contract_start   date
notes            text
created_at       timestamptz
```

### `contact_events`

```sql
id         uuid primary key
lead_id    uuid references leads(id) on delete cascade
type       text
notes      text
created_at timestamptz
```

---

## Lead Scoring Logic

Score is 0–100, capped. Higher = stronger prospect. Source: `src/lib/server/scoring.ts`.

| Signal | Points |
|---|---|
| No website at all | +40 |
| Website inferred (discovered, not from GBP) | +20 |
| Website fails mobile (`mobile_friendly == false`) | +20 |
| PageSpeed mobile 0–24 | +20 |
| PageSpeed mobile 25–49 | +15 |
| PageSpeed mobile 50–74 | +5 |
| PageSpeed SEO < 50 | +10 |
| PageSpeed SEO 50–79 | +5 |
| PageSpeed best practices < 50 | +10 |
| PageSpeed best practices 50–79 | +5 |
| No HTTPS | +10 |
| Review count under 10 | +10 |
| Not on Yelp (only when `has_gbp` is true) | +5 |

Priority:
- Score 45+ → `high`
- Score 30–44 → `medium`
- Score < 30 → `low`

---

## Enrichment Pipeline

`runEnrichment()` in `src/lib/server/enrichment.ts`:

1. **URL cleanup** — strips social media URLs and follows redirects to detect aggregator landing pages. Helpers in `utils.ts`.
2. **Website discovery** — if no valid URL, DuckDuckGo-searches `"business name" "city"` and takes the first non-directory, non-social result. Sets `website_inferred = true`.
3. **PageSpeed** — mobile + desktop performance, SEO, best-practices; extracts `final-screenshot` base64. All `category` params must be requested explicitly.
4. **Homepage scrape** — extracts email from `mailto:` links (then regex fallback), estimates site age from copyright year or `Last-Modified` header.
5. **Yelp** — cross-references by city substring + phone digit comparison to avoid false positives.

Score recalculates after every enrichment run.

### Find Contact

A separate, deeper pipeline (`findContact()` in `enrichment.ts`, triggered by the "Find
Contact" button) that normally fills gaps only (never overwrites an existing email/phone).
Stages, in order, stopping once both fields are found: homepage → keyword/label-matched +
catch-all same-origin subpage crawl → known social bios → newly-discovered social bios →
Google-search fallback. Bounded by a 30s wall-clock deadline (not a flat per-fetch timeout)
so a slow site trades away later stages instead of every stage being starved equally — stays
under the route's `maxDuration: 60`.

The button is always visible on the lead detail page. Once a lead already has both email and
phone it relabels to "Re-check Contact" and calls the route with `?force=true`
(`findContactForce()` client-side): this makes `findContact()` search from scratch even
though an email is already on file, for when you suspect the current one is wrong. A forced
re-run **never overwrites automatically** — if a different email turns up, it comes back as
a `candidateEmail` in the response and the UI shows both side by side with an explicit
Keep current / Use this instead choice.

Email extraction (`extractContactInfo()`, shared with Quick/Deep Scan) checks, in order:
`mailto:`/`tel:` links → Cloudflare's email-obfuscation `data-cfemail` encoding (decoded
with the same XOR-with-first-byte algorithm Cloudflare's own JS uses) → JSON-LD structured
data → plain-text regex → `name [at] domain [dot] com`-style de-obfuscated text.

The Google-search fallback (`searchContactMentions()` in `enrichment.ts` — no LLM involved,
plain HTML scrape) scans a Google results page for the business name/city, first checking
the results page's own snippet text, then visiting a few non-social, non-data-broker results
(Yellow Pages/BBB-style directories are deliberately not excluded — only known guessed-format
data brokers like ZoomInfo/RocketReach are). Since this can't be verified against the
business's own site directly, any email it supplies is marked `email_unverified = true`
(surfaced in the UI as a warning badge) — every other source (on-site crawl, social bios,
manual Edit Lead entry) sets it `false`. Google's CAPTCHA/"unusual traffic" interstitial
returns HTTP 200, so `isGoogleBlocked()` checks the response for known interstitial markers
and surfaces it as `googleBlocked` on `findContact()`'s return value, rather than letting a
block silently masquerade as "no contact found."

**Bulk find-contact** (`POST /api/leads/find-contact-bulk`) processes a capped batch (15) of
leads currently missing email at a time, `Semaphore(5)` concurrency (lower than `rescore`'s
20, specifically to go easier on the Google-scrape fallback stage), returning
`{ updated, blocked, total }`. The dashboard's "Find Contact — All Missing" button loops this
until `total` comes back 0, and stops itself early if a batch reports `blocked > 0` rather
than continuing to hammer a rate-limited endpoint.

### Bad-Fit Detection

`detectBadFitLeads()` in `src/lib/server/badfit.ts` (triggered by `POST
/api/leads/detect-bad-fit`, or the dashboard's "Detect Bad-Fit" button) cross-references every
non-hidden lead against every other one to flag likely large-corp/multi-location businesses —
a real, verifiable contact was found, but it's not a useful location-specific outreach target
(e.g. a franchise's central "privacy officer" address). Three passes, in order of confidence:
shared contact email across leads, shared website root domain, and a fuzzy business-name
match (`diceCoefficient`, exported from `enrichment.ts`) at a distinct address. Sets
`possible_bad_fit`/`bad_fit_reason`; re-flags from scratch each run so it stays correct as
leads' data changes. Never auto-hides — the dashboard's "Select likely bad-fit" button feeds
flagged leads into the existing manual Hide action.

---

## API Endpoints

All routes require `Authorization: Bearer <token>` except `/api/health`.

| Method | Path | Notes |
|---|---|---|
| GET | `/api/health` | Health check, no auth |
| GET | `/api/leads` | List — filterable by `?status=`, `?priority=`; `?include_hidden=true` includes hidden leads too, score desc |
| POST | `/api/leads` | Create manual lead |
| PATCH | `/api/leads` | Batch update — body: `{ "ids": [...], "hidden": bool }` |
| DELETE | `/api/leads` | Batch delete — body: `{ "ids": [...] }` |
| GET | `/api/leads/export` | TSV download, score-sorted |
| POST | `/api/leads/geocode-missing` | Fill null lat/lng via Places Details API |
| POST | `/api/leads/rescore` | Re-enrich + rescore all leads |
| POST | `/api/leads/find-contact-bulk` | Find Contact for a capped batch (15) of leads missing email; returns `{ updated, blocked, total }` |
| POST | `/api/leads/detect-bad-fit` | Cross-lead scan flagging likely franchise/multi-location leads |
| GET | `/api/leads/[id]` | Single lead |
| PATCH | `/api/leads/[id]` | Update `status`, `notes`, `hidden`, `business_name`, `address`, `phone`, `email`, `website_url`, `owner_name`, and/or the 6 social URLs |
| DELETE | `/api/leads/[id]` | Delete lead |
| POST | `/api/leads/[id]/enrich` | Run enrichment pipeline |
| POST | `/api/leads/[id]/find-contact` | Deeper gap-filling scan for a missing email/phone only; `?force=true` re-checks email even if already present (never overwrites — returns `candidateEmail` instead) |
| POST | `/api/leads/[id]/generate-email` | Generate AI email draft via Gemini |
| POST | `/api/leads/[id]/send-email` | Send email via SMTP |
| POST | `/api/scrapes` | Trigger Google Places scrape |

---

## MCP Server

`/api/mcp` exposes a remote HTTP MCP (Model Context Protocol) endpoint, built on
`mcp-handler` + `@modelcontextprotocol/sdk`, so MCP clients (Claude, etc.) can manage
leads directly. This is independent of the Supabase-cookie auth used by the browser-facing
`/api/*` routes above (MCP clients aren't logged in via Supabase). Two auth paths are
accepted, checked in one `verifyToken` callback passed to `mcp-handler`'s `withMcpAuth`:

- **Shared secret** — `Authorization: Bearer <MCP_API_KEY>`, for the maintainer's own
  scripts/curl access.
- **OAuth (WorkOS AuthKit)** — for interactive MCP clients like Claude Desktop, whose
  "Connect" flow requires a real OAuth 2.1 authorization server (dynamic client
  registration, PKCE, hosted `/authorize`/`/token`). `mcp-handler` only verifies tokens;
  WorkOS AuthKit is the authorization server that actually issues them. See "OAuth Setup"
  below.

### OAuth Setup

WorkOS AuthKit is a separate identity source used **only** to authorize MCP client
connections (e.g. Claude Desktop) — it has no bearing on the Supabase-backed dashboard
login. One-time setup (manual, in the WorkOS dashboard):

1. Create a WorkOS account and project, then enable AuthKit for it.
2. Under the project's MCP/Connect auth settings, enable **Dynamic Client Registration
   (DCR)** — this lets Claude Desktop register itself as an OAuth client automatically at
   connect-time (including its own redirect URI), so no manual per-client redirect URI
   setup is needed.
3. Create one AuthKit user for yourself — this is the account you log into when Claude
   Desktop's browser OAuth prompt appears.
4. Copy the AuthKit issuer/domain into `WORKOS_ISSUER`, and (optionally) your WorkOS user
   id into `WORKOS_AUTHORIZED_USER_ID` as a belt-and-suspenders check so only your account
   can ever obtain a working MCP token. Set `MCP_RESOURCE_URL` to this app's deployed
   `/api/mcp` URL (used as the JWT `audience` and the protected-resource identifier).

`src/routes/.well-known/oauth-protected-resource/+server.ts` publishes OAuth Protected
Resource Metadata (RFC 9728) pointing MCP clients at `WORKOS_ISSUER`, so they know where to
start the OAuth flow before calling `/api/mcp`.

Shared business logic lives in `src/lib/server/leadOperations.ts` and `clientOperations.ts`
— both the HTTP API routes and the MCP tools call the same functions, so they can't drift.
Tools are registered in `src/lib/server/mcpTools.ts`.

Email sending is intentionally **not** exposed via MCP — only drafting (`generate_lead_email`).
Sending an email stays a human action in the dashboard (`/api/leads/[id]/send-email`).

| Tool | Notes |
|---|---|
| `list_leads` | filter by `status`/`priority`, `include_hidden` |
| `get_lead` | by id |
| `create_lead` | manual lead |
| `update_lead` | status/notes/hidden/contact fields; rescoring on `website_url`/`email` change; auto-creates a client on `closed_won` |
| `delete_leads` | delete one or more leads by id — requires confirmation: first call previews the leads to be deleted, a second call with `confirm: true` actually deletes |
| `enrich_lead` | run enrichment pipeline (`deep` option) |
| `rescore_leads` | re-enrich + rescore (`force` option) |
| `geocode_missing_leads` | backfill lat/lng |
| `trigger_scrape` | Google Places scrape (category+city, or polygon) |
| `generate_lead_email` | Gemini AI draft (no send) |
| `list_clients` / `get_client` | read-only |

---

## Environment Variables

```env
# Supabase
PUBLIC_SUPABASE_URL=
PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=

# APIs
GOOGLE_PLACES_API_KEY=
GOOGLE_PAGESPEED_API_KEY=
YELP_API_KEY=
GEMINI_API_KEY=

# Email (Proton Mail SMTP — no Bridge needed)
SMTP_HOST=smtp.proton.me
SMTP_PORT=587
SMTP_USER=you@yourdomain.com
SMTP_PASS=
SMTP_FROM="Liam Nicholson <you@yourdomain.com>"
SMTP_SIGNATURE_URL=https://yoursite.vercel.app/email-signature-A.png

# MCP server (remote HTTP endpoint at /api/mcp — shared-secret auth, not Supabase auth)
MCP_API_KEY=

# MCP OAuth (WorkOS AuthKit) — see "MCP Server" > "OAuth Setup" above
WORKOS_ISSUER=
WORKOS_CLIENT_ID=
WORKOS_AUTHORIZED_USER_ID=
MCP_RESOURCE_URL=
```

Copy `.env.example` to `.env`. Never commit `.env`.

---

## Claude / MCP Config

All Claude Code project config lives under `.claude/`:
- `.claude/settings.json` — project-level permissions
- `.claude/skills/run-lead-generator/` — skill to launch + smoke-test the app

`.mcp.json` must stay at the repo root (Claude Code reads it there). It currently
configures the Supabase MCP server for direct DB access during development.

---

## Conventions

- **Svelte 5 runes** (`$state`, `$derived`, `$props`) — no Svelte 4 stores.
- All server logic lives in `src/lib/server/` — never imported client-side.
- Client data fetching goes only through `src/lib/api.ts` — never calls Supabase directly.
- API routes live in `src/routes/api/` as SvelteKit `+server.ts` files.
- `google_place_id` is the unique key — no duplicate leads. Manual leads get `manual_<uuid>`.
- Lead score recalculates on every enrichment update, and also when `website_url` or `email`
  is changed via the Edit Lead modal (those feed scoring signals).
- Status and notes are user-writable inline on the lead detail page; Business Name, Address,
  Phone, Email, Website URL, Owner/Contact Name, and the 6 social URLs are user-writable via
  the Edit Lead modal. Every other field is enrichment-owned.
- `email_unverified` is set `false` whenever email comes from a direct source (on-site
  crawl, social bio, manual Edit Lead entry) and `true` only when Find Contact's
  Google-search-results scrape fallback (no LLM) supplies it — surfaced as a warning badge
  in the UI. `contact_flagged`/`contact_flag_reason` is a broader version of the same idea,
  additionally covering leads whose contact info is shared with another lead (see
  `detectBadFitLeads()` below) — the UI warns on either flag.
- Social media and aggregator URLs must be filtered before saving `website_url` — use `utils.ts` helpers.
- Scraper handles 429s with exponential backoff in `scraper.ts`.
- Never hardcode API keys — always use `import { env } from '$env/dynamic/private'`.
