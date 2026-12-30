// The front-desk day sheet, check-in and desk payments. Rules: docs/desk-rules.md.
import { ApiError } from './http.js';
import { istMs, istParts, isValidDate, weekdayOf } from './ist.js';
import { getVenue, openHoursOf } from './venues.js';

/** Rule D2: what the desk may see about one booking (a row of the bookings table). */
export function bookingView(row) {
  return {
    id: row.id,
    ref: row.ref,
    slotId: row.slot_id,
    start: `${String(row.hour).padStart(2, '0')}:00`,
    name: row.customer_name,
    phoneLast4: String(row.phone).slice(-4),
    source: row.source,
    amountPaise: row.amount_paise,
    paidPaise: row.paid_paise,
    duePaise: row.amount_paise - row.paid_paise,
    checkin: row.checkin ?? null,
  };
}

/** Rules D1 and D3: GET /api/desk/day?venue=VN&date=2026-12-19 */
export function daySheet(db, venueId, date) {
  const venue = getVenue(venueId);
  if (!venue) throw new ApiError(404, 'NO_SUCH_VENUE', 'Unknown venue.');
  if (!isValidDate(date)) throw new ApiError(400, 'INVALID_INPUT', 'Date must be a valid YYYY-MM-DD date.');

  const weekday = weekdayOf(date);
  const hours = openHoursOf(venue, date);
  const pitches = venue.pitches.map((p) => ({ id: p.id, sport: p.sport, label: p.label }));
  const venueInfo = { id: venue.id, name: venue.name, area: venue.area };

  if (hours.length === 0) {
    return {
      venue: venueInfo,
      date,
      weekday,
      closed: true,
      pitches,
      rows: [],
      totals: { bookings: 0, arrived: 0, noShow: 0, amountPaise: 0, paidPaise: 0, duePaise: 0 },
    };
  }

  const pitchIds = pitches.map((p) => p.id);
  const placeholders = pitchIds.map(() => '?').join(', ');
  const booked = db.prepare(
    `SELECT * FROM bookings
     WHERE date = ? AND status = 'booked' AND pitch_id IN (${placeholders})
     ORDER BY hour ASC, pitch_id ASC`,
  ).all(date, ...pitchIds);

  const byKey = new Map();
  let arrived = 0;
  let noShow = 0;
  let amountPaise = 0;
  let paidPaise = 0;

  for (const row of booked) {
    const view = bookingView(row);
    byKey.set(`${row.hour}:${row.pitch_id}`, view);
    if (view.checkin === 'arrived') arrived += 1;
    else if (view.checkin === 'no_show') noShow += 1;
    amountPaise += view.amountPaise;
    paidPaise += view.paidPaise;
  }

  const rows = hours.map((h) => ({
    start: `${String(h).padStart(2, '0')}:00`,
    end: `${String(h + 1).padStart(2, '0')}:00`,
    cells: pitches.map((p) => byKey.get(`${h}:${p.id}`) ?? null),
  }));

  return {
    venue: venueInfo,
    date,
    weekday,
    closed: false,
    pitches,
    rows,
    totals: {
      bookings: booked.length,
      arrived,
      noShow,
      amountPaise,
      paidPaise,
      duePaise: amountPaise - paidPaise,
    },
  };
}

/** Rule D4: POST /api/desk/bookings/:id/checkin  { "status": "arrived" | "no_show" | null } */
export function setCheckin(db, id, body, now) {
  if (!body || typeof body !== 'object' || !('status' in body) ||
      (body.status !== 'arrived' && body.status !== 'no_show' && body.status !== null)) {
    throw new ApiError(400, 'INVALID_INPUT', 'Status must be "arrived", "no_show", or null.');
  }

  const bookingId = Number(id);
  const row = Number.isInteger(bookingId) && bookingId > 0
    ? db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId)
    : null;
  if (!row) throw new ApiError(404, 'NO_SUCH_BOOKING', 'No booking found with that ID.');
  if (row.status === 'cancelled') throw new ApiError(409, 'CANCELLED', 'Cancelled bookings cannot be checked in.');

  const todayIst = istParts(now).date;
  if (todayIst > row.date) {
    throw new ApiError(422, 'DAY_CLOSED', 'This booking day has already ended.');
  }

  const slotStartMs = istMs(row.date, row.hour, 0);
  if (body.status === 'arrived' && now < slotStartMs - 30 * 60 * 1000) {
    throw new ApiError(422, 'TOO_EARLY', 'Too early to mark arrived (available 30 minutes before start).');
  }
  if (body.status === 'no_show' && now < slotStartMs + 15 * 60 * 1000) {
    throw new ApiError(422, 'TOO_EARLY', 'Too early to mark no-show (available 15 minutes after start).');
  }

  const checkinAt = body.status === null ? null : now;
  db.prepare('UPDATE bookings SET checkin = ?, checkin_at = ? WHERE id = ?').run(body.status, checkinAt, row.id);
  return bookingView(db.prepare('SELECT * FROM bookings WHERE id = ?').get(row.id));
}

/** Rule D5: POST /api/desk/bookings/:id/payments  { "amountPaise": 50000, "method": "cash" | "upi" } */
export function addPayment(db, id, body, now) {
  if (!body || typeof body !== 'object' ||
      !Number.isInteger(body.amountPaise) || body.amountPaise <= 0 ||
      (body.method !== 'cash' && body.method !== 'upi')) {
    throw new ApiError(400, 'INVALID_INPUT', 'Provide a whole-number amountPaise > 0 and method "cash" or "upi".');
  }

  const bookingId = Number(id);
  db.exec('BEGIN');
  try {
    const row = Number.isInteger(bookingId) && bookingId > 0
      ? db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId)
      : null;
    if (!row) throw new ApiError(404, 'NO_SUCH_BOOKING', 'No booking found with that ID.');
    if (row.status === 'cancelled') throw new ApiError(409, 'CANCELLED', 'Cannot take payment for a cancelled booking.');
    if (row.paid_paise + body.amountPaise > row.amount_paise) {
      throw new ApiError(422, 'OVERPAY', 'Payment exceeds the remaining due amount.');
    }

    db.prepare('INSERT INTO desk_payments (booking_id, amount_paise, method, created_at) VALUES (?, ?, ?, ?)')
      .run(row.id, body.amountPaise, body.method, now);
    db.prepare('UPDATE bookings SET paid_paise = paid_paise + ? WHERE id = ?')
      .run(body.amountPaise, row.id);

    const updated = db.prepare('SELECT * FROM bookings WHERE id = ?').get(row.id);
    db.exec('COMMIT');
    return bookingView(updated);
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
