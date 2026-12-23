// Choosing a day and time, and choosing body parts. Used when booking, rebooking and changing a time.
import { useEffect, useMemo, useState } from 'react';
import type { Slot } from '../contract/portal';
import { addDays, lagosYmd, toMinutes } from '../domain/booking';
import { usePolicy, useSlots } from '../data/queries';
import { Button, Skeleton } from '../ui/components';
import { Icon } from '../ui/Icon';

const dayFmt = (ymd: string, opt: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', ...opt }).format(new Date(`${ymd}T12:00:00+01:00`));

export function SlotPicker({ centreId, serviceIds, value, onChange, exclude }: { centreId: string; serviceIds: string[]; value: Slot | null; onChange: (s: Slot) => void; exclude?: Slot | null }) {
  const today = lagosYmd();
  const [from, setFrom] = useState(today);
  const slots = useSlots(centreId, serviceIds, from, 14);
  const days = slots.data ?? [];
  const firstOpen = days.find((d) => d.times.length)?.date;
  const closures = days.filter((d) => d.closed);
  const policy = usePolicy().data;
  const [day, setDay] = useState<string | null>(value?.date ?? null);
  useEffect(() => { if (!day && firstOpen) setDay(firstOpen); }, [firstOpen, day]);
  const current = days.find((d) => d.date === day);
  const groups = useMemo(() => {
    const t = (current?.times ?? []).filter((x) => !(exclude && exclude.date === day && exclude.time === x));
    return [
      { name: 'Morning', times: t.filter((x) => toMinutes(x) < 12 * 60) },
      { name: 'Afternoon', times: t.filter((x) => toMinutes(x) >= 12 * 60 && toMinutes(x) < 16 * 60) },
      { name: 'Evening', times: t.filter((x) => toMinutes(x) >= 16 * 60) },
    ].filter((g) => g.times.length);
  }, [current, exclude, day]);

  if (slots.loading) return <div className="slots"><Skeleton h={68} r={16} /><Skeleton h={120} r={16} /></div>;
  if (slots.error) return <p className="muted">We couldn't load times. <Button variant="quiet" size="sm" onClick={() => void slots.reload()}>Try again</Button></p>;

  return (
    <div className="slots">
      <div className="days-wrap">
        {from > today ? <button type="button" className="days-nav" aria-label="Earlier days" onClick={() => { setFrom(addDays(from, -14) < today ? today : addDays(from, -14)); setDay(null); }}><Icon name="chevronLeft" size={18} /></button> : null}
        <ul className="days" aria-label="Day">
          {days.map((d) => {
            const none = !d.times.length;
            const on = d.date === day;
            return (
              <li key={d.date}>
                <button type="button" className={`day${on ? ' on' : ''}`} disabled={none} aria-pressed={on} onClick={() => setDay(d.date)}>
                  <small>{d.date === today ? 'Today' : d.date === addDays(today, 1) ? 'Tmrw' : dayFmt(d.date, { weekday: 'short' })}</small>
                  <b>{dayFmt(d.date, { day: 'numeric' })}</b>
                  <small>{d.closed ? 'Closed' : none ? 'Full' : dayFmt(d.date, { month: 'short' })}</small>
                  <span className="visually-hidden">{d.closed ? `, closed: ${d.closed}` : none ? ', no times' : `, ${d.times.length} times`}</span>
                </button>
              </li>
            );
          })}
        </ul>
        {days.length >= 14 ? <button type="button" className="days-nav" aria-label="Later days" onClick={() => { setFrom(addDays(from, 14)); setDay(null); }}><Icon name="chevronRight" size={18} /></button> : null}
      </div>
      {closures.length ? <p className="muted small">Closed {closures.map((d) => `${dayFmt(d.date, { weekday: 'short', day: 'numeric', month: 'short' })} (${d.closed})`).join(', ')}.</p> : null}
      {days.length < 14 ? <p className="muted small">You can book up to {policy?.bookAheadDays ?? 60} days ahead.</p> : null}
      {day ? (
        groups.length ? (
          <div className="times-wrap" role="group" aria-label={`Times on ${dayFmt(day, { weekday: 'long', day: 'numeric', month: 'long' })}`}>
            {groups.map((g) => (
              <div key={g.name} className="times-group">
                <h4>{g.name}</h4>
                <div className="times">
                  {g.times.map((t) => {
                    const on = value?.date === day && value.time === t;
                    return <button key={t} type="button" className={`time${on ? ' on' : ''}`} aria-pressed={on} onClick={() => onChange({ date: day, time: t })}>{t}</button>;
                  })}
                </div>
              </div>
            ))}
          </div>
        ) : <p className="muted">No times left on this day. Choose another day.</p>
      ) : <p className="muted">No times in these two weeks. See later days.</p>}
    </div>
  );
}

export function PartPicker({ options, value, onChange, max }: { options: string[]; value: string[]; onChange: (v: string[]) => void; max: number }) {
  const full = value.length >= max;
  return (
    <div className="parts">
      <ul className="pop" aria-label="Body part">
        {options.map((p) => {
          const on = value.includes(p);
          return (
            <li key={p}>
              <button type="button" className={`pop-chip${on ? ' on' : ''}`} aria-pressed={on} disabled={!on && full}
                onClick={() => onChange(on ? value.filter((x) => x !== p) : [...value, p])}>
                {on ? <Icon name="check" size={14} /> : null}{p}
              </button>
            </li>
          );
        })}
      </ul>
      <p className="field-hint">{max > 1 ? `Choose up to ${max} for one visit.` : 'Choose one.'}</p>
    </div>
  );
}
