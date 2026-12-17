from __future__ import annotations

import hashlib
import json
import os
import platform
import shutil
import subprocess
import sys
import tarfile
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
CACHE = REPO / "test-suite" / ".cache" / "oracle"
BIN_DIR = CACHE / "bin"
STAMP_FILE = CACHE / "build" / "libass_dump" / ".stamp"

FRIBIDI_SOURCES = [
    "fribidi.c",
    "fribidi-arabic.c",
    "fribidi-bidi.c",
    "fribidi-bidi-types.c",
    "fribidi-char-sets.c",
    "fribidi-char-sets-cap-rtl.c",
    "fribidi-char-sets-cp1255.c",
    "fribidi-char-sets-cp1256.c",
    "fribidi-char-sets-iso8859-6.c",
    "fribidi-char-sets-iso8859-8.c",
    "fribidi-char-sets-utf8.c",
    "fribidi-deprecated.c",
    "fribidi-joining.c",
    "fribidi-joining-types.c",
    "fribidi-mirroring.c",
    "fribidi-brackets.c",
    "fribidi-run.c",
    "fribidi-shape.c",
]

LIBASS_SOURCES = [
    "c/c_be_blur.c",
    "c/c_blend_bitmaps.c",
    "c/c_blur.c",
    "c/c_rasterizer.c",
    "ass.c",
    "ass_arabic_charmap.c",
    "ass_bitmap.c",
    "ass_bitmap_engine.c",
    "ass_blur.c",
    "ass_cache.c",
    "ass_drawing.c",
    "ass_filesystem.c",
    "ass_font.c",
    "ass_fontselect.c",
    "ass_library.c",
    "ass_outline.c",
    "ass_parse.c",
    "ass_rasterizer.c",
    "ass_render.c",
    "ass_render_api.c",
    "ass_shaper.c",
    "ass_string.c",
    "ass_strtod.c",
    "ass_utils.c",
]


def load_pins() -> dict:
    return json.loads((REPO / "pins.json").read_text("utf-8"))["oracle"]


def download(url: str, dest: Path, expected_sha256: str) -> Path:
    if dest.exists():
        digest = hashlib.sha256(dest.read_bytes()).hexdigest()
        if digest == expected_sha256:
            return dest
        dest.unlink()
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".tmp")
    urllib.request.urlretrieve(url, tmp)
    digest = hashlib.sha256(tmp.read_bytes()).hexdigest()
    if digest != expected_sha256:
        tmp.unlink(missing_ok=True)
        raise RuntimeError(f"{dest.name} sha256 {digest} != {expected_sha256}")
    tmp.replace(dest)
    return dest


def extract_tar(archive: Path, dest: Path) -> Path:
    marker = dest / ".extracted"
    if not marker.exists():
        if dest.exists():
            shutil.rmtree(dest)
        dest.mkdir(parents=True, exist_ok=True)
        with tarfile.open(archive) as tf:
            tf.extractall(dest, filter="data")
        marker.write_text("ok\n", "utf-8")
    subs = [p for p in dest.iterdir() if p.is_dir()]
    if len(subs) != 1:
        raise RuntimeError(f"Expected 1 subdir in {dest}, found {subs}")
    return subs[0]


def vs_env() -> dict[str, str]:
    if platform.system() != "Windows":
        return os.environ.copy()
    vswhere = Path(r"C:\Program Files (x86)\Microsoft Visual Studio\Installer\vswhere.exe")
    if not vswhere.exists():
        raise RuntimeError(f"vswhere not found at {vswhere}")
    install_path = subprocess.check_output(
        [str(vswhere), "-latest", "-products", "*", "-property", "installationPath"],
        text=True,
    ).strip()
    vcvars = Path(install_path) / "VC" / "Auxiliary" / "Build" / "vcvars64.bat"
    if not vcvars.exists():
        raise RuntimeError(f"vcvars64.bat not found at {vcvars}")
    out = subprocess.check_output(
        f'cmd /c ""{vcvars}" >nul && set"',
        shell=True,
        text=True,
    )
    env: dict[str, str] = {}
    for line in out.splitlines():
        if "=" in line:
            k, v = line.split("=", 1)
            env[k] = v
    return env


def ensure_freetype_oracle() -> None:
    hb_header = CACHE / "stage" / "include" / "harfbuzz" / "hb.h"
    ft_lib = CACHE / "build" / "freetype" / "freetype.lib"
    if platform.system() != "Windows":
        ft_lib = CACHE / "build" / "freetype" / "libfreetype.so"
    if hb_header.exists() and ft_lib.exists():
        return
    subprocess.run([sys.executable, str(HERE / "install_freetype.py")], check=True)


