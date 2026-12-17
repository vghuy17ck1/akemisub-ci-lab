# Usage: python kamplex_oracle.py <out.json>   (from test-suite/oracle, deps in requirements.txt)
# Generates FT_LOAD_DEFAULT and FT_LOAD_NO_AUTOHINT reference hashes for the 62 autohinted KamPlex sample faces.
import ctypes, hashlib, io, json, os, sys
import freetype
from freetype import raw
from fontTools.ttLib import TTFont
from fontTools.ttLib.woff2 import decompress

SUITE = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
KAMPLEX_DIR = os.path.join(SUITE, ".cache", "kamplex-sample")
DEFAULT = 0x200 | 0x800
NATIVE = DEFAULT | 0x8000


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


def load_mem_face(sfnt_bytes):
    buf = ctypes.create_string_buffer(sfnt_bytes, len(sfnt_bytes))
    face_ptr = raw.FT_Face()
    err = raw.FT_New_Memory_Face(freetype.get_handle(), ctypes.cast(buf, ctypes.POINTER(raw.FT_Byte)), len(sfnt_bytes), 0, ctypes.byref(face_ptr))
    assert err == 0, f"FT_New_Memory_Face failed: {err}"
    return face_ptr, buf


def dump_face(rel, raw_woff2):
    out_buf = io.BytesIO()
    decompress(io.BytesIO(raw_woff2), out_buf)
    sfnt = out_buf.getvalue()
    tt = TTFont(io.BytesIO(sfnt), lazy=True)
    tables = tt.reader.tables
    autohinted = "glyf" in tables and table_length(tt, "fpgm") == 0 and table_length(tt, "prep") <= 7
    if not autohinted:
        return None

    face_ptr, keep_buf = load_mem_face(sfnt)
    try:
        f = face_ptr.contents
        assert f.num_faces == 1, f"{rel}: unexpected num_faces={f.num_faces}"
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

        request = SizeRequest(1, 0, 256 * 64, 0, 0)
        assert raw.FT_Request_Size(face_ptr, ctypes.byref(request)) == 0
        m = f.size.contents.metrics

        cmap_gids = set()
        if raw.FT_Select_Charmap(face_ptr, freetype.FT_ENCODINGS["FT_ENCODING_UNICODE"]) == 0:
            agindex = raw.FT_UInt()
            cp = raw.FT_Get_First_Char(face_ptr, ctypes.byref(agindex))
            while agindex.value != 0:
                cmap_gids.add(agindex.value)
                cp = raw.FT_Get_Next_Char(face_ptr, cp, ctypes.byref(agindex))

        cmap_lines = []
        for g in sorted(cmap_gids):
            assert raw.FT_Load_Glyph(face_ptr, g, DEFAULT) == 0
            cmap_lines.append(f"{g}:{f.glyph.contents.metrics.horiAdvance}")

        default_lines, native_lines = [], []
        for g in range(f.num_glyphs):
            if raw.FT_Load_Glyph(face_ptr, g, DEFAULT) == 0:
                mt = f.glyph.contents.metrics
                default_lines.append(f"{mt.horiAdvance},{mt.vertAdvance}")
            else:
                default_lines.append("-")
            if raw.FT_Load_Glyph(face_ptr, g, NATIVE) == 0:
                mt = f.glyph.contents.metrics
                native_lines.append(f"{mt.horiAdvance},{mt.vertAdvance}")
            else:
                native_lines.append("-")

        return {
            "path": rel,
            "sha256": hashlib.sha256(raw_woff2).hexdigest(),
            "numGlyphs": f.num_glyphs,
            "xScale": m.x_scale,
            "yScale": m.y_scale,
            "xPpem": m.x_ppem,
            "yPpem": m.y_ppem,
            "cmapGlyphCount": len(cmap_gids),
            "cmapAdvances": sha(cmap_lines),
            "advances": sha(default_lines),
            "nativeAdvances": sha(native_lines),
        }
    finally:
        raw.FT_Done_Face(face_ptr)


def main():
    if freetype.version() < (2, 15, 0):
        sys.exit(f"FreeType {freetype.version()} is not the 2.15 oracle; run install_freetype.py")
    pins_path = os.path.join(SUITE, "..", "pins.json")
    oracle_pins = json.load(open(pins_path, encoding="utf8"))["oracle"]
    sample = json.load(open(os.path.join(KAMPLEX_DIR, "sample-200.json"), encoding="utf8"))
    faces = []
    seen = set()
    for entry in sample["faces"]:
        rel = entry["path"]["woff2"]
        if rel in seen:
            continue
        seen.add(rel)
        raw_woff2 = open(os.path.join(KAMPLEX_DIR, "files", rel.replace("/", os.sep)), "rb").read()
        info = dump_face(rel, raw_woff2)
        if info is not None:
            faces.append(info)
            print(f"{len(faces):2d}. {rel} ({info['numGlyphs']} glyphs, {info['cmapGlyphCount']} mapped)", file=sys.stderr)
    out = {
        "freetype": ".".join(map(str, freetype.version())),
        "freetypeCommit": oracle_pins["freetypeCommit"][:7],
        "harfbuzz": oracle_pins["harfbuzz"],
        "commit": sample["commit"],
        "sampleCount": len(sample["faces"]),
        "fonts": faces,
    }
    with open(sys.argv[1], "w", newline="\n") as fh:
        json.dump(out, fh, indent=1)
        fh.write("\n")


main()
