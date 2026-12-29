import { z } from 'zod';
import { members, names } from '../members';
import { days, nextMonth } from '../expiry';
import { source, occurrence, Occurrence, proposal, entry } from '../schema';
import { fold } from '../normalize';

export function plan(today: string, tracked: Occurrence[]) {
  const since = ' after:' + days(today, -8);
  const topics = [
    'ホロライブ 公式 発表 イベント',
    'hololive concerts ライブ',
    'ホロライブ ラジオ 放送',
    'ホロライブ コラボ 大会 グッズ',
    'hololive English new events collabs',
    'hololive Indonesia acara kolaborasi',
    '星街すいせい Studio STELLAR 公式 ライブ ラジオ',
  ];
  const queries = topics.map((t) => t + since);
  for (const { name, alias, language } of members) {
    const who = language === 'en' ? alias || name : name;
    queries.push(
      who +
        ' ' +
        { ja: '配信 ライブ 告知', en: 'hololive stream event', id: 'hololive siaran acara' }[
          language
        ] +
        since,
    );
  }
  for (const title of new Set(tracked.map((x) => x.name)))
    queries.push(title + ' 開催 変更 延期 中止');
  for (const m of members)
    queries.push(
      m.name + ' ホロライブ コラボ 出演 ' + today.slice(0, 7) + ' ' + nextMonth(today).slice(0, 7),
    );
  return queries;
}

export type RecordText = { url: string; text: string };
const hit = z.object({
  url: source,
  title: z.string(),
  snippet: z.string(),
  summary: z.string().optional(),
  content: z.string().optional(),
});
export function records(response: unknown) {
  const result: RecordText[] = [];
  for (const raw of z.object({ results: z.array(z.unknown()).max(50) }).parse(response).results) {
    const h = hit.safeParse(raw);
    if (!h.success) continue;
    const { url, title, snippet, summary, content } = h.data;
    result.push({
      url,
      text: [title, snippet, summary, content].filter(Boolean).join(' ').slice(0, 1100),
    });
  }
  return result;
}

const official = (host: string) =>
  /(^|\.)(hololivepro\.com|hololive\.tv|cover-corp\.com)$/.test(host);
function citesDate(text: string, iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  const normalized = text.normalize('NFKC').replace(/\s/g, '');
  return (
    new RegExp(y + '[年./-]0?' + m + '[月./-]0?' + d + '(?![0-9])').test(normalized) ||
    ['en-US', 'en-GB', 'id-ID'].some((locale) =>
      normalized
        .toLowerCase()
        .includes(
          new Date(iso)
            .toLocaleDateString(locale, { dateStyle: 'long', timeZone: 'UTC' })
            .replace(/\s/g, '')
            .toLowerCase(),
        ),
    )
  );
}

export function verify(raw: unknown, data: RecordText[], today: string) {
  const p = proposal.safeParse(raw);
  if (!p.success) return null;
  const { word, reading, source: i, endSource, corroboration, confidence, safe, ...e } = p.data;
  const primary = data[i];
  if (
    !safe ||
    /^(雑談|朝活|歌枠|配信|生放送|歌ってみた|ゲーム実況|justchatting|karaoke)$/i.test(fold(word)) ||
    !primary ||
    e.members.some((m) => !names.has(m)) ||
    !fold(primary.text).includes(fold(word))
  )
    return null;
  const support = corroboration === null ? null : data[corroboration];
  if (
    !official(new URL(primary.url).hostname) &&
    (!support ||
      new URL(support.url).hostname === new URL(primary.url).hostname ||
      !fold(support.text).includes(fold(word)))
  )
    return null;
  let end = endSource === null ? null : data[endSource];
  if (!e.endDate && e.startDate && (e.kind === 'stream' || e.kind === 'radio') && !e.cancelled) {
    e.endDate = e.startDate;
    end = [primary, support].find((r) => r && citesDate(r.text, e.startDate!)) ?? null;
  }
  if (e.endDate && (!end || !citesDate(end.text, e.endDate) || e.endDate < days(today, -7)))
    return null;
  if (e.startDate && ![primary, end, support].some((r) => r && citesDate(r.text, e.startDate!)))
    return null;

  const event = occurrence.safeParse({
    ...e,
    collectedAt: today,
    source: primary.url,
    endSource: end?.url ?? null,
    corroboration: support?.url ?? null,
    expiresAt: nextMonth(e.endDate ?? today),
  });
  if (!event.success) return null;
  const term = entry.safeParse({ word, reading, events: [event.data] });
  if (!term.success) return null;
  return { term: term.data, uncertain: confidence === 'uncertain' };
}

export const report = z.strictObject({
  today: z.string(),
  candidates: z.array(entry).max(200),
  uncertain: z.array(entry).max(200),
  future: z.array(occurrence).max(200),
  searches: z.int().nonnegative(),
  planned: z.int().nonnegative(),
  failed: z.int().nonnegative(),
  skipped: z.int().nonnegative(),
  limited: z.boolean(),
});
export type Report = z.infer<typeof report>;
