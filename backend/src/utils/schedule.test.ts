import { describe, expect, it } from 'vitest';
import { HOUR_MS, chunk, normalizeRecipients, planSchedule, windowOf, windowStartMs } from './schedule';

describe('windowOf', () => {
  it('maps timestamps to UTC clock-hour windows', () => {
    const t = Date.UTC(2026, 0, 1, 10, 59, 59, 999);
    expect(windowStartMs(windowOf(t))).toBe(Date.UTC(2026, 0, 1, 10, 0, 0, 0));
    expect(windowOf(t + 1)).toBe(windowOf(t) + 1);
  });
});

describe('planSchedule', () => {
  const now = new Date('2026-01-01T10:00:00Z');

  it('spaces emails by delayMs from the start time', () => {
    const times = planSchedule(new Date('2026-01-01T11:00:00Z'), 2000, 3, now);
    expect(times.map((d) => d.toISOString())).toEqual([
      '2026-01-01T11:00:00.000Z',
      '2026-01-01T11:00:02.000Z',
      '2026-01-01T11:00:04.000Z',
    ]);
  });

  it('clamps a past start time to now', () => {
    const times = planSchedule(new Date('2025-12-31T00:00:00Z'), 1000, 2, now);
    expect(times[0].getTime()).toBe(now.getTime());
    expect(times[1].getTime()).toBe(now.getTime() + 1000);
  });

  it('supports zero delay (all at once)', () => {
    const times = planSchedule(now, 0, 1000, now);
    expect(new Set(times.map((d) => d.getTime())).size).toBe(1);
  });
});

describe('normalizeRecipients', () => {
  it('lowercases, trims, validates and de-duplicates', () => {
    const r = normalizeRecipients([' A@x.com', 'a@x.com', 'bad', 'b@y.io', '', 'B@Y.io']);
    expect(r.valid).toEqual(['a@x.com', 'b@y.io']);
    expect(r.invalid).toEqual(['bad']);
    expect(r.duplicates).toBe(2);
  });
});

describe('chunk', () => {
  it('splits arrays', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(HOUR_MS).toBe(3600000);
  });
});
