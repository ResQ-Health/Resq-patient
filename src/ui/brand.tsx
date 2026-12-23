// ResQ brand pieces: the pinwheel mark, and the mark as a quiet watermark behind a page or card.
import type React from 'react';
// The watermark is decoration only (aria-hidden), faint enough to sit under text in light and dark.

const MARK = [
  ['#1467d1', 'M107.77,64.66H86.22V43.11H102A43,43,0,0,1,107.77,64.66Z'], ['#2296ee', 'M102,43.11H64.66V21.55A43.1,43.1,0,0,1,102,43.11Z'],
  ['#5fefe8', 'M64.66,64.66H86.22A43.23,43.23,0,0,1,64.66,102V64.66Z'], ['#1ca1e5', 'M64.66,86.22V102a43,43,0,0,1-21.55,5.76V86.22Z'],
  ['#c454d8', 'M64.66,0V21.55H43.11V5.76A43,43,0,0,1,64.66,0Z'], ['#ae49db', 'M43.11,64.66V86.22a43,43,0,0,1-21.56-5.76A43.65,43.65,0,0,1,5.76,64.66H43.11Z'],
  ['#ff96fb', 'M43.11,21.55V43.11H21.55A43,43,0,0,1,34.18,12.62a43.57,43.57,0,0,1,8.93-6.86Z'], ['#7b2dc9', 'M21.55,43.11V64.66H5.76A43,43,0,0,1,0,43.11Z'],
] as const;

/** The ResQ pinwheel. `mono` draws it in the current text colour. */
export function Mark({ size = 28, mono }: { size?: number; mono?: boolean }) {
  return (
    <svg viewBox="0 0 107.77 107.77" width={size} height={size} aria-hidden="true" focusable="false">
      {MARK.map(([f, d]) => <path key={d} fill={mono ? 'currentColor' : f} d={d} />)}
    </svg>
  );
}

/**
 * The mark, large and faint, tucked into a corner of its parent (which needs position: relative; overflow: hidden).
 * tone="ink" is one colour (most places); tone="color" keeps the brand colours, used once per page at most.
 */
export function Watermark({ tone = 'ink', size = 260, spin, className = '' }: { tone?: 'ink' | 'color'; size?: number; spin?: boolean; className?: string }) {
  return (
    <span className={`wm wm-${tone}${spin ? ' wm-spin' : ''} ${className}`} aria-hidden="true" style={{ width: size, height: size }}>
      <Mark size={size} mono={tone === 'ink'} />
    </span>
  );
}

/** A page header led by a photo: the place or kind of scan the page is about. */
export function PhotoHeader({ photo, children, className = '' }: { photo: string; children: React.ReactNode; className?: string }) {
  return (
    <header className={`ph-head rise ${className}`}>
      <span className="ph-img"><img className="photo" src={photo} alt="" /></span>
      <div className="ph-text">{children}</div>
    </header>
  );
}

/** The ResQ logo: the white version on dark backgrounds. */
export function Logo({ height = 30 }: { height?: number }) {
  const b = import.meta.env.BASE_URL;
  return <><img className="logo-light" src={`${b}site/resq-logo.svg`} alt="ResQ Health" height={height} /><img className="logo-dark" src={`${b}site/resq-logo-white.svg`} alt="ResQ Health" height={height} /></>;
}
