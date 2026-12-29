import { hyakutoKyoko } from './hyakuto-kyoko';
import { achichiMela } from './achichi-mela';
import { suzunaTsuzuri } from './suzuna-tsuzuri';
import { sorashinaSopia } from './sorashina-sopia';

export const hololiveJpAsobimawaritai: LiverData[] = [
  {
    name: ['', ''],
    alias: [
      ['あそびまわりたい', 'アソビ★まわり隊！'],
      ['あそびまわりたい', 'アソビまわり隊'],
    ],
    marks: [],
    tags: ['#アソビまわり隊', '#アソばん'],
    fans: [],
    twitter: ['@ASOBIMAWARITAI'],
    flags: { isGroupName: true },
    others: [
      ['あそびば', 'アソ★ビバ'],
      ['あそばん', 'アソばん'],
      ['あきばかくれんぼ', 'アキバ★かくれんぼ！'],
    ],
  },
  hyakutoKyoko,
  achichiMela,
  suzunaTsuzuri,
  sorashinaSopia,
];
