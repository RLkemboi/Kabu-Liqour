// Legal selling hours. All checks use Africa/Nairobi time, whatever the server clock zone is.
export const TZ = 'Africa/Nairobi';

const fmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23'
});
const WD = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function nairobiParts(date = new Date()) {
  const p = Object.fromEntries(fmt.formatToParts(date).map((x) => [x.type, x.value]));
  return {
    year: +p.year, month: +p.month, day: +p.day,
    weekday: WD[p.weekday], minutes: +p.hour * 60 + +p.minute
  };
}

export const toMinutes = (hhmm) => {
  const m = /^([01]\d|2[0-4]):([0-5]\d)$/.exec(hhmm);
  if (!m) throw new Error('bad time ' + hhmm);
  const v = +m[1] * 60 + +m[2];
  if (v > 1440) throw new Error('bad time ' + hhmm);
  return v;
};

// Is the store open at `date`? hours = [{weekday, opensAt, closesAt, closed}].
// A day whose closesAt is earlier than opensAt runs past midnight into the next day.
export function isOpenAt(hours, date = new Date()) {
  const { weekday, minutes } = nairobiParts(date);
  const by = new Map(hours.map((h) => [h.weekday, h]));
  const today = by.get(weekday);
  if (today && !today.closed) {
    const o = toMinutes(today.opensAt), c = toMinutes(today.closesAt);
    if (c > o ? minutes >= o && minutes < c : minutes >= o) return true;
  }
  const y = by.get((weekday + 6) % 7); // yesterday's late shift
  if (y && !y.closed) {
    const o = toMinutes(y.opensAt), c = toMinutes(y.closesAt);
    if (c < o && minutes < c) return true;
  }
  return false;
}

// Next opening as { weekday, opensAt } within 7 days, or null when every day is closed.
export function nextOpening(hours, date = new Date()) {
  const { weekday, minutes } = nairobiParts(date);
  const by = new Map(hours.map((h) => [h.weekday, h]));
  for (let i = 0; i < 8; i++) {
    const h = by.get((weekday + i) % 7);
    if (!h || h.closed) continue;
    if (i === 0 && toMinutes(h.opensAt) <= minutes) continue;
    return { weekday: h.weekday, opensAt: h.opensAt, inDays: i };
  }
  return null;
}
