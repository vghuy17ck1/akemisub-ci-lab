# Usage: python freetype_oracle.py <out.json>   (from test-suite/oracle, deps in requirements.txt)
# Writes FreeType reference data for @akemisub/text: libass-style sizing at 256 px, hashes of unhinted
# outlines and of FT_LOAD_DEFAULT advances. Covers the git test fonts and, when fetched, the
# .cache fonts and libass-tests fonts.
import ctypes, glob, hashlib, json, os, sys
import freetype
from freetype import raw
from fontTools.ttLib import TTFont

SUITE = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
NO_HINT = freetype.FT_LOAD_NO_HINTING | freetype.FT_LOAD_NO_BITMAP | 0x200 | 0x800
DEFAULT = 0x200 | 0x800  # FT_LOAD_IGNORE_GLOBAL_ADVANCE_WIDTH | FT_LOAD_IGNORE_TRANSFORM
NATIVE = DEFAULT | 0x8000  # FT_LOAD_NO_AUTOHINT


class SizeRequest(ctypes.Structure):
    _fields_ = [("type", ctypes.c_int), ("width", ctypes.c_long), ("height", ctypes.c_long),
                ("horiResolution", ctypes.c_uint), ("vertResolution", ctypes.c_uint)]


def s16(v):
    v &= 0xFFFF
    return v - 0x10000 if v >= 0x8000 else v


def sha(lines):
    return hashlib.sha256("\n".join(lines).encode()).hexdigest()


def table_length(tt, name):
    return tt.reader.tables[name].length if name in tt.reader.tables else 0


def advances_with(face, flags):
    f = face._FT_Face.contents
    lines = []
    for g in range(f.num_glyphs):
        if raw.FT_Load_Glyph(face._FT_Face, g, flags) == 0:
            mt = f.glyph.contents.metrics
            lines.append(f"{mt.horiAdvance},{mt.vertAdvance}")
        else:
            lines.append("-")
    return sha(lines)


def dump(path):
    face = freetype.Face(path)
    f = face._FT_Face.contents
    ft = {"ascender": f.ascender, "descender": f.descender, "height": f.height}
    # libass set_font_metrics
    tt = TTFont(path, lazy=True)
    os2 = tt["OS/2"] if "OS/2" in tt else None
    if os2 is not None and s16(os2.usWinAscent) + s16(os2.usWinDescent) != 0:
        f.ascender = s16(os2.usWinAscent)
        f.descender = s16(-s16(os2.usWinDescent))
        f.height = s16(f.ascender - f.descender)
    if f.ascender - f.descender == 0 or f.height == 0:
        if os2 is not None and os2.sTypoAscender - os2.sTypoDescender != 0:
            f.ascender, f.descender = os2.sTypoAscender, os2.sTypoDescender
        else:
            f.ascender, f.descender = f.bbox.yMax, f.bbox.yMin
        f.height = s16(f.ascender - f.descender)
    request = SizeRequest(1, 0, 256 * 64, 0, 0)  # FT_SIZE_REQUEST_TYPE_REAL_DIM
    assert raw.FT_Request_Size(face._FT_Face, ctypes.byref(request)) == 0
    m = f.size.contents.metrics
    outlines, missing = [], []
    for g in range(f.num_glyphs):
        if raw.FT_Load_Glyph(face._FT_Face, g, NO_HINT) == 0:
            ol = f.glyph.contents.outline
            pts = ";".join(f"{ol.points[i].x},{ol.points[i].y},{ol.tags[i] & 3}" for i in range(ol.n_points))
            ends = ",".join(str(ol.contours[i]) for i in range(ol.n_contours))
            outlines.append(hashlib.sha1(f"{pts}|{ends}".encode()).hexdigest()[:16])
        else:
            outlines.append("-")
            missing.append(g)
    return {
        "freetypeMetrics": ft,
        "libassMetrics": {"ascender": f.ascender, "descender": f.descender, "height": f.height},
        "numGlyphs": f.num_glyphs,
        "xScale": m.x_scale, "yScale": m.y_scale, "xPpem": m.x_ppem, "yPpem": m.y_ppem,
        "outlines": sha(outlines),
        # FT_Load_Glyph autohint rule since FreeType 2.14: TrueType, no fpgm, prep of 7 bytes at most.
        "autohinted": "glyf" in tt.reader.tables and table_length(tt, "fpgm") == 0 and table_length(tt, "prep") <= 7,
        "advances": advances_with(face, DEFAULT),
        "nativeAdvances": advances_with(face, NATIVE),
        "unloadable": missing,
    }


def main():
    pins_path = os.path.join(SUITE, "..", "pins.json")
    oracle_pins = json.load(open(pins_path, encoding="utf8"))["oracle"]
    paths = sorted(glob.glob(os.path.join(SUITE, "fonts", "files", "*")))
    paths += sorted(glob.glob(os.path.join(SUITE, ".cache", "fonts", "*")))
    paths += sorted(glob.glob(os.path.join(SUITE, ".cache", "libass-tests", "regression", ".fonts", "*")))
    if freetype.version() < (2, 14, 0):
        sys.exit(f"FreeType {freetype.version()} has the old autohint rule; run install_freetype.py")
    result = {
        "freetype": ".".join(map(str, freetype.version())),
        "freetypeCommit": oracle_pins["freetypeCommit"][:7],
        "harfbuzz": oracle_pins["harfbuzz"],
        "fonts": {},
    }
    for path in paths:
        key = os.path.relpath(path, SUITE).replace(os.sep, "/")
        result["fonts"][key] = dump(path)
        print(key, file=sys.stderr)
    with open(sys.argv[1], "w", newline="\n") as fh:
        json.dump(result, fh, indent=1)
        fh.write("\n")


main()
