import { days, nextMonth } from './expiry';
import { key, fold, permanent } from './normalize';
import { Entry, Occurrence, History, hash, eventKey } from './schema';
import { names } from './members';

export function sameEvent(a: Occurrence, b: Occurrence) {
  // Use the source to match schedule corrections and title changes. Episode dates
  // distinguish recurring broadcasts sharing a program page.
  return (
    eventKey(a) === eventKey(b) ||
    (a.source === b.source &&
      (a.kind !== 'radio' || !a.startDate || !b.startDate || a.startDate === b.startDate)) ||
    (fold(a.name) === fold(b.name) && (!a.startDate || !b.startDate))
  );
}

export function reconcile(
  today: string,
  base: Entry[],
  pending: Entry[],
  fresh: Entry[],
  past: History,
  exclusions: { word: string; reading: string; expiresAt: string | null }[],
) {
  const live = structuredClone(base);
  const retired = new Set(past.map((h) => h.term + h.event));
  for (const p of pending) {
    for (const e of p.events) if (e.expiresAt <= today) retired.add(hash(key(p)) + eventKey(e));
  }
  const blocked = new Set(exclusions.filter((x) => !x.expiresAt || x.expiresAt > today).map(key));
  let skipped = 0;
  for (const item of [...pending, ...fresh]) {
    const id = key(item);
    if (permanent.has(id) || blocked.has(id)) {
      skipped++;
      continue;
    }
    let target = live.find((x) => key(x) === id);
    for (const event of item.events) {
      if (
        event.collectedAt > today ||
        event.expiresAt <= today ||
        event.members.some((m) => !names.has(m)) ||
        retired.has(hash(id) + eventKey(event))
      ) {
        skipped++;
        continue;
      }
      const old = target?.events.find((e) => sameEvent(e, event));
      if (old) {
        // Never let rediscovery, a different snippet or a missing date renew a term.
        if (
          event.kind !== old.kind ||
          !event.endDate ||
          (event.endDate === old.endDate && event.cancelled === old.cancelled) ||
          event.collectedAt < old.collectedAt
        ) {
          skipped++;
          continue;
        }
        Object.assign(old, event, { collectedAt: old.collectedAt });
      } else if (target) {
        if (event.kind === 'stream' || event.kind === 'radio') {
          skipped++;
          continue;
        }
        target.events.push(event);
      } else {
        target = { word: item.word, reading: item.reading, events: [event] };
        live.push(target);
      }
    }
  }
  return { live, skipped };
}

export function promote(item: Entry, past: History) {
  const dates = new Map(
    past.filter((h) => h.term === hash(key(item))).map((h) => [h.event, h.date]),
  );
  for (const e of item.events) dates.set(eventKey(e), e.startDate ?? e.endDate ?? e.collectedAt);
  const sorted = [...dates.values()].sort();
  return sorted.length >= 3 && days(sorted[0], 60) <= sorted[sorted.length - 1];
}

// Far-future announcements are research leads only, never exported directly.
export function watch(
  today: string,
  known: Occurrence[],
  discoveries: Occurrence[],
  live: Entry[],
) {
  const upcoming: Occurrence[] = [];
  for (const e of [...known, ...discoveries]) {
    const i = upcoming.findIndex((old) => sameEvent(e, old));
    if (i >= 0) upcoming.splice(i, 1);
    if (
      !e.cancelled &&
      e.startDate &&
      e.startDate > nextMonth(today) &&
      !live.some((t) => t.events.some((old) => sameEvent(old, e)))
    )
      upcoming.push(e);
  }
  return upcoming;
}
