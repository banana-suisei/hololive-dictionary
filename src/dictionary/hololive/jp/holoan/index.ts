import { izukiMichiru } from './izuki-michiru';
import { hanazonoSayaka } from './hanazono-sayaka';
import { kazeshiroYuki } from './kazeshiro-yuki';

export const hololiveJpHoloAn: LiverData[] = [
  {
    name: ['', ''],
    alias: [
      ['ほろあな', 'holoAN'],
      ['ｈｏｌｏａｎ', 'holoAN'],
    ],
    marks: [],
    tags: ['#holoAN', '#昼ホロ'],
    fans: [],
    twitter: [],
    flags: { isGroupName: true },
    others: [
      ['ほろあなるーむ', 'holoAN room'],
      ['ひるほろ', '昼ホロ'],
    ],
  },
  izukiMichiru,
  hanazonoSayaka,
  kazeshiroYuki,
];
