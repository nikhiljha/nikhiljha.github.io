// Complete modern hiragana dataset with iOS 12-key Kana flick paths and intermediate modifier states.
// On iOS 12-key flick keyboard:
// - Tap key = center (a-column), Left = i-column, Up = u-column, Right = e-column, Down = o-column
// - ゛゜小 key cycles diacritics & small kana:
//   * か行/さ行/た行(except つ): base -> dakuten
//   * つ: つ -> っ -> づ -> つ
//   * は行: は -> ば -> ぱ -> は
//   * あ/い/え/お: base -> small
//   * う: う -> ぅ -> ゔ -> う
//   * や/ゆ/よ: base -> small
//   * わ: わ -> ゎ -> わ

export const CATEGORIES = [
  { id: 'basic', label: 'Basic', short: 'あ', desc: '46 base hiragana' },
  { id: 'dakuten', label: 'Dakuten ゛', short: 'が', desc: '21 voiced kana (が〜ぼ, ゔ)' },
  { id: 'handakuten', label: 'Handakuten ゜', short: 'ぱ', desc: '5 p-row kana (ぱ〜ぽ)' },
  { id: 'small', label: 'Small 小', short: 'っ', desc: '10 small kana (ぁ〜ぉ, ゃゅょ, っ, ゎ)' },
  { id: 'punct', label: 'Punct & ー', short: '。', desc: '5 marks (、。？！ー)' },
];

const DIR = {
  C: 'tap',
  L: '←',
  U: '↑',
  R: '→',
  D: '↓',
};

function entry(char, romaji, category, row, key, dir, mod, intermediates = [], alts = []) {
  return {
    char,
    romaji,
    category,
    row,
    key,
    dir: DIR[dir] || dir,
    mod, // null | '゛' | '゜' | '小'
    intermediates, // characters that are valid intermediate IME states before tapping ゛゜小
    accepts: [char, ...alts],
  };
}

