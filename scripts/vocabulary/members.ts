import { hololiveJp } from '../../src/dictionary/hololive/jp';
import { hololiveDevIs } from '../../src/dictionary/hololive/dev_is';
import { hololiveEn } from '../../src/dictionary/hololive/en';
import { hololiveId } from '../../src/dictionary/hololive/id';

function roster(data: LiverData[], language: string) {
  return data
    .filter(
      (x) =>
        x.flags?.isActive !== false &&
        !x.flags?.isGroupName &&
        x.name[1] &&
        x.name[1] !== 'オメガα',
    )
    .map((x) => ({
      name: x.name[1].replace(/([^ -~]) /g, '$1'),
      language,
      alias: x.alias
        .map((a) => a[1] ?? '')
        .filter((s) => /^[a-zA-Z ]+$/.test(s))
        .sort((a, b) => b.length - a.length)[0],
    }));
}

export const members = [
  ...roster(hololiveJp, 'ja'),
  ...roster(hololiveDevIs, 'ja'),
  ...roster(hololiveEn, 'en'),
  ...roster(hololiveId, 'id'),
];
export const names = new Set(members.map((m) => m.name));
