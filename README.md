# 🦬 One Buffalo Tracker

> Live postseason probabilities, matchup intelligence, uniform tracking, and rooting guides for the Buffalo Bills, Buffalo Sabres, and Buffalo Bandits.

**Live Site:** [https://onebuffalotracker.fyi](https://onebuffalotracker.fyi)

---

## ⚡ Overview

**One Buffalo Tracker** is a high-performance, real-time command center built for Western New York sports fans. It tracks the **Buffalo Bills** (NFL), **Buffalo Sabres** (NHL), and **Buffalo Bandits** (NLL) by pairing Monte Carlo playoff odds and live standings with matchup intelligence, situational leverage calculations, dynamic rooting guides, and a historical Bills Uniform Tracker.

---

## 🌟 Core Features

### 📡 1. Postseason Radar & Standings
* **Dynamic Odds**: Real-time probabilities for playoff qualification, division championships, and #1 seed / first-round bye (Bills), Wildcard / Atlantic berths (Sabres), and NLL standings & playoff positioning (Bandits).
* **Clinching & Magic Numbers**: Live AFC East Magic Number countdown, Sabres pace projections and dynamic playoff cutline / magic & elimination numbers, and automatic clinching alerts when scenarios become active.
* **Seed Distributions & 1st Round Opponents**: Proportionally scaled breakdowns of potential seedings and projected first-round playoff matchups.

### 🧠 2. Matchup Intelligence & Schedules
* **Countdown & Broadcast Intel**: Exact kickoff/puck-drop/faceoff countdown clocks, TV network badges (CBS, FOX, NBC, Prime Video, ESPN+, MSG-B, CW23), broadcast crews, and venue/weather conditions.
* **Playoff Leverage Swing**: Calculates Buffalo's playoff probability swing under a **Win** vs. a **Loss**.
* **Tale of the Tape**: Efficiency comparisons with automatic statistical leader highlighting across NFL (PPG, Passing/Rushing Yds, 3rd Down %, Red Zone TD %, Turnover Margin), NHL (Goals/GP, GAA, Special Teams), and NLL (Goals/Game, Goals Against/Game, Power Play/Penalty Kill).
* **Dynamic Injury Wire & Full Schedules**: Real-time injury status tags (*Questionable*, *Out/IR*, *Active*, *Starting Goaltenders*) alongside full season schedules.

### 🧭 3. Out-of-Town Rooting Guide & Live Scoreboard
* **Chronological Windows**: Games grouped cleanly by slate (TNF, Early 1:00 PM, Late 4:05/4:25 PM, SNF, MNF, NHL slates, and NLL weekly slates).
* **Live In-Game Score Polling**: Direct client-side polling of live scoreboards without third-party rate limits, plus live win probability meters across NFL, NHL, and NLL matchups.
* **Real-Time Buffalo Impact Verdicts**: Dynamically computes Buffalo's rooting interest based on live game states:
  * 🟢 `GOOD FOR BUFFALO (LEAD)`
  * 🔴 `BAD FOR BUFFALO (TRAILING)`
  * 🟡 `TIED • LEVERAGE WATCH`

### 🏈 4. Buffalo Bills Uniform Tracker
* **Season & Historical Archive (1960–Present)**: Interactive Bills Uniforms tab (`bills.html`) powered by `bills-uniforms.json`, `assets/bills-uniforms.js`, and inline vector uniform previews rendered by `assets/uniform-svg.js`.
* **Matchup Colorways & Win-Loss Records**: Displays upcoming uniform announcements, opponent matchups, combo win-loss splits, and filterable historical records sourced from The Gridiron Uniform Database and Colorway Sports.

### 🎨 5. Centrally Controlled Themes & PWA Offline Resiliency
* **Global & Per-Team Canned Themes**: Centrally managed themes in `data.json` (e.g., `regular`, `90s-nostalgia`, `the-aud-era`, `snow-game`, `gameday`, `bandits-jersey`, plus seasonal themes and team overrides like `red-helmet`, `standing-buffalo`, `cold-front`, `goathead`, `french-connection`), powered by `assets/shared.css` and `assets/shared.js`.
* **Dual-Layer Offline Fallback**: If offline or if upstream APIs fail, pages fall back to embedded baseline data without breaking the UI.
* **Service Worker (`sw.js`)**: Network-first caching for HTML and JSON payloads, Stale-While-Revalidate for static app-shell assets with graceful offline fallback, and direct bypass for live external score APIs.

---

## 🏗️ Architecture & Project Structure

```
One-Buffalo-Dashboard/
├── index.html                           # Unified One Buffalo hub (Bills, Sabres & Bandits)
├── bills.html                           # Buffalo Bills Hub (Intel, Rooting, Radar, Schedule, Uniforms)
├── sabres.html                          # Buffalo Sabres Hub (Intel, Rooting, Radar, Schedule)
├── bandits.html                         # Buffalo Bandits Hub (Intel, NLL Slate, Standings, Schedule)
├── assets/
│   ├── shared.css                       # Shared design system, layout, responsive & theme styles
│   ├── shared.js                        # Shared live polling, theme engine, rooting & UI helpers
│   ├── bills-uniforms.js                # Bills Uniform Tracker tab logic, filters & combo analytics
│   └── uniform-svg.js                   # Procedural SVG renderer for Bills & opponent uniforms
├── data.json                            # Canonical multi-team data payload & active theme config
├── bills-uniforms.json                  # Generated Bills uniform schedule & 1960–present history
├── data/
│   ├── bills-uniform-history.json       # Historical Bills uniform archive (1960–2025)
│   └── bills-uniform-overrides.json     # Manual uniform announcement overrides
├── sw.js                                # PWA Service Worker (caching & offline fallback)
├── manifest.json                        # Web app manifest for mobile installation
├── sitemap.xml                          # Search engine sitemap (hub + Bills, Sabres, Bandits)
├── CNAME                                # Custom domain configuration (onebuffalotracker.fyi)
├── scripts/
│   ├── scrape.js                        # Node.js scraper pipeline & embedded fallback synchronizer
│   ├── bills-uniforms-updater.js        # Modular 2026 Bills & opponent uniform scraper/merger
│   └── build-bills-uniform-history.js   # One-time historical GUD uniform archive builder
├── test/
│   ├── test_scrape_logic.js             # Unit tests for broadcast, tie/TBD, 84-game NHL & uniform parsing
│   ├── audit_deep.js                    # Efficiency, injury, and matchup data assertions
│   ├── test_out_of_town_cards.js        # NFL & NHL rooting card rendering suite
│   ├── audit_stats.js                   # Monte Carlo probability & inlined fallback validator
│   ├── audit_full_codebase.js           # Structural links, CSS, WAI-ARIA, shared helpers & theme audit
│   ├── test_projection_transition.js    # Sabres pace, magic number & elimination state transitions
│   ├── test_live_poll_match.js          # Live ESPN scoreboard polling & team matching tests
│   └── test_uniforms.js                 # Bills Uniform Tracker data & SVG renderer integrity tests
└── .github/
    └── workflows/
        └── update.yml                   # GitHub Actions workflow for automated scraping, themes & tests
```

---

## 🔄 Data Pipeline & Automation

The data pipeline runs via `scripts/scrape.js`:
1. **Postseason Odds & Standings**: Scrapes Monte Carlo simulation odds, division races, seed distributions, and NLL standings across the Bills, Sabres, and Bandits.
2. **ESPN & League APIs**: Fetches schedules, team efficiency stats, venues, weather, networks, broadcast crews, and injury reports.
3. **Bills Uniform Tracker**: Runs `scripts/bills-uniforms-updater.js` to refresh `bills-uniforms.json` and enrich Bills schedule/matchup uniform data.
4. **Automated Fallback Synchronization**: Whenever `data.json` is updated, `scripts/scrape.js` syncs the embedded `FALLBACK_DATA` blocks across the HTML hubs.
5. **Triggering & Themes**: Automated via GitHub Actions scheduled cron (every 6 hours) plus `workflow_dispatch` (which also supports central global/per-team theme selection while preserving the active theme by default).
6. **Quality Gate**: Every pipeline execution runs `npm test` across all 8 test and audit suites before committing changes.

---

## 💻 Local Development

### Prerequisites
* [Node.js](https://nodejs.org/) (v18 or higher)

### Setup
```bash
# Clone the repository
git clone https://github.com/olfhq/One-Buffalo-Dashboard.git
cd One-Buffalo-Dashboard

# Install dependencies
npm install

# Run the data scraper manually
npm run scrape

# Run the full test and audit suite
npm test
```

### Viewing the Site Locally
Because the project uses standard web technologies with no build step required, you can open `index.html` directly in your browser or run any lightweight local server:

```bash
npx serve .
```

---

## 📄 License
MIT License. Created for the Buffalo sports community.
