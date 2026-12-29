import { days, todayJST } from './expiry';
import { key, permanent } from './normalize';
import { Entry, History, hash, eventKey, read, save, files, list, history } from './schema';

export function clean(entries: Entry[], past: History, today: string) {
  const recent = past.filter((h) => days(h.removedAt, 180) > today);
  const live: Entry[] = [];
  for (const item of entries) {
    const term = hash(key(item));
    const events = item.events.filter((e) => {
      if (e.expiresAt > today && !permanent.has(key(item))) return true;
      recent.push({
        term,
        event: eventKey(e),
        date: e.startDate ?? e.endDate ?? e.collectedAt,
        removedAt: today,
      });
      return false;
    });
    if (events.length) live.push({ ...item, events });
  }
  return { live, recent };
}

if (require.main === module) {
  const entries = read(files.live, list);
  const { live, recent } = clean(entries, read(files.history, history), todayJST());
  save(files.live, live);
  save(files.history, recent);
  console.log('Removed %d terms, %d live.', entries.length - live.length, live.length);
}
