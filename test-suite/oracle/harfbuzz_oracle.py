# Usage: python harfbuzz_oracle.py <out.json>   (from test-suite/oracle, deps in requirements.txt)
# Native HarfBuzz reference for what harfbuzzjs cannot check: GPOS Device tables at a set ppem
# (libass sets one), vertical metrics (harfbuzzjs is built with HB_TINY) and kern format 3.
# Also writes the synthetic fonts next to the output.
import json, os, struct, sys
import uharfbuzz as hb
from fontTools.feaLib.builder import addOpenTypeFeaturesFromString
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import newTable

SUITE = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))

# Device deltas at small sizes, at libass's size-256 ppem range, and wide enough for 2-, 4- and
# 8-bit delta formats. Mark anchors use formats 2 (contour point) and 3 (Device tables).
FEATURES = """
languagesystem DFLT dflt;
languagesystem latn dflt;
markClass acutecomb <anchor 0 700 <device 12 1, 200 -3> <device 200 2>> @TOP;
markClass dotbelowcomb <anchor 0 -20 contourpoint 1> @BOTTOM;
feature kern {
  pos A V <-80 0 -80 0 <device 11 -1, 12 1> <device NULL> <device 199 1, 200 -1, 201 1> <device NULL>>;
  pos B <10 20 30 0 <device 200 2> <device 200 -3, 205 6> <device 199 -20, 205 40> <device NULL>>;
} kern;
feature mark {
  pos base [A V B] <anchor 250 650 <device 200 4, 205 -12> <device 12 -1, 200 5>> mark @TOP
    <anchor 250 -10 contourpoint 0> mark @BOTTOM;
} mark;
"""


def square(size):
    pen = TTGlyphPen(None)
    pen.moveTo((50, 0)); pen.lineTo((size, 0)); pen.lineTo((size, 700)); pen.lineTo((50, 700)); pen.closePath()
    return pen.glyph()


def device_font(path):
    order = [".notdef", "A", "B", "V", "acutecomb", "dotbelowcomb"]
    fb = FontBuilder(1000, isTTF=True)
    fb.setupGlyphOrder(order)
    fb.setupCharacterMap({0x41: "A", 0x42: "B", 0x56: "V", 0x301: "acutecomb", 0x323: "dotbelowcomb"})
    fb.setupGlyf({g: square(500) for g in order})
    fb.setupHorizontalMetrics({g: (0 if g.endswith("comb") else 600, 50) for g in order})
    fb.setupHorizontalHeader(ascent=800, descent=-200)
    fb.setupNameTable({"familyName": "Device Tables", "styleName": "Regular"})
    # USE_TYPO_METRICS with typo values unlike hhea, for the vertical fallbacks.
    fb.setupOS2(version=4, sTypoAscender=900, sTypoDescender=-350, sTypoLineGap=0, fsSelection=0xC0)
    fb.setupPost()
    addOpenTypeFeaturesFromString(fb.font, FEATURES)
    fb.save(path)


def kern3_font(path):
    """A kern table with one format 3 subtable and no GPOS. V is past glyphCount, so class 0."""
    order = [".notdef", "A", "B", "V"]
    fb = FontBuilder(1000, isTTF=True)
    fb.setupGlyphOrder(order)
    fb.setupCharacterMap({0x41: "A", 0x42: "B", 0x56: "V"})
    fb.setupGlyf({g: square(500) for g in order})
    fb.setupHorizontalMetrics({g: (600, 50) for g in order})
    fb.setupHorizontalHeader(ascent=800, descent=-200)
    fb.setupNameTable({"familyName": "Kern Format 3", "styleName": "Regular"})
    fb.setupOS2()
    fb.setupPost()
    body = struct.pack(">HBBBB", 3, 3, 2, 2, 0)  # glyphCount, values, left and right classes, flags
    body += struct.pack(">3h", 0, -100, 60)  # kernValue
    body += bytes([0, 1, 1]) + bytes([0, 0, 1])  # leftClass, rightClass
    body += bytes([0, 2, 1, 0])  # kernIndex[left * 2 + right]
    sub = struct.pack(">HHH", 0, 6 + len(body), 0x0301) + body
    kern = newTable("kern")
    kern.decompile(struct.pack(">HH", 0, 1) + sub, fb.font)
    fb.font["kern"] = kern
    fb.save(path)


def font_file(name):
    for d in ("fonts/files", ".cache/fonts"):
        path = os.path.join(SUITE, d, name)
        if os.path.exists(path):
            return path
    raise SystemExit(f"{name} not found; run scripts/fetch-test-assets.ts")


def shape(path, text, script, direction, language, scale, ppem):
    face = hb.Face(hb.Blob.from_file_path(path))
    font = hb.Font(face)
    font.scale = scale
    font.ppem = ppem
    buf = hb.Buffer()
    buf.add_codepoints([ord(c) for c in text])
    buf.direction = direction
    buf.script = script
    if language:
        buf.language = language
    hb.shape(font, buf, {})
    return [[i.codepoint, i.cluster, p.x_advance, p.y_advance, p.x_offset, p.y_offset]
            for i, p in zip(buf.glyph_infos, buf.glyph_positions)]


def main():
    out_path = os.path.abspath(sys.argv[1])
    device = os.path.join(os.path.dirname(out_path), "device-tables.ttf")
    device_font(device)
    kern3 = os.path.join(os.path.dirname(out_path), "kern-format3.ttf")
    kern3_font(kern3)
    cases = []
    sizes = [((1000, 1000), (0, 0)), ((12000, 12000), (11, 11)), ((12000, 12000), (12, 12)),
             ((12800, 12800), (199, 199)), ((12800, 12800), (200, 200)), ((12800, 12800), (200, 0)),
             ((13120, 13000), (205, 201))]
    for text in ("AV", "BAV", "Á", "Ạ", "Ṿ́", "B́"):
        for scale, ppem in sizes:
            cases.append(("device-tables.ttf", text, "Latn", "ltr", "", scale, ppem))
    for scale, ppem in (((1000, 1000), (0, 0)), ((13121, 13000), (0, 0))):
        cases.append(("device-tables.ttf", "AB", "Latn", "ttb", "", scale, ppem))
    for text in ("AA", "AB", "AV", "VB", "BAVA"):
        for scale, ppem in (((1000, 1000), (0, 0)), ((13121, 13000), (205, 201))):
            cases.append(("kern-format3.ttf", text, "Latn", "ltr", "", scale, ppem))
    for font, text, script, language in (
        ("NotoSansCJKjp-Regular.otf", "漢字かな、。「テスト」ー", "Hani", "ja"),
        ("NotoSansSC-SmokeSubset-Regular.ttf", "这是一个测试句子", "Hani", "zh"),
        ("Lato-Regular.ttf", "Avatar office", "Latn", ""),
    ):
        for scale, ppem in (((1000, 1000), (0, 0)), ((13000, 13000), (203, 203))):
            cases.append((font, text, script, "ttb", language, scale, ppem))
    rows = []
    for font, text, script, direction, language, scale, ppem in cases:
        path = {"device-tables.ttf": device, "kern-format3.ttf": kern3}.get(font) or font_file(font)
        rows.append({"font": font, "text": text, "script": script, "direction": direction,
                     "language": language, "scale": list(scale), "ppem": list(ppem),
                     "glyphs": shape(path, text, script, direction, language, scale, ppem)})
    data = {"harfbuzz": hb.version_string(), "cases": rows}
    with open(out_path, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(data, fh, ensure_ascii=False, indent=1)
        fh.write("\n")


if __name__ == "__main__":
    main()
