# Timetable Studio

A free, open-source web app that generates clash-free college timetables for
India's NEP four-year undergraduate (FYUGP) structure — Major + Minors + IDC +
CVAC + AEC bundles — then lets you hand-edit the result with live clash
warnings.

Live at https://timetable-studio-plus.vercel.app/

Created by **Ritwik Balo**. Licensed under the [MIT License](LICENSE).

Read the **[User Manual](USER-MANUAL.md)** — a plain-language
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
- **No database and no accounts** — each user's data is stored privately in
  their own browser (localStorage), with one-click Backup/Restore to a JSON file
- A custom TypeScript constraint solver that runs entirely in the browser (no
  paid services, no server timeouts)

## Data model (no login, nothing shared)

The app has no accounts and no server storage. Everything a user enters lives in
their own browser, so:

- Anyone can open the app and build a timetable immediately — no passphrase.
- One college's data can never be seen or overwritten by another; there is no
  shared workspace.
- **Data → Upload & backup → Download backup** saves everything to a JSON file;
  **Restore from backup** loads it back — the way to keep data safe or move it
  between computers.

## Running locally

1. Install [Node.js](https://nodejs.org) 22 or newer.
2. Clone this repository and run `npm install`.
3. `npm run dev`, then open <http://localhost:3000>. No environment variables or
   database setup are needed.
4. `npm test` checks the planning, solving and feasibility rules on sample data.

## Project status

Built in stages. **All stages complete** — live at
[https://timetable-studio-plus.vercel.app/].

| Stage | Contents | Status |
|---|---|---|
| 1 | App skeleton, Supabase storage, passphrase protection | ✅ |
| 2 | Settings + spreadsheet template import engine | ✅ |
| 3 | Data screens (rooms, teachers, combinations, papers, enrolment) | ✅ |
| 4 | Feasibility checker (CAS floors, capacity arithmetic) | ✅ |
| 5 | Solver — master timetable draft | ✅ |
| 6 | Grid editor with live clash detection + department assignment view | ✅ |
| 7a | Exports — editable xlsx / PDF / Word per semester, cohort, department, room + master | ✅ |
| 7b | Vercel deployment (live) | ✅ |
| 7c | In-app user manual + `USER-MANUAL.md` | ✅ |
