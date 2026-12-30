// Imports the desk register into the bookings table. Rules: docs/register-import-rules.md.
import { clock } from '../clock.js';
import { parseCsv } from '../csv.js';
import { weekdayOf } from '../ist.js';
import { priceFor } from '../tariff.js';
import { getPitch, makeSlotId, openHoursOf } from '../venues.js';
import { isCancelled, normalisePhone, parseDate, parsePaid, parsePitch, parseRecurrence, parseTimeRange } from './parse.js';

export const GO_LIVE = '2026-12-15';
export const OUTCOMES = ['IMPORTED', 'DUPLICATE', 'CONFLICT_ONLINE', 'CONFLICT_REGISTER', 'PAST', 'CLOSED',
  'CANCELLED', 'BAD_DATE', 'BAD_TIME', 'UNKNOWN_PITCH', 'NEEDS_PHONE'];

/** Booking reference for a slot imported from a register row: RG-0412-20261219-18 (rule 4.5). */
export function refFor(rowNo, slotId) {
  const m = /^(.+)-(\d{4})-(\d{2})-(\d{2})-(\d{2})$/.exec(slotId);
  return `RG-${String(rowNo).padStart(4, '0')}-${m[2]}${m[3]}${m[4]}-${m[5]}`;
}

/** '2026-12-31' plus 1 day -> '2027-01-01'. */
export function addDays(date, n) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function expandDates(startDate, recurrence) {
  if (!recurrence) return [startDate];
  const daysSet = new Set(recurrence.days);
  const dates = [];
  for (let d = startDate; d <= recurrence.until; d = addDays(d, 1)) {
    if (daysSet.has(weekdayOf(d))) dates.push(d);
  }
  return dates;
}

/**
 * Imports the register CSV text and returns the report: one entry per line of
 * output/import-report.csv, sorted by row number (rule 6):
 *   { rowNo: 901, slotId: 'VN-C1-2026-12-19-18', outcome: 'IMPORTED', bookingRef: 'RG-0901-20261219-18', note: '' }
 * A row-level outcome (CANCELLED, BAD_DATE, ...) has slotId '' and bookingRef ''.
 */
export function importRegister(db, csvText) {
  const rawRows = parseCsv(csvText);
  if (rawRows.length === 0) return [];

  const rows = rawRows
    .map((r) => ({ ...r, rowNo: Number(r.row_no) }))
    .sort((a, b) => {
      const ea = String(a.entered_at ?? '');
      const eb = String(b.entered_at ?? '');
      if (ea !== eb) return ea < eb ? -1 : 1;
      return a.rowNo - b.rowNo;
    });

  const report = [];

  db.exec('BEGIN');
  try {
    const liveBySlot = new Map();
    const existingRows = db.prepare(
      `SELECT ref, slot_id, phone, source, register_row FROM bookings WHERE status = 'booked'`,
    ).all();
    for (const b of existingRows) liveBySlot.set(b.slot_id, b);

    const insertBooking = db.prepare(
      `INSERT INTO bookings
         (ref, slot_id, pitch_id, date, hour, customer_name, phone, amount_paise, paid_paise, source, register_row, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'register', ?, 'booked', ?)`,
    );

    const nowMs = clock.now();

    for (const row of rows) {
      const rowNo = row.rowNo;

      if (isCancelled(row.notes)) {
        report.push({ rowNo, slotId: '', outcome: 'CANCELLED', bookingRef: '', note: 'cancelled or shifted' });
        continue;
      }

      const startDate = parseDate(row.date);
      const recurrence = parseRecurrence(row.notes);
      if (!startDate || recurrence === 'BAD') {
        report.push({ rowNo, slotId: '', outcome: 'BAD_DATE', bookingRef: '', note: 'unreadable date or repeat' });
        continue;
      }
      const dates = expandDates(startDate, recurrence);
      if (dates.length === 0) {
        report.push({ rowNo, slotId: '', outcome: 'BAD_DATE', bookingRef: '', note: 'repeat gives no dates' });
        continue;
      }

      const hours = parseTimeRange(row.time);
      if (!hours) {
        report.push({ rowNo, slotId: '', outcome: 'BAD_TIME', bookingRef: '', note: 'unreadable time' });
        continue;
      }

      const pitchId = parsePitch(row.venue, row.court);
      if (!pitchId) {
        report.push({ rowNo, slotId: '', outcome: 'UNKNOWN_PITCH', bookingRef: '', note: 'unknown venue or court' });
        continue;
      }

      const phone = normalisePhone(row.phone);
      if (!phone) {
        report.push({ rowNo, slotId: '', outcome: 'NEEDS_PHONE', bookingRef: '', note: 'missing or invalid phone' });
        continue;
      }

      const pitch = getPitch(pitchId);
      const venue = pitch.venue;
      const customerName = String(row.customer ?? '').trim() || '(no name)';
      const paidInfo = parsePaid(row.paid);
      const isRepeating = recurrence !== null;
      let remainingAdvance = !isRepeating && paidInfo.kind === 'advance' ? paidInfo.paise : 0;

      for (const date of dates) {
        const openHours = new Set(openHoursOf(venue, date));
        for (const hour of hours) {
          const slotId = makeSlotId(pitchId, date, hour);

          if (date < GO_LIVE) {
            report.push({ rowNo, slotId, outcome: 'PAST', bookingRef: '', note: 'before go-live' });
            continue;
          }

          if (!openHours.has(hour)) {
            report.push({ rowNo, slotId, outcome: 'CLOSED', bookingRef: '', note: 'venue closed' });
            continue;
          }

          const existing = liveBySlot.get(slotId);
          if (existing) {
            if (existing.source === 'register' && existing.register_row === rowNo) {
              report.push({ rowNo, slotId, outcome: 'IMPORTED', bookingRef: existing.ref, note: '' });
            } else if (existing.phone === phone) {
              report.push({ rowNo, slotId, outcome: 'DUPLICATE', bookingRef: existing.ref, note: 'same phone' });
            } else if (existing.source === 'online') {
              report.push({ rowNo, slotId, outcome: 'CONFLICT_ONLINE', bookingRef: existing.ref, note: 'call customer' });
            } else {
              report.push({ rowNo, slotId, outcome: 'CONFLICT_REGISTER', bookingRef: existing.ref, note: 'call customer' });
            }
            continue;
          }

          const ref = refFor(rowNo, slotId);
          const amountPaise = priceFor(pitchId, date, hour);
          let paidPaise = 0;
          if (!isRepeating) {
            if (paidInfo.kind === 'full') paidPaise = amountPaise;
            else if (paidInfo.kind === 'advance' && remainingAdvance > 0) {
              paidPaise = Math.min(remainingAdvance, amountPaise);
              remainingAdvance -= paidPaise;
            }
          }

          insertBooking.run(ref, slotId, pitchId, date, hour, customerName, phone, amountPaise, paidPaise, rowNo, nowMs);
          liveBySlot.set(slotId, { ref, slot_id: slotId, phone, source: 'register', register_row: rowNo });
          report.push({ rowNo, slotId, outcome: 'IMPORTED', bookingRef: ref, note: '' });
        }
      }
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  report.sort((a, b) => a.rowNo - b.rowNo);
  return report;
}
