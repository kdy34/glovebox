// T118 — service dates are the user's local calendar date, never the UTC date.
// Walkthrough (2026-11-30): at 11:50 PM in New York the record form defaulted to Dec 1, because
// "today" was new Date().toISOString().slice(0, 10).
// The zone is pinned before any Date is created, so the result doesn't depend on the machine
// (CI runs in UTC). node --test runs each file in its own process.
process.env.TZ = 'America/New_York';

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { todayLocal, toLocalDate } from '../../src/domain/dates.ts';
import { computeDue } from '../../src/domain/reminders.ts';
import { planNotifications } from '../../src/domain/dueItems.ts';

const LATE_EVENING = new Date('2026-12-01T04:50:00Z'); // Nov 30, 11:50 PM in New York
const JUST_AFTER_MIDNIGHT = new Date('2026-12-01T05:10:00Z'); // Dec 1, 12:10 AM in New York

describe('T118 todayLocal / toLocalDate', () => {
  it('the zone is pinned for this file', () => {
    assert.equal(LATE_EVENING.getHours(), 23);
  });

  it('at 23:50 New York, today is still Nov 30', () => {
    assert.equal(todayLocal(LATE_EVENING), '2026-11-30');
  });

  it('at 00:10 New York, today is Dec 1', () => {
    assert.equal(todayLocal(JUST_AFTER_MIDNIGHT), '2026-12-01');
  });

  it('defaults to the current time', () => {
    const before = todayLocal(new Date());
    const got = todayLocal();
    assert.ok(got === before || got > before);
    assert.match(got, /^\d{4}-\d{2}-\d{2}$/);
  });

  it('converts a server timestamp to the local date it happened on', () => {
    assert.equal(toLocalDate('2026-12-01T04:50:00+00:00'), '2026-11-30');
    assert.equal(toLocalDate('2026-12-01T05:10:00Z'), '2026-12-01');
    assert.equal(toLocalDate(LATE_EVENING), '2026-11-30');
  });

  it('pads month and day', () => {
    assert.equal(todayLocal(new Date(2027, 0, 5, 12)), '2027-01-05');
  });
});

describe('T118 reminders use the local date', () => {
  const rule = {
    interval_miles: null,
    interval_months: 6,
    lead_days: 14,
    lead_miles: 500,
    last_done_on: null,
    last_done_odometer: null,
    is_active: true,
  };

  it('a rule created at 23:50 New York counts from that local day, not the UTC day', () => {
    const due = computeDue(
      { ...rule, created_at: '2026-12-01T04:50:00+00:00' },
      { today: '2026-11-30', projection: null, latestOdometer: null },
    );
    assert.equal(due?.timeDueOn, '2027-05-30');
  });

  it('notifications plan from the local day at 23:50', () => {
    // due tomorrow (local), lead 14 days → notification day is today (local), already past 09:00 → none
    const plans = planNotifications(
      [
        {
          vehicle: { id: 'v' },
          rule: { id: 'r', lead_days: 14 },
          due: { dueOn: '2026-12-01' },
        } as never,
      ],
      LATE_EVENING,
    );
    assert.deepEqual(plans, [], 'Nov 30 09:00 local has passed; a UTC "today" of Dec 1 would schedule Dec 1 09:00');
  });
});

describe('T118 no UTC slicing for dates in the app', () => {
  // Every service date comes from todayLocal/toLocalDate. A timestamp's first 10 characters
  // are its UTC date, which is the wrong day for 4–5 hours every evening in the US.
  const roots = ['app', 'src'];
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(ts|tsx)$/.test(name)) files.push(p);
    }
  };
  roots.forEach(walk);

  it('nothing derives a date from toISOString() or slices a timestamp', () => {
    const offenders: string[] = [];
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      src.split('\n').forEach((line, i) => {
        if (/toISOString\(\)\.slice\(0,\s*10\)|created_at\.slice\(0,\s*10\)|updated_at\.slice\(0,\s*10\)/.test(line)) {
          offenders.push(`${f}:${i + 1}`);
        }
      });
    }
    assert.deepEqual(offenders, []);
  });
});
