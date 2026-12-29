import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { todayJST, nextMonth, days } from '../expiry';
import { files, save } from '../schema';

test('proposal, repeat build and retirement across all IMEs', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'hololive-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const name of ['src', 'scripts', 'tsconfig.json', 'package.json'])
    cpSync(name, join(dir, name), { recursive: true });
  for (const platform of ['mac', 'win'])
    mkdirSync(join(dir, 'dictionary', platform), { recursive: true });
  symlinkSync(resolve('node_modules'), join(dir, 'node_modules'), 'dir');
  const run = (script: string, ...args: string[]) =>
    execFileSync(process.execPath, ['-r', 'ts-node/register/transpile-only', script, ...args], {
      cwd: dir,
      stdio: ['ignore', 'ignore', 'inherit'],
    });
  const generate = () => run('src/index.ts');
  const read = (p: string) => readFileSync(join(dir, p));
  const today = todayJST();
  const word = '仮想テスト音楽祭';
  const live = {
    word,
    reading: 'かそうてすとおんがくさい',
    events: [
      {
        name: word,
        members: ['星街すいせい'],
        kind: 'concert',
        reason: 'title',
        startDate: today,
        endDate: null,
        cancelled: false,
        source: 'https://hololivepro.com/event/test',
        endSource: null,
        corroboration: null,
        collectedAt: today,
        expiresAt: nextMonth(today),
      },
    ],
  };
  for (const p of [
    files.live,
    files.history,
    files.upcoming,
    files.exclusions,
    'pending.json',
    'pending-upcoming.json',
  ])
    save(join(dir, p), []);
  generate();
  const paths = ['mac/mac', 'win/google', 'win/ms']
    .flatMap((p) =>
      ['all', 'all-no-sensitive', 'live'].map(
        (v) => 'dictionary/' + p + '-ime-dict--' + v + '.txt',
      ),
    )
    .concat('WORD_LIST.md');
  const snapshot = () => paths.map(read);
  const baseline = snapshot();
  save(join(dir, 'vocabulary-report.json'), {
    today,
    candidates: [live],
    uncertain: [],
    future: [],
    planned: 1,
    searches: 1,
    skipped: 0,
    failed: 0,
    limited: false,
  });
  run('scripts/vocabulary/publish.ts', dir);
  assert.ok(read('body.md').toString().includes(word));
  generate();
  const active = snapshot();
  for (const [i, path] of paths.entries()) {
    const text = active[i].toString(path.includes('/ms-') ? 'utf16le' : 'utf8');
    assert.ok(text.includes(word), path);
    if (path.includes('live')) {
      if (path.includes('mac/')) assert.equal(text, live.reading + ',' + word + ',普通名詞');
      if (path.includes('/ms-'))
        assert.equal(text, '\ufeff' + live.reading + '\t' + word + '\t名詞');
      if (path.includes('google'))
        assert.equal(text, 'カソウテストオンガクサイ\t' + word + '\t名詞');
    }
    if (path.includes('no-sensitive')) assert.ok(!text.includes('#絵っちはや'));
  }
  generate();
  assert.deepEqual(snapshot(), active);
  const old = days(today, -50);
  Object.assign(live.events[0], { startDate: old, collectedAt: old, expiresAt: nextMonth(old) });
  save(join(dir, files.live), [live]);
  run('scripts/vocabulary/cleanup.ts');
  generate();
  assert.deepEqual(snapshot(), baseline);
  assert.equal(JSON.parse(read(files.history).toString()).length, 1);
});