export const KANA_LIST = [
  // Basic 46
  entry('あ', 'a', 'basic', 'あ', 'あ', 'C', null),
  entry('い', 'i', 'basic', 'あ', 'あ', 'L', null),
  entry('う', 'u', 'basic', 'あ', 'あ', 'U', null),
  entry('え', 'e', 'basic', 'あ', 'あ', 'R', null),
  entry('お', 'o', 'basic', 'あ', 'あ', 'D', null),

  entry('か', 'ka', 'basic', 'か', 'か', 'C', null),
  entry('き', 'ki', 'basic', 'か', 'か', 'L', null),
  entry('く', 'ku', 'basic', 'か', 'か', 'U', null),
  entry('け', 'ke', 'basic', 'か', 'か', 'R', null),
  entry('こ', 'ko', 'basic', 'か', 'か', 'D', null),

  entry('さ', 'sa', 'basic', 'さ', 'さ', 'C', null),
  entry('し', 'shi', 'basic', 'さ', 'さ', 'L', null),
  entry('す', 'su', 'basic', 'さ', 'さ', 'U', null),
  entry('せ', 'se', 'basic', 'さ', 'さ', 'R', null),
  entry('そ', 'so', 'basic', 'さ', 'さ', 'D', null),

  entry('た', 'ta', 'basic', 'た', 'た', 'C', null),
  entry('ち', 'chi', 'basic', 'た', 'た', 'L', null),
  entry('つ', 'tsu', 'basic', 'た', 'た', 'U', null),
  entry('て', 'te', 'basic', 'た', 'た', 'R', null),
  entry('と', 'to', 'basic', 'た', 'た', 'D', null),

  entry('な', 'na', 'basic', 'な', 'な', 'C', null),
  entry('に', 'ni', 'basic', 'な', 'な', 'L', null),
  entry('ぬ', 'nu', 'basic', 'な', 'な', 'U', null),
  entry('ね', 'ne', 'basic', 'な', 'な', 'R', null),
  entry('の', 'no', 'basic', 'な', 'な', 'D', null),

  entry('は', 'ha', 'basic', 'は', 'は', 'C', null),
  entry('ひ', 'hi', 'basic', 'は', 'は', 'L', null),
  entry('ふ', 'fu', 'basic', 'は', 'は', 'U', null),
  entry('へ', 'he', 'basic', 'は', 'は', 'R', null),
  entry('ほ', 'ho', 'basic', 'は', 'は', 'D', null),

  entry('ま', 'ma', 'basic', 'ま', 'ま', 'C', null),
  entry('み', 'mi', 'basic', 'ま', 'ま', 'L', null),
  entry('む', 'mu', 'basic', 'ま', 'ま', 'U', null),
  entry('め', 'me', 'basic', 'ま', 'ま', 'R', null),
  entry('も', 'mo', 'basic', 'ま', 'ま', 'D', null),

  entry('や', 'ya', 'basic', 'や', 'や', 'C', null),
  entry('ゆ', 'yu', 'basic', 'や', 'や', 'U', null),
  entry('よ', 'yo', 'basic', 'や', 'や', 'D', null),

  entry('ら', 'ra', 'basic', 'ら', 'ら', 'C', null),
  entry('り', 'ri', 'basic', 'ら', 'ら', 'L', null),
  entry('る', 'ru', 'basic', 'ら', 'ら', 'U', null),
  entry('れ', 're', 'basic', 'ら', 'ら', 'R', null),
  entry('ろ', 'ro', 'basic', 'ら', 'ら', 'D', null),

  entry('わ', 'wa', 'basic', 'わ', 'わ', 'C', null),
  entry('を', 'wo', 'basic', 'わ', 'わ', 'L', null),
  entry('ん', 'n', 'basic', 'わ', 'わ', 'U', null),

  // Dakuten ゛ (21)
  entry('が', 'ga', 'dakuten', 'が', 'か', 'C', '゛', ['か']),
  entry('ぎ', 'gi', 'dakuten', 'が', 'か', 'L', '゛', ['き']),
  entry('ぐ', 'gu', 'dakuten', 'が', 'か', 'U', '゛', ['く']),
  entry('げ', 'ge', 'dakuten', 'が', 'か', 'R', '゛', ['け']),
  entry('ご', 'go', 'dakuten', 'が', 'か', 'D', '゛', ['こ']),

  entry('ざ', 'za', 'dakuten', 'ざ', 'さ', 'C', '゛', ['さ']),
  entry('じ', 'ji', 'dakuten', 'ざ', 'さ', 'L', '゛', ['し']),
  entry('ず', 'zu', 'dakuten', 'ざ', 'さ', 'U', '゛', ['す']),
  entry('ぜ', 'ze', 'dakuten', 'ざ', 'さ', 'R', '゛', ['せ']),
  entry('ぞ', 'zo', 'dakuten', 'ざ', 'さ', 'D', '゛', ['そ']),

  entry('だ', 'da', 'dakuten', 'だ', 'た', 'C', '゛', ['た']),
  entry('ぢ', 'ji/di', 'dakuten', 'だ', 'た', 'L', '゛', ['ち']),
  entry('づ', 'zu/du', 'dakuten', 'だ', 'た', 'U', '゛×2', ['つ', 'っ']),
  entry('で', 'de', 'dakuten', 'だ', 'た', 'R', '゛', ['て']),
  entry('ど', 'do', 'dakuten', 'だ', 'た', 'D', '゛', ['と']),

  entry('ば', 'ba', 'dakuten', 'ば', 'は', 'C', '゛', ['は']),
  entry('び', 'bi', 'dakuten', 'ば', 'は', 'L', '゛', ['ひ']),
  entry('ぶ', 'bu', 'dakuten', 'ば', 'は', 'U', '゛', ['ふ']),
  entry('べ', 'be', 'dakuten', 'ば', 'は', 'R', '゛', ['へ']),
  entry('ぼ', 'bo', 'dakuten', 'ば', 'は', 'D', '゛', ['ほ']),

  entry('ゔ', 'vu', 'dakuten', 'ゔ', 'あ', 'U', '゛×2', ['う', 'ぅ']),

  // Handakuten ゜ (5)
  entry('ぱ', 'pa', 'handakuten', 'ぱ', 'は', 'C', '゜×2', ['は', 'ば']),
  entry('ぴ', 'pi', 'handakuten', 'ぱ', 'は', 'L', '゜×2', ['ひ', 'び']),
  entry('ぷ', 'pu', 'handakuten', 'ぱ', 'は', 'U', '゜×2', ['ふ', 'ぶ']),
  entry('ぺ', 'pe', 'handakuten', 'ぱ', 'は', 'R', '゜×2', ['へ', 'べ']),
  entry('ぽ', 'po', 'handakuten', 'ぱ', 'は', 'D', '゜×2', ['ほ', 'ぼ']),

  // Small characters 小書き (10)
  entry('ぁ', 'xa', 'small', '小', 'あ', 'C', '小', ['あ']),
  entry('ぃ', 'xi', 'small', '小', 'あ', 'L', '小', ['い']),
  entry('ぅ', 'xu', 'small', '小', 'あ', 'U', '小', ['う']),
  entry('ぇ', 'xe', 'small', '小', 'あ', 'R', '小', ['え']),
  entry('ぉ', 'xo', 'small', '小', 'あ', 'D', '小', ['お']),

  entry('ゃ', 'xya', 'small', '小', 'や', 'C', '小', ['や']),
  entry('ゅ', 'xyu', 'small', '小', 'や', 'U', '小', ['ゆ']),
  entry('ょ', 'xyo', 'small', '小', 'や', 'D', '小', ['よ']),

  entry('っ', 'xtsu', 'small', '小', 'た', 'U', '小', ['つ']),
  entry('ゎ', 'xwa', 'small', '小', 'わ', 'C', '小', ['わ']),

  // Punctuation & chōonpu (5, optional toggle)
  entry('、', 'comma', 'punct', '記', '、。?!', 'C', null, [], [',']),
  entry('。', 'period', 'punct', '記', '、。?!', 'L', null, [], ['.']),
  entry('？', '?', 'punct', '記', '、。?!', 'U', null, [], ['?']),
  entry('！', '!', 'punct', '記', '、。?!', 'R', null, [], ['!']),
  entry('ー', 'dash', 'punct', '記', 'わ', 'R', null, [], ['-']),
];

