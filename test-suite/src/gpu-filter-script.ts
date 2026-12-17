// A script with the filters a GPU may do: blur, e, borders, shadows, box styles, karaoke, fade,
// animated blur and a vector clip (whose composites keep CPU filters).
export const FILTER_SCRIPT = String.raw`[Script Info]
ScriptType: v4.00+
PlayResX: 320
PlayResY: 180
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Lato,28,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,2,2,7,0,0,0,1
Style: Box,Lato,28,&H00FFFFFF,&H000000FF,&H00202020,&H80000000,0,0,0,0,100,100,0,0,3,3,3,7,0,0,0,1
Style: Plain,Lato,28,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:00.00,0:00:10.00,Default,,0,0,0,,{\pos(10,10)\blur1.5}Blur and border
Dialogue: 0,0:00:00.00,0:00:10.00,Default,,0,0,0,,{\pos(10,50)\be2}Box blur
Dialogue: 0,0:00:00.00,0:00:10.00,Default,,0,0,0,,{\pos(10,90)\blur3\bord4\shad6\3c&H0000FF&}Heavy
Dialogue: 0,0:00:00.00,0:00:10.00,Box,,0,0,0,,{\pos(10,130)\blur1}Box style
Dialogue: 0,0:00:00.00,0:00:10.00,Plain,,0,0,0,,{\pos(180,10)\blur0.4}No border
Dialogue: 0,0:00:00.00,0:00:10.00,Default,,0,0,0,,{\pos(180,50)\k30}Ka{\k40}ra{\k20}oke
Dialogue: 0,0:00:00.00,0:00:10.00,Default,,0,0,0,,{\pos(180,90)\1a&H80&\blur2}Half alpha
Dialogue: 1,0:00:00.00,0:00:10.00,Default,,0,0,0,,{\pos(180,130)\fad(1000,1000)\blur1}Fading
Dialogue: 2,0:00:00.00,0:00:10.00,Default,,0,0,0,,{\pos(10,160)\blur2\t(0,8000,\blur8)}Animated
Dialogue: 2,0:00:00.00,0:00:10.00,Default,,0,0,0,,{\pos(180,160)\blur2\clip(m 170 150 l 250 150 250 180 170 180)}Vector clip
`;
