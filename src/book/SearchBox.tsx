// One box for "what do you need?". People type their own words; the server maps them (catalog synonyms).
import { useId, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Icon } from '../ui/Icon';

export const POPULAR: { label: string; q: string }[] = [
  { label: 'Chest X-ray', q: 'chest x-ray' },
  { label: 'Pregnancy scan', q: 'pregnancy scan' },
  { label: 'MRI', q: 'mri' },
  { label: 'CT scan', q: 'ct scan' },
  { label: 'Blood test', q: 'blood test' },
  { label: 'Mammogram', q: 'mammogram' },
];

export function SearchBox({ initial = '', autoFocus, big, onSearch }: { initial?: string; autoFocus?: boolean; big?: boolean; onSearch?: (q: string) => void }) {
  const [q, setQ] = useState(initial);
  const navigate = useNavigate();
  const id = useId();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const v = q.trim();
    if (onSearch) onSearch(v);
    else navigate(v ? `/find?q=${encodeURIComponent(v)}` : '/find');
  };
  return (
    <form role="search" className={`search${big ? ' search-big' : ''}`} onSubmit={submit}>
      <label htmlFor={id} className="visually-hidden">What do you need?</label>
      <Icon name="search" size={big ? 22 : 20} className="search-ic" />
      <input
        id={id} type="search" value={q} onChange={(e) => setQ(e.target.value)} autoFocus={autoFocus}
        placeholder="e.g. chest X-ray, MRI knee" enterKeyHint="search" autoComplete="off"
      />
      <button type="submit" className="search-go" aria-label="Search"><Icon name="arrowRight" size={20} /></button>
    </form>
  );
}

export function PopularChips() {
  return (
    <ul className="pop" aria-label="Popular">
      {POPULAR.map((p) => <li key={p.q}><Link to={`/find?q=${encodeURIComponent(p.q)}`} className="pop-chip">{p.label}</Link></li>)}
    </ul>
  );
}