export const KANA_BY_CHAR = new Map(KANA_LIST.map((k) => [k.char, k]));

export const PROGRESSIVE_STAGES = [
  {
    level: 1,
    id: 'tap',
    label: '1-Taps',
    short: 'あ行〜わ',
    desc: 'Center tap keys (no flick)',
    items: KANA_LIST.filter((k) => k.category === 'basic' && k.dir === 'tap'),
  },
  {
    level: 2,
    id: 'i',
    label: '← い-col',
    short: '← い',
    desc: 'Left flicks (い き し ち に ひ み り を)',
    items: KANA_LIST.filter((k) => k.category === 'basic' && k.dir === '←'),
  },
  {
    level: 3,
    id: 'u',
    label: '↑ う-col',
    short: '↑ う',
    desc: 'Up flicks (う く す つ ぬ ふ む ゆ る ん)',
    items: KANA_LIST.filter((k) => k.category === 'basic' && k.dir === '↑'),
  },
  {
    level: 4,
    id: 'e',
    label: '→ え-col',
    short: '→ え',
    desc: 'Right flicks (え け せ て ね へ め れ)',
    items: KANA_LIST.filter((k) => k.category === 'basic' && k.dir === '→'),
  },
  {
    level: 5,
    id: 'o',
    label: '↓ お-col',
    short: '↓ お',
    desc: 'Down flicks (お こ そ と の ほ も よ ろ)',
    items: KANA_LIST.filter((k) => k.category === 'basic' && k.dir === '↓'),
  },
  {
    level: 6,
    id: 'dakuten',
    label: '゛ Voiced',
    short: '゛ が〜ゔ',
    desc: 'Dakuten voiced kana (21)',
    items: KANA_LIST.filter((k) => k.category === 'dakuten'),
  },
  {
    level: 7,
    id: 'handakuten',
    label: '゜ Circle',
    short: '゜ ぱ〜ぽ',
    desc: 'Handakuten circle voiced (5)',
    items: KANA_LIST.filter((k) => k.category === 'handakuten'),
  },
  {
    level: 8,
    id: 'small',
    label: '小 Small',
    short: '小 ぁ〜ゎ',
    desc: 'Small kana (ぁ〜ぉ, ゃゅょ, っ, ゎ)',
    items: KANA_LIST.filter((k) => k.category === 'small'),
  },
];

export function formatFlickHint(item) {
  const step1 = item.dir === 'tap' ? `Tap 「${item.key}」` : `Flick 「${item.key}」 ${item.dir}`;
  if (!item.mod) return step1;
  return `${step1}  →  ゛゜小 (${item.mod})`;
}
