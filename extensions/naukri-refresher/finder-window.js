// Discovery uses a shorter window. Once scored, a listing stays available for a week from posting.
export const FINDER_DAYS = 7;
const WEEK_MS = FINDER_DAYS * 86_400_000;

export function finderPostedTime(o) {
  for (const value of [o.postedTime, o.openedAt, o.postedAt, o.firstSeen, o.seenSince]) {
    const ms = typeof value === 'number' ? value : Date.parse(value || '');
    if (Number.isFinite(ms) && ms > 0) return ms;
  }
  return 0;
}

export function withinFinderWeek(o, now) {
  const posted = finderPostedTime(o);
  return posted > 0 && posted <= now && now - posted <= WEEK_MS;
}
