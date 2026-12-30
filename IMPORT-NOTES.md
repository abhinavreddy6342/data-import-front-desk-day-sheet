# Task 3: Data Import and Front-Desk Day Sheet

## 1. Project Overview and Result

Khelbaadi Turfs (fictional) is moving from a shared Google Sheet (**desk register**) to a SQLite-backed front-desk application on **15 December 2026** (go-live). This project implements the six register cell parsers (`src/register/parse.js`), the transactional register importer (`src/register/importer.js`), the front-desk HTTP API (`src/desk.js`), and the printable front-desk day sheet UI (`public/desk.js`).

### Full Register Import Result (`output/import-summary.txt`)

```
Khelbaadi register import
register rows 537
report lines 717
IMPORTED 541
DUPLICATE 17
CONFLICT_ONLINE 12
CONFLICT_REGISTER 20
PAST 73
CLOSED 11
CANCELLED 17
BAD_DATE 6
BAD_TIME 7
UNKNOWN_PITCH 5
NEEDS_PHONE 8
imported value ₹6,80,300
paid before import ₹2,32,200
```

### Summary Explanation (6–8 Sentences)

To start the application, first run `npm run import -- data/register-export.csv --fresh` from the `starter/` directory to populate `khelbaadi-desk.db`, and then run `npm start` (or `npm run demo` for the Saturday 19 December 2026 demo clock) and open `http://localhost:3000/desk.html`. In the 537-row full register export, 511 rows are structurally readable (producing 691 slot evaluations, of which 541 slots are cleanly `IMPORTED`, 17 are `DUPLICATE`, 12 are `CONFLICT_ONLINE`, 20 are `CONFLICT_REGISTER`, 73 are `PAST`, 11 are `CLOSED`, and 17 rows are `CANCELLED`). The remaining 26 rows could not be read due to invalid dates (`BAD_DATE`: 6), invalid times (`BAD_TIME`: 7), unknown venue/court names (`UNKNOWN_PITCH`: 5), or missing/invalid phone numbers (`NEEDS_PHONE`: 8). Every unreadable row is excluded from SQLite, preserved with its `row_no` and reason in `output/import-report.csv`, and never guessed. Repeat imports avoid duplicate records by running inside a single SQLite transaction, matching existing live bookings by `slot_id`, returning `IMPORTED` idempotently for slots already owned by the same `register_row`, and enforcing a partial unique index `one_live_booking_per_slot` on `bookings(slot_id) WHERE status = 'booked'`. The front-desk day sheet lets staff pick a venue and date, displays bookings sorted chronologically by start hour with masked phone numbers (`Phone ending XXXX`), and supports persisted check-in (`arrived`, `no_show`, undo) and cash/UPI desk payments.

---

## 2. Baseline and Final Test Results

- **Original baseline (`npm test` before implementation):** 26 tests total — 0 passed, 26 failed, 0 skipped (`parse.test.js`, `import-sample.test.js`, `import-rerun.test.js`, `desk.test.js`, and 1 example in `my-import.test.js` all failed with `Not written yet` or `501 NOT_WRITTEN`).
- **Final test suite (`npm test` after implementation):** 34 tests total — 34 passed, 0 failed, 0 skipped (all 25 provided tests + 9 tests in `test/my-import.test.js`).

---

## 3. Sample & Full Register Format Analysis

- **Sample register (`data/register-sample.csv`):** 42 rows (`row_no` 901–942), expanding to 59 report lines in `data/register-sample.expected.csv`.
- **Full register (`data/register-export.csv`):** 537 rows (`row_no` 1–537), expanding to 717 report lines.
- **Distinct date format styles in `register-sample.csv` (8 styles):**
  1. `DD/MM/YYYY` (e.g. `19/12/2026`, plus invalid `12/19/2026`, `31/11/2026`)
  2. `DD/MM/YY` (e.g. `19/12/26`)
  3. `DD-MM-YYYY` (e.g. `19-12-2026`)
  4. `DD-MM-YY` (e.g. `19-12-26`)
  5. `YYYY-MM-DD` (ISO, e.g. `2026-12-19`)
  6. `D MMM` / `DD MMM` (e.g. `19 Dec`, `1 Jan`, `15 Feb`, `31 Nov`)
  7. `MMM D` / `MMM DD` (e.g. `Dec 20`, `Jan 2`)
  8. `DD-MMM-YY` (e.g. `21-Dec-26`)
