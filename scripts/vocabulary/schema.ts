import { z } from 'zod';
import { readFileSync, writeFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { validDate, nextMonth } from './expiry';
import { fold, unsafe, key } from './normalize';

const date = z.string().refine(validDate);
const label = z
  .string()
  .min(1)
  .max(100)
  .regex(
    /^[\p{Letter}\p{Number}\p{Mark} ＃#★☆・ー〜～！!？?「」『』＋＆&._：:'’／/©♪×％%【】（）()\-]+$/u,
  )
  .refine((s) => s === s.trim() && !/^[=+\-@]/.test(s.normalize('NFKC')) && !unsafe(s));
const pair = {
  word: label.max(64),
  reading: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[＃]?[ぁ-んゔァ-ヶーａ-ｚ０-９]+$/u),
};
export const source = z
  .string()
  .max(768)
  .url()
  .refine((s) => {
    try {
      const u = new URL(s);
      return (
        u.protocol === 'https:' &&
        !u.username &&
        !u.password &&
        !u.port &&
        /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname) &&
        !/\.(local|internal|localhost)$/.test(u.hostname) &&
        !/[\s<>\x60\\|]/.test(s)
      );
    } catch {
      return false;
    }
  });
export const kinds = [
  'stream',
  'radio',
  'concert',
  'campaign',
  'tournament',
  'merchandise',
  'collaboration',
  'other',
] as const;
export const reasons = [
  'title',
  'name',
  'nickname',
  'meme',
  'catchphrase',
  'hashtag',
  'song',
  'specialized',
] as const;
const fields = {
  name: label,
  kind: z.enum(kinds),
  reason: z.enum(reasons),
  startDate: date.nullable(),
  endDate: date.nullable(),
  cancelled: z.boolean(),
  members: z.array(label).min(1).max(100),
};
export const proposal = z.strictObject({
  ...pair,
  ...fields,
  source: z.int().nonnegative(),
  endSource: z.int().nonnegative().nullable(),
  corroboration: z.int().nonnegative().nullable(),
  confidence: z.enum(['high', 'uncertain']),
  safe: z.boolean(),
});
const evidence = { source, endSource: source.nullable(), corroboration: source.nullable() };
export const occurrence = z
  .strictObject({
    ...fields,
    ...evidence,
    collectedAt: date,
    expiresAt: date,
  })
  .refine(
    (e) =>
      e.expiresAt === nextMonth(e.endDate ?? e.collectedAt) &&
      !!e.endDate === !!e.endSource &&
      (!e.cancelled || !!e.endDate) &&
      (e.cancelled || !e.startDate || !e.endDate || e.startDate <= e.endDate),
  );
export const entry = z
  .strictObject({ ...pair, events: z.array(occurrence).min(1).max(500) })
  .refine((p) => p.word !== p.reading);
export type Entry = z.infer<typeof entry>;
export type Occurrence = z.infer<typeof occurrence>;
export const list = z
  .array(entry)
  .max(5000)
  .refine((items) => new Set(items.map(key)).size === items.length);
export const excluded = z.array(z.strictObject({ ...pair, expiresAt: date.nullable() }));
const digest = z.string().regex(/^[0-9a-f]{64}$/);
export const history = z.array(
  z.strictObject({ term: digest, event: digest, date, removedAt: date }),
);
export type History = z.infer<typeof history>;
export const hash = (value: string) => createHash('sha256').update(value).digest('hex');
export const eventKey = (e: Occurrence) => hash(fold(e.name) + '|' + (e.startDate ?? e.source));
export const files = {
  live: 'src/live-vocabulary.json',
  history: 'src/live-vocabulary-history.json',
  exclusions: 'src/live-vocabulary-exclusions.json',
  upcoming: 'src/live-vocabulary-upcoming.json',
};
export function read<T>(path: string, schema: z.ZodType<T>): T {
  if (statSync(path).size > 5_000_000) throw Error('Vocabulary input too large');
  const parsed = schema.safeParse(JSON.parse(readFileSync(path, 'utf8')));
  if (!parsed.success) throw Error('Invalid vocabulary data in ' + path);
  return parsed.data;
}
export const save = (path: string, value: unknown) =>
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