def write_fribidi_headers(inc_dir: Path, fribidi_version: str) -> None:
    inc_dir.mkdir(parents=True, exist_ok=True)
    major, minor, micro = fribidi_version.split(".")
    is_msvc = "#define FRIBIDI_BUILT_WITH_MSVC" if platform.system() == "Windows" else "#undef FRIBIDI_BUILT_WITH_MSVC"
    (inc_dir / "fribidi-config.h").write_text(
        f"""#ifndef FRIBIDI_CONFIG_H
#define FRIBIDI_CONFIG_H
#define FRIBIDI "fribidi"
#define FRIBIDI_NAME "GNU FriBidi"
#define FRIBIDI_BUGREPORT "https://github.com/fribidi/fribidi/issues/new"
#define FRIBIDI_VERSION "{fribidi_version}"
#define FRIBIDI_MAJOR_VERSION {major}
#define FRIBIDI_MINOR_VERSION {minor}
#define FRIBIDI_MICRO_VERSION {micro}
#define FRIBIDI_INTERFACE_VERSION 4
#define FRIBIDI_INTERFACE_VERSION_STRING "4"
#define FRIBIDI_SIZEOF_INT 4
{is_msvc}
#endif
""",
        "utf-8",
    )
    (inc_dir / "config.h").write_text(
        """#define HAVE_STDLIB_H 1
#define HAVE_STRING_H 1
#define HAVE_MEMMOVE 1
#define HAVE_MEMSET 1
#define HAVE_STRDUP 1
#define HAVE_STRINGIZE 1
#define FRIBIDI_NO_DEPRECATED 0
#define STDC_HEADERS 1
""",
        "utf-8",
    )


def write_libass_headers(inc_dir: Path, libass_commit: str) -> None:
    inc_dir.mkdir(parents=True, exist_ok=True)
    dw = "#define CONFIG_DIRECTWRITE 1" if platform.system() == "Windows" else ""
    (inc_dir / "config.h").write_text(
        f"""#define CONFIG_LARGE_TILES 0
#define CONFIG_SOURCEVERSION "oracle, commit: {libass_commit}"
{dw}
""",
        "utf-8",
    )


def cmake_path(path: Path) -> str:
    return path.resolve().as_posix()


def current_stamp(pins: dict) -> str:
    dump_sha = hashlib.sha256((HERE / "libass_dump.c").read_bytes()).hexdigest()
    self_sha = hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
    return (
        f"libass={pins['libassCommit']}\n"
        f"fribidi={pins['fribidi']}\n"
        f"freetype={pins['freetypeCommit']}\n"
        f"harfbuzz={pins['harfbuzz']}\n"
        f"dump_c={dump_sha}\n"
        f"installer={self_sha}\n"
    )


