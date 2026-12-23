// Every form that asks for a name asks for a first and a last name, never one full-name field (D148).
import { TextField } from './components';

export interface Name { first: string; last: string }
export const blankName: Name = { first: '', last: '' };

/** Splits a stored full name: the last word is the last name. */
export function splitName(full: string | null | undefined): Name {
  const parts = (full ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return { first: parts[0] ?? '', last: '' };
  return { first: parts.slice(0, -1).join(' '), last: parts[parts.length - 1]! };
}
export const joinName = (n: Name) => `${n.first.trim()} ${n.last.trim()}`.trim();
export const nameFilled = (n: Name) => !!n.first.trim() && !!n.last.trim();
export const nameEmpty = (n: Name) => !n.first.trim() && !n.last.trim();

/** Errors for a name: both parts are needed. */
export function nameErrors(n: Name): { first?: string; last?: string } {
  return { ...(n.first.trim() ? {} : { first: 'Enter a first name.' }), ...(n.last.trim() ? {} : { last: 'Enter a last name.' }) };
}

export function NameFields({ value, onChange, errors, auto }: { value: Name; onChange: (n: Name) => void; errors?: { first?: string; last?: string }; auto?: boolean }) {
  return (
    <div className="form-grid">
      <TextField label="First name" value={value.first} onChange={(e) => onChange({ ...value, first: e.target.value })} error={errors?.first} autoComplete={auto ? 'given-name' : 'off'} />
      <TextField label="Last name" value={value.last} onChange={(e) => onChange({ ...value, last: e.target.value })} error={errors?.last} autoComplete={auto ? 'family-name' : 'off'} />
    </div>
  );
}
