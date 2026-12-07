"""Composite the Cycles shadow-catcher plates onto the specified sRGB background."""
import sys
from pathlib import Path
from PIL import Image

out=Path(__file__).resolve().parents[3]/"docs/xynova"
for model in ("flex2","prima1","synca"):
    plate=Image.open(Path(sys.argv[1])/(model+"-studio-rgba.png")).convert("RGBA")
    bg=Image.new("RGBA",plate.size,"#F3F2EF")
    bg.alpha_composite(plate)
    bg.convert("RGB").save(out/(model+"-right-white-studio.jpg"),quality=94,subsampling=0)
