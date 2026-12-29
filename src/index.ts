import { dictionary } from './dictionary';
import { makeWordSet } from './utils/makeWordSet';
import { dist } from './utils/dist';
import { files, list, read } from '../scripts/vocabulary/schema';
import { key, permanent } from '../scripts/vocabulary/normalize';

// Expiry is materialized by daily maintenance. Builds from the same commit stay reproducible.
const live = read(files.live, list)
  .filter((p) => !permanent.has(key(p)))
  .map<WordSet>(({ reading, word }) => [reading, word, '名詞']);
dist(live, 'live');
dist([...makeWordSet(dictionary), ...live], 'all');
dist([...makeWordSet(dictionary, { noSensitive: true }), ...live], 'all-no-sensitive');
