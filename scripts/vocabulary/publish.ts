import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { todayJST } from './expiry';
import {
  files,
  list,
  read,
  save,
  occurrence,
  history,
  excluded,
  Entry,
  Occurrence,
  History,
} from './schema';
import { promote, reconcile, watch } from './deduplicate';
import { report } from './research/search';
import { key } from './normalize';

function evidence(event: Occurrence) {
  return [...new Set([event.source, event.endSource, event.corroboration])]
    .filter(Boolean)
    .map(
      (s, i) =>
        '[' +
        (i + 1) +
        '](<' +
        new URL(s!).href.replace(/[()]/g, (c) => (c === '(' ? '%28' : '%29')) +
        '>)',
    )
    .join(' ');
}

export function render(base: Entry[], live: Entry[], past: History, upcoming: Occurrence[]) {
  const lines = [
    '## Live vocabulary review',
    '',
    'Verify participation, pronunciation, spelling, suitability and end dates before merging. Sources are untrusted external links.',
    'Dates use JST. A missing end date expires one calendar month after collection.',
    '',
    '| Term | Reading | Member | Event | Reason | Collected | Start | End | Expires | Evidence |',
    '|---|---|---|---|---|---|---|---|---|---|',
  ];
  for (const p of live) {
    if (base.some((b) => key(b) === key(p) && JSON.stringify(b) === JSON.stringify(p))) continue;
    for (const e of p.events)
      lines.push(
        '| ' +
          [
            p.word,
            p.reading,
            e.members.join(', '),
            e.name + (e.cancelled ? ' (cancelled)' : ''),
            e.kind + ' / ' + e.reason,
            e.collectedAt,
            e.startDate ?? 'Unknown',
            e.endDate ?? 'Unknown',
            e.expiresAt,
            evidence(e),
          ].join(' | ') +
          ' |',
      );
  }
  lines.push('', '### Consider permanent inclusion');
  for (const item of live.filter((p) => promote(p, past)))
    lines.push('- ' + item.word + ' (' + item.reading + ')');
  lines.push('', '### Future events to revisit');
  for (const e of upcoming) lines.push('- ' + e.name + ' (' + e.startDate + ') ' + evidence(e));
  let body = '';
  for (const line of lines) {
    if (Buffer.byteLength(body + line) > 63000)
      return body + '\nReport truncated. Review the complete JSON diff.';
    body += line + '\n';
  }
  return body;
}

function main() {
  const dir = process.argv[2];
  const data = read(join(dir, 'vocabulary-report.json'), report);
  const today = todayJST();
  if (data.today !== today) throw Error('Stale report');
  const base = read(files.live, list);
  const past = read(files.history, history);
  const pending = read(join(dir, 'pending.json'), list);
  const { live, skipped } = reconcile(
    today,
    base,
    pending,
    data.candidates,
    past,
    read(files.exclusions, excluded),
  );
  const events = z.array(occurrence).max(1000);
  const upcoming = watch(
    today,
    read(files.upcoming, events),
    [
      ...read(join(dir, 'pending-upcoming.json'), events),
      ...data.future,
      ...data.candidates.flatMap((c) => c.events),
    ],
    live,
  );
  save(files.live, list.parse(live));
  save(files.upcoming, events.parse(upcoming));
  writeFileSync(join(dir, 'body.md'), render(base, live, past, upcoming));
  const summary =
    'Skipped duplicate, expired or excluded associations ' +
    skipped +
    '. Live terms ' +
    live.length +
    '.\n';
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  else console.log(summary);
}
if (require.main === module) main();
