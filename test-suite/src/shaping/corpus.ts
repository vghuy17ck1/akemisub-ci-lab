// Shaping corpus: curated subtitle text per script plus seeded random syllables.

export interface ShapingSuite {
  readonly name: string;
  /** OpenType script tag. */
  readonly script: string;
  /** ISO 15924 scripts the suite verifies for routing. */
  readonly scripts: readonly string[];
  readonly direction: 'ltr' | 'rtl' | 'ttb';
  /** BCP 47 language; none when absent. */
  readonly language?: string;
  /** Files from fonts/manifest.json. */
  readonly fonts: readonly string[];
  readonly texts: readonly string[];
  readonly fuzz: {
    readonly ranges: readonly (readonly [number, number])[];
    readonly count: number;
  };
}

const vietnamese = [
  'Tiếng Việt có dấu: Ả Ẫ ặ ữ',
  'Xin chào, bạn khỏe không?',
  'Tôi không hiểu những gì bạn đang nói',
  'Đường phố Hà Nội về đêm thật yên tĩnh',
  'Ước gì được gặp lại người ấy',
  'NGHĨA TRƯỜNG QUYỀN ĐƯỢC',
  'Phở, bún chả, bánh mì và cà phê sữa đá',
];

const japanese = [
  'こんにちは世界',
  '日本語のテキスト、句読点。「引用」',
  '漢字かなカナ ｶﾀｶﾅ',
  'ー〜…（）【】『』',
  'が ぱ ガ パ が ぱ',
  'Tokyo 2024年、東京。',
];

