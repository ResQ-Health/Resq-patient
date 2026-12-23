import { describe, expect, it, beforeEach } from 'vitest';
import { safeExternalUrl } from './safeUrl';
import { formatNaira, initials, doctorShortName, formatRelative } from './format';
import { clearSessionData, read, write, readJson, LEGACY_KEYS, KEYS } from './storage';

describe('safeExternalUrl', () => {
  it('allows https', () => expect(safeExternalUrl('https://resqhealth.africa/r?a=1')).toBe('https://resqhealth.africa/r?a=1'));
  it.each(['javascript:alert(1)', 'data:text/html,hi', 'http://example.com', 'ftp://x', 'not a url', ''])('blocks %s', (u) =>
    expect(safeExternalUrl(u)).toBeNull());
  it('allows http on localhost only', () => expect(safeExternalUrl('http://localhost:5173/x')).toBe('http://localhost:5173/x'));
});

describe('format', () => {
  it('never shows zero or missing prices', () => {
    expect(formatNaira(0)).toBe('Price pending');
    expect(formatNaira(undefined)).toBe('Price pending');
    expect(formatNaira(Number.NaN)).toBe('Price pending');
    expect(formatNaira(45000)).toMatch(/45,000/);
  });
  it('initials and names ignore titles', () => {
    expect(initials('Dr Adaeze Nwosu')).toBe('AN');
    expect(initials('Cher')).toBe('C');
    expect(initials('  ')).toBe('?');
    expect(doctorShortName('Dr. Adaeze Nwosu')).toBe('Dr Nwosu');
    expect(doctorShortName('')).toBe('Doctor');
  });
  it('relative time', () => {
    const now = Date.UTC(2026, 11, 15, 12);
    expect(formatRelative(now - 30_000, now)).toBe('just now');
    expect(formatRelative(now - 5 * 60_000, now)).toBe('5 min ago');
    expect(formatRelative(now - 86_400_000, now)).toBe('yesterday');
    expect(formatRelative('garbage', now)).toBe('');
  });
});

describe('storage', () => {
  beforeEach(() => localStorage.clear());
  it('sign-out clears session and patient data but keeps preferences', () => {
    write(LEGACY_KEYS.token, 't');
    write(LEGACY_KEYS.user, '{}');
    write('resq_guest_tokens', '{}');
    write('resq_draft_book', '{}');
    write(KEYS.theme, 'dark');
    sessionStorage.setItem('x', '1');
    clearSessionData();
    expect(read(LEGACY_KEYS.token)).toBeNull();
    expect(read('resq_guest_tokens')).toBeNull();
    expect(read('resq_draft_book')).toBeNull();
    expect(read(KEYS.theme)).toBe('dark');
    expect(sessionStorage.length).toBe(0);
  });
  it('drops corrupt JSON instead of crashing', () => {
    write('k', '{oops');
    expect(readJson('k')).toBeNull();
    expect(read('k')).toBeNull();
  });
});
