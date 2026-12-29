import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { appendFileSync } from 'node:fs';
import { z } from 'zod';
import { days, nextMonth, todayJST } from '../expiry';
import { key, permanent } from '../normalize';
import { members } from '../members';
import { files, list, occurrence, read, save, Occurrence } from '../schema';
import { system } from './prompts';
import { records, RecordText, plan, verify, Report, report } from './search';

type Answer = { text: string; input: number; output: number };
export async function runPi(model: string, user: string, complete: () => Promise<Answer>) {
  const path = 'scripts/vocabulary/research/agent.mts';
  const child = spawn(
    process.execPath,
    ['--permission', '--allow-fs-read=node_modules', '--allow-fs-read=' + path, path],
    { env: {}, stdio: ['pipe', 'pipe', 'ignore'], timeout: 90000 },
  );
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const receive = async () => JSON.parse((await lines.next()).value!);
  child.stdin.on('error', () => {}); // A timed-out worker may already have closed its end.
  try {
    child.stdin.write(JSON.stringify({ system, user, model }) + '\n');
    const request = await receive();
    // Reject any attempt to change the fixed prompt, payload or number of turns.
    if (
      JSON.stringify(request) !==
      JSON.stringify([
        { role: 'system', content: system },
        { role: 'user', content: user },
      ])
    )
      throw Error('Unexpected Pi request');
    const answer = await complete();
    child.stdin.end(JSON.stringify(answer) + '\n');
    if ((await receive()) !== answer.text) throw Error('Unexpected Pi response');
    return JSON.parse(answer.text);
  } finally {
    child.kill();
  }
}

class Limit extends Error {}
const cap = (name: string, max: number) =>
  z.coerce
    .number()
    .int()
    .min(1)
    .max(max)
    .parse(process.env[name] || max);
export class Controller {
  searches = 0;
  input = 0;
  output = 0;
  readonly maxSearches = cap('MAX_SEARCHES', 250);
  readonly maxInput = cap('MAX_INPUT_TOKENS', 1000000);
  readonly maxOutput = cap('MAX_OUTPUT_TOKENS', 100000);
  readonly maxCandidates = cap('MAX_CANDIDATES', 200);
  readonly model = z
    .enum(['deepseek-flash', 'deepseek-v4-pro'])
    .parse(process.env.DEEPSEEK_MODEL || 'deepseek-flash');
  constructor(private readonly token: string, private readonly request = fetch) {}

