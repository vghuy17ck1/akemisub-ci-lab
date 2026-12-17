# Usage: python fontselect_oracle.py <out.json>   (from test-suite/oracle, after fetch-test-assets)
# Writes what libass's font selector reads through FreeType for each face: Microsoft name ID 1 and 4
# records, PostScript name, PS font info, OS/2 weight and fsSelection, style flags and the charmap
# list. Covers the test fonts and the fetched .cache fonts, libass-tests fonts and HarfRust test fonts.
import ctypes, glob, hashlib, json, os, sys
import freetype
from freetype import raw

SUITE = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
FT_FACE_FLAG_SCALABLE = 1
FT_SFNT_OS2 = 2


class TT_OS2(ctypes.Structure):
    _fields_ = [("version", ctypes.c_ushort), ("xAvgCharWidth", ctypes.c_short),
                ("usWeightClass", ctypes.c_ushort), ("usWidthClass", ctypes.c_ushort),
                ("fsType", ctypes.c_ushort)] + [(f"s{i}", ctypes.c_short) for i in range(11)] + [
                ("panose", ctypes.c_ubyte * 10), ("ulUnicodeRange", ctypes.c_ulong * 4),
                ("achVendID", ctypes.c_char * 4), ("fsSelection", ctypes.c_ushort)]


raw.FT_Get_Sfnt_Table.restype = ctypes.c_void_p
raw.FT_Get_Postscript_Name.restype = ctypes.c_char_p


# Codepoints probed with FT_Get_Char_Index. Keep in step with PROBES in fontselect-oracle.test.ts.
PROBES = [*range(0, 0x3000), *range(0xF000, 0xF100), *range(0xFF00, 0x10000),
          *range(0x1F300, 0x1F700), *range(0x20000, 0x20100)]


def charmap_hash(face):
    lines = [f"{c}:{raw.FT_Get_Char_Index(face._FT_Face, c)}" for c in PROBES]
    return hashlib.sha256("\n".join(lines).encode()).hexdigest()[:16]


def dump_face(path, index):
    face = freetype.Face(path, index)
    f = face._FT_Face.contents
    names = []
    for i in range(face.sfnt_name_count):
        n = face.get_sfnt_name(i)
        if n.platform_id == 3 and n.name_id in (1, 4):
            names.append([n.name_id, n.encoding_id, n.language_id, n.string.hex()])
    os2_ptr = raw.FT_Get_Sfnt_Table(face._FT_Face, FT_SFNT_OS2)
    os2 = None
    if os2_ptr:
        o = TT_OS2.from_address(os2_ptr)
        os2 = {"usWeightClass": o.usWeightClass, "fsSelection": o.fsSelection}
    ps_info = ctypes.create_string_buffer(256)
    ps = raw.FT_Get_Postscript_Name(face._FT_Face)
    # Charmaps as FreeType lists them, then the default it picked.
    charmaps = [[cm.platform_id, cm.encoding_id] for cm in face.charmaps]
    default = -1
    if f.charmap:
        for i in range(f.num_charmaps):
            if ctypes.addressof(f.charmaps[i].contents) == ctypes.addressof(f.charmap.contents):
                default = i
    coverage = {}
    for i in range(len(charmaps)):
        raw.FT_Set_Charmap(face._FT_Face, f.charmaps[i])
        coverage[i] = charmap_hash(face)
    return {
        "numFaces": f.num_faces,
        "scalable": bool(f.face_flags & FT_FACE_FLAG_SCALABLE),
        "familyName": f.family_name.decode("latin-1") if f.family_name else None,
        "styleFlags": f.style_flags & 3,
        "names": names,
        "postscriptName": ps.decode("latin-1") if ps else None,
        "isPostscript": raw.FT_Get_PS_Font_Info(face._FT_Face, ps_info) == 0,
        "os2": os2,
        "charmaps": charmaps,
        "defaultCharmap": default,
        "coverage": [coverage[i] for i in range(len(charmaps))],
    }


def dump(path):
    try:
        first = dump_face(path, 0)
    except freetype.FT_Exception as e:
        return {"error": str(e)}
    faces = [first]
    for i in range(1, first["numFaces"]):
        try:
            faces.append(dump_face(path, i))
        except freetype.FT_Exception as e:
            faces.append({"error": str(e)})
    return {"faces": faces}


def main():
    paths = sorted(glob.glob(os.path.join(SUITE, "fonts", "files", "*")))
    paths += sorted(glob.glob(os.path.join(SUITE, ".cache", "fonts", "*")))
    paths += sorted(glob.glob(os.path.join(SUITE, ".cache", "libass-tests", "regression", ".fonts", "*")))
    fonts_root = os.path.join(SUITE, ".cache", "harfrust-tests", "harfrust", "tests", "fonts")
    paths += sorted(p for p in glob.glob(os.path.join(fonts_root, "**", "*"), recursive=True)
                    if os.path.isfile(p) and p.lower().endswith((".ttf", ".otf", ".ttc")))
    result = {"freetype": ".".join(map(str, freetype.version())), "fonts": {}}
    for path in paths:
        if path.startswith(fonts_root):
            key = "harfrust:" + os.path.relpath(path, fonts_root).replace(os.sep, "/")
        else:
            key = os.path.relpath(path, SUITE).replace(os.sep, "/")
        result["fonts"][key] = dump(path)
    with open(sys.argv[1], "w", newline="\n", encoding="utf8") as fh:
        json.dump(result, fh, indent=None, separators=(",", ":"), ensure_ascii=False)
        fh.write("\n")


main()
