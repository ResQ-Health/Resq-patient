// Emergency contact and next of kin (the patient app keeps both today). Asked once at the first booking, edited in
// your details (D115).
import type { Contact } from '../contract/portal';
import { blankName, joinName, NameFields, nameFilled, splitName, type Name } from './names';
import { PhoneField } from './forms';
import { validatePhone, type Dial } from '../auth/validation';

export interface ContactDraft { name: Name; phone: string; dial: Dial; relationship: string }
export const blankContact: ContactDraft = { name: blankName, phone: '', dial: '+234', relationship: '' };
export const RELATIONS = ['Spouse', 'Parent', 'Child', 'Sibling', 'Friend', 'Other'];

export function toDraft(c: Contact | null | undefined): ContactDraft {
  if (!c) return blankContact;
  const dial = (['+234', '+233', '+27', '+44'].find((d) => c.phone.startsWith(d)) ?? '+234') as Dial;
  return { name: splitName(c.name), phone: c.phone.startsWith(dial) ? `0${c.phone.slice(dial.length)}` : c.phone, dial, relationship: c.relationship };
}

/** A filled-in contact, or null if left empty or unfinished. */
export function toContact(x: ContactDraft): Contact | null {
  const ph = x.phone.trim() ? validatePhone(x.dial, x.phone) : null;
  return nameFilled(x.name) && ph?.ok ? { name: joinName(x.name), phone: ph.dest!, relationship: x.relationship || 'Other' } : null;
}

export function ContactFields({ value: x, onChange: set, label }: { value: ContactDraft; onChange: (v: ContactDraft) => void; label: string }) {
  return (
    <fieldset className="plain stack-sm">
      <legend className="h4">{label}</legend>
      <NameFields value={x.name} onChange={(n) => set({ ...x, name: n })} />
      <PhoneField label="Phone number" dial={x.dial} onDial={(v) => set({ ...x, dial: v })} value={x.phone} onChange={(v) => set({ ...x, phone: v })} />
      <label className="fsel"><span>Relationship</span>
        <select value={x.relationship} onChange={(e) => set({ ...x, relationship: e.target.value })}><option value="">Choose</option>{RELATIONS.map((r) => <option key={r}>{r}</option>)}</select>
      </label>
    </fieldset>
  );
}
