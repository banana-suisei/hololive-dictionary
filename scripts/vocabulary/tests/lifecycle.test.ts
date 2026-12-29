import test from 'node:test';
import assert from 'node:assert/strict';
import { todayJST, validDate, nextMonth } from '../expiry';
import { clean } from '../cleanup';
import { reconcile, promote, watch } from '../deduplicate';
import { key, permanent, unsafe } from '../normalize';
import {
  entry,
  Entry,
  Occurrence,
  read,
  files,
  history,
  list,
  occurrence,
  excluded,
} from '../schema';
import { render } from '../publish';
import { z } from 'zod';

const today = '2026-01-31';
const event: Occurrence = {
  members: ['星街すいせい'],
  name: '星の祭典',
  kind: 'concert',
  reason: 'title',
  collectedAt: today,
  startDate: today,
  endDate: null,
  endSource: null,
  corroboration: null,
  source: 'https://hololivepro.com/events/star',
  expiresAt: '2026-02-28',
  cancelled: false,
};
const term: Entry = { word: '星の祭典', reading: 'ほしのさいてん', events: [event] };
function another(date: string): Occurrence {
  return {
    ...event,
    source: event.source + date,
    startDate: date,
    endDate: date,
    endSource: event.source + date,
    expiresAt: nextMonth(date),
  };
}

test('JST midnight, month end, leap years and year rollover', () => {
  assert.equal(todayJST(Date.parse('2026-01-01T14:59:59Z')), '2026-01-01');
  assert.equal(todayJST(Date.parse('2026-01-01T15:00:00Z')), '2026-01-02');
  assert.equal(nextMonth(today), '2026-02-28');
  assert.equal(nextMonth('2024-01-31'), '2024-02-29');
  assert.equal(nextMonth('2024-12-31'), '2025-01-31');
  assert.equal(validDate('2026-02-29'), false);
  assert.equal(validDate('2026-2-01'), false);
});
test('Unicode equivalence preserves alternate readings and checks source dictionary', () => {
  assert.equal(
    key({ reading: 'ｶﾅ', word: 'Ｈｏｌｏ　Live' }),
    key({ reading: 'かな', word: 'hololive' }),
  );
  assert.notEqual(key(term), key({ ...term, reading: 'ほし' }));
  assert.ok(permanent.has(key({ word: 'Studio STELLAR', reading: 'すたじおすてら' })));
  assert.ok(unsafe('#絵っちはや'));
});
test('expiry removes associations individually, retains minimal history for 180 days', () => {
  const both = { ...term, events: [event, another('2026-02-10')] };
  const first = clean([both], [], event.expiresAt);
  assert.equal(first.live[0].events.length, 1);
  assert.equal(first.recent.length, 1);
  assert.ok(!JSON.stringify(first.recent).includes(event.name));
  const last = clean(first.live, first.recent, '2026-03-10');
  assert.equal(last.live.length, 0);
  assert.deepEqual(clean([], last.recent, '2026-09-06').recent, []);
  assert.equal(both.events.length, 2);
  assert.deepEqual(
    reconcile(
      '2026-03-11',
      [],
      [],
      [{ ...term, events: [{ ...event, collectedAt: '2026-03-11', expiresAt: '2026-04-11' }] }],
      last.recent,
      [],
    ).live,
    [],
  );
});
test('permanent duplicates removed deterministically', () => {
  const duplicate = { ...term, word: 'Studio STELLAR', reading: 'すたじおすてら' };
  assert.deepEqual(clean([duplicate], [], today).live, []);
  assert.deepEqual(reconcile(today, [], [], [duplicate], [], []).live, []);
});
test('refresh preserves pending additions and ignores repetition and stale proposals', () => {
  const repeated = {
    ...term,
    events: [{ ...event, collectedAt: '2026-02-03', expiresAt: '2026-03-03' }],
  };
  const stream = { ...term, events: [{ ...another('2026-02-01'), kind: 'stream' as const }] };
  assert.deepEqual(reconcile('2026-02-03', [], [term], [repeated, stream], [], []).live, [term]);
  assert.deepEqual(reconcile('2026-03-01', [], [term], [], [], []).live, []);
  assert.deepEqual(reconcile(today, [], [term], [], [], [{ ...term, expiresAt: null }]).live, []);
  assert.deepEqual(reconcile(today, [], [], [term], [], [{ ...term, expiresAt: today }]).live, [
    term,
  ]);
});
test('rescheduling preserves the original collection date and other events', () => {
  const update = {
    ...event,
    collectedAt: '2026-02-02',
    endDate: '2026-02-05',
    endSource: event.source,
    expiresAt: '2026-03-05',
  };
  const next = another('2026-02-07');
  const result = reconcile(
    '2026-02-02',
    [term],
    [],
    [{ ...term, events: [update, next] }],
    [],
    [],
  ).live;
  assert.deepEqual(result[0].events, [{ ...update, collectedAt: today }, next]);
  assert.ok(render([term], result, [], []).includes('2026-03-05'));
  assert.equal(term.events[0].endDate, null);
});
test('three occurrences spanning 60 days trigger a recommendation, future leads are revisited', () => {
  const later = another('2026-04-01');
  assert.equal(promote({ ...term, events: [event, another('2026-02-28'), later] }, []), true);
  assert.equal(promote({ ...term, events: [event, later, later] }, []), false);
  assert.deepEqual(watch(today, [], [later], []), [later]);
  assert.deepEqual(watch('2026-03-01', [later], [], []), []);
});
test('reject malformed dates, URL tricks, dangerous fields, delimiter injection', () => {
  assert.ok(entry.safeParse(term).success);
  for (const bad of [
    { word: '=IMPORTDATA(test)' },
    { reading: 'あ\tい' },
    { word: '星|列' },
    { word: '＃絵っちはや' },
    { word: 'a\nb' },
    { word: 'a,b' },
    { word: '$(id)' },
    { word: 'a\u202eb' },
    { other: true },
    { events: [{ ...event, expiresAt: '2099-01-01' }] },
    ...[
      'file:///etc/passwd',
      'https://x@y.com',
      'https://localhost',
      'https://127.0.0.1',
      'javascript:alert(1)',
    ].map((source) => ({ events: [{ ...event, source }] })),
  ]) {
    assert.equal(entry.safeParse({ ...term, ...bad }).success, false);
  }
});
test('tracked sources conform to their contracts', () => {
  read(files.live, list);
  read(files.history, history);
  read(files.upcoming, z.array(occurrence));
  read(files.exclusions, excluded);
});
