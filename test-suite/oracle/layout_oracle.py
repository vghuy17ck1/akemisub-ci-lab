# Usage: python layout_oracle.py <out.json>   (from test-suite/oracle, deps in requirements.txt)
# fonttools reference data for the raw GSUB, GPOS, GDEF and kern readers in @akemisub/text, as
# sha256 digests of canonical text, plus a synthetic font with fvar, trak and feat tables.
import glob, hashlib, json, os, sys
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont, newTable
from fontTools.ttLib.tables import otTables as ot

SUITE = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
VALUE_FIELDS = ("XPlacement", "YPlacement", "XAdvance", "YAdvance")


def sha(lines):
    return hashlib.sha256("\n".join(lines).encode()).hexdigest()


def gids(font, names):
    return sorted(font.getGlyphID(n) for n in names)


def value(v):
    return ",".join(str(getattr(v, f, 0) or 0) for f in VALUE_FIELDS) if v is not None else "0,0,0,0"


def anchor(a):
    if a is None:
        return "-"
    point = a.AnchorPoint if a.Format == 2 else -1
    return f"{a.XCoordinate},{a.YCoordinate},{point}"


def first_coverage(font, tag, kind, st):
    """Glyph ids of the first coverage table of a subtable, in coverage order."""
    if tag == "GSUB" and kind in (1, 2):
        return gids(font, st.mapping)
    if tag == "GSUB" and kind == 3:
        return gids(font, st.alternates)
    if tag == "GSUB" and kind == 4:
        return gids(font, st.ligatures)
    if tag == "GPOS" and kind in (4, 5):
        return [font.getGlyphID(g) for g in st.MarkCoverage.glyphs]
    if tag == "GPOS" and kind == 6:
        return [font.getGlyphID(g) for g in st.Mark1Coverage.glyphs]
    if (tag, kind) in (("GSUB", 5), ("GSUB", 6), ("GPOS", 7), ("GPOS", 8)) and st.Format == 3:
        cov = st.InputCoverage[0] if kind in (6, 8) else st.Coverage[0]
        return [font.getGlyphID(g) for g in cov.glyphs]
    return [font.getGlyphID(g) for g in st.Coverage.glyphs]


def layout(font, tag):
    t = font[tag].table
    structure = []
    for rec in t.ScriptList.ScriptRecord if t.ScriptList else []:
        dls = rec.Script.DefaultLangSys
        dflt = "-" if dls is None else f"{dls.ReqFeatureIndex}:{list(dls.FeatureIndex)}"
        langs = [f"{l.LangSysTag}:{l.LangSys.ReqFeatureIndex}:{list(l.LangSys.FeatureIndex)}" for l in rec.Script.LangSysRecord]
        structure.append(f"script {rec.ScriptTag} {dflt} {langs}")
    for rec in t.FeatureList.FeatureRecord if t.FeatureList else []:
        structure.append(f"feature {rec.FeatureTag} {list(rec.Feature.LookupListIndex)}")
    coverage, pairs, anchors = [], [], []
    ext = 7 if tag == "GSUB" else 9
    for li, lookup in enumerate(t.LookupList.Lookup if t.LookupList else []):
        mfs = lookup.MarkFilteringSet if lookup.LookupFlag & 0x10 else -1
        structure.append(f"lookup {li} {lookup.LookupType} {lookup.LookupFlag} {mfs} {lookup.SubTableCount}")
        for si, st in enumerate(lookup.SubTable):
            kind = lookup.LookupType
            if kind == ext:
                kind, st = st.ExtensionLookupType, st.ExtSubTable
            fmt = getattr(st, "Format", 0)
            coverage.append(f"{li}.{si} {kind} {first_coverage(font, tag, kind, st)}")
            if tag == "GPOS" and kind == 2 and fmt == 1:
                cov = [font.getGlyphID(g) for g in st.Coverage.glyphs]
                for first, ps in zip(cov, st.PairSet):
                    for r in ps.PairValueRecord:
                        pairs.append(f"{li}.{si} {first} {font.getGlyphID(r.SecondGlyph)} {value(r.Value1)} {value(r.Value2)}")
            if tag == "GPOS" and kind == 2 and fmt == 2:
                n = len(font.getGlyphOrder())
                c1 = {font.getGlyphID(g): c for g, c in st.ClassDef1.classDefs.items()}
                c2 = {font.getGlyphID(g): c for g, c in st.ClassDef2.classDefs.items()}
                pairs.append(f"{li}.{si} class1 {[c1.get(g, 0) for g in range(n)]}")
                pairs.append(f"{li}.{si} class2 {[c2.get(g, 0) for g in range(n)]}")
                for a, rec1 in enumerate(st.Class1Record):
                    for b, rec2 in enumerate(rec1.Class2Record):
                        pairs.append(f"{li}.{si} {a} {b} {value(rec2.Value1)} {value(rec2.Value2)}")
            if tag == "GPOS" and kind in (4, 6):
                marks = st.MarkArray.MarkRecord if kind == 4 else st.Mark1Array.MarkRecord
                for i, m in enumerate(marks):
                    anchors.append(f"{li}.{si} mark {i} {m.Class} {anchor(m.MarkAnchor)}")
                bases = st.BaseArray.BaseRecord if kind == 4 else st.Mark2Array.Mark2Record
                for i, b in enumerate(bases):
                    found = b.BaseAnchor if kind == 4 else b.Mark2Anchor
                    anchors.append(f"{li}.{si} base {i} {[anchor(a) for a in found]}")
    return {"structure": sha(structure), "coverage": sha(coverage), "pairs": sha(pairs), "anchors": sha(anchors)}


