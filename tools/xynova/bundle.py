"""Package the assets and an offline, independently built viewer. Run from any directory."""
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
from zipfile import ZipFile, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / "public/xynova"
DEST = ROOT / "deliverables/Hand-Atlas.zip"

LAUNCHER = '''"""Run with Python 3. Stop the preview with Ctrl-C."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import webbrowser

if __name__ == "__main__":
    handler = partial(SimpleHTTPRequestHandler, directory=str(Path(__file__).resolve().parent / "public"))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        url = "http://127.0.0.1:%d/xynova.html" % server.server_port
        print(url, flush=True)
        webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
'''

START = """# Hand Atlas · 灵巧手资产库

解压后运行 `python3 preview.py`（Windows 可使用 `py preview.py`），即可在支持 WebGL 2 的浏览器中离线检查四套资产。按 Ctrl-C 关闭本地服务。

* `public/xynova/flex2/` 与 `public/xynova/prima1/` 包含左右手实时 GLB、全分辨率对照 GLB、Blender 工程和控制 JSON。各型号的 `urdf.zip` 自带 visual / collision 网格与 ROS 包结构。
* [资产说明、精度、修复记录及控制示例](docs/xynova/README.md)
* [文件索引与 SHA-256](public/xynova/catalog.json)
* `src/xynova/` 提供 Three.js 控制器与预览器源码。`tools/xynova/` 提供从官方发布重建模型及复验的脚本。此独立包已编译预览器，渲染所需脚本、字体和模型都在本地。
"""

def package():
    catalog = json.loads((ASSETS / "catalog.json").read_text())
    for model, entry in catalog["models"].items():
        for name, record in entry["files"].items():
            with (ASSETS / model / name).open("rb") as f:
                if hashlib.file_digest(f, "sha256").hexdigest() != record["sha256"]:
                    raise ValueError(f"Catalog mismatch: {model}/{name}")
    DEST.parent.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=DEST.parent) as directory:
        tmp = Path(directory)
        site = tmp / "site"
        # Build only this entry. Vite collects its transitive modules, styles, and fonts.
        script = """import {build} from 'vite';
await build({configFile:false,base:'./',publicDir:false,build:{outDir:process.argv[1],
assetsInlineLimit:0,rolldownOptions:{input:'xynova.html'}}});"""
        subprocess.run(["node","--input-type=module","-e",script,str(site)],cwd=ROOT,check=True)
        page = site / "xynova.html"
        page.write_text(page.read_text().replace('href="./">返回模拟器', 'href="./xynova/catalog.json">资产目录'))
        output = tmp / DEST.name
        with ZipFile(output, "w", ZIP_DEFLATED) as archive:
            archive.writestr("README.md", START)
            archive.writestr("preview.py", LAUNCHER)
            for folder, prefix in [(ASSETS,"public/xynova"), (site,"public"),
                                   (ROOT/"docs/xynova","docs/xynova"), (ROOT/"tools/xynova","tools/xynova"),
                                   (ROOT/"src/xynova","src/xynova")]:
                for p in sorted(folder.rglob("*")):
                    if p.is_file() and "__pycache__" not in p.parts:
                        archive.write(p, prefix + "/" + p.relative_to(folder).as_posix())
            for name in ["three", "@fontsource/ibm-plex-mono", "@fontsource/ibm-plex-sans"]:
                path = next((ROOT/"node_modules"/name).glob("LICENSE*"))
                archive.write(path, "licenses/" + name.split("/")[-1] + ".txt")
            archive.write(ROOT/"xynova.html", "xynova.html")
            archive.writestr("vite.config.ts", "import { defineConfig } from 'vite';\n"
                             "export default defineConfig({base:'./',build:{rolldownOptions:{input:'xynova.html'}}});\n")
            archive.write(ROOT/"tests/xynova.test.ts","tests/xynova.test.ts")
            archive.write(ROOT/"tsconfig.json","tsconfig.json")
            archive.write(ROOT/"package.json","package.json")
            archive.write(ROOT/"package-lock.json","package-lock.json")
        with ZipFile(output) as archive:
            if archive.testzip():
                raise ValueError("Damaged ZIP")
        output.replace(DEST)
    print(DEST, flush=True)

if __name__ == "__main__":
    package()
