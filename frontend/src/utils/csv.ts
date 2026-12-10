export interface ParsedLeads {
  emails: string[];
  duplicates: number;
}

const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/gi;

/**
 * Extract email addresses from any CSV / text lead file. Scanning for
 * address-shaped tokens (instead of assuming a column layout) copes with
 * headers, quotes, semicolon/tab separators and one-per-line lists alike.
 */
export function parseLeads(text: string): ParsedLeads {
  const matches = text.match(EMAIL_RE) ?? [];
  const seen = new Set<string>();
  const emails: string[] = [];
  let duplicates = 0;
  for (const m of matches) {
    const email = m.toLowerCase();
    if (seen.has(email)) {
      duplicates++;
      continue;
    }
    seen.add(email);
    emails.push(email);
  }
  return { emails, duplicates };
}
