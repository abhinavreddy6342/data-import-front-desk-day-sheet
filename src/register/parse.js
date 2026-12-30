// Reading the messy cells of the desk register. Rules: docs/register-import-rules.md, section 3.
// Every function returns null (or false) when the text cannot be read. None of them throw.
// The examples in test/parse.test.js show exactly what each function must return.
export { normalisePhone } from '../phone.js';

const MONTHS = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

const WEEKDAY_NAMES = [
  ['sunday', 'Sun'],
  ['monday', 'Mon'],
  ['tuesday', 'Tue'],
  ['wednesday', 'Wed'],
  ['thursday', 'Thu'],
  ['friday', 'Fri'],
  ['saturday', 'Sat'],
];

function formatIsoDate(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function resolveYear(rawYear, month) {
  if (rawYear !== undefined) {
    const y = Number(rawYear);
    return rawYear.length === 2 ? 2000 + y : y;
  }
  if (month === 12) return 2026;
  if (month === 1) return 2027;
  return null;
}

/**
 * Rule 3.1. Returns 'YYYY-MM-DD' or null.
 * '19/12/2026', '19/12/26', '19-12-2026', '2026-12-19', '19 Dec', 'Dec 19', '19-Dec-26' -> '2026-12-19'
 * The day always comes first in number dates. No year: December is 2026, January is 2027.
 */
export function parseDate(text) {
  if (typeof text !== 'string') return null;
  const s = text.trim().toLowerCase();
  if (!s) return null;

  // ISO: YYYY-MM-DD
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) return formatIsoDate(Number(m[1]), Number(m[2]), Number(m[3]));

  // Numeric day-first: D/M/Y or D-M-Y (2 or 4 digit year)
  m = /^(\d{1,2})[\/-](\d{1,2})[\/-](\d{2}|\d{4})$/.exec(s);
  if (m) {
    const day = Number(m[1]);
    const month = Number(m[2]);
    const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    return formatIsoDate(year, month, day);
  }

  // Day + Month name (+ optional Year)
  m = /^(\d{1,2})[\s-]+([a-z]+)(?:[\s-]+(\d{2}|\d{4}))?$/.exec(s);
  if (m && m[2] in MONTHS) {
    const day = Number(m[1]);
    const month = MONTHS[m[2]];
    const year = resolveYear(m[3], month);
    return year ? formatIsoDate(year, month, day) : null;
  }

  // Month name + Day (+ optional Year)
  m = /^([a-z]+)[\s-]+(\d{1,2})(?:[\s-]+(\d{2}|\d{4}))?$/.exec(s);
  if (m && m[1] in MONTHS) {
    const month = MONTHS[m[1]];
    const day = Number(m[2]);
    const year = resolveYear(m[3], month);
    return year ? formatIsoDate(year, month, day) : null;
  }

  return null;
}

function to24h(hour12, ampm, isEnd) {
  if (hour12 < 1 || hour12 > 12) return null;
  if (ampm === 'am') {
    if (hour12 === 12) return isEnd ? 24 : 0;
    return hour12;
  }
  if (ampm === 'pm') {
    return hour12 === 12 ? 12 : hour12 + 12;
  }
  return null;
}

function parseTimeSide(part) {
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/.exec(part.trim());
  if (!m) return null;
  if (m[2] !== undefined && m[2] !== '00') return null;
  return { hour: Number(m[1]), ampm: m[3] || null };
}

/**
 * Rule 3.2. Returns the start hours of the one-hour slots, or null.
 * '6-7 pm' -> [18], '7 to 9 PM' -> [19, 20], '11pm-12am' -> [23], '18:00-20:00' -> [18, 19],
 * '7-8' -> [7] (no am/pm means the 24-hour clock), '6 pm' -> [18] (one hour).
 */
export function parseTimeRange(text) {
  if (typeof text !== 'string') return null;
  const s = text.trim().toLowerCase().replace(/\bnoon\b/g, 'pm');
  if (!s) return null;

  const parts = s.split(/(?:\s+to\s+|\s*[-–—]\s*)/);
  if (parts.length > 2) return null;

  if (parts.length === 1) {
    const side = parseTimeSide(parts[0]);
    if (!side) return null;
    let start;
    if (side.ampm) {
      start = to24h(side.hour, side.ampm, false);
    } else {
      start = side.hour >= 0 && side.hour <= 23 ? side.hour : null;
    }
    if (start === null) return null;
    return [start];
  }

  const left = parseTimeSide(parts[0]);
  const right = parseTimeSide(parts[1]);
  if (!left || !right) return null;

  let start = null;
  let end = null;

  if (!left.ampm && !right.ampm) {
    if (left.hour >= 0 && left.hour <= 23 && right.hour >= 1 && right.hour <= 24) {
      start = left.hour;
      end = right.hour;
    }
  } else if (left.ampm && right.ampm) {
    start = to24h(left.hour, left.ampm, false);
    end = to24h(right.hour, right.ampm, true);
  } else if (!left.ampm && right.ampm) {
    end = to24h(right.hour, right.ampm, true);
    if (end !== null) {
      const same = to24h(left.hour, right.ampm, false);
      if (same !== null && same < end) {
        start = same;
      } else {
        const otherAmpm = right.ampm === 'am' ? 'pm' : 'am';
        start = to24h(left.hour, otherAmpm, false);
      }
    }
  } else if (left.ampm && !right.ampm) {
    start = to24h(left.hour, left.ampm, false);
    end = to24h(right.hour, left.ampm, true);
  }

  if (start === null || end === null) return null;
  if (start < 0 || end > 24 || start >= end || end - start > 3) return null;

  const hours = [];
  for (let h = start; h < end; h++) hours.push(h);
  return hours;
}

