# Merak · Digital Paddock

[简体中文](./README.md) · **English**

![Next.js 16](https://img.shields.io/badge/Next.js-16-111111?style=flat-square&logo=next.js&logoColor=white)
![Payload CMS 3](https://img.shields.io/badge/Payload_CMS-3-111111?style=flat-square)
![TypeScript](https://img.shields.io/badge/TypeScript-5%2F7-1f2937?style=flat-square&logo=typescript&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-WAL-1f2937?style=flat-square&logo=sqlite&logoColor=white)
![Node 22-24](https://img.shields.io/badge/Node-22.13%E2%80%9324-1f2937?style=flat-square&logo=node.js&logoColor=white)

[merakt.cn](https://merakt.cn) is Merak (`#51`)'s personal website, styled around a motorsport paddock and aviation logbook. It brings together personal flight records, Fursuit Friday photography, essays and travel logs, live telemetry interactions, and a paddock-themed friend garage directory.

---

## Features

### Pages & Modules

| Route | Module | Highlights |
| --- | --- | --- |
| `/` | **Paddock** | Hero carousel and status updates, city-level IP-based great-circle route briefing from Hangzhou (with manual IATA fallback), and Team Radio `#51` dispatches. |
| `/flights` | **Flights** | Personal flight logbook, airline/airport/aircraft collections, D3 world route atlas, and out/off/on/in actual times in local airport timezones, with Flighty CSV import and optional flight sync. |
| `/fursuitfriday` | **Fursuit Friday** | Curated photo stream and annual archives, damped paging, short clips, unified photographer credits, and automatic EXIF camera metadata extraction (digital vs. film). |
| `/blog` | **Journal** | Essays and trip notes with Sector reading progress and Lexical rich-text embeds for trips and photo albums. |
| `/visitors` | **Lounge** | Visitor guestbook with customizable and exportable Paddock Pass PNGs. |
| `/pit-lane` | **Pit Lane** | F1-inspired friend links with formation-lap standings, scheduled health probing and favicon badge capture, team applications, a `/pit-lane/garage` self-service portal, and Race Control–styled email notifications. |
| `/pit-wall` | **Pit Wall** | Public runtime telemetry (V8 heap headroom, asset mode, query latency samples), a 5-red-light reaction challenge (monthly & all-time leaderboards), and admin quick actions when signed in. |
| `/merak` · `/card` | **About & Card** | Personal profile and standalone bilingual digital business card. |
| `/admin` · `/manage/*` | **CMS & Admin** | Payload CMS workspace, Passkey (WebAuthn) and password auth, quick Fursuit Friday publishing, DeepSeek-assisted English draft translation, and maintenance mode controls. |

### Global Interactions

- **Tower Terminal (`Cmd/Ctrl + K`)**: Command-line site navigation, integrated admin authentication (Passkey / password + `sudo` commands), live aviation weather queries (`metar` / `taf` / `atis`, defaulting to `ZSHC`), Easter eggs, and Cockpit / Flight Deck mode.
- **Bilingual & Themes**: Instant `中文 / EN` UI switching (with per-field author translations and Chinese fallback), light/dark theme toggle, `T` telemetry overlay, and `prefers-reduced-motion` support.
- **Paddock Standby Screensaver**: Automatically enters an `IN PIT` / `BLUE FLAG` cobalt halftone standby view during idle periods.
- **Availability & Maintenance**: One-click `IN PIT` maintenance mode from the admin panel (HTTP 503 with estimated recovery time) alongside custom Red Flag error pages.

---

## Architecture

### Tech Stack

| Layer | Technologies |
| --- | --- |
| Frontend & Framework | `Next.js 16` (App Router / Standalone), `React 19`, `TypeScript` |
| CMS & Storage | `Payload CMS 3` (Lexical rich text), `SQLite` (WAL mode), `Sharp` |
| Auth & Media | `SimpleWebAuthn` (Passkeys), Payload media endpoints + Tencent Cloud COS / CDN (static & legacy gallery assets) |
| Aviation & Visualization | `d3-geo` + `topojson-client` + `world-atlas`, `@js-temporal/polyfill`, `exif-reader`, `papaparse` |
| Optional Integrations | `DeepSeek API` (English draft translation), `Nodemailer SMTP` (Pit Lane mail), home worker flight sync (FR24 / FlightAware / optional VariFlight), `AviationWeather.gov` / `FAA D-ATIS` (live weather) |

### Key Design Decisions

- **Single-Instance Full-Stack**: Next.js Standalone and Payload CMS run in a single process backed by WAL-mode SQLite, organizing 17 collections and 2 globals (`SiteSettings`, `FeatureFlags`) with versioned migrations at startup.
- **Environment Isolation**: Separates `production` (`merakt.cn`) from `beta` (`beta.merakt.cn`, `SITE_ENV=beta`). Beta automatically blocks outbound mail, flight sync, paid queries, COS writes, and friend probing while enforcing `X-Robots-Tag: noindex`.
- **Automated Delivery**: GitHub Actions validates and builds inside bounded Linux AMD64 containers — pushes to `main` auto-deploy to Beta (`beta-deploy.yml`), while production requires manual workflow dispatch and approval (`prod-deploy.yml`).
- **Data & Asset Boundaries**: CMS uploads are served via same-origin `/api/media`, while static and legacy gallery assets resolve to `cos.merakt.cn` via `assetURL()` (falling back to `public/` in local previews). Databases, private media, env files, and licensed assets stay out of Git.

### Directory Layout

```text
main-site/
├── .github/workflows/
│   ├── beta-deploy.yml          # Auto build & deploy to Beta on push to main
│   └── prod-deploy.yml          # Manual-only production release workflow
├── friends/
│   └── _template.yml            # Pit Lane friend application template
├── scripts/
│   └── start.sh                 # One-step dependency install & local dev launcher
└── web/
    ├── src/app/                 # App Router pages, API routes, digital card & Payload Admin
    ├── src/collections/         # 17 Payload CMS collection schemas
    ├── src/components/          # Paddock UI, Tower Terminal, maps, telemetry & admin views
    ├── src/lib/                 # Core logic (flights, gallery, i18n, Pit Lane, weather, standby)
    ├── src/migrations/          # SQLite schema & data migrations
    ├── scripts/                 # Packaging, deploy, CI, home sync & static asset scripts
    ├── tests/                   # Unit, integration & deployment verification suites
    ├── .env.example             # Environment variable template
    └── deploy.sh                # Local packaging & deployment entrypoint
```

### Quick Commands

Requires **Node.js 22.13 – 24.x**:

```sh
cd web
npm ci
cp .env.example .env             # Configure PAYLOAD_SECRET, DATABASE_URL, SERVER_URL, etc.

npm run dev                      # Start local dev server at http://127.0.0.1:3000
npm run typecheck                # Run TypeScript type checks
npm test                         # Run unit test suite
npm run build                    # Build standalone bundle & verify clean artifacts
npm run preview:lan              # Build and preview over local network
```

---

## History

| Date | Milestone | Summary |
| --- | --- | --- |
| `2020.05` | **Initial Static Site** | Launched the original personal blog built with Hexo. |
| `2026.03` | **Static Migration** | Migrated from Hexo to Astro and reorganized blog and gallery views. |
| `2026.10` | **Full-Stack Rebuild · Digital Paddock** | Rebuilt on Next.js + Payload CMS + SQLite with the paddock identity, flight logbook, Fursuit Friday gallery, visitor passes, Passkeys, bilingual UI, and Pit Wall telemetry. |
| `2026.11` | **Ecosystem & CI/CD** | Added Pit Lane friend garages with self-service portal, unified photographer profiles, DeepSeek draft translation, isolated Beta environment, and GitHub Actions pipelines. |
| `2026.12` | **Terminal & Ambient Polish** | Upgraded the Tower Terminal (auth flow, live METAR/TAF/ATIS weather, Easter eggs) and added the global paddock standby screensaver. |

---

## Credits & Notice

- Aircraft illustrations: [Norebbo](https://www.norebbo.com/).
- Photography is credited per album and photographer profile; source code, photographs, character designs, and third-party assets remain the property of their respective owners. Flight logs and terminal weather are personal records/displays and must not be used for real-world flight operations.
