// The finder: scan type, body part and contrast as lists (the same pickers as RefByResQ, so the service list reads the
// same everywhere), an area, and a Search button that opens the results page. Like the website's finder.
import { track } from '../lib/telemetry';
import { useEffect, useId, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { needsContrastChoice, shortScan } from '../domain/booking';
import { useCatalog, usePolicy } from '../data/queries';
import { Button, Sheet, Skeleton } from '../ui/components';
import { Icon } from '../ui/Icon';
import { contrastParam, type ContrastChoice, type Need } from './params';
import { WhereSheet, whereLabel, useDefaultWhere, type Where } from './where';
import './finder.css';

const CONTRAST: { value: ContrastChoice; label: string; hint: string }[] = [
  { value: 'Without Contrast', label: 'Without contrast', hint: 'No dye is given.' },
  { value: 'With Contrast', label: 'With contrast', hint: 'A dye is given through a drip to show more detail.' },
  { value: 'Not Specified', label: 'Not sure', hint: 'The centre will check your request and confirm.' },
];

/** Search params for a visit: what the results page reads. */
export function needQuery(n: Need): string {
  const p = new URLSearchParams();
  if (n.type) p.set('type', n.type);
  if (n.parts.length) p.set('parts', n.parts.join(','));
  const c = contrastParam(n.contrast);
  if (c) p.set('contrast', c);
  if (n.at) { p.set('at', `${n.at.lat},${n.at.lng}`); p.set('atn', n.at.name); } else if (n.area) p.set('area', n.area);
  return p.toString();
}

export function Finder({ initial, compact, onSearch, extra }: { initial?: Need; compact?: boolean; onSearch?: (n: Need) => void; extra?: Record<string, string> }) {
  const catalog = useCatalog().data;
  const policy = usePolicy().data;
  const navigate = useNavigate();
  const [type, setType] = useState(initial?.type ?? '');
  const [parts, setParts] = useState<string[]>(initial?.parts ?? []);
  const [contrast, setContrast] = useState<ContrastChoice | undefined>(initial?.contrast);
  const startWhere = (): Where => (initial?.at ? { kind: 'at', place: initial.at } : initial?.area ? { kind: 'area', name: initial.area } : { kind: 'any' });
  const [where, setWhere] = useState<Where>(startWhere);
  const [open, setOpen] = useState<'type' | 'part' | 'contrast' | 'where' | null>(null);
  const [err, setErr] = useState<{ type?: string; part?: string }>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => { setType(initial?.type ?? ''); setParts(initial?.parts ?? []); setContrast(initial?.contrast); setWhere(startWhere()); }, [initial?.type, initial?.parts.join(','), initial?.contrast, initial?.area, initial?.at?.name]); // eslint-disable-line react-hooks/exhaustive-deps
  useDefaultWhere(where, setWhere);

  if (!catalog) return <div className={`finder finder-bar${compact ? ' finder-compact' : ''}`}><Skeleton h={58} r={30} /></div>;
  const limit = type ? policy?.bodyPartLimits[type] ?? 3 : 1;
  const askContrast = needsContrastChoice(type, catalog.contrastTypes);
  const partWord = /lab/i.test(type) ? 'Test' : /screening/i.test(type) ? 'Package' : limit > 1 ? 'Body parts' : 'Body part';

  const search = () => {
    const e: typeof err = {};
    if (!type) e.type = 'Choose what you need.';
    if (type && !parts.length) e.part = `Choose the ${partWord.toLowerCase().replace(/s$/, '')}.`;
    setErr(e);
    if (Object.keys(e).length) { setOpen(!type ? 'type' : 'part'); return; }
    const need: Need = { type, parts, contrast: askContrast ? contrast ?? 'Not Specified' : undefined, area: where.kind === 'area' ? where.name : undefined, at: where.kind === 'at' ? where.place : undefined };
    setBusy(true);
    track('search_started', { via: 'finder' });
    // A short beat so the person sees the search start, then the results page takes over.
    setTimeout(() => {
      setBusy(false);
      if (onSearch) onSearch(need);
      else navigate(`/search?${needQuery(need)}${where.kind === 'here' ? '&near=1&sort=nearest' : ''}${extra ? `&${new URLSearchParams(extra)}` : ''}`);
    }, 450);
  };
  const error = err.type ?? err.part;

  return (
    <form className={`finder finder-bar${compact ? ' finder-compact' : ''}`} onSubmit={(e) => { e.preventDefault(); search(); }} aria-label="Find a scan or test">
      <div className="fb">
        <Seg label="Scan or test" value={type ? shortScan(type) : ''} placeholder="MRI, CT, X-ray…" error={!!err.type} onClick={() => setOpen('type')} />
        <Seg label={partWord} value={parts.join(', ')} placeholder={type ? 'Choose' : 'Any'} error={!!err.part} disabled={!type} onClick={() => setOpen('part')} />
        {askContrast ? <Seg label="Contrast" value={CONTRAST.find((c) => c.value === (contrast ?? 'Not Specified'))!.label} onClick={() => setOpen('contrast')} /> : null}
        <Seg label="Near" value={whereLabel(where)} icon="pin" onClick={() => setOpen('where')} />
        <span className="fb-go"><Button type="submit" variant="primary" size="lg" loading={busy} icon={busy ? undefined : 'search'}>{busy ? 'Searching' : 'Search'}</Button></span>
      </div>
      {error ? <p className="field-err fb-err" role="alert"><Icon name="alert" size={14} />{error}</p> : null}

      <Sheet open={open === 'type'} onClose={() => setOpen(null)} title="What do you need?">
        <ul className="pick-list" role="listbox" aria-label="Scans and tests">
          {catalog.scanTypes.map((t) => (
            <li key={t}><button type="button" role="option" aria-selected={t === type} className={t === type ? 'on' : ''} onClick={() => {
              if (t !== type) { setParts([]); setContrast(undefined); }
              setType(t); setErr({}); setOpen('part');
            }}><span className="pick-row"><b>{t}</b><span>{(catalog.partsByType[t] ?? []).slice(0, 4).join(', ')}…</span></span>{t === type ? <Icon name="check" size={18} /> : null}</button></li>
          ))}
        </ul>
      </Sheet>
      <Sheet open={open === 'part'} onClose={() => setOpen(null)} title={type ? `${partWord}, ${shortScan(type)}` : partWord}>
        {type ? <PartPicker parts={catalog.partsByType[type] ?? []} value={parts} limit={limit} word={partWord.toLowerCase()} onChange={(v) => { setParts(v); setErr({}); if (limit === 1 && v.length) setOpen(askContrast ? 'contrast' : null); }} onDone={() => setOpen(askContrast && parts.length ? 'contrast' : null)} /> : null}
      </Sheet>
      <Sheet open={open === 'contrast'} onClose={() => setOpen(null)} title="Contrast">
        <p className="muted small" style={{ marginBottom: 8 }}>Your doctor's request says which. Not sure? The centre will confirm.</p>
        <ul className="pick-list" role="listbox" aria-label="Contrast">
          {CONTRAST.map((c) => {
            const on = (contrast ?? 'Not Specified') === c.value;
            return <li key={c.value}><button type="button" role="option" aria-selected={on} className={on ? 'on' : ''} onClick={() => { setContrast(c.value); setOpen(null); }}><span className="pick-row"><b>{c.label}</b><span>{c.hint}</span></span>{on ? <Icon name="check" size={18} /> : null}</button></li>;
          })}
        </ul>
      </Sheet>
      <WhereSheet open={open === 'where'} onClose={() => setOpen(null)} value={where} onChange={setWhere} />
    </form>
  );
}

