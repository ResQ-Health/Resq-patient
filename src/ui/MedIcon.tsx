// Drawn medical icons for kinds of scan and test (the category tiles). Line icons, 24 grid, current colour.
import type { ReactNode } from 'react';

const P: Record<string, ReactNode> = {
  mri: <><rect x="2.5" y="4" width="19" height="14" rx="7" /><circle cx="12" cy="11" r="4" /><path d="M6 21h12" /></>,
  ct: <><circle cx="12" cy="11" r="8" /><circle cx="12" cy="11" r="3.5" /><path d="M5 21h14" /></>,
  xray: <><path d="M12 3v18" /><path d="M12 7c-2.5 0-5 .7-6.5 2M12 7c2.5 0 5 .7 6.5 2M12 11c-2.5 0-5 .7-6.5 2M12 11c2.5 0 5 .7 6.5 2M12 15c-2 0-4 .6-5.2 1.6M12 15c2 0 4 .6 5.2 1.6" /></>,
  us: <><path d="M9 3h6v5a3 3 0 0 1-6 0z" /><path d="M7 14c3 2 7 2 10 0" /><path d="M5 17.5c4 2.7 10 2.7 14 0" /></>,
  lab: <><path d="M9 3h6" /><path d="M10 3v12a2 2 0 0 0 4 0V3" /><path d="M10 10h4" /></>,
  check: <><path d="M20.5 9A4.5 4.5 0 0 0 12 6.8 4.5 4.5 0 0 0 3.5 9c0 5.5 8.5 11 8.5 11s8.5-5.5 8.5-11z" /><path d="M6.5 12h3l1.5-2 2 4 1.5-2h3" /></>,
  mammo: <><path d="M4 8a8 8 0 0 0 16 0" /><circle cx="12" cy="11" r="1.6" /><path d="M8 20h8" /></>,
  doc: <><path d="M6 3v6a4 4 0 0 0 8 0V3" /><path d="M10 13v2a4 4 0 0 0 8 0v-2" /><circle cx="18" cy="11" r="2" /></>,
  code: <path d="M5 9h14M5 15h14M10 4L8 20M16 4l-2 16" />,
  letter: <><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6M8 13h8M8 17h5" /></>,
  idcard: <><rect x="3" y="5" width="18" height="14" rx="3" /><circle cx="9" cy="11" r="2" /><path d="M6 16c.8-1.5 5.2-1.5 6 0M15 10h3M15 13h3" /></>,
  contact: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M19 8v6M16 11h6" /></>,
  phone: <><rect x="7" y="2.5" width="10" height="19" rx="2.5" /><path d="M11 18h2" /></>,
  pin: <><path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></>,
  book: <><path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z" /><path d="M4 19V5M9 7h6" /></>,
};
export type MedIconName = keyof typeof P;

export function MedIcon({ name, size = 26, stroke = 1.8 }: { name: MedIconName | string; size?: number; stroke?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {P[name] ?? P.doc}
    </svg>
  );
}

/** The icon for a kind of scan or test, by its catalogue name. */
export function scanIcon(scanType: string): MedIconName {
  if (/mri/i.test(scanType)) return 'mri';
  if (/ct/i.test(scanType)) return 'ct';
  if (/x-?ray/i.test(scanType)) return 'xray';
  if (/ultra/i.test(scanType)) return 'us';
  if (/mammo/i.test(scanType)) return 'mammo';
  if (/lab/i.test(scanType)) return 'lab';
  return 'check';
}
