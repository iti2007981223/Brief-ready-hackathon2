# BriefReady

**Turn messy client notes into scope-locked briefs in 60 seconds.**

BriefReady converts unstructured WhatsApp dumps, discovery emails, and guided intake inputs into clean, risk-checked, client-ready Project Briefs — complete with 7-dimension readiness scoring (6 goals, 5 scopes, 8 universal agency essentials), smart recommendations, commercial governance terms, version snapshots, structured tabular PDF reports, and sanitized client approval links.

## Core Features

- **Interactive 3D Hero (`/`)**: Features a procedural Three.js "Scope Lock" sculpture with scroll-linked motion, software-WebGL pacing, `IntersectionObserver` pausing, and `prefers-reduced-motion` fallback.
- **No account needed**: Briefs and snapshots are saved in the browser (`localStorage`). Client approval links are stored by the server in `data/shares.json` (or `DATA_DIR`), so they work on any device. Use a host with a persistent disk, or links are lost on restart.
- **Dual-Mode Smart Intake Studio (`/new`)**:
  - **Guided 5-Step Intake Wizard**: Project & Stakeholders → 6 Project Goals & KPIs → 5 Scope Deliverables & Out-of-Scope Guardrails → Budget, Payment, Kickoff, Revision & Support Terms → 8 Universal Agency Essentials.
  - **Raw Note Paste & File Drop**: Accepts `.txt`, `.md`, and `.eml` files up to 25,000 characters with a Smart Pre-Fill Bridge (`Extract & Review in Wizard`) and 3 realistic sample loaders (`CarePlus Clinic Booking App`, `KalaCraft D2C Store Redesign`, `PulseTrack SaaS MVP`).
- **AI Extraction Route + Local Deterministic Fallback (`POST /api/extract`)**: Keeps `GEMINI_API_KEY` strictly on the Express server (`server.ts`), validates payloads with Zod, and falls back automatically to the improved local deterministic parser (`src/lib/extractor.ts`) with negation handling and expanded date detection (`ISO`, numeric, month+day, quarters, weekdays).
- **7-Dimension 100-Point Readiness Score**:
  - Summary & 6 Project Goals (`20 pts`)
  - Budget & Payment Terms (`12 pts`)
  - Timeline, Kickoff & Deadline (`12 pts`)
  - 5 Scopes & Out-of-Scope Shield (`20 pts`)
  - Milestone Delivery Plan (`12 pts`)
  - Gap Question Resolution (`12 pts`)
  - 8 Universal Agency Essentials (`12 pts`)
- **Smart Recommendations & One-Click Fixes**: Surfaces Critical, Recommended, and Polish actions at the end of every brief with instant auto-fix handlers.
- **Executive Tabular PDF & Export Suite**: Previewable **12-section multi-table Statement of Work** (Full Internal or Client-Safe edition) optimized for A4 `@media print`, plus **Scope Matrix CSV (`.csv`)**, **GitHub-Flavored Markdown (`.md`)**, and **JSON (`.json`)**.
- **Version History & Client Portal (`/share/:id`)**: Named snapshots with auto-backup restores and a local client preview page.

## Architecture Flow

```text
3D Showcase Landing (/) ──► Local Workspace
                                          │
                                          ▼
          Guided 5-Step Wizard  /  Raw Note Paste (.txt/.md/.eml)
                                          │
                                          ▼
     POST /api/extract (server.ts · Gemini API w/ Server Key)
          └── fallback ──► Local Deterministic Extractor (src/lib/extractor.ts)
            7-Dim Readiness & Essentials (src/lib/scoring.ts, essentials.ts)
            Smart Recommendations Engine (src/lib/essentials.ts)
                                          │
                                          ▼
          Cloud Firestore (src/lib/firestoreService.ts)  OR  Guest Store (localStorage)
            ├──► Interactive Brief Studio (/brief/:id) + Version Snapshots
            ├──► 12-Table Tabular PDF, Scope CSV, Markdown & JSON Exports
            └──► Sanitized Client Approval Portal (/share/:id)
```

## Quick Start

```bash
npm install
npm run lint
npm run build
```


## Round 3 Roadmap

1. **Live Audio & Call Transcript Ingestion**: Direct Zoom/Meet upload with speaker diarization distinguishing client requests from agency promises.
2. **Real-Time Collaborative Approval & Diff Tracking**: Multi-user editing with line-by-line scope diffs and immutable signed snapshots.
3. **Direct PM Tool & Invoice Sync**: One-click export of approved deliverables and milestones into Linear, Notion, Jira, or invoice schedules.