def gdef(font):
    t = font["GDEF"].table
    n = len(font.getGlyphOrder())
    cls = {font.getGlyphID(g): c for g, c in (t.GlyphClassDef.classDefs.items() if t.GlyphClassDef else [])}
    mark = {font.getGlyphID(g): c for g, c in (t.MarkAttachClassDef.classDefs.items() if t.MarkAttachClassDef else [])}
    sets = []
    if getattr(t, "MarkGlyphSetsDef", None):
        sets = [gids(font, c.glyphs) for c in t.MarkGlyphSetsDef.Coverage]
    return {"classes": sha(f"{cls.get(g, 0)},{mark.get(g, 0)}" for g in range(n)), "markSets": sha(str(s) for s in sets)}


def kern(font):
    lines = []
    for st in font["kern"].kernTables:
        if getattr(st, "format", None) != 0:
            continue
        for (l, r), v in sorted(st.kernTable.items(), key=lambda kv: (font.getGlyphID(kv[0][0]), font.getGlyphID(kv[0][1]))):
            lines.append(f"{font.getGlyphID(l)},{font.getGlyphID(r)},{v}")
    return {"pairs": sha(lines), "count": len(lines)}


def synthetic(path):
    """A two-axis TrueType font with fvar, trak and feat."""
    fb = FontBuilder(1000, isTTF=True)
    fb.setupGlyphOrder([".notdef", "a"])
    fb.setupCharacterMap({0x61: "a"})
    pen = TTGlyphPen(None)
    pen.moveTo((0, 0)); pen.lineTo((500, 0)); pen.lineTo((500, 500)); pen.closePath()
    fb.setupGlyf({".notdef": TTGlyphPen(None).glyph(), "a": pen.glyph()})
    fb.setupHorizontalMetrics({".notdef": (500, 0), "a": (600, 0)})
    fb.setupHorizontalHeader(ascent=800, descent=-200)
    fb.setupNameTable({"familyName": "Synthetic", "styleName": "Regular"})
    fb.setupOS2()
    fb.setupPost()
    fb.setupFvar(
        [("wght", 100, 400, 900, "Weight"), ("wdth", 75, 100, 125.5, "Width")],
        [{"location": {"wght": 700, "wdth": 100}, "stylename": "Bold", "postscriptfontname": "Synthetic-Bold"}],
    )
    trak = newTable("trak")
    trak.decompile(bytes.fromhex(
        "00010000" "0000" "000c" "0000" "0000"
        "0002" "0002" "00000024"
        "ffff0000" "0100" "002c"
        "00000000" "0101" "0030"
        "000c0000" "00180000"
        "fff6" "fff8" "0000" "0000"), fb.font)
    fb.font["trak"] = trak
    feat = newTable("feat")
    feat.decompile(bytes.fromhex(
        "00010000" "0001" "0000" "00000000"
        "0001" "0002" "00000018" "8000" "0102"
        "0000" "0103" "0002" "0104"), fb.font)
    fb.font["feat"] = feat
    fb.save(path)


def main():
    out = {"fonts": {}}
    paths = sorted(glob.glob(os.path.join(SUITE, "fonts", "files", "*")))
    paths += sorted(glob.glob(os.path.join(SUITE, ".cache", "fonts", "*")))
    paths += sorted(glob.glob(os.path.join(SUITE, ".cache", "libass-tests", "regression", ".fonts", "*")))
    for path in paths:
        key = os.path.relpath(path, SUITE).replace(os.sep, "/")
        font = TTFont(path)
        entry = {}
        for tag in ("GSUB", "GPOS"):
            if tag in font:
                entry[tag] = layout(font, tag)
        if "GDEF" in font:
            entry["GDEF"] = gdef(font)
        if "kern" in font:
            entry["kern"] = kern(font)
        out["fonts"][key] = entry
        print(key, file=sys.stderr)
    fixtures = os.path.dirname(os.path.abspath(sys.argv[1]))
    synthetic(os.path.join(fixtures, "synthetic-variable.ttf"))
    with open(sys.argv[1], "w", newline="\n") as fh:
        json.dump(out, fh, indent=1)
        fh.write("\n")


main()
