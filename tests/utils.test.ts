import assert from 'node:assert/strict';
import test from 'node:test';
import { getToday } from '../src/lib/utils';

function withTimezone(timezone: string, run: () => void): void {
  const originalTimezone = process.env.TZ;
  try {
    process.env.TZ = timezone;
    run();
  } finally {
    if (originalTimezone === undefined) {
      delete process.env.TZ;
    } else {
      process.env.TZ = originalTimezone;
    }
  }
}

test('getToday uses the local date when UTC is still on the previous day', () => {
  withTimezone('Asia/Kolkata', () => {
    const now = new Date('2025-12-31T19:00:00.000Z');
    assert.equal(getToday(now), '2026-01-01');

    const appointments = [
      { id: 'yesterday', date: '2025-12-31' },
      { id: 'today', date: '2026-01-01' },
    ];
    assert.deepEqual(
      appointments.filter((appointment) => appointment.date === getToday(now)).map(({ id }) => id),
      ['today']
    );
  });
});

test('getToday uses the local date when UTC is already on the next day', () => {
  withTimezone('America/Los_Angeles', () => {
    const now = new Date('2026-01-01T01:00:00.000Z');
    assert.equal(getToday(now), '2025-12-31');
  });
});