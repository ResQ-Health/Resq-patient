// "Have a referral code?" (PAT-001): the code printed on the doctor's requisition opens the same locked preview as
// the link (D118), so a lost text message is never a dead end.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { describeProblem } from '../api/errors';
import { Button, TextField } from '../ui/components';

export function ReferralCodeForm({ compact }: { compact?: boolean }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  if (!open) return <button type="button" className="link-btn" onClick={() => setOpen(true)}>Have a referral code instead?</button>;
  return (
    <form className={`ref-code${compact ? ' compact' : ''}`} onSubmit={async (e) => {
      e.preventDefault();
      if (code.trim().length < 6) { setErr("Enter the code from your doctor's form, for example REF-2412-0014."); return; }
      setBusy(true); setErr('');
      try { navigate(`/r/${(await api('GET /r/code/:code', { params: { code: code.trim().toUpperCase() } })).token}`); }
      catch (x) { setErr(describeProblem(x).detail); } finally { setBusy(false); }
    }}>
      <TextField label="Referral code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="REF-2412-0014" autoComplete="off" error={err || undefined} hint="It's printed on the form your doctor gave you." />
      <Button type="submit" variant="secondary" loading={busy}>Open my referral</Button>
    </form>
  );
}
