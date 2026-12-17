# Usage: python woff_fixtures.py <out-dir>   (from test-suite/oracle, deps in requirements.txt)
# Writes WOFF and WOFF2 fixtures for @akemisub/text plus woff-fixtures.json, which holds the sha256
# of every table as fonttools decodes it (head checkSumAdjustment zeroed). Transformed glyf, loca
# and hmtx are checked against the source font instead, since their bytes depend on the encoder.
import hashlib, io, json, os, struct, sys
import brotli
from fontTools import subset
from fontTools.ttLib import TTFont, woff2
from fontTools.ttLib.sfnt import SFNTReader

SUITE = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
GIT_FONTS = os.path.join(SUITE, "fonts", "files")
TRANSFORMED = {"glyf", "loca", "hmtx"}


def table_hashes(path):
    """sha256 of each decoded table, skipping tables a WOFF2 transform rewrites."""
    font = TTFont(path)
    reader = font.reader
    transformed = set()
    if font.flavor == "woff2":
        transformed = {t for t in reader.keys() if getattr(reader.tables[t], "transformed", False)}
    out = {}
    for t in sorted(reader.keys()):
        if t in transformed or t in TRANSFORMED and transformed:
            continue
        data = bytearray(reader[t])
        if t == "head":
            data[8:12] = b"\0\0\0\0"
        out[t] = hashlib.sha256(data).hexdigest()
    return out


def base128(n):
    parts = [n & 0x7F]
    n >>= 7
    while n:
        parts.append(0x80 | (n & 0x7F))
        n >>= 7
    return bytes(reversed(parts))


def u255(n):
    return bytes([n]) if n < 253 else bytes([253]) + struct.pack(">H", n)


def woff2_collection(paths, out_path):
    """A WOFF2 collection with untransformed tables; identical tables are stored once."""
    fonts = []
    for path in paths:
        with open(path, "rb") as fh:
            reader = SFNTReader(fh)
            fonts.append((reader.sfntVersion, {t: reader[t] for t in reader.keys()}))
    tables, index, font_indices = [], {}, []
    for flavor, data in fonts:
        indices = []
        # loca must directly follow glyf in each font's index list.
        for t in sorted(data, key=lambda t: (t not in ("glyf", "loca"), t)):
            key = (t, data[t])
            if key not in index:
                index[key] = len(tables)
                tables.append((t, data[t]))
            indices.append(index[key])
        font_indices.append((flavor, indices))
    directory = b""
    for t, d in tables:
        version = 3 if t in ("glyf", "loca") else 0  # 3 is the null transform for glyf and loca
        directory += bytes([0x3F | (version << 6)]) + t.encode("latin-1") + base128(len(d))
    collection = struct.pack(">I", 0x00010000) + u255(len(font_indices))
    for flavor, indices in font_indices:
        flavor = flavor if isinstance(flavor, bytes) else flavor.encode("latin-1")
        collection += u255(len(indices)) + flavor + b"".join(u255(i) for i in indices)
    stream = brotli.compress(b"".join(d for _, d in tables))
    body = directory + collection
    total = 48 + len(body) + len(stream)
    padded = (total + 3) & ~3
    header = struct.pack(">4s4sIHHIIHHIIIII", b"wOF2", b"ttcf", padded, len(tables), 0, 0,
                         len(stream), 1, 0, 0, 0, 0, 0, 0)
    with open(out_path, "wb") as fh:
        fh.write(header + body + stream + b"\0" * (padded - total))


def main():
    out = sys.argv[1]
    os.makedirs(out, exist_ok=True)
    hebrew = os.path.join(GIT_FONTS, "NotoSansHebrew-Regular.ttf")
    thai = os.path.join(GIT_FONTS, "NotoSansThai-Regular.ttf")
    fixtures = {}

    def add(name, source, **extra):
        fixtures[name] = {"source": source, "tables": table_hashes(os.path.join(out, name)), **extra}

    for flavor in ("woff", "woff2"):
        font = TTFont(hebrew)
        font.flavor = flavor
        font.save(os.path.join(out, f"NotoSansHebrew-Regular.{flavor}"))
        add(f"NotoSansHebrew-Regular.{flavor}", "NotoSansHebrew-Regular.ttf")
    woff2.compress(hebrew, os.path.join(out, "NotoSansHebrew-Regular.hmtx.woff2"),
                   transform_tables={"glyf", "loca", "hmtx"})
    add("NotoSansHebrew-Regular.hmtx.woff2", "NotoSansHebrew-Regular.ttf")

    # CFF: a Latin subset keeps the fixture small; all its tables are untransformed.
    options = subset.Options()
    options.layout_features = ["*"]
    font = TTFont(os.path.join(GIT_FONTS, "SourceSans3-Regular.otf"))
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=range(0x20, 0x7F))
    subsetter.subset(font)
    for flavor in ("woff", "woff2"):
        font.flavor = flavor
        font.save(os.path.join(out, f"SourceSans3-Latin.{flavor}"))
        add(f"SourceSans3-Latin.{flavor}", None)

    # Overlap bitmap: flag the first simple glyph with OVERLAP_SIMPLE.
    font = TTFont(hebrew)
    glyf = font["glyf"]
    name = next(n for n in font.getGlyphOrder() if glyf[n].numberOfContours > 0)
    glyf[name].flags[0] |= 0x40
    buf = io.BytesIO()
    font.save(buf)
    buf.seek(0)
    woff2.compress(buf, os.path.join(out, "overlap.woff2"))
    add("overlap.woff2", "NotoSansHebrew-Regular.ttf", overlapGlyph=font.getGlyphID(name))

    woff2_collection([hebrew, thai], os.path.join(out, "collection.woff2"))
    fixtures["collection.woff2"] = {"sources": ["NotoSansHebrew-Regular.ttf", "NotoSansThai-Regular.ttf"]}

    import fontTools
    meta = {"fonttools": fontTools.version, "brotli": brotli.version, "fixtures": fixtures}
    with open(os.path.join(out, "woff-fixtures.json"), "w", newline="\n") as fh:
        json.dump(meta, fh, indent=1)
        fh.write("\n")


main()
