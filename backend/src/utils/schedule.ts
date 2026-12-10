export const HOUR_MS = 3_600_000;

/** Hour window index (UTC clock hour). All rate-limit counters are keyed by this. */
export function windowOf(timestampMs: number): number {
  return Math.floor(timestampMs / HOUR_MS);
}

export function windowStartMs(window: number): number {
  return window * HOUR_MS;
}

/**
 * Compute the send time for each of `count` emails: first at `startTime`,
 * then spaced `delayMs` apart. A start time in the past is clamped to `now`
 * (send immediately) while still keeping the spacing.
 */
export function planSchedule(startTime: Date, delayMs: number, count: number, now = new Date()): Date[] {
  const base = Math.max(startTime.getTime(), now.getTime());
  return Array.from({ length: count }, (_, i) => new Date(base + i * delayMs));
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export interface NormalizedRecipients {
  valid: string[];
  invalid: string[];
  duplicates: number;
}

/** Trim, lowercase, validate and de-duplicate while preserving first-seen order. */
export function normalizeRecipients(input: string[]): NormalizedRecipients {
  const seen = new Set<string>();
  const valid: string[] = [];
  const invalid: string[] = [];
  let duplicates = 0;
  for (const raw of input) {
    const email = raw.trim().toLowerCase();
    if (!email) continue;
    if (!EMAIL_RE.test(email)) {
      invalid.push(raw.trim());
      continue;
    }
    if (seen.has(email)) {
      duplicates++;
      continue;
    }
    seen.add(email);
    valid.push(email);
  }
  return { valid, invalid, duplicates };
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
