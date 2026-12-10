import { describe, expect, it } from 'vitest';
import { parseLeads } from './csv';

describe('parseLeads', () => {
  it('reads one-per-line lists', () => {
    expect(parseLeads('a@x.com\nb@y.io\n').emails).toEqual(['a@x.com', 'b@y.io']);
  });

  it('copes with CSV headers, quotes and extra columns', () => {
    const csv = 'name,email,company\n"Ann",ann@acme.com,Acme\nBob;bob@globex.org;Globex';
    expect(parseLeads(csv).emails).toEqual(['ann@acme.com', 'bob@globex.org']);
  });

  it('lowercases and de-duplicates, counting duplicates', () => {
    const r = parseLeads('A@x.com, a@x.com, b@y.io');
    expect(r.emails).toEqual(['a@x.com', 'b@y.io']);
    expect(r.duplicates).toBe(1);
  });

  it('returns nothing for text without addresses', () => {
    expect(parseLeads('hello world').emails).toEqual([]);
  });
});
