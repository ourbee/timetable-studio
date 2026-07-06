# Timetable Studio

A free, open-source web app that generates clash-free college timetables for
India's NEP four-year undergraduate (FYUGP) structure — Major + Minors + IDC +
CVAC + AEC bundles — then lets you hand-edit the result with live clash
warnings.

Created by **Ritwik Balo**. Licensed under the [MIT License](LICENSE).

📖 **New to the app? Read the [User Manual](USER-MANUAL.md)** — a plain-language
guide to every page, also available inside the app under **Manual**.

## What makes it different

- **NEP/FYUGP-native.** Subject-combination bundles, rotating IDCs, and
  semester-wise AEC/CVAC structures are first-class, editable data — not a
  generic school tool bent out of shape.
- **CAS-aware.** Teacher ranks carry minimum *required* weekly class counts
  (for CAS), not just maximum caps. The master timetable allocates slots to
  departments so every department can meet its CAS floor.
- **Auto-generate, then hand-edit.** A constraint solver produces a clash-free
  draft; a grid editor with instant, plain-language clash explanations lets
  you adjust it.
- **Nothing hard-coded.** Rooms, time grid, departments, combinations, papers,
  teachers, ranks — all entered by the user (spreadsheet upload or forms).
  A complete sample college is included purely as an editable demo.

## Tech stack

- [Next.js](https://nextjs.org) (TypeScript) + Tailwind CSS, deployable on
  Vercel's free tier
- [Supabase](https://supabase.com) (Postgres) for storage
- A custom TypeScript constraint solver that runs in the browser in a Web
  Worker (no paid services, no server timeouts)

## Security model (no login, still safe)

The app has no accounts. Instead:

- The browser **never** holds a database key. All writes go through the app's
  own server routes.
- Server routes check a single **passphrase** (the `APP_PASSPHRASE`
  environment variable) before saving anything. Visitors without it can look,
  but cannot change data.
- The Supabase *service-role* key lives only in server environment variables.
  Row Level Security is enabled on every table with no public policies, so
  the publicly-known anon key can do nothing.

## Running locally

1. Install [Node.js](https://nodejs.org) 20 or newer.
2. Clone this repository and run `npm install`.
3. Copy `.env.example` to `.env.local` and fill in:
   - `SUPABASE_URL` — your Supabase project URL
   - `SUPABASE_SERVICE_ROLE_KEY` — the service-role key (Settings → API)
   - `APP_PASSPHRASE` — any passphrase you choose
4. In the Supabase SQL Editor, run the contents of `supabase/schema.sql`.
5. `npm run dev`, then open <http://localhost:3000>. The home page shows a
   status checklist confirming every piece is connected.

## Project status

Built in stages. **All stages complete** — live at
[timetable-studio-ten.vercel.app](https://timetable-studio-ten.vercel.app).

| Stage | Contents | Status |
|---|---|---|
| 1 | App skeleton, Supabase storage, passphrase protection | ✅ |
| 2 | Settings + spreadsheet template import engine | ✅ |
| 3 | Data screens (rooms, teachers, combinations, papers, enrolment) | ✅ |
| 4 | Feasibility checker (CAS floors, capacity arithmetic) | ✅ |
| 5 | Solver — master timetable draft | ✅ |
| 6 | Grid editor with live clash detection + department assignment view | ✅ |
| 7a | Exports — editable xlsx / PDF / Word per cohort, department, room + master | ✅ |
| 7b | Vercel deployment (live) | ✅ |
| 7c | In-app user manual + `USER-MANUAL.md` | ✅ |
