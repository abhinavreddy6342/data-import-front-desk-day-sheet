<p align="center">
  <img src="assets/torodo-logo.svg"
       alt="Torodo by Workora"
       width="220">
</p>

<p align="center">
  <sub>Official Torodo (by Workora) logo displayed to acknowledge the internship program; this does not imply official product endorsement.</sub>
</p>

<h1 align="center">Data Import and Front-Desk Day Sheet</h1>

<p align="center">
  <strong>A Full-Stack Data Import, Booking Reconciliation &amp; Front-Desk Management System</strong>
</p>

<p align="center">
  <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/Node.js-%3E%3D22.13-339933?logo=node.js&logoColor=white" alt="Node.js >= 22.13"></a>
  <a href="https://www.sqlite.org/"><img src="https://img.shields.io/badge/SQLite-Built--in%20node%3Asqlite-003B57?logo=sqlite&logoColor=white" alt="SQLite"></a>
  <a href="https://developer.mozilla.org/en-US/docs/Web/JavaScript"><img src="https://img.shields.io/badge/JavaScript-ES%20Modules-F7DF1E?logo=javascript&logoColor=black" alt="JavaScript"></a>
  <a href="#10-testing-and-quality-assurance"><img src="https://img.shields.io/badge/Tests-34%20Passing-brightgreen" alt="34 Tests Passing"></a>
  <a href="https://github.com/abhinavreddy6342/data-import-front-desk-day-sheet"><img src="https://img.shields.io/badge/GitHub-Repository-181717?logo=github&logoColor=white" alt="GitHub"></a>
  <a href="https://github.com/abhinavreddy6342/data-import-front-desk-day-sheet/actions/workflows/test.yml"><img src="https://github.com/abhinavreddy6342/data-import-front-desk-day-sheet/actions/workflows/test.yml/badge.svg" alt="CI Workflow"></a>
</p>

Developed as part of the **Torodo Full Stack Development Internship**, this project demonstrates practical full-stack engineering through the **Khelbaadi Turfs** data-import and front-desk management assignment—transforming an inconsistent multi-desk CSV booking register into a transactional SQLite database paired with a privacy-safe, printable front-desk day sheet.

---

## 1. Internship Project

