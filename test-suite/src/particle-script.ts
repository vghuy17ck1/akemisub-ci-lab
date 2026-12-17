// Spec 04 section 2 item 1: 15,000 active \p1 shapes with \move, \fad, \blur2 and \t(\fscx0\fscy0).
// The text is built from a fixed seed, so every run draws the same particles.
const SIZES = [4, 6, 8, 12];

const HEADER = `[Script Info]
ScriptType: v4.00+
WrapStyle: 0
ScaledBorderAndShadow: yes
PlayResX: 1920
PlayResY: 1080

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Lato,50,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,5,0,0,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

export function particleScript(count = 15000): string {
  let seed = 1;
  const random = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  let text = HEADER;
  for (let i = 0; i < count; i++) {
    const x = Math.round(random() * 1920);
    const y = Math.round(random() * 1080);
    const x2 = x + Math.round(random() * 200 - 100);
    const y2 = y + Math.round(random() * 200 - 100);
    const color = Math.floor(random() * 0xffffff)
      .toString(16)
      .padStart(6, '0');
    const size = SIZES[Math.floor(random() * SIZES.length)] as number;
    text += `Dialogue: ${i % 4},0:00:00.00,0:00:05.00,Default,,0,0,0,,{\\an5\\move(${x},${y},${x2},${y2})\\fad(300,500)\\blur2\\1c&H${color}&\\t(\\fscx0\\fscy0)\\p1}m 0 0 l ${size} 0 ${size} ${size} 0 ${size}\n`;
  }
  return text;
}
