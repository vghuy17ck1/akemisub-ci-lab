# Usage: python harfrust_tests.py <harfrust checkout> <out dir>   (deps in requirements.txt)
# Converts HarfRust's generated shaping tests (hb-shape output from HarfBuzz) into JSON corpora.
# Glyph names in the expected output become glyph ids, so the runner needs no glyph name tables.
import json, os, re, sys
from fontTools.ttLib import TTFont

# feature_variations.rs is left out: its tests are hand-written loops over variation settings.
FILES = ["aots", "in_house", "text_rendering_tests", "custom", "regressions"]
STRING = r'"((?:[^"\\]|\\.)*)"'
TEST = re.compile(
    r"fn (\w+)\(\) \{\s*(?:assert_eq!\(\s*)?(?:crate::)?shape\(\s*" + STRING + r",\s*" + STRING + r",\s*"
    + STRING + r",?\s*\)(?:,\s*" + STRING + r"\s*\);)?",
)
NAME_END = "=@+#<"


def unescape(s):
    s = re.sub(r"\\\n\s*", "", s)
    s = re.sub(r"\\u\{([0-9A-Fa-f]+)\}", lambda m: chr(int(m.group(1), 16)), s)
    return s.replace('\\"', '"').replace("\\\\", "\\")


class Names:
    """Glyph names as hb-shape prints them, mapped back to glyph ids."""

    def __init__(self, path):
        self.ids = {}
        self.alias = {}
        try:
            font = TTFont(path, fontNumber=0, lazy=True)
            order = font.getGlyphOrder()
        except Exception:
            order = []
        for gid, name in enumerate(order):
            # fontTools renames duplicates to name#N; HarfBuzz prints the name as stored.
            base = re.sub(r"#\d+$", "", name)
            if base in self.ids and base != name:
                self.alias[gid] = self.ids[base]
                continue
            self.ids.setdefault(name, gid)

    def gid(self, token):
        m = re.fullmatch(r"gid(\d+)", token)
        if token in self.ids:
            return self.ids[token]
        if m:
            return int(m.group(1))
        return None


def split_name(item, names):
    # The name is the longest known glyph name followed by a field separator.
    for end in range(len(item), 0, -1):
        if (end == len(item) or item[end] in NAME_END) and names.gid(item[:end]) is not None:
            return item[:end], item[end:]
    m = re.match(r"[^=@+#<]+", item)
    return (m.group(0), item[m.end():]) if m else (item, "")


def convert_expected(expected, names):
    """Returns the expected string with glyph ids, or None when a name cannot be resolved."""
    if not expected.startswith("["):
        return expected
    out = []
    for item in expected[1:-1].split("|"):
        name, rest = split_name(item, names)
        gid = names.gid(name)
        if gid is None:
            return None
        out.append(f"{gid}{rest}")
    return "[" + "|".join(out) + "]"


def main():
    root, out_dir = sys.argv[1], sys.argv[2]
    os.makedirs(out_dir, exist_ok=True)
    commit = open(os.path.join(root, ".git", "HEAD")).read().strip()
    if commit.startswith("ref:"):
        commit = open(os.path.join(root, ".git", *commit[5:].split("/"))).read().strip()
    cache = {}
    for name in FILES:
        source = open(os.path.join(root, "harfrust", "tests", "shaping", name + ".rs"),
                      encoding="utf-8").read()
        tests, aliases, unresolved = [], {}, 0
        for m in TEST.finditer(source):
            test, font, text, options, expected = m.groups()
            font = unescape(font)
            if font not in cache:
                cache[font] = Names(os.path.join(root, "harfrust", font))
            names = cache[font]
            entry = {
                "name": test,
                "font": font,
                "text": ",".join(f"{ord(c):X}" for c in unescape(text)),
                "options": unescape(options),
            }
            if expected is not None and "--no-glyph-names" in entry["options"]:
                entry["expected"] = unescape(expected)
            elif expected is not None:
                converted = convert_expected(unescape(expected), names)
                if converted is None:
                    unresolved += 1
                    continue
                entry["expected"] = converted
            if names.alias:
                aliases[font] = {str(k): v for k, v in names.alias.items()}
            tests.append(entry)
        data = {
            "source": f"harfbuzz/harfrust {commit[:7]} harfrust/tests/shaping/{name}.rs",
            "aliases": aliases,
            "tests": tests,
        }
        path = os.path.join(out_dir, f"harfrust-{name.replace('_', '-')}.json")
        with open(path, "w", encoding="utf-8", newline="\n") as f:
            json.dump(data, f, ensure_ascii=True, separators=(",", ":"), indent=None)
            f.write("\n")
        print(f"{name}: {len(tests)} tests, {unresolved} with unresolved glyph names")


if __name__ == "__main__":
    main()
