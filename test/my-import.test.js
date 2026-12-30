// Original tests for rules not covered by the provided test files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalisePhone, parseDate, parseTimeRange } from '../src/register/parse.js';
import { importRegister } from '../src/register/importer.js';
import { addBooking, freshDb, startDesk } from './helpers.js';

const HEADER = 'row_no,entered_at,entered_by,venue,date,time,court,customer,phone,amount,paid,notes\n';

test('example: 3.1 a two-digit year means 20xx', () => {
  assert.equal(parseDate('01/01/27'), '2027-01-01');
});

test('3.2 times: 12-1 pm and start-only am/pm', () => {
  assert.deepEqual(parseTimeRange('12-1 pm'), [12]);
  assert.deepEqual(parseTimeRange('6am-8'), [6, 7]);
  assert.deepEqual(parseTimeRange('6 am'), [6]);
});

test('3.4 phone normalisation handles 91, 0, spaces and rejects invalid starting digits', () => {
  assert.equal(normalisePhone('91 98260 11001'), '9826011001');
  assert.equal(normalisePhone('098260-11001'), '9826011001');
  assert.equal(normalisePhone('5826011001'), null);
});

test('4.1 same entered_at gives priority to smaller row_no', () => {
  const { db } = freshDb();
  const csv = HEADER +
    '20,2026-12-10 10:00:00,vn.desk1,VN,29/12/2026,6-7 am,Box 1,Second Row,9826011120,700,N,\n' +
    '10,2026-12-10 10:00:00,vn.desk1,VN,29/12/2026,6-7 am,Box 1,First Row,9826011110,700,N,\n';
  const report = importRegister(db, csv);
  assert.equal(report.find((r) => r.rowNo === 10).outcome, 'IMPORTED');
  assert.equal(report.find((r) => r.rowNo === 20).outcome, 'CONFLICT_REGISTER');
  assert.equal(report.find((r) => r.rowNo === 20).bookingRef, 'RG-0010-20261229-06');
});

test('4.2 PAST beats CLOSED (Monday before go-live at Palasia)', () => {
  const { db } = freshDb();
  const csv = HEADER +
    '101,2026-12-10 09:00:00,pl.desk,PL,2026-12-14,18-19,Rooftop,Monday Team,9826011101,1600,N,\n';
  const report = importRegister(db, csv);
  assert.equal(report.length, 1);
  assert.equal(report[0].outcome, 'PAST');
});

test('4.3 register row matching website booking phone gives DUPLICATE', () => {
  const { db } = freshDb();
  // Online booking KB-N7FFJL is Sameer (9826011004) on VN-C1-2026-12-19-19.
  const csv = HEADER +
    '201,2026-12-10 09:00:00,vn.desk1,VN,19/12/2026,7-8 pm,Box 1,Sameer,9826011004,1600,N,\n';
  const report = importRegister(db, csv);
  assert.equal(report[0].outcome, 'DUPLICATE');
  assert.equal(report[0].bookingRef, 'KB-N7FFJL');
});

test('5 all-or-nothing rollback on unexpected database failure mid-import', () => {
  const { db } = freshDb();
  const before = db.prepare('SELECT COUNT(*) AS n FROM bookings').get().n;
  db.exec(`CREATE TRIGGER fail_second_register_row BEFORE INSERT ON bookings
           WHEN NEW.register_row = 2 BEGIN SELECT RAISE(ABORT, 'simulated failure'); END;`);
  const csv = HEADER +
    '1,2026-12-10 09:00:00,vn.desk1,VN,29/12/2026,6-7 am,Box 1,Alpha,9826011201,700,N,\n' +
    '2,2026-12-10 09:05:00,vn.desk1,VN,29/12/2026,7-8 am,Box 1,Beta,9826011202,700,N,\n';
  assert.throws(() => importRegister(db, csv), /simulated failure/);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM bookings').get().n, before);
});

test('D5 payment bringing duePaise to 0 persists and blocks duplicate payment', async () => {
  const app = await startDesk('2026-12-19T18:20:00+05:30');
  try {
    const id = addBooking(app.db, {
      ref: 'RG-0999-20261219-21',
      slotId: 'VN-C2-2026-12-19-21',
      name: 'Kiran',
      phone: '9826099999',
      amountPaise: 160000,
      paidPaise: 50000,
      registerRow: 999,
    });
    const pay = await app.post(`/api/desk/bookings/${id}/payments`, { amountPaise: 110000, method: 'cash' });
    assert.equal(pay.status, 201);
    assert.equal(pay.body.duePaise, 0);

    const dup = await app.post(`/api/desk/bookings/${id}/payments`, { amountPaise: 100, method: 'upi' });
    assert.equal(dup.status, 422);
    assert.equal(dup.body.error.code, 'OVERPAY');
  } finally {
    await app.close();
  }
});

test('D1 & D2 day sheet sorts chronologically and masks phones for Rau', async () => {
  const app = await startDesk('2026-12-19T12:00:00+05:30');
  try {
    const res = await app.get('/api/desk/day?venue=RAU&date=2026-12-19');
    assert.equal(res.status, 200);
    assert.equal(res.body.rows.length, 16);
    assert.equal(res.body.rows[0].start, '06:00');
    assert.equal(res.body.rows.at(-1).start, '21:00');
    assert.doesNotMatch(res.text, /\d{10}/);
  } finally {
    await app.close();
  }
});