const PITCH_MAP = {
  VN: {
    box1: 'VN-C1', b1: 'VN-C1', c1: 'VN-C1', cricket1: 'VN-C1', cricketbox1: 'VN-C1',
    box2: 'VN-C2', b2: 'VN-C2', c2: 'VN-C2', cricket2: 'VN-C2', cricketbox2: 'VN-C2',
  },
  RAU: {
    cricket: 'RAU-C1', box: 'RAU-C1', c1: 'RAU-C1', cricketbox: 'RAU-C1', boxcricket: 'RAU-C1',
    football: 'RAU-F1', fb: 'RAU-F1', futsal: 'RAU-F1', '5s': 'RAU-F1', '5aside': 'RAU-F1', f1: 'RAU-F1',
  },
  PL: {
    '': 'PL-F1', rooftop: 'PL-F1', terrace: 'PL-F1', football: 'PL-F1', f1: 'PL-F1', fb: 'PL-F1',
  },
};

function normKey(s) {
  return String(s ?? '').toLowerCase().replace(/[\s.\-_]/g, '');
}

/** Rule 3.3. ('Vijay Nagar', 'box-1') -> 'VN-C1'. Null for an unknown venue or court. */
export function parsePitch(venueText, courtText) {
  const vKey = normKey(venueText);
  let venue = null;
  if (vKey === 'vn' || vKey === 'vijaynagar') venue = 'VN';
  else if (vKey === 'rau') venue = 'RAU';
  else if (vKey === 'pl' || vKey === 'palasia') venue = 'PL';
  if (!venue) return null;

  const cKey = normKey(courtText);
  return PITCH_MAP[venue][cKey] ?? null;
}

/** Rule 3.5. True for 'cancelled', 'CXL', 'shifted to 24 Dec'. False for 'shifted from 19th'. */
export function isCancelled(notes) {
  if (typeof notes !== 'string') return false;
  const s = notes.trim();
  if (!s) return false;
  return /\bcancel\w*\b/i.test(s) || /\bcxl\b/i.test(s) || /\bshifted\s+to\b/i.test(s);
}

/**
 * Rule 3.6. 'every Tue & Thu till 28 Jan' -> { days: ['Tue', 'Thu'], until: '2027-01-28' }.
 * null when the note has no every/weekly phrase; the text 'BAD' when it has one that cannot be read.
 */
export function parseRecurrence(notes) {
  if (typeof notes !== 'string') return null;
  const s = notes.trim();
  if (!s || !/\b(every|weekly)\b/i.test(s)) return null;

  const m = /\b(?:every|weekly)\b\s+(.+?)\s+\btill\b\s+(.+)$/i.exec(s);
  if (!m) return 'BAD';

  const daysPart = m[1].trim();
  const until = parseDate(m[2].trim());
  if (!until) return 'BAD';

  const tokens = daysPart.split(/(?:\s*,\s*|\s*&\s*|\s*\/\s*|\s+\band\b\s+|\s+)/i).filter(Boolean);
  if (tokens.length === 0) return 'BAD';

  const days = [];
  for (const rawTok of tokens) {
    const tok = rawTok.toLowerCase();
    if (tok.length < 3) return 'BAD';
    const match = WEEKDAY_NAMES.find(([full]) => full.startsWith(tok));
    if (!match) return 'BAD';
    if (!days.includes(match[1])) days.push(match[1]);
  }

  return { days, until };
}

/**
 * Rule 3.7. Returns { kind: 'full' | 'advance' | 'none', paise }.
 * 'Y', 'paid', 'PAID (UPI)' -> full; 'adv 500', '₹300 adv' -> advance (50000 / 30000 paise); anything else -> none.
 */
export function parsePaid(text) {
  if (typeof text !== 'string') return { kind: 'none', paise: 0 };
  const s = text.trim().toLowerCase();
  if (!s || ['n', 'no', 'pending', 'not paid', 'unpaid', '-'].includes(s)) {
    return { kind: 'none', paise: 0 };
  }

  if (/\badv(?:ance)?\b/.test(s)) {
    const m = /(\d+(?:,\d+)*)/.exec(s);
    if (m) {
      const rupees = Number(m[1].replace(/,/g, ''));
      if (Number.isFinite(rupees) && rupees > 0) {
        return { kind: 'advance', paise: rupees * 100 };
      }
    }
    return { kind: 'none', paise: 0 };
  }

  if (/^(?:y|yes|paid|full|done)\b/.test(s)) {
    return { kind: 'full', paise: 0 };
  }

  return { kind: 'none', paise: 0 };
}
