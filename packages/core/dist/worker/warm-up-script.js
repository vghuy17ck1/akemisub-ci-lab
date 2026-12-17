// The built-in script of the warm-ups: of the layout worker and of a helper that draws events.
export const WARM_UP_WIDTH = 1280;
export const WARM_UP_HEIGHT = 720;
export const WARM_UP_STEP_MS = 40;
const EVENT_END_MS = 1700;
function stamp(ms) {
    const cs = Math.floor(ms / 10);
    const s = Math.floor(cs / 100);
    return `0:00:${String(s).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`;
}
// One more event is active in each frame, so a frame adds a little of the cold work and not all
// of it. Text events need a font, drawings do not.
const EVENTS = [
    {
        text: false,
        line: String.raw `{\an7\pos(100,80)\p1\bord2\shad1\blur2\1c&H00FF00&}m 0 0 l 120 0 120 80 0 80{\p0}`,
    },
    { text: true, line: String.raw `{\an5\pos(640,200)}Warm up sample` },
    {
        text: true,
        line: String.raw `{\an5\pos(640,260)\fad(240,240)\bord3\shad2\blur1}Fade, border and blur`,
    },
    {
        text: true,
        line: String.raw `{\an2\org(640,600)\frx12\frz4\t(0,1200,\frz24\fs64\blur2)}Rotating and scaling`,
    },
    {
        text: false,
        line: String.raw `{\an7\pos(900,80)\p1\fad(100,100)\t(0,800,\frz90\blur3)\iclip(900,80,1000,180)}m 0 0 b 50 -40 100 40 150 0 l 150 100 50 100{\p0}`,
    },
    {
        text: true,
        line: String.raw `{\move(80,300,520,360,0,1200)\clip(40,200,900,500)\be1\bord2}Moving and clipped`,
    },
    { text: true, line: String.raw `{\an8\1c&H00A0FF&\k25}Ka{\k30}ra{\kf40}o{\ko30}ke text` },
    {
        text: false,
        line: String.raw `{\an5\pos(640,500)\p2\bord1\shad2\be2}m 0 0 l 200 0 200 200 0 200{\p0}`,
    },
    {
        text: true,
        line: String.raw `{\an1\bord0\shad0}Plain text over two lines that is long enough to wrap around the frame width\Nand the second line`,
    },
];
/** The built-in script. Text events are left out when there is no font to draw them with. */
export function warmUpScript(withText) {
    const lines = EVENTS.filter((e) => withText || !e.text).map((e, i) => `Dialogue: ${i % 2},${stamp(i * WARM_UP_STEP_MS)},${stamp(EVENT_END_MS)},Default,,0,0,0,,${e.line}`);
    return [
        '[Script Info]',
        'ScriptType: v4.00+',
        `PlayResX: ${WARM_UP_WIDTH}`,
        `PlayResY: ${WARM_UP_HEIGHT}`,
        '',
        '[V4+ Styles]',
        'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
        'Style: Default,Arial,40,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,2,1,2,10,10,10,1',
        '',
        '[Events]',
        'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
        ...lines,
        '',
    ].join('\n');
}
