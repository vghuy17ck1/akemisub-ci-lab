# Usage: python install_freetype.py   (inside the oracle venv, after pip install -r requirements.txt)
# Builds FreeType at the commit pinned in pins.json with HarfBuzz enabled and installs both into freetype-py.
import hashlib, importlib.util, json, os, shutil, subprocess, sys, tarfile, urllib.request

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
CACHE = os.path.join(ROOT, "test-suite", ".cache", "oracle")


def download(url, expected_sha256, filename):
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, filename)
    if not os.path.exists(path):
        print(f"downloading {url}")
        with urllib.request.urlopen(url) as resp, open(path, "wb") as out:
            shutil.copyfileobj(resp, out)
    with open(path, "rb") as fh:
        digest = hashlib.sha256(fh.read()).hexdigest()
    if digest != expected_sha256:
        os.remove(path)
        sys.exit(f"{url}: sha256 {digest}, expected {expected_sha256}")
    return path


def extract_tar(archive, dest):
    if os.path.exists(dest):
        shutil.rmtree(dest)
    os.makedirs(dest, exist_ok=True)
    with tarfile.open(archive, "r:*") as tar:
        tar.extractall(dest, filter="data")
    entries = [os.path.join(dest, n) for n in os.listdir(dest)]
    dirs = [p for p in entries if os.path.isdir(p)]
    return dirs[0] if len(dirs) == 1 else dest


def vs_env():
    vswhere = os.path.join(
        os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)"),
        "Microsoft Visual Studio", "Installer", "vswhere.exe",
    )
    if not os.path.exists(vswhere):
        sys.exit("Visual Studio vswhere.exe not found; install C++ Build Tools or put cl/cmake/ninja on PATH")
    vs_path = subprocess.check_output([vswhere, "-latest", "-property", "installationPath"], text=True).strip()
    vcvars = os.path.join(vs_path, "VC", "Auxiliary", "Build", "vcvars64.bat")
    cmake_dir = os.path.join(vs_path, "Common7", "IDE", "CommonExtensions", "Microsoft", "CMake", "CMake", "bin")
    ninja_dir = os.path.join(vs_path, "Common7", "IDE", "CommonExtensions", "Microsoft", "CMake", "Ninja")
    if not os.path.exists(vcvars):
        sys.exit(f"vcvars64.bat not found at {vcvars}")
    cmd = f'call "{vcvars}" >nul && set'
    out = subprocess.check_output(f'cmd.exe /s /c "{cmd}"', text=True)
    env = dict(os.environ)
    path_key = next((k for k in env if k.upper() == "PATH"), "PATH")
    for line in out.splitlines():
        if "=" in line:
            k, v = line.split("=", 1)
            if k.upper() == "PATH":
                env[path_key] = f"{cmake_dir};{ninja_dir};{v}"
            else:
                env[k] = v
    return env


def run(args, env):
    path_val = next((v for k, v in env.items() if k.upper() == "PATH"), "")
    exe = shutil.which(args[0], path=path_val) or args[0]
    print("+", " ".join(args))
    subprocess.check_call([exe, *args[1:]], env=env)


def main():
    pins = json.load(open(os.path.join(ROOT, "pins.json"), encoding="utf8"))["oracle"]
    sources = pins["sources"]
    hb_archive = download(sources["harfbuzz"]["url"], sources["harfbuzz"]["sha256"], f"harfbuzz-{pins['harfbuzz']}.tar.xz")
    ft_archive = download(sources["freetype"]["url"], sources["freetype"]["sha256"], f"freetype-{pins['freetypeCommit'][:12]}.tar.gz")

    src_dir = os.path.join(CACHE, "src")
    build_dir = os.path.join(CACHE, "build")
    stage_dir = os.path.join(CACHE, "stage")
    for d in (build_dir, stage_dir):
        if os.path.exists(d):
            shutil.rmtree(d)

    hb_src = extract_tar(hb_archive, os.path.join(src_dir, "harfbuzz"))
    ft_src = extract_tar(ft_archive, os.path.join(src_dir, "freetype"))
    env = vs_env() if sys.platform == "win32" else os.environ.copy()

    hb_build = os.path.join(build_dir, "harfbuzz")
    ft_build = os.path.join(build_dir, "freetype")

    run([
        "cmake", "-S", hb_src, "-B", hb_build, "-G", "Ninja",
        "-DCMAKE_BUILD_TYPE=Release",
        f"-DCMAKE_INSTALL_PREFIX={stage_dir}",
        "-DBUILD_SHARED_LIBS=ON",
        "-DHB_BUILD_SUBSET=OFF", "-DHB_BUILD_RASTER=OFF", "-DHB_BUILD_VECTOR=OFF",
        "-DHB_BUILD_GPU=OFF", "-DHB_BUILD_UTILS=OFF",
        "-DHB_HAVE_FREETYPE=OFF", "-DHB_HAVE_GLIB=OFF", "-DHB_HAVE_ICU=OFF",
        "-DHB_HAVE_GDI=OFF", "-DHB_HAVE_DIRECTWRITE=OFF", "-DHB_HAVE_UNISCRIBE=OFF",
        "-DHB_HAVE_CORETEXT=OFF", "-DBUILD_TESTING=OFF",
    ], env)
    run(["cmake", "--build", hb_build], env)
    run(["cmake", "--install", hb_build], env)

    # FT_DYNAMIC_HARFBUZZ=OFF + FT_REQUIRE_HARFBUZZ=ON links HarfBuzz directly so autofit GSUB never skips silently.
    run([
        "cmake", "-S", ft_src, "-B", ft_build, "-G", "Ninja",
        "-DCMAKE_BUILD_TYPE=Release",
        f"-DCMAKE_PREFIX_PATH={stage_dir}",
        "-DBUILD_SHARED_LIBS=ON",
        "-DFT_DISABLE_HARFBUZZ=OFF",
        "-DFT_DYNAMIC_HARFBUZZ=OFF",
        "-DFT_REQUIRE_HARFBUZZ=ON",
        "-DCMAKE_DISABLE_FIND_PACKAGE_ZLIB=TRUE",
        "-DFT_DISABLE_ZLIB=OFF",
        "-DFT_DISABLE_BZIP2=ON",
        "-DFT_DISABLE_PNG=ON",
        "-DFT_DISABLE_BROTLI=ON",
    ], env)
    run(["cmake", "--build", ft_build], env)

    # Located without importing freetype, whose current library may not load.
    target = os.path.dirname(importlib.util.find_spec("freetype").origin)
    if sys.platform == "win32":
        copies = [
            (os.path.join(ft_build, "freetype.dll"), os.path.join(target, "libfreetype.dll")),
            (os.path.join(stage_dir, "bin", "harfbuzz.dll"), os.path.join(target, "harfbuzz.dll")),
        ]
    else:
        ext = "dylib" if sys.platform == "darwin" else "so"
        copies = [
            (os.path.join(ft_build, f"libfreetype.{ext}"), os.path.join(target, f"libfreetype.{ext}")),
            (os.path.join(stage_dir, "lib", f"libharfbuzz.{ext}"), os.path.join(target, f"libharfbuzz.{ext}")),
        ]
    for src, dst in copies:
        # Unlink first: uv installs hardlinks into its cache, and writing through one corrupts it.
        if os.path.exists(dst):
            os.remove(dst)
        shutil.copy2(src, dst)
    print(f"installed FreeType {pins['freetype']} ({pins['freetypeCommit'][:7]}) + HarfBuzz {pins['harfbuzz']} into {target}")


main()