def build_libass_dump(pins: dict) -> Path:
    ensure_freetype_oracle()

    fb_src_meta = pins["sources"]["fribidi"]
    la_src_meta = pins["sources"]["libass"]
    fb_tar = download(fb_src_meta["url"], CACHE / f"fribidi-{pins['fribidi']}.tar.xz", fb_src_meta["sha256"])
    la_tar = download(la_src_meta["url"], CACHE / f"libass-{pins['libassCommit'][:12]}.tar.gz", la_src_meta["sha256"])

    fb_src = extract_tar(fb_tar, CACHE / "src" / "fribidi")
    la_src = extract_tar(la_tar, CACHE / "src" / "libass")
    ft_src = next(p for p in (CACHE / "src" / "freetype").iterdir() if p.is_dir())

    build_dir = CACHE / "build" / "libass_dump"
    build_dir.mkdir(parents=True, exist_ok=True)
    fb_inc = build_dir / "fribidi_inc"
    la_inc = build_dir / "libass_inc"
    write_fribidi_headers(fb_inc, pins["fribidi"])
    write_libass_headers(la_inc, pins["libassCommit"])

    ass_sources = list(LIBASS_SOURCES)
    extra_libs = []
    if platform.system() == "Windows":
        ass_sources.append("ass_directwrite.c")
        extra_libs.append("gdi32")

    ft_inc_cfg = CACHE / "build" / "freetype" / "include"
    ft_inc_src = ft_src / "include"
    hb_inc = CACHE / "stage" / "include" / "harfbuzz"

    if platform.system() == "Windows":
        ft_lib = CACHE / "build" / "freetype" / "freetype.lib"
        hb_lib = CACHE / "stage" / "lib" / "harfbuzz.lib"
    else:
        ft_lib = CACHE / "build" / "freetype" / "libfreetype.so"
        hb_lib = CACHE / "stage" / "lib" / "libharfbuzz.so"

    fb_list = "\n  ".join(f'"{cmake_path(fb_src / "lib" / s)}"' for s in FRIBIDI_SOURCES)
    la_list = "\n  ".join(f'"{cmake_path(la_src / "libass" / s)}"' for s in ass_sources)
    extra_libs_str = " ".join(extra_libs)

    cmakelists = f"""cmake_minimum_required(VERSION 3.20)
project(libass_dump C)
set(CMAKE_C_STANDARD 99)

add_library(fribidi_static STATIC
  {fb_list}
)
target_include_directories(fribidi_static PUBLIC
  "{cmake_path(fb_inc)}"
  "{cmake_path(fb_src / "lib")}"
)
target_compile_definitions(fribidi_static PRIVATE HAVE_CONFIG_H FRIBIDI_LIB_STATIC)
target_compile_definitions(fribidi_static INTERFACE FRIBIDI_LIB_STATIC)

add_library(ass_static STATIC
  {la_list}
)
target_include_directories(ass_static PUBLIC
  "{cmake_path(la_inc)}"
  "{cmake_path(la_src)}"
  "{cmake_path(la_src / "libass")}"
  "{cmake_path(ft_inc_cfg)}"
  "{cmake_path(ft_inc_src)}"
  "{cmake_path(CACHE / "stage" / "include")}"
  "{cmake_path(hb_inc)}"
)
set_source_files_properties(
  "{cmake_path(la_src / "libass" / "ass_render.c")}"
  PROPERTIES COMPILE_DEFINITIONS "ass_shaper_cleanup=libass_dump_shaper_cleanup_hook"
)
target_link_libraries(ass_static PUBLIC fribidi_static "{cmake_path(ft_lib)}" "{cmake_path(hb_lib)}" {extra_libs_str})

add_executable(libass_dump "{cmake_path(HERE / "libass_dump.c")}")
target_link_libraries(libass_dump PRIVATE ass_static)
"""
    (build_dir / "CMakeLists.txt").write_text(cmakelists, "utf-8")

    env = vs_env()
    cmake_exe = shutil.which("cmake", path=env.get("PATH"))
    if cmake_exe is None:
        raise RuntimeError("cmake not found in PATH")
    ninja_build = build_dir / "out"
    # A CMake cache from a moved checkout points at the old paths and fails to configure.
    if ninja_build.exists():
        shutil.rmtree(ninja_build)
    cmake_args = [
        cmake_exe,
        "-G",
        "Ninja",
        "-S",
        str(build_dir),
        "-B",
        str(ninja_build),
        "-DCMAKE_BUILD_TYPE=Release",
    ]
    subprocess.run(cmake_args, env=env, check=True)
    subprocess.run([cmake_exe, "--build", str(ninja_build)], env=env, check=True)

    BIN_DIR.mkdir(parents=True, exist_ok=True)
    exe_name = "libass_dump.exe" if platform.system() == "Windows" else "libass_dump"
    built_exe = ninja_build / exe_name
    target_exe = BIN_DIR / exe_name
    shutil.copy2(built_exe, target_exe)

    if platform.system() == "Windows":
        shutil.copy2(CACHE / "build" / "freetype" / "freetype.dll", BIN_DIR / "freetype.dll")
        hb_dll_candidates = [
            CACHE / "stage" / "bin" / "harfbuzz.dll",
            CACHE / "build" / "harfbuzz" / "harfbuzz.dll",
        ]
        hb_dll = next((p for p in hb_dll_candidates if p.exists()), None)
        if hb_dll is None:
            raise RuntimeError(f"harfbuzz.dll not found in {[str(p) for p in hb_dll_candidates]}")
        shutil.copy2(hb_dll, BIN_DIR / "harfbuzz.dll")

    STAMP_FILE.write_text(current_stamp(pins), "utf-8")
    return target_exe


def main() -> int:
    force = "--force" in sys.argv[1:]
    pins = load_pins()
    exe_name = "libass_dump.exe" if platform.system() == "Windows" else "libass_dump"
    target_exe = BIN_DIR / exe_name
    stamp = current_stamp(pins)
    if not force and target_exe.exists() and STAMP_FILE.exists() and STAMP_FILE.read_text("utf-8") == stamp:
        print(f"libass_dump oracle already up to date at {target_exe}")
        return 0
    built = build_libass_dump(pins)
    print(f"Built libass_dump oracle at {built}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