/** One part of the search bar: a small label over the choice, opening its list. */
function Seg({ label, value, placeholder = 'Choose', disabled, error, icon, onClick }: { label: string; value: string; placeholder?: string; disabled?: boolean; error?: boolean; icon?: 'pin'; onClick: () => void }) {
  const id = useId();
  return (
    <button type="button" className={`fb-seg select-btn${value ? '' : ' is-empty'}${error ? ' is-error' : ''}`} aria-labelledby={id} aria-haspopup="dialog" aria-invalid={error || undefined} disabled={disabled} onClick={onClick}>
      <span className="fb-l" id={id}>{label}</span>
      <span className="fb-v">{icon && value ? <Icon name={icon} size={14} /> : null}{value || placeholder}</span>
    </button>
  );
}

/** Tick up to the limit; with a limit of one, picking closes the list. Same behaviour as RefByResQ. */
export function PartPicker({ parts, value, limit, word, onChange, onDone }: { parts: string[]; value: string[]; limit: number; word: string; onChange: (v: string[]) => void; onDone: () => void }) {
  const [q, setQ] = useState('');
  const shown = useMemo(() => { const s = q.trim().toLowerCase(); return s ? parts.filter((p) => p.toLowerCase().includes(s)) : parts; }, [parts, q]);
  const full = value.length >= limit;
  const toggle = (p: string) => {
    if (limit === 1) return onChange([p]);
    if (value.includes(p)) return onChange(value.filter((x) => x !== p));
    if (!full) onChange([...value, p]);
  };
  return (
    <>
      {parts.length > 7 ? (
        <div className="search sheet-search"><Icon name="search" size={18} className="search-ic" /><input type="search" placeholder={`Search ${word}`} aria-label={`Search ${word}`} value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" /></div>
      ) : null}
      {limit > 1 ? <p className={`pick-limit${full ? ' is-full' : ''}`} aria-live="polite">{value.length} of {limit} chosen for one visit{full ? '. Remove one to choose another.' : ''}</p> : null}
      <ul className="pick-list" role={limit > 1 ? 'group' : 'listbox'} aria-label={word}>
        {shown.map((p) => {
          const on = value.includes(p);
          return limit > 1 ? (
            <li key={p}><label className={`pick-check${on ? ' on' : ''}${!on && full ? ' is-off' : ''}`}>
              <input type="checkbox" checked={on} disabled={!on && full} onChange={() => toggle(p)} />
              <span className="pick-box" aria-hidden="true">{on ? <Icon name="check" size={14} /> : null}</span><b>{p}</b>
            </label></li>
          ) : (
            <li key={p}><button type="button" role="option" aria-selected={on} className={on ? 'on' : ''} onClick={() => toggle(p)}><b>{p}</b>{on ? <Icon name="check" size={18} /> : null}</button></li>
          );
        })}
      </ul>
      {!shown.length ? <p className="muted pick-empty">Not in the list. Choose the closest one.</p> : null}
      {limit > 1 ? <div className="pick-done"><Button variant="primary" size="lg" full onClick={onDone}>{value.length ? `Done (${value.length})` : 'Done'}</Button></div> : null}
    </>
  );
}
