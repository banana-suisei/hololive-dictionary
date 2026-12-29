// The only write-token step. Node built-ins, fixed repository, fixed paths and argv.
// Never check out, import, or execute a pending branch.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const repo = 'banana-suisei/hololive-dictionary';
const branch = 'automation/live-vocabulary';
const remote = 'https://github.com/' + repo + '.git';
const root = 'repos/' + repo;
const dir = process.env.RUNNER_TEMP!;
const mode = process.argv[2];
if (
  process.env.GITHUB_REPOSITORY !== repo ||
  process.env.GITHUB_REF !== 'refs/heads/main' ||
  !process.env.GH_TOKEN ||
  !['snapshot', 'publish', 'cleanup'].includes(mode)
)
  throw Error('Unexpected workflow context');
const git = (...args: string[]) =>
  execFileSync('git', ['-c', 'credential.helper=!gh auth git-credential', ...args], {
    encoding: 'utf8',
    maxBuffer: 8_000_000,
  }).trim();
const gh = (...args: string[]) =>
  execFileSync('gh', ['api', '--hostname', 'github.com', '--silent', ...args], { stdio: 'ignore' });
const get = (path: string) =>
  JSON.parse(
    execFileSync('gh', ['api', '--hostname', 'github.com', root + path], {
      encoding: 'utf8',
      maxBuffer: 8_000_000,
    }),
  );
const statePath = join(dir, 'pr-state.json');
const title = 'Refresh live hololive vocabulary';

if (mode === 'snapshot') {
  const [pr] = get('/pulls?state=open&base=main&head=banana-suisei:' + branch);
  const head = git('ls-remote', remote, 'refs/heads/' + branch).split(/\s/)[0];
  if (head && !/^[a-f0-9]{40}$/.test(head)) throw Error('Invalid branch');
  if (
    pr &&
    (pr.head.sha !== head ||
      pr.head.repo.full_name !== repo ||
      pr.user.login !== 'github-actions[bot]')
  )
    throw Error('Unexpected PR owner or concurrent edit');
  if (head && get('/git/commits/' + head).message.trim() !== title)
    throw Error('Manual edit on reserved bot branch');
  for (const [suffix, file] of [
    ['', 'pending.json'],
    ['-upcoming', 'pending-upcoming.json'],
  ]) {
    let text = '[]';
    if (pr) {
      const data = get('/contents/src/live-vocabulary' + suffix + '.json?ref=' + head);
      if (data.type !== 'file' || data.encoding !== 'base64') throw Error('Invalid pending file');
      text = Buffer.from(data.content, 'base64').toString('utf8');
    }
    writeFileSync(join(dir, file), text);
  }
  writeFileSync(statePath, JSON.stringify({ number: pr?.number, head }));
} else {
  const cleanup = mode === 'cleanup';
  const allowed = [
    'src/live-vocabulary.json',
    cleanup ? 'src/live-vocabulary-history.json' : 'src/live-vocabulary-upcoming.json',
    'WORD_LIST.md',
  ];
  for (const prefix of ['mac/mac', 'win/ms', 'win/google']) {
    for (const variant of ['all', 'all-no-sensitive', 'live'])
      allowed.push('dictionary/' + prefix + '-ime-dict--' + variant + '.txt');
  }
  const base = git('rev-parse', 'HEAD');
  if (
    base !== process.env.GITHUB_SHA ||
    git('ls-remote', remote, 'refs/heads/main').split(/\s/)[0] !== base
  )
    throw Error('Default branch changed. Rerun against latest main.');
  const state = cleanup ? {} : JSON.parse(readFileSync(statePath, 'utf8'));
  const changes = git('diff', '--name-only', 'HEAD');
  if (cleanup && changes) {
    // A privileged push can only retire associations. Never permit additions or edits.
    const before = JSON.parse(git('show', 'HEAD:src/live-vocabulary.json'));
    const after = JSON.parse(readFileSync('src/live-vocabulary.json', 'utf8'));
    for (const item of after) {
      const old = before.find(
        (p: typeof item) => p.word === item.word && p.reading === item.reading,
      );
      if (
        !old ||
        item.events.some(
          (e: unknown) => !old.events.some((a: unknown) => JSON.stringify(a) === JSON.stringify(e)),
        )
      )
        throw Error('Cleanup attempted to add or change a term');
    }
    if (
      !changes.includes('src/live-vocabulary.json') &&
      changes !== 'src/live-vocabulary-history.json'
    )
      throw Error('Cleanup changed generated files without a retirement');
  }
  if (!changes) {
    if (state.number) gh(root + '/pulls/' + state.number, '-X', 'PATCH', '-f', 'state=closed');
    console.log('No vocabulary changes.');
  } else {
    if (changes.split('\n').some((p) => !allowed.includes(p)))
      throw Error('Unexpected file change');
    git('add', '--', ...allowed);
    git(
      '-c',
      'user.name=github-actions[bot]',
      '-c',
      'user.email=41898282+github-actions[bot]@users.noreply.github.com',
      'commit',
      '-m',
      cleanup ? 'Retire expired and permanent vocabulary' : title,
    );
    if (cleanup) git('push', remote, 'HEAD:refs/heads/main');
    else {
      if (state.number && get('/pulls/' + state.number).state !== 'open')
        throw Error('PR changed during review');
      git(
        'push',
        '--force-with-lease=refs/heads/' + branch + ':' + state.head,
        remote,
        'HEAD:refs/heads/' + branch,
      );
      const fields = ['-f', 'title=' + title, '-F', 'body=@' + join(dir, 'body.md')];
      if (state.number) gh(root + '/pulls/' + state.number, '-X', 'PATCH', ...fields);
      else gh(root + '/pulls', '-X', 'POST', '-f', 'base=main', '-f', 'head=' + branch, ...fields);
    }
  }
}