  private async post(path: 'tools/search' | 'chat/completions', body: unknown) {
    const response = await this.request('https://api.deepseek.com/v1/' + path, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(60000),
      headers: { Authorization: 'Bearer ' + this.token, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw Error('Provider failed');
    const text = await response.text();
    if (text.length > 5000000 || text.includes(this.token)) throw Error('Unsafe provider response');
    return JSON.parse(text);
  }

  async search(query: string) {
    if (this.searches >= this.maxSearches) throw new Limit();
    this.searches++;
    return records(await this.post('tools/search', { query, count: 6, need_content: true }));
  }

  async extract(user: string) {
    const messages = [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ];
    // Reserve a conservative byte bound including framing. Keep reservations on failure.
    const reserve = Buffer.byteLength(JSON.stringify(messages)) + 512;
    const max = Math.min(4096, this.maxOutput - this.output);
    if (max < 1 || this.input + reserve > this.maxInput) throw new Limit();
    this.input += reserve;
    this.output += max;
    return runPi(this.model, user, async () => {
      const data = await this.post('chat/completions', {
        messages,
        model: this.model,
        max_tokens: max,
        thinking: { type: 'disabled' },
        response_format: { type: 'json_object' },
      });
      const usage = z
        .object({ prompt_tokens: z.int().nonnegative(), completion_tokens: z.int().nonnegative() })
        .parse(data.usage);
      this.input += usage.prompt_tokens - reserve;
      this.output += usage.completion_tokens - max;
      if (this.input > this.maxInput || this.output > this.maxOutput) throw new Limit();
      const choice = data.choices[0];
      if (choice.finish_reason !== 'stop') throw Error('Truncated response');
      return {
        text: z.string().parse(choice.message.content),
        input: usage.prompt_tokens,
        output: usage.completion_tokens,
      };
    });
  }
}

export async function research(api: Controller, today: string, tracked: Occurrence[]) {
  const queries = plan(today, tracked);
  const seen = new Set<string>();
  // Leave time for writing the report and uploading it before the job timeout.
  const deadline = Date.now() + 45 * 60_000;
  const result: Report = {
    today,
    candidates: [],
    uncertain: [],
    future: [],
    planned: queries.length,
    searches: 0,
    failed: 0,
    skipped: 0,
    limited: false,
  };
  let count = 0;
  const until = nextMonth(today);
  try {
    for (let i = 0; i < queries.length; i += 4) {
      const batch = queries.slice(i, Math.min(i + 4, api.maxSearches));
      if (!batch.length) throw new Limit();
      const data: RecordText[] = [];
      for (const query of batch) {
        if (Date.now() >= deadline) throw new Limit();
        try {
          for (const hit of await api.search(query)) {
            if (seen.has(hit.url)) continue;
            seen.add(hit.url);
            data.push(hit);
          }
        } catch (error) {
          if (error instanceof Limit) throw error;
          result.failed++;
        }
      }
      if (!data.length) continue;
      const prompt = JSON.stringify({
        today,
        from: days(today, -7),
        until,
        members: members.map((m) => m.name),
        records: data.map((r, index) => ({ ...r, index })),
      });
      try {
        const raw = await api.extract(prompt);
        const { terms } = z.strictObject({ terms: z.array(z.unknown()).max(20) }).parse(raw);
        for (const value of terms) {
          const item = verify(value, data, today);
          if (!item || permanent.has(key(item.term))) {
            result.skipped++;
          } else if (item.uncertain) result.uncertain.push(item.term);
          else if ((item.term.events[0].startDate ?? '') > until)
            result.future.push(item.term.events[0]);
          else result.candidates.push(item.term);
          if (++count >= api.maxCandidates) throw new Limit();
        }
      } catch (error) {
        if (error instanceof Limit) throw error;
        result.failed++;
      }
    }
  } catch (error) {
    if (!(error instanceof Limit)) throw error;
    result.limited = true;
  }
  result.searches = api.searches;
  return report.parse(result);
}

async function main() {
  const token = process.env.DEEPSEEK_API_KEY;
  delete process.env.DEEPSEEK_API_KEY;
  if (!token) throw Error('Missing key');
  const api = new Controller(token);
  const tracked = [
    ...read(files.upcoming, z.array(occurrence)),
    ...read(files.live, list).flatMap((p) => p.events),
  ];
  const result = await research(api, todayJST(), tracked);
  const summary = [
    'Weekly vocabulary research',
    'Searches ' +
      result.searches +
      '/' +
      result.planned +
      ', failed searches or batches ' +
      result.failed,
    'Candidates ' +
      result.candidates.length +
      ', rejected ' +
      result.skipped +
      ', future events ' +
      result.future.length,
    'Input/output tokens (including reservations) ' + api.input + '/' + api.output,
    result.limited || result.failed ? 'Coverage incomplete' : 'Search plan completed',
    'Uncertain readings for manual investigation (excluded from proposals)',
    ...result.uncertain.map((t) => '- ' + t.word + ' (' + t.reading + ')'),
  ].join('\n');
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + '\n');
  else console.log(summary);
  save(process.argv[2] || 'vocabulary-report.json', result);
  if (result.failed && !result.candidates.length && !result.future.length) process.exitCode = 1;
}
if (require.main === module)
  main().catch(() => {
    console.error('Research failed. Check configuration and provider availability.');
    process.exitCode = 1;
  });