- **Distinct place/venue strings in `register-sample.csv` (7 strings, 6 valid):** `VN`, `Vijay Nagar`, `RAU`, `Rau`, `PL`, `Palasia`, and unknown `Bhawarkua` (`vijaynagar` also appears in `register-export.csv`).
- **Canonical venue & pitch codes:**
  - `VN` (`vn`, `vijaynagar`) -> `VN-C1`, `VN-C2`
  - `RAU` (`rau`) -> `RAU-C1`, `RAU-F1`
  - `PL` (`pl`, `palasia`) -> `PL-F1`

---

## 4. Normalisation Strategies & Six Parser Readers (`src/register/parse.js`)

1. **`parseDate(text)` (Rule 3.1):** Normalises numeric day-first dates (`D/M/Y`, `D-M-Y` with 2- or 4-digit years where 2-digit means `20xx`), ISO (`YYYY-MM-DD`), and month-name formats (`19 Dec`, `Dec 19`, `21-Dec-26`) to `YYYY-MM-DD`. Missing years default to `2026` for December and `2027` for January; any other month without a year or any invalid calendar date returns `null`.
2. **`parseTimeRange(text)` (Rule 3.2):** Normalises `to`, `-`, `–`, `—`, and `noon` -> `pm`, rejects non-`:00` minutes, applies 24-hour clock when no `am/pm` is present, resolves single-sided `am/pm` (flipping the start's `am/pm` if needed so `start < end`), and enforces `start < end`, `end <= 24`, and duration `<= 3` hours. Returns an array of start hours (e.g. `[18, 19]`) or `null`.
3. **`parsePitch(venueText, courtText)` (Rule 3.3):** Strips spaces, dots, hyphens, and underscores case-insensitively and maps to `VN-C1`, `VN-C2`, `RAU-C1`, `RAU-F1`, or `PL-F1` (allowing blank court only at Palasia). Returns `null` for unknown venues/courts.
4. **`isCancelled(notes)` (Rule 3.5):** Returns `true` for whole-word `cancel*`, `cxl`, or `shifted to`, and `false` for `shifted from` or regular notes.
5. **`parseRecurrence(notes)` (Rule 3.6):** Parses `every`/`weekly <weekdays> till <date>` into `{ days, until }`, returning `null` if no repeat keyword is present and `'BAD'` if malformed.
6. **`parsePaid(text)` (Rule 3.7):** Returns `{ kind: 'full' | 'advance' | 'none', paise }` supporting `Y`/`paid`/`PAID (UPI)` for full payment and `adv 500`/`advance 1,000`/`₹300 adv` for rupee advances.
- **Phone normalisation (`normalisePhone` in `src/phone.js`, Rule 3.4):** Strips spaces/hyphens, removes leading `+91`, `91` (12 digits), or `0` (11 digits), and validates 10 digits starting with `6–9`.
- **Unread rows:** Never guessed; emitted as a single row-level line in `output/import-report.csv` with empty `slot_id` and `booking_ref` and a descriptive `note`.

---

## 5. Import Priority, Conflicts & Four Key Examples

- **Processing order (Rule 4.1):** Rows are sorted by `entered_at` ascending (earliest first), breaking ties by `row_no` ascending—not CSV file order.
- **Slot precedence (Rule 4.3):** `PAST` -> `CLOSED` -> `IMPORTED` (same `register_row`) -> `DUPLICATE` (same phone) -> `CONFLICT_ONLINE` (website wins) -> `CONFLICT_REGISTER` (earlier `entered_at` register row wins) -> `IMPORTED`.
- **Row 908 vs Row 909:** Row 908 (`entered_at = 2026-12-10 11:00:00`) has a smaller `row_no` than Row 909 (`entered_at = 2026-12-09 18:30:00`), but Row 909 was entered earlier, so Row 909 is processed first, keeps `VN-C1-2026-12-20-10` (`IMPORTED`), and Row 908 receives `CONFLICT_REGISTER` (`RG-0909-20261220-10`).
- **Row 924:** `Little Champs Academy` (`every Wed & Fri till 25/12/2026`, `6-8 am`, `paid = Y`) expands to 8 slots across 16, 18, 23, 25 Dec. Seven slots are `IMPORTED` with `paid_paise = 0` (repeats are never marked paid per Rule 4.4), and `VN-C2-2026-12-23-07` is `CONFLICT_ONLINE` (`KB-UWFPGJ`).
- **Row 925:** `Rau Juniors FC` (`EVERY SAT,SUN TILL 27 Dec`) expands to 6 dates. 12 Dec and 13 Dec are `PAST`; 19, 26, 27 Dec are `IMPORTED`; 20 Dec is `CONFLICT_REGISTER` (`RG-0936-20261220-07`) because Row 936 (`2026-12-08 10:00:00`) was entered earlier than Row 925 (`2026-12-08 13:30:00`).
- **Row 928:** `11-12 am` resolves `12 am` (end) as `24:00` and `11 am` (start) as `11:00`, which is a 13-hour span exceeding the 3-hour maximum (Rule 3.2), so `parseTimeRange` returns `null` and the row becomes `BAD_TIME`.

---

## 6. Sample & Full Import Verification + Idempotency

- **Sample import (`npm run import -- data/register-sample.csv --db=sample.db --fresh`):**
  `register rows 42`, `report lines 59`, `IMPORTED 30`, `DUPLICATE 3`, `CONFLICT_ONLINE 2`, `CONFLICT_REGISTER 2`, `PAST 4`, `CLOSED 4`, `CANCELLED 2`, `BAD_DATE 4`, `BAD_TIME 3`, `UNKNOWN_PITCH 3`, `NEEDS_PHONE 2`, `imported value ₹38,400`, `paid before import ₹13,200`. Matches `data/register-sample.expected.csv` line-for-line.
- **Full import (`npm run import -- data/register-export.csv --fresh`):**
  `IMPORTED 541`, `imported value ₹6,80,300`, `paid before import ₹2,32,200`.
- **Idempotency check:** Running `npm run import -- data/register-export.csv` a second time without `--fresh` produced the exact same summary and kept database counts unchanged (`online: 244`, `register: 541`).
- **Transaction behaviour:** `importRegister()` wraps the entire import in `BEGIN ... COMMIT` with `ROLLBACK` on any unexpected error, ensuring all-or-nothing atomicity.

---

## 7. Rows the Desks Must Fix in the Sheet

| Outcome | Rows |
| --- | --- |
| BAD_DATE | 381, 386, 399, 501, 517, 522 |
| BAD_TIME | 367, 424, 456, 470, 476, 489, 519 |
| UNKNOWN_PITCH | 383, 403, 425, 433, 478 |
| NEEDS_PHONE | 391, 429, 435, 449, 452, 454, 509, 518 |

---

## 8. Customers to Call (`CONFLICT_ONLINE` and `CONFLICT_REGISTER`)

### `CONFLICT_ONLINE` (12 lines)
- Row `180` | `VN-C2-2026-12-15-07` | `KB-8WCUUQ`
- Row `236` | `VN-C1-2026-12-17-17` | `KB-NTTCSJ`
- Row `288` | `VN-C2-2026-12-27-17` | `KB-4QDDDW`
- Row `295` | `RAU-F1-2026-12-15-17` | `KB-38RM4G`
- Row `304` | `RAU-F1-2026-12-26-17` | `KB-QMTL4J`
- Row `334` | `RAU-C1-2026-12-17-06` | `KB-7ESE66`
- Row `334` | `RAU-C1-2026-12-24-06` | `KB-FC79DP`
- Row `349` | `RAU-C1-2026-12-27-21` | `KB-97E7XX`
- Row `378` | `RAU-C1-2026-12-28-21` | `KB-F4JA79`
- Row `389` | `RAU-C1-2026-12-26-20` | `KB-CTNFL6`
- Row `415` | `VN-C2-2026-12-22-21` | `KB-DM9AHM`
- Row `427` | `RAU-C1-2026-12-17-17` | `KB-YF79LG`

### `CONFLICT_REGISTER` (20 lines)
- Row `20` | `VN-C2-2026-12-25-13` | `RG-0038-20261225-13`
- Row `22` | `VN-C1-2026-12-24-19` | `RG-0036-20261224-19`
- Row `118` | `PL-F1-2026-12-29-07` | `RG-0093-20261229-07`
- Row `134` | `VN-C2-2026-12-29-22` | `RG-0115-20261229-22`
- Row `172` | `VN-C1-2027-01-01-21` | `RG-0165-20270101-21`
- Row `175` | `PL-F1-2026-12-30-18` | `RG-0130-20261230-18`
- Row `216` | `RAU-F1-2027-01-13-07` | `RG-0057-20270113-07`
- Row `242` | `VN-C1-2027-01-10-07` | `RG-0234-20270110-07`
- Row `245` | `VN-C1-2027-01-01-19` | `RG-0250-20270101-19`
- Row `292` | `VN-C2-2027-01-13-17` | `RG-0277-20270113-17`
- Row `301` | `VN-C2-2026-12-15-06` | `RG-0180-20261215-06`
- Row `330` | `VN-C2-2027-01-05-17` | `RG-0323-20270105-17`
- Row `339` | `VN-C2-2026-12-15-06` | `RG-0180-20261215-06`
- Row `384` | `RAU-F1-2026-12-23-06` | `RG-0216-20261223-06`
- Row `408` | `RAU-F1-2026-12-18-07` | `RG-0216-20261218-07`
- Row `418` | `RAU-F1-2027-01-08-06` | `RG-0216-20270108-06`
- Row `477` | `RAU-F1-2027-01-01-21` | `RG-0373-20270101-21`
- Row `485` | `RAU-F1-2027-01-06-06` | `RG-0216-20270106-06`
- Row `500` | `VN-C1-2026-12-28-15` | `RG-0044-20261228-15`
- Row `506` | `RAU-C1-2026-12-30-21` | `RG-0512-20261230-21`

---

## 9. Ten Manual Spot-Checks (Full Register)

| Row | Raw CSV Summary | Expected Outcome | Report Output | Correct? |
| --- | --- | --- | --- | --- |
| `1` | `VN`, `15-12-2026`, `8-9 pm`, `Box-1`, `Salman`, `Y` | `IMPORTED` | `IMPORTED` (`RG-0001-20261215-20`) | Yes |
| `27` | `vijaynagar`, `09/01/2027`, `10pm-11pm`, `B1`, `Yash` (same phone as row 23) | `DUPLICATE` | `DUPLICATE` (`RG-0023-20270109-22`) | Yes |
| `180` | `Vijay Nagar`, `15/12/2026`, `6am-8am`, `Box 2`, `every Tue & Thu till 28 Jan` | `CONFLICT_ONLINE` on `15 Dec 07:00` | `CONFLICT_ONLINE` (`KB-8WCUUQ`) | Yes |
| `20` | `Vijay Nagar`, `25/12/2026`, `1-2 pm`, `B2`, `entered_at 2026-11-04 10:48:36` (row 38 was `2026-11-03`) | `CONFLICT_REGISTER` | `CONFLICT_REGISTER` (`RG-0038-20261225-13`) | Yes |
| `5` | `Rau`, `8-Dec-26`, `6am-7am`, `Cricket box` (before 15 Dec go-live) | `PAST` | `PAST` | Yes |
| `214` | `PL`, `2026-12-14`, `20-21`, `weekly Mon/Wed till 20 Jan` (Mon 21 Dec closed at Palasia) | `CLOSED` on `2026-12-21` | `CLOSED` (`PL-F1-2026-12-21-20`) | Yes |
| `99` | `Rau`, `Jan 12`, `8pm-9pm`, `Football`, `notes: CXL` | `CANCELLED` | `CANCELLED` | Yes |
| `381` | `Rau`, `32/12/2026`, `5pm-6pm`, `5s` (invalid calendar day 32) | `BAD_DATE` | `BAD_DATE` | Yes |
| `367` | `vijaynagar`, `02/01/2027`, `7-6 pm`, `Box-1` (start after end) | `BAD_TIME` | `BAD_TIME` | Yes |
| `383` | `VN`, `09/01/2027`, `5-6 pm`, `court: ''` (blank court at VN) | `UNKNOWN_PITCH` | `UNKNOWN_PITCH` | Yes |

*(Also verified Row `391` with blank phone -> `NEEDS_PHONE`.)*

---

## 10. Day-Sheet API, Phone Masking, Check-in & Payments

- **Endpoints (`src/desk.js`, `src/routes.js`):**
  - `GET /api/venues`
  - `GET /api/desk/day?venue=VN&date=2026-12-19`
  - `POST /api/desk/bookings/:id/checkin`
  - `POST /api/desk/bookings/:id/payments`
- **Phone masking:** `bookingView(row)` only projects `phoneLast4: String(row.phone).slice(-4)` and omits the `phone` column entirely, so no 10-digit number can ever appear in API JSON or the UI.
- **Check-in (`setCheckin`):** Validates `status` (`arrived`, `no_show`, `null`), booking existence/status, IST day not closed (`422 DAY_CLOSED`), and time windows (`-30m` for `arrived`, `+15m` for `no_show`, `422 TOO_EARLY`), updating `checkin` and `checkin_at`.
- **Payments (`addPayment`):** Validates integer `amountPaise > 0` and `method` (`cash` | `upi`), rejects overpayments (`422 OVERPAY`), and atomically inserts into `desk_payments` and increments `bookings.paid_paise` inside a SQLite transaction.

---

## 11. Three Decisions & One Question for the Owner

### Three Decisions
1. **Repeat rows with `paid = Y` or `adv` (Rule 4.4):** Row 924 (`Little Champs Academy`) has `paid = Y`, but Rule 4.4 states repeating rows always have `paid_paise = 0` because academies pay monthly. `importer.js` enforces `isRepeating => paidPaise = 0`.
2. **Order of checks on `PAST` vs `CLOSED` (Rule 4.3):** When a repeating row includes a date before go-live (`2026-12-15`) that also falls on a closed day (e.g. Row 214 on Monday `2026-12-14` at Palasia), `PAST` is checked before `CLOSED` as specified in Rule 4.3.
3. **12-hour ranges with `am/pm` only at the end (Rule 3.2):** For `11-12 am`, `12 am` as the end means `24:00`, so `11 am` (`11:00`) is `< 24:00`, yielding a 13-hour span which exceeds the 3-hour limit and returns `null` (`BAD_TIME`).

### One Question for the Owner
- For **repeating academy bookings** that have `paid = Y` or `adv 500` in the sheet (such as Row 180 and Row 924), should the desk app track whether they have already paid their monthly invoice elsewhere, or should those advance amounts be credited to a separate academy ledger?

---

## 12. Deliverables, Artifacts & Running Instructions

- **Additional tests:** 9 tests in `test/my-import.test.js` (covering rules 3.1, 3.2, 3.4, 4.1, 4.2, 4.3, 5 rollback, D1/D2, D5).
- **Screenshot:** `docs/day-sheet-VN-2026-12-19.png`
- **Printable PDF:** `docs/day-sheet-VN-2026-12-19.pdf`
- **How to run:**
  1. `npm test` — runs all 34 tests.
  2. `npm run import -- data/register-export.csv --fresh` — imports the full 537-row register into `khelbaadi-desk.db` and writes `output/import-report.csv` and `output/import-summary.txt`.
  3. `npm run demo` (or `npm start`) — starts the server at `http://localhost:3000/desk.html`.
