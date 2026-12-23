// People you book for: saved once, picked at booking. Their bookings and reports stay in your account,
// tagged with their name (D122). Removing someone keeps their past bookings.
import { useState } from 'react';
import type { SavedPerson, Sex } from '../contract/portal';
import { api } from '../api/client';
import { describeProblem } from '../api/errors';
import { useSession } from '../session/session';
import { Back } from '../pages/common';
import { Button, EmptyState, List, ListRow, Segmented, Sheet, TextField, useToast } from '../ui/components';
import { DateField, PhoneField } from '../ui/forms';
import { validatePhone, type Dial } from '../auth/validation';
import { Icon } from '../ui/Icon';
import { formatDate } from '../lib/format';

interface Draft { first: string; last: string; dob: string; sex: Sex | ''; relationship: string; dial: Dial; phone: string }
const blank: Draft = { first: '', last: '', dob: '', sex: '', relationship: '', dial: '+234', phone: '' };

export function PeoplePage() {
  const { account, updateAccount } = useSession();
  const toast = useToast();
  const [open, setOpen] = useState<SavedPerson | 'new' | null>(null);
  const [d, setD] = useState<Draft>(blank);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  if (!account) return null;
  const people = account.people ?? [];
  const start = (p: SavedPerson | 'new') => {
    setOpen(p); setErr('');
    setD(p === 'new' ? blank : { first: p.firstName, last: p.lastName, dob: p.dob, sex: p.sex, relationship: p.relationship ?? '', dial: '+234', phone: p.phone?.replace(/^\+234/, '0') ?? '' });
  };
  const save = async () => {
    const ph = d.phone.trim() ? validatePhone(d.dial, d.phone) : null;
    if (d.first.trim().length < 2 || d.last.trim().length < 2) { setErr('Enter their first and last name.'); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.dob)) { setErr('Enter their date of birth.'); return; }
    if (!d.sex) { setErr('Choose their sex.'); return; }
    if (ph && !ph.ok) { setErr(ph.err ?? 'Check the phone number.'); return; }
    setBusy(true); setErr('');
    const body = { firstName: d.first.trim(), lastName: d.last.trim(), dob: d.dob, sex: d.sex as Sex, relationship: d.relationship.trim() || undefined, phone: ph?.dest };
    try {
      const r = open === 'new' || !open ? await api('POST /auth/me/people', { body }) : await api('PUT /auth/me/people/:personId', { params: { personId: open.id }, body });
      updateAccount(r.account); setOpen(null);
      toast({ tone: 'done', title: 'Saved', body: `${body.firstName} is ready to pick when you book.` });
    } catch (e) { setErr(describeProblem(e).detail); } finally { setBusy(false); }
  };
  const remove = async (p: SavedPerson) => {
    setBusy(true);
    try { const r = await api('DELETE /auth/me/people/:personId', { params: { personId: p.id } }); updateAccount(r.account); setOpen(null); toast({ tone: 'neutral', title: 'Removed', body: 'Past bookings keep their name.' }); }
    catch (e) { setErr(describeProblem(e).detail); } finally { setBusy(false); }
  };
  return (
    <div className="page page-narrow">
      <Back to="/account" label="Account" />
      <h1 className="display page-title" tabIndex={-1}>People you book for</h1>
      <p className="muted">Save family once and pick them when you book. You manage their bookings, and their reports come to you, with their name on them.</p>
      {people.length ? (
        <List label="People">
          {people.map((p) => <ListRow key={p.id} leading={<Icon name="user" />} title={`${p.firstName} ${p.lastName}`} subtitle={[p.relationship, `Born ${formatDate(`${p.dob}T12:00:00`)}`].filter(Boolean).join(' · ')} onClick={() => start(p)} chevron />)}
        </List>
      ) : <EmptyState icon="people" title="No one saved yet" body="When you book for a loved one, you can save them for next time." />}
      <Button variant="secondary" icon="plus" onClick={() => start('new')}>Add someone</Button>

      <Sheet open={!!open} onClose={() => setOpen(null)} title={open === 'new' ? 'Add someone' : 'Edit'}>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <div className="form-grid">
            <TextField label="First name" value={d.first} onChange={(e) => setD({ ...d, first: e.target.value })} autoComplete="off" />
            <TextField label="Last name" value={d.last} onChange={(e) => setD({ ...d, last: e.target.value })} autoComplete="off" />
          </div>
          <DateField label="Date of birth" value={d.dob} onChange={(v) => setD({ ...d, dob: v })} />
          <div className="field">
            <span className="field-label">Sex</span>
            <Segmented full label="Sex" value={d.sex || ('' as Sex)} onChange={(v) => setD({ ...d, sex: v })} options={[{ value: 'Female', label: 'Female' }, { value: 'Male', label: 'Male' }]} />
          </div>
          <TextField label="How they're related to you" optional value={d.relationship} onChange={(e) => setD({ ...d, relationship: e.target.value })} placeholder="For example: Mother" maxLength={30} />
          <PhoneField label="Their phone" optional dial={d.dial} onDial={(v) => setD({ ...d, dial: v })} value={d.phone} onChange={(v) => setD({ ...d, phone: v })} hint="So the centre can reach them." />
          {err ? <p className="field-err" role="alert">{err}</p> : null}
          <Button type="submit" variant="primary" full loading={busy}>Save</Button>
          {open && open !== 'new' ? <Button variant="quiet" full disabled={busy} onClick={() => void remove(open)}>Remove {open.firstName}</Button> : null}
        </form>
      </Sheet>
    </div>
  );
}
