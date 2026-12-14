# SegreGate

**MyGate for waste management.** A multi-society platform where residents, admins and collectors manage waste segregation together, and a gamified leaderboard rewards the apartments, blocks and societies that do it best.

<p align="center">
  <img src="docs/screenshots/landing-hero.png" alt="SegreGate landing page" width="900" />
</p>

> **Try it:** clone this repo and follow [Getting started](#getting-started).

## The problem

Most societies tell residents to segregate, but nobody checks whether it happens. Residents don't know what goes where, collectors can't give feedback, and committees have no data. SegreGate closes that loop the way MyGate did for visitors and security.

## Three roles, one platform

| Role | What they get |
|---|---|
| **Resident** | Photograph an item to find the right bin, with a reason. Ask waste questions in chat. See their flat's score, streak, badges and rank. Get pickup reminders and society announcements. |
| **Admin** (committee / facility manager) | Dashboard with contamination rate, waste volume by category, block and floor heatmap, trends and forecasts. Manage blocks, flats, residents and collectors. Run challenges, post notices, download weekly reports. |
| **Collector** | See the pickup route and bins. Scan a bin QR and rate it clean, minor or major contamination, with an optional photo. Log weights by category. These checks feed the leaderboard. |

Sign-in is role-based. Residents join with a society invite code and flat number, the admin approves them, and the admin creates collector accounts.

## Resident app

Built with Tauri 2, React, TypeScript and Tailwind. One codebase runs on desktop and Android.

<p align="center">
  <img src="docs/screenshots/app-home.webp" width="19%" alt="Home" />
  <img src="docs/screenshots/app-scan.webp" width="19%" alt="Scan" />
  <img src="docs/screenshots/app-ask.webp" width="19%" alt="Ask" />
  <img src="docs/screenshots/app-ranks.webp" width="19%" alt="Ranks" />
  <img src="docs/screenshots/app-me.webp" width="19%" alt="Profile" />
</p>

- **Home:** flat score, segregation ring, clean-pickup streak, kg diverted and CO₂ saved, next pickup, weekly collector-check chart, society notices and events.
- **Scan:** live camera viewfinder plus item lookup. Returns the correct bin (wet, dry or reject), the reason, a handling tip and a confidence score.
- **Ask:** a RAG chatbot grounded in the society's own guidelines. Every answer cites its source and last-updated date.
- **Ranks:** flat, block and society leaderboards, scored per household so large and small blocks compete fairly, plus a "most improved" board.
- **Me:** badges (Zero Contamination Month, E-waste Hero, Compost Champion), ranks and reward progress.

## Admin dashboard

React + Vite web app for the committee.

<p align="center">
  <img src="docs/screenshots/admin-dashboard.webp" width="49%" alt="Dashboard" />
  <img src="docs/screenshots/admin-guidelines.webp" width="49%" alt="Guidelines" />
</p>
<p align="center">
  <img src="docs/screenshots/admin-news.webp" width="49%" alt="Announcements" />
  <img src="docs/screenshots/admin-compose.webp" width="49%" alt="Compose an event" />
</p>

- **Guidelines & FAQs:** add, edit and delete the rules the assistant answers from. Changes reach every resident's phone within seconds.
- **Announcements, events and challenges:** post dated events, notices and weekly challenges with a live phone preview. Pin important posts.
- **Question-gap analytics:** every question residents ask is logged. Questions the guidelines couldn't answer are ranked, and an admin can turn one into a guideline in one click.
- **Insights:** resident-question chart, contamination heatmap by block and floor, waste volume trends and forecasts, downloadable weekly reports.
- **People & rewards:** manage blocks, flats, residents and collectors, and set committee-funded perks.

## Collector app

A separate mobile-first web app (`collector/`), in the same style as the resident app.

<p align="center">
  <img src="docs/screenshots/landing-collector.png" width="80%" alt="Collector bin check" />
</p>

- Sign in with a short code the committee issues from the admin dashboard. No password: the phone lives in a basement, and a code can be revoked instantly.
- See the whole round: every block, three bins each, and which are already done today.
- Scan a bin's QR sticker to jump straight to its check, or pick it from the list where the browser has no barcode support.
- Rate it **clean**, **minor** or **major**, with a note and, for a contaminated bin, a photo.
- Log weights by block and stream at handover.
- Points come mainly from the collector's check, so a score can't be faked by spamming the camera.

The admin dashboard has a matching **Collection** page: contamination rate by block, weights, collector accounts and their codes, and a printable sheet of QR stickers for every bin.

## Gamification

<p align="center">
  <img src="docs/screenshots/landing-game.png" width="80%" alt="Rewards" />
</p>

- **Points** for correct segregation, based on collector checks.
- **Streaks** for consecutive clean pickups.
- **Badges** such as Zero Contamination Month, E-waste Hero and Compost Champion.
- **Leaderboards** at flat, floor, block and society level, scored per household, plus a most-improved board.
- **Challenges & seasons:** weekly goals ("No plastic in wet waste"), monthly seasons with a reset, and society-vs-society events.
- **Rewards:** committee-funded perks like a maintenance discount, a gift voucher, or a trophy for the winning block.
- **Impact numbers:** kg diverted from landfill and CO₂ saved, as a personal and society total.

## Multi-society by design

- Many societies on one platform. Every record belongs to a society, so each society only sees its own data.
- A city-wide leaderboard across societies, plus each society's internal block and flat rankings.
- A shared model: corrections from every society improve one classifier, and each society keeps its own local rules (for example, different municipal collection days).

## ML and data science

<p align="center">
  <img src="docs/screenshots/landing-ai.png" width="80%" alt="AI features" />
</p>

### The photo classifier

A MobileNetV3-Large fine-tuned on **eight waste categories** that an Indian household actually separates: food waste, paper, plastic, glass, metal, cloth and footwear, e-waste, and sanitary/reject. Each maps to one of the society's four collection streams.

Everything to reproduce it is in [`ml/`](ml/) — see [ml/README.md](ml/README.md).

| Measured on 2,080 held-out images | |
|---|---|
| Top-1 accuracy over 8 categories | **93.9%** |
| Macro F1 | **0.939** |
| Accuracy of the **bin** shown to the resident | **98.3%** |
| Model shipped to the browser | 8.45 MB (fp16 ONNX) |
| Inference in the browser | 25–90 ms |

The model runs **on the resident's own phone** through ONNX Runtime's WebAssembly backend, so an ordinary scan costs nothing and sends no photo anywhere.

### When the phone isn't sure

Below 0.72 confidence the photo goes to a **vision LLM** (Groq) that is given the society's own guidelines and the on-device model's guesses as a hint. On the test set that keeps 87% of scans on the phone at 98.7% category accuracy; the rest get a second opinion that can read a label and name the actual object. It can also answer "that isn't waste", "I can't make that out", or "the guidelines don't cover this yet" — and the last of those is logged as a gap for the committee.

Half precision was chosen by measurement, not by habit: fp32 scored 93.89% at 16.8 MB, fp16 93.85% at 8.45 MB, and int8 collapsed to 62.7% because MobileNetV3's hard-swish activations quantise badly. The numbers for every variant are in `ml/runs/<name>/report.json`.

### The rest

- **RAG chatbot** grounded in local waste rules. Retrieval picks the relevant society guidelines and an LLM (Groq) answers using only that text. If the rules don't cover the question, it says so and flags the gap for the committee.
- **Feedback loop:** when a resident taps "not the right bin" and picks the right one, the correction is stored next to the original guess. Those corrections are the training signal for the next version of the model, and the admin dashboard shows how often it happens.
- **Forecasting** of waste volume, **anomaly alerts** for contamination spikes, and **clustering** of commonly mis-sorted items.

## Landing page

A scroll-driven 3D journey built with Three.js, GSAP ScrollTrigger and Lenis. A procedurally modelled garbage truck drives through a city, lifting bins into its hopper as you scroll, while the sky moves from morning to night.

<p align="center">
  <img src="docs/screenshots/landing-tour.png" width="49%" alt="App tour" />
  <img src="docs/screenshots/landing-end.png" width="49%" alt="Journey's end" />
</p>

## Architecture

```
 Resident app (Tauri + React)  ──┐
 Admin dashboard (React/Vite)  ──┼──►  Node + Express REST API  ──►  Supabase (Postgres)
 Collector app                 ──┘            │
                                              └──►  Groq LLM (RAG answers)
```

- Every table carries a `society` column for multi-tenancy.
- Admin write endpoints are gated by an admin key, and all input is validated server-side.
- The resident app polls for guidelines and announcements, and falls back to bundled content when offline.

## Tech stack

**Frontend:** React, TypeScript, Tailwind CSS v4, Vite, Tauri 2 (Rust), Three.js, GSAP, Lenis
**Backend:** Node.js, Express (Vercel serverless), Supabase (Postgres)
**AI / ML:** Groq API (LLM), retrieval-augmented generation, image classification, forecasting
**Mobile:** Android via Tauri

## Repository layout

```
resident-web/   Resident web app (React + Vite): login, announcements, Ask, photo Scan
resident-app/   Full resident app (Tauri + React + TypeScript)
admin/          Admin dashboard (React + Vite)
collector/      Collector app (React + Vite): round, bin checks, weights
landing/        3D landing page (Three.js + GSAP)
ml/             Training pipeline for the photo classifier (PyTorch -> ONNX)
lib/            API routes, Supabase store, RAG logic, vision fallback
api/            Vercel serverless entry for the API
supabase/       Database schema (schema.sql, collector-and-scans.sql)
legacy/         Original single-page classifier
docs/           Screenshots
```

## Getting started

Requires Node 20+, and Rust for the Tauri app.

```bash
cp .env.example .env        # add GROQ_API_KEY (Supabase is optional locally)
npm install
npm start                   # API on http://localhost:3000
```

Without Supabase credentials the API uses an in-memory store, so you can develop offline.

```bash
cd admin && npm install && npm run dev          # http://localhost:5173  (password: admin123)
cd resident-web && npm install && npm run dev   # http://localhost:1421
cd collector && npm install && npm run dev      # http://localhost:1422  (code TEST01 in memory mode)
cd resident-app && npx tauri android dev --host 127.0.0.1   # full app on a USB-connected Android phone
cd landing && npm install && npm run dev        # http://localhost:5174
```

The trained classifier is committed at `resident-web/public/model/`, so Scan works
without touching Python. To retrain it, see [ml/README.md](ml/README.md).

## Deploying

1. Create a Supabase project and run `supabase/schema.sql` in the SQL editor, then `supabase/collector-and-scans.sql` for the scan and collector tables. The second file only adds tables, so it is safe to run on a live database.
2. Deploy the repo root as the API on Vercel with `GROQ_API_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_KEY` and `ADMIN_PASSWORD`. Set `GROQ_VISION_MODEL` only if Groq's multimodal line-up changes.
3. Deploy `resident-web`, `admin`, `collector` and `landing` as separate Vercel projects (set each Root Directory). Set `VITE_API_URL` on the first three to the API URL.
4. Add collectors from the admin dashboard's Collection page, print the bin stickers from there, and give each collector their code.
