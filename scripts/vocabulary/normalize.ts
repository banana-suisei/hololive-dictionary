import { dictionary } from '../../src/dictionary';
import { makeWordSet } from '../../src/utils/makeWordSet';

export const fold = (s: string) =>
  s.normalize('NFKC').toLowerCase().replace(/\s+/gu, '').replace(/〜/g, '~');
export const kana = (s: string) =>
  fold(s).replace(/[ァ-ヶ]/gu, (c) => String.fromCharCode(c.charCodeAt(0) - 96));
export type Pair = { reading: string; word: string };
export const key = (p: Pair) => kana(p.reading) + '|' + fold(p.word);
export const permanent = new Set(
  makeWordSet(dictionary).map(([reading, word]) => key({ reading, word })),
);
const sensitive = new Set(
  dictionary
    .flatMap((d) => d.sensitiveTags ?? [])
    .map((t) => fold(typeof t === 'string' ? t : t[0]).replace(/^#/, '')),
);
export const unsafe = (s: string) =>
  sensitive.has(fold(s).replace(/^#/, '')) ||
  /r-?18|nsfw|１８禁|18禁|成人向け|エロ画像|住所特定|前世暴露/i.test(fold(s));