- **Organization:** Torodo (by Workora)
- **Program:** Full Stack Development Internship
- **Assignment:** Task 3 of 6
- **Project Scenario:** Khelbaadi Turfs (fictional)
- **Official Website:** [https://torodo.in/](https://torodo.in/)

This project was developed as an individual internship assignment to practice data ingestion, deterministic conflict resolution, SQLite transaction safety, REST API design, privacy-by-default data projection, and automated testing.

---

## 2. Project Overview

Khelbaadi Turfs operates three turf venues across Indore (`Vijay Nagar`, `Rau`, and `Palasia`). Previously, each venue's front desk recorded phone and walk-in bookings in a shared Google Sheet with inconsistent date formats (`19/12/2026`, `19 Dec`, `2026-12-19`), time notations (`6-7 pm`, `18:00-20:00`, `7 to 9 PM`), venue/court aliases, recurring academy notes (`every Tue & Thu till 28 Jan`), cancellations, duplicate entries, and clashes with bookings already made on the website.

This application solves that problem in two parts:
1. **Deterministic Register Importer:** Parses, normalises, validates, and reconciles legacy CSV rows against existing online bookings in `entered_at` priority order inside a single all-or-nothing SQLite transaction, emitting a line-by-line report for staff follow-up.
2. **Front-Desk Day Sheet:** Provides an HTTP API and printable web interface where desk staff select a venue and date, view bookings sorted chronologically, mark arrivals or no-shows within rule-enforced time windows, and record cash/UPI payments while masking customer phone numbers server-side.

---

## 3. Key Features

1. **Automated CSV Parsing:** RFC 4180 CSV reader (`src/csv.js`) supporting quoted fields, commas, and mixed line endings.
2. **Date and Time Normalisation:** Converts day-first numeric dates, ISO dates, and month-name strings to `YYYY-MM-DD`, and resolves 12-hour/24-hour time ranges (up to 3 hours) into hourly slot arrays.
3. **Venue Name Standardisation:** Maps venue and court aliases (`VN`, `Vijay Nagar`, `Rau`, `Palasia`, `Box 1`, `FB`, `Rooftop`, etc.) to canonical pitch IDs (`VN-C1`, `VN-C2`, `RAU-C1`, `RAU-F1`, `PL-F1`).
4. **Recurring Academy Booking Processing:** Expands `every` / `weekly <days> till <date>` schedules across matching weekdays while keeping recurring slots unpaid per rule 4.4.
5. **Duplicate Detection:** Identifies same-phone re-entries against existing website or register bookings (`DUPLICATE`).
6. **Online Booking Conflict Detection:** Preserves existing website bookings whenever a register row targets the same slot with a different phone number (`CONFLICT_ONLINE`).
7. **Register Conflict Resolution:** Processes rows by earliest `entered_at` timestamp (breaking ties by `row_no`) so the earlier customer keeps the slot (`CONFLICT_REGISTER`).
8. **Transactional SQLite Import:** Wraps the entire import in `BEGIN ... COMMIT` with automatic `ROLLBACK` on any unexpected failure.
9. **Idempotent Data Import:** Re-running the import without `--fresh` returns an identical report and creates zero duplicate rows.
10. **Unreadable Record Reporting:** Never guesses ambiguous values; records `BAD_DATE`, `BAD_TIME`, `UNKNOWN_PITCH`, and `NEEDS_PHONE` rows in `output/import-report.csv` with reasons.
11. **Front-Desk Day Sheet:** Displays one row per open hour and one column per pitch, including closed-day handling (e.g., Palasia on Mondays).
12. **Chronological Booking Display:** Orders all day-sheet rows strictly by start hour (`06:00` to `24:00`).
13. **Customer Arrival Management:** Supports `Arrived` (from 30 minutes before start), `No-show` (from 15 minutes after start), and `Undo`, persisted with `checkin_at` timestamps.
14. **Desk Payment Recording:** Records `cash` and `upi` payments in `desk_payments` and updates `bookings.paid_paise` atomically while blocking overpayments (`422 OVERPAY`).
15. **Server-Side Phone Number Masking:** Projects only `phoneLast4` in API responses—full 10-digit phone numbers are never transmitted to the frontend or printed on the day sheet.

---

## 4. Technology Stack

- **Runtime:** Node.js (`>= 22.13`, zero external npm dependencies)
- **Language:** JavaScript (ES Modules)
- **Database:** SQLite via built-in `node:sqlite` (`DatabaseSync`)
- **HTTP & Testing:** Built-in `node:http` and `node:test`
- **Frontend:** HTML5, CSS3 (with A4 landscape `@media print` rules), Vanilla JavaScript
- **Version Control & CI:** Git, GitHub Actions

---

## 5. System Architecture

```mermaid
flowchart TD
    A["Legacy CSV Register (data/register-export.csv)"] --> B["CSV Parsing (src/csv.js)"]
    B --> C["Data Normalisation (src/register/parse.js)"]
    C --> D["Validation & Rule Processing (entered_at order)"]
    D --> E["Duplicate & Conflict Detection"]
    E --> F["Transactional SQLite Import (src/register/importer.js)"]
    F --> G["Import Reports (output/import-report.csv & import-summary.txt)"]
    F --> H["Front-Desk API (src/desk.js & src/routes.js)"]
    H --> I["Day Sheet Interface (public/desk.html & public/desk.js)"]
```

### Major Source Files

- [`src/register/parse.js`](src/register/parse.js): Implements the six register cell readers (`parseDate`, `parseTimeRange`, `parsePitch`, `isCancelled`, `parseRecurrence`, `parsePaid`) and re-exports `normalisePhone`.
- [`src/register/importer.js`](src/register/importer.js): Implements `importRegister(db, csvText)` with `entered_at` sorting, row/slot rule checks, tariff pricing, advance allocation, and transactional persistence.
- [`src/desk.js`](src/desk.js): Implements `bookingView`, `daySheet`, `setCheckin`, and `addPayment` with server-side phone masking and IST time-window validation.
- [`public/desk.js`](public/desk.js): Renders the venue/date picker, summary totals, hourly booking grid, arrival/no-show controls, and payment dialog.
- [`db/migrations/001_create_tables.sql`](db/migrations/001_create_tables.sql): Defines `bookings` (with partial unique index `one_live_booking_per_slot`) and `desk_payments`.
- [`test/`](test/): Contains 25 provided tests (`parse.test.js`, `import-sample.test.js`, `import-rerun.test.js`, `desk.test.js`) and 9 tests in `my-import.test.js`.

---

## 6. Import Results

### Sample Register (`data/register-sample.csv`)

- **Source rows:** `42` (`row_no` 901–942)
- **Report entries:** `59` (matches `data/register-sample.expected.csv` line-for-line)
- **Breakdown:** `IMPORTED: 30` · `DUPLICATE: 3` · `CONFLICT_ONLINE: 2` · `CONFLICT_REGISTER: 2` · `PAST: 4` · `CLOSED: 4` · `CANCELLED: 2` · `BAD_DATE: 4` · `BAD_TIME: 3` · `UNKNOWN_PITCH: 3` · `NEEDS_PHONE: 2`
- **Imported value:** `₹38,400`
- **Paid before import:** `₹13,200`

### Full Register (`data/register-export.csv`)

- **Original source rows:** `537`
- **Report entries:** `717`
- **Imported booking occurrences:** `541`
- **Breakdown:** `IMPORTED: 541` · `DUPLICATE: 17` · `CONFLICT_ONLINE: 12` · `CONFLICT_REGISTER: 20` · `PAST: 73` · `CLOSED: 11` · `CANCELLED: 17` · `BAD_DATE: 6` · `BAD_TIME: 7` · `UNKNOWN_PITCH: 5` · `NEEDS_PHONE: 8`
- **Imported value:** `₹6,80,300`
- **Paid before import:** `₹2,32,200`

> **Why 537 source rows produce 717 report entries:** Multi-hour bookings (e.g., 2–3 hour slots) and recurring academy rows (`every Tue & Thu till 28 Jan`) expand into one slot evaluation per date and hour (`58` multi-slot rows generate `180` additional report lines, totaling `537 + 180 = 717`).

---

## 7. Database Reliability

- **Schema & Constraints:** `bookings` enforces `CHECK` constraints on `hour`, `amount_paise > 0`, `paid_paise >= 0`, `paid_paise <= amount_paise`, `status`, and `checkin`, while `desk_payments` references `bookings(id)` with foreign keys enabled.
- **Slot Uniqueness:** A partial unique index `one_live_booking_per_slot ON bookings (slot_id) WHERE status = 'booked'` guarantees at most one active booking per pitch-hour at the database level.
- **Transactions & Rollback:** Both `importRegister()` and `addPayment()` execute inside explicit `BEGIN ... COMMIT` transactions with `ROLLBACK` on error.
- **Idempotent Re-runs:** Re-importing the same CSV matches existing `register_row` bookings by `slot_id`, emits `IMPORTED` in the report, and inserts zero duplicate rows.

---

## 8. Front-Desk Day Sheet

The day sheet (`public/desk.html` + `public/desk.js`) gives each venue's desk staff a single-screen daily view:
- **Venue & Date Selectors:** Switch between `Khelbaadi Vijay Nagar`, `Khelbaadi Rau`, and `Khelbaadi Palasia` for any date.
- **Daily Totals:** Live summary cards for `Bookings`, `Arrived`, `No-show`, `Value`, `Paid`, and `Still due`.
- **Hourly Grid:** Chronological rows showing customer name, `Phone ending XXXX`, booking source badge (`online` / `register` / `desk`), fee/paid/due amounts, check-in status, and `Arrived`, `No-show`, `Undo`, and `Take payment` actions.
- **Print Layout:** A4 landscape print styling hides interactive controls and prints the full day sheet cleanly for gate use.

---

## 9. Screenshots

<p align="center">
  <img src="docs/day-sheet-VN-2026-12-19.png"
       alt="Khelbaadi Turfs Front Desk Day Sheet"
       width="900">
</p>

- **Printable PDF:** [docs/day-sheet-VN-2026-12-19.pdf](docs/day-sheet-VN-2026-12-19.pdf)

---

## 10. Testing and Quality Assurance

All automated tests run via Node's built-in test runner (`npm test`):

- **Total:** `34` tests (`34` passing, `0` failing, `0` skipped)
  - **25 provided tests:** `test/parse.test.js` (10), `test/import-sample.test.js` (4), `test/import-rerun.test.js` (2), `test/desk.test.js` (9).
  - **9 tests in `test/my-import.test.js`:** Covers 12-1 pm and start-only time parsing, phone normalisation edge cases, `entered_at` tie-breaking by `row_no`, `PAST` vs `CLOSED` precedence, online-duplicate detection, mid-import database rollback, zero-due payment & overpayment blocking, and Rau chronological day-sheet masking.
- **Verification Reports:** See [FINAL_QA_REPORT.md](FINAL_QA_REPORT.md) and [FINAL_LOCAL_VERIFICATION.md](FINAL_LOCAL_VERIFICATION.md).

---

## 11. How to Run the Project

### Prerequisites

- **Node.js `>= 22.13`** (`node -v`) — no `npm install` required.

### Commands (from the repository root)

1. **Run all tests:**
   ```bash
   npm test
   ```
2. **Run the sample import (isolated database):**
   ```bash
   npm run import -- data/register-sample.csv --db=sample.db --fresh
   ```
3. **Run the full 537-row import:**
   ```bash
   npm run import -- data/register-export.csv --fresh
   ```
4. **Start the demo server (clock set to Saturday 19 Dec 2026, 6:20 pm IST):**
   ```bash
   npm run demo
   ```
5. **Start the server with the live system clock:**
   ```bash
   npm start
   ```
6. **Open the day sheet in your browser:**
   ```text
   http://localhost:3000/desk.html?venue=VN&date=2026-12-19
   ```

---

## 12. Documentation

- [IMPORT-NOTES.md](IMPORT-NOTES.md) — Format inventory, rows 908/924/925/928 walkthrough, 10 manual spot-checks, and desk action lists.
- [FINAL_QA_REPORT.md](FINAL_QA_REPORT.md) — Full quality assurance report across all mandatory and optional criteria.
- [FINAL_LOCAL_VERIFICATION.md](FINAL_LOCAL_VERIFICATION.md) — Independent local verification audit.
- [output/import-report.csv](output/import-report.csv) — Line-by-line import report for all 537 source rows (717 entries).
- [output/import-summary.txt](output/import-summary.txt) — Summary counts and financial totals.

---

## 13. Attribution

Completed as part of the **Torodo Full Stack Development Internship**. This project was developed by applying practical software engineering, data processing, database management, and full-stack development concepts to the Khelbaadi Turfs assignment.

- **Program:** Torodo (by Workora)
- **Assignment:** Task 3 – Data Import and Front-Desk Day Sheet
- **Website:** [https://torodo.in/](https://torodo.in/)

*Disclaimer: This repository is an individual educational internship assignment and is not an official Torodo or Workora product.*