export const shapingSuites: readonly ShapingSuite[] = [
  {
    name: 'latin',
    script: 'latn',
    scripts: ['Latn'],
    direction: 'ltr',
    fonts: ['Lato-Regular.ttf', 'SourceSans3-Regular.otf'],
    texts: [
      'The quick brown fox jumps over the lazy dog',
      'Office affluent ffi ffl fi fl ff',
      'AVATAR WAVE Tyrant LT AV To Yo Te Wa',
      'naïve café résumé façade',
      '“Quotes” — dashes – and…',
      '1/2 ½ 10:30 H₂O x²',
      // Decomposed on purpose (NFD, combining marks in non-canonical order for ộ).
      'e\u0301 a\u0308 o\u0302\u0323 n\u0303',
      'Tiếng Việt có dấu: Ả Ẫ ặ ữ',
      "Wait... what?! I-I didn't mean it!",
    ],
    fuzz: {
      ranges: [
        [0x41, 0x5a],
        [0x61, 0x7a],
        [0x300, 0x30f],
      ],
      count: 150,
    },
  },
  {
    name: 'cyrillic',
    script: 'cyrl',
    scripts: ['Cyrl'],
    direction: 'ltr',
    fonts: ['Lato-Regular.ttf', 'SourceSans3-Regular.otf'],
    texts: [
      'Привет, мир! Ёжик в тумане',
      'Съешь же ещё этих мягких французских булок, да выпей чаю',
      'ЙЦУКЕН фыва ЯЧСМИТЬ',
      // Decomposed й and ё.
      'й ё',
    ],
    fuzz: {
      ranges: [
        [0x410, 0x44f],
        [0x401, 0x401],
        [0x451, 0x451],
        [0x306, 0x306],
        [0x308, 0x308],
      ],
      count: 150,
    },
  },
  {
    name: 'greek',
    script: 'grek',
    scripts: ['Grek'],
    direction: 'ltr',
    fonts: ['Lato-Regular.ttf', 'SourceSans3-Regular.otf'],
    texts: [
      'Γειά σου Κόσμε ΆΈΉ',
      'Ξεσκεπάζω την ψυχοφθόρα βδελυγμία',
      // Decomposed ά and ϊ.
      'ά ϊ',
    ],
    fuzz: {
      ranges: [
        [0x391, 0x3a9],
        [0x3b1, 0x3c9],
        [0x301, 0x301],
        [0x308, 0x308],
      ],
      count: 150,
    },
  },
  {
    name: 'vietnamese',
    script: 'latn',
    scripts: ['Latn'],
    direction: 'ltr',
    fonts: ['Lato-Regular.ttf', 'SourceSans3-Regular.otf'],
    // Precomposed and fully decomposed forms must shape alike.
    texts: [...vietnamese, ...vietnamese.map((t) => t.normalize('NFD'))],
    fuzz: {
      ranges: [
        [0x61, 0x7a],
        [0xe0, 0xfd],
        [0x1ea0, 0x1ef9],
        [0x300, 0x303],
        [0x309, 0x309],
        [0x323, 0x323],
        [0x302, 0x302],
        [0x306, 0x306],
        [0x31b, 0x31b],
      ],
      count: 300,
    },
  },
  {
    name: 'japanese',
    script: 'kana',
    scripts: ['Hira', 'Kana', 'Hani'],
    direction: 'ltr',
    fonts: ['NotoSansCJKjp-Regular.otf'],
    texts: japanese,
    fuzz: {
      ranges: [
        [0x3041, 0x3096],
        [0x30a1, 0x30fa],
        [0x3001, 0x3011],
        [0x4e00, 0x4e80],
        [0x3099, 0x309a],
      ],
      count: 200,
    },
  },
  {
    name: 'japanese-vertical',
    script: 'kana',
    scripts: ['Hira', 'Kana', 'Hani'],
    direction: 'ttb',
    fonts: ['NotoSansCJKjp-Regular.otf'],
    texts: japanese,
    fuzz: {
      ranges: [
        [0x3041, 0x3096],
        [0x30a1, 0x30fa],
        [0x3001, 0x3011],
        [0x4e00, 0x4e80],
        [0x3099, 0x309a],
      ],
      count: 200,
    },
  },
  {
    name: 'japanese-zh-hant',
    script: 'hani',
    scripts: ['Hani'],
    direction: 'ltr',
    language: 'zh-Hant',
    fonts: ['NotoSansCJKjp-Regular.otf'],
    texts: ['這是一個測試句子', '骨 直 角 今 令 冷 青 説 次', '日本語のテキスト、句読点。'],
    fuzz: { ranges: [[0x4e00, 0x4fff]], count: 100 },
  },
  {
    name: 'japanese-ko',
    script: 'hani',
    scripts: ['Hani'],
    direction: 'ltr',
    language: 'ko',
    fonts: ['NotoSansCJKjp-Regular.otf'],
    texts: ['漢字 骨 直 角 今 令 冷 青 説 次', '學校 大韓民國'],
    fuzz: { ranges: [[0x4e00, 0x4fff]], count: 100 },
  },
  {
    name: 'latin-tr',
    script: 'latn',
    scripts: ['Latn'],
    direction: 'ltr',
    language: 'tr',
    fonts: ['Lato-Regular.ttf', 'SourceSans3-Regular.otf'],
    texts: ['fi fl ffi İstanbul ılık', 'Iİıi'],
    fuzz: {
      ranges: [
        [0x130, 0x131],
        [0x66, 0x69],
        [0x6c, 0x6c],
      ],
      count: 100,
    },
  },
  {
    name: 'arabic',
    script: 'arab',
    scripts: ['Arab'],
    direction: 'rtl',
    fonts: ['Amiri-Regular.ttf', 'NotoNaskhArabic-Regular.ttf'],
    texts: [
      'السلام عليكم',
      'لا إله إلا الله',
      'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ',
      'مرحبا بالعالم ١٢٣',
      'می‌خواهم',
      'اردو زبان',
      'كـــتاب',
      'فِي الْبَيْتِ',
    ],
    fuzz: {
      ranges: [
        [0x621, 0x64a],
        [0x64b, 0x652],
      ],
      count: 300,
    },
  },
  {
    name: 'syriac',
    script: 'syrc',
    scripts: ['Syrc'],
    direction: 'rtl',
    fonts: ['NotoSansSyriac-Regular.ttf'],
    texts: ['ܫܠܡܐ ܥܠܡܐ', 'ܠܫܢܐ ܣܘܪܝܝܐ', 'ܐܒܘܢ ܕܒܫܡܝܐ', 'ܡܫܝܚܐ', 'ܒܪܵܐ ܐܸܝܬ ܡܲܠܟܵܐ'],
    fuzz: {
      ranges: [
        [0x710, 0x72f],
        [0x730, 0x74a],
      ],
      count: 300,
    },
  },
  {
    name: 'mongolian',
    script: 'mong',
    scripts: ['Mong'],
    direction: 'ltr',
    fonts: ['NotoSansMongolian-Regular.ttf'],
    texts: ['ᠮᠣᠩᠭᠣᠯ ᠬᠡᠯᠡ', 'ᠰᠠᠢᠨ ᠪᠠᠢᠨ᠎ᠠ ᠤᠤ', 'ᠨᠣᠮ ᠶᠢᠨ ᠭᠠᠷ', 'ᠲᠡᠩᠭᠡᠷᠢ'],
    fuzz: {
      ranges: [
        [0x1820, 0x1842],
        [0x1843, 0x1878],
        [0x180b, 0x180d],
      ],
      count: 300,
    },
  },
  {
    name: 'hebrew',
    script: 'hebr',
    scripts: ['Hebr'],
    direction: 'rtl',
    fonts: ['NotoSansHebrew-Regular.ttf'],
    texts: ['שלום עולם', 'בְּרֵאשִׁית בָּרָא אֱלֹהִים', 'עברית ותרגום'],
    fuzz: {
      ranges: [
        [0x5d0, 0x5ea],
        [0x5b0, 0x5bc],
      ],
      count: 200,
    },
  },
  {
    name: 'devanagari',
    script: 'deva',
    scripts: ['Deva'],
    direction: 'ltr',
    fonts: ['NotoSansDevanagari-Regular.ttf'],
    texts: [
      'नमस्ते दुनिया',
      'क्षत्रिय ज्ञान श्री',
      'र्क र्‍क',
      'कि की कु कू कृ के कै को कौ',
      'द्ध द्व ह्म ह्य',
      'अर्द्ध',
      'स्त्री',
      'हिन्दी में अनुवाद',
    ],
    fuzz: {
      ranges: [
        [0x915, 0x939],
        [0x93e, 0x94d],
        [0x901, 0x903],
      ],
      count: 300,
    },
  },
  {
    name: 'bengali',
    script: 'beng',
    scripts: ['Beng'],
    direction: 'ltr',
    fonts: ['NotoSansBengali-Regular.ttf'],
    texts: ['আমি বাংলায় গান গাই', 'ক্ষ জ্ঞ ন্ত্র র্ক', 'কি কী কু কূ কে কৈ কো কৌ'],
    fuzz: {
      ranges: [
        [0x995, 0x9b9],
        [0x9be, 0x9cd],
      ],
      count: 300,
    },
  },
  {
    name: 'gurmukhi',
    script: 'guru',
    scripts: ['Guru'],
    direction: 'ltr',
    fonts: ['NotoSansGurmukhi-Regular.ttf'],
    texts: ['ਸਤ ਸ੍ਰੀ ਅਕਾਲ', 'ਪੰਜਾਬੀ ਭਾਸ਼ਾ', 'ਕਿ ਕੀ ਕੁ ਕੂ ਕੇ ਕੈ ਕੋ ਕੌ', 'ਪ੍ਰਸ਼ਨ ਉੱਤਰ'],
    fuzz: {
      ranges: [
        [0xa15, 0xa39],
        [0xa3e, 0xa4d],
      ],
      count: 200,
    },
  },
  {
    name: 'oriya',
    script: 'orya',
    scripts: ['Orya'],
    direction: 'ltr',
    fonts: ['NotoSansOriya-Regular.ttf'],
    texts: ['ଓଡ଼ିଆ ଭାଷା', 'କ୍ଷ ଜ୍ଞ ର୍କ ସ୍ତ୍ରୀ', 'କି କୀ କୁ କୂ କେ କୈ କୋ କୌ'],
    fuzz: {
      ranges: [
        [0xb15, 0xb39],
        [0xb3e, 0xb4d],
      ],
      count: 200,
    },
  },
  {
    name: 'kannada',
    script: 'knda',
    scripts: ['Knda'],
    direction: 'ltr',
    fonts: ['NotoSansKannada-Regular.ttf'],
    texts: ['ಕನ್ನಡ ಭಾಷೆ', 'ಕ್ಷ ಜ್ಞ ರ್ಕ ಸ್ತ್ರೀ', 'ಕಿ ಕೀ ಕು ಕೂ ಕೆ ಕೇ ಕೈ ಕೊ ಕೋ ಕೌ'],
    fuzz: {
      ranges: [
        [0xc95, 0xcb9],
        [0xcbe, 0xccd],
      ],
      count: 200,
    },
  },
  {
    name: 'malayalam',
    script: 'mlym',
    scripts: ['Mlym'],
    direction: 'ltr',
    fonts: ['NotoSansMalayalam-Regular.ttf'],
    texts: ['മലയാളം ഭാഷ', 'ക്ഷ ന്ത്ര ര്‍ ന്‍', 'കി കീ കു കൂ കെ കേ കൈ കൊ കോ കൗ'],
    fuzz: {
      ranges: [
        [0xd15, 0xd3a],
        [0xd3e, 0xd4d],
      ],
      count: 200,
    },
  },
  {
    name: 'tamil',
    script: 'taml',
    scripts: ['Taml'],
    direction: 'ltr',
    fonts: ['NotoSansTamil-Regular.ttf'],
    texts: ['வணக்கம் உலகம்', 'க்ஷ ஸ்ரீ கொ கோ கௌ'],
    fuzz: {
      ranges: [
        [0xb95, 0xbb9],
        [0xbbe, 0xbcd],
      ],
      count: 200,
    },
  },
  {
    name: 'telugu',
    script: 'telu',
    scripts: ['Telu'],
    direction: 'ltr',
    fonts: ['NotoSansTelugu-Regular.ttf'],
    texts: ['నమస్కారం ప్రపంచం', 'క్ష్మ స్త్ర'],
    fuzz: {
      ranges: [
        [0xc15, 0xc39],
        [0xc3e, 0xc4d],
      ],
      count: 200,
    },
  },
  {
    name: 'gujarati',
    script: 'gujr',
    scripts: ['Gujr'],
    direction: 'ltr',
    fonts: ['NotoSansGujarati-Regular.ttf'],
    texts: ['નમસ્તે દુનિયા', 'ક્ષ જ્ઞ શ્રી'],
    fuzz: {
      ranges: [
        [0xa95, 0xab9],
        [0xabe, 0xacd],
      ],
      count: 200,
    },
  },
  {
    name: 'sinhala',
    script: 'sinh',
    scripts: ['Sinh'],
    direction: 'ltr',
    fonts: ['NotoSansSinhala-Regular.ttf'],
    texts: ['ආයුබෝවන්', 'ශ්‍රී ලංකාව', 'ක්‍ෂ'],
    fuzz: {
      ranges: [
        [0xd9a, 0xdc6],
        [0xdcf, 0xddf],
        [0xdca, 0xdca],
      ],
      count: 200,
    },
  },
  {
    name: 'thai',
    script: 'thai',
    scripts: ['Thai'],
    direction: 'ltr',
    fonts: ['NotoSansThai-Regular.ttf'],
    texts: ['สวัสดีชาวโลก', 'น้ำ ทำ กำ', 'ปู่ ญี่ปุ่น ฐ ฎ', 'ภาษาไทย'],
    fuzz: {
      ranges: [
        [0xe01, 0xe2e],
        [0xe31, 0xe3a],
        [0xe47, 0xe4e],
      ],
      count: 200,
    },
  },
  {
    name: 'lao',
    script: 'laoo',
    scripts: ['Laoo'],
    direction: 'ltr',
    fonts: ['NotoSansLao-Regular.ttf'],
    texts: ['ສະບາຍດີ', 'ພາສາລາວ', 'ຂ້ອຍຮັກເຈົ້າ', 'ເຮືອນ ໂຮງຮຽນ ຫຼາຍ', 'ນ້ຳ ຕ່າງໆ ຜູ້ໃຫຍ່'],
    fuzz: {
      ranges: [
        [0xe81, 0xeae],
        [0xeb0, 0xebc],
        [0xec8, 0xecd],
      ],
      count: 200,
    },
  },
  {
    name: 'khmer',
    script: 'khmr',
    scripts: ['Khmr'],
    direction: 'ltr',
    fonts: ['NotoSansKhmer-Regular.ttf'],
    texts: ['សួស្តីពិភពលោក', 'ភាសាខ្មែរ', 'ស្ត្រី ក្ស'],
    fuzz: {
      ranges: [
        [0x1780, 0x17a2],
        [0x17b6, 0x17c5],
        [0x17d2, 0x17d2],
      ],
      count: 300,
    },
  },
  {
    name: 'myanmar',
    script: 'mymr',
    scripts: ['Mymr'],
    direction: 'ltr',
    fonts: ['NotoSansMyanmar-Regular.ttf'],
    texts: ['မင်္ဂလာပါ', 'မြန်မာဘာသာ', 'ကြွ'],
    fuzz: {
      ranges: [
        [0x1000, 0x1021],
        [0x102b, 0x103e],
      ],
      count: 300,
    },
  },
  {
    name: 'hangul',
    script: 'hang',
    scripts: ['Hang'],
    direction: 'ltr',
    fonts: ['NotoSansCJKjp-Regular.otf'],
    texts: [
      '안녕하세요 세계',
      '무슨 일이야? 괜찮아, 걱정하지 마.',
      // Conjoining jamo: modern, LV plus T, Old Hangul, extended blocks and tone marks.
      '\u1112\u1161\u11ab\u1100\u1173\u11af',
      '\uac00\u11a8 \uac00\u11c3',
      '\u1112\u119e\u11ab \ua960\ud7b0\ud7cb',
      '\ub098\u302e\ub78f \u302f\u1100\u1161\u302e',
    ],
    fuzz: {
      ranges: [
        [0xac00, 0xd7a3],
        [0x1100, 0x1112],
        [0x1161, 0x1175],
        [0x11a8, 0x11c2],
      ],
      count: 200,
    },
  },
  {
    name: 'cjk',
    script: 'hani',
    scripts: ['Hani'],
    direction: 'ltr',
    fonts: ['NotoSansCJKjp-Regular.otf', 'NotoSansSC-SmokeSubset-Regular.ttf'],
    texts: [
      'こんにちは世界',
      '日本語のテキスト、句読点。「引用」',
      '漢字かなカナ ｶﾀｶﾅ',
      '안녕하세요 세계',
      '你好，世界！',
      '……！？（）',
    ],
    fuzz: {
      ranges: [
        [0x3041, 0x3096],
        [0x30a1, 0x30fa],
        [0x4e00, 0x4e80],
      ],
      count: 100,
    },
  },
];

/** mulberry32, so fuzz runs repeat exactly. */
function mulberry32(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const UNASSIGNED = /\p{Cn}/u;

export function fuzzTexts(suite: ShapingSuite): string[] {
  const rand = mulberry32(2160 + suite.name.length);
  const out: string[] = [];
  for (let i = 0; i < suite.fuzz.count; i++) {
    const len = 2 + Math.floor(rand() * 7);
    let s = '';
    for (let j = 0; j < len; j++) {
      const range = suite.fuzz.ranges[Math.floor(rand() * suite.fuzz.ranges.length)];
      if (!range) throw new Error(`${suite.name}: empty fuzz ranges`);
      const [a, b] = range;
      const ch = String.fromCodePoint(a + Math.floor(rand() * (b - a + 1)));
      // harfbuzzjs clusters unassigned code points unlike native HarfBuzz, so they are skipped.
      if (UNASSIGNED.test(ch)) j--;
      else s += ch;
    }
    out.push(s);
  }
  return out;
}
