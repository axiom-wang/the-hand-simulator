"""Pose the delivered appearance, render each stage shot in Blender, composite on the PPT backdrop.

Run from the project root with the studio Python environment:
    python3 tools/xynova/studio/stage_plates.py
Writes docs/xynova/<shot>.jpg. The backdrop matches the live stage: #DCDCDA over
the lower 48 %, then a gradient to #F3F2EF at the top.
"""
import json
import subprocess
import sys
import tempfile
from pathlib import Path
import numpy as np
from PIL import Image
from cover_pose import Cover
from rig import OUT, ROOT, Rig

here = Path(__file__).resolve().parent
shots = json.loads((here / 'stage_shots.json').read_text())


def pose_for(shot, rig):
    if 'clip' in shot:
        clip = json.loads((OUT / (shot['model'] + '.json')).read_text())['clips'][shot['clip']]
        q = dict(clip['keys'][shot['key']]['q'])
    else:
        q = dict(rig.config['presets']['neutral'])
    q.update(shot.get('override', {}))
    # Fill driven joints for FK; the still writer evaluates mimic itself.
    return q


def backdrop(size):
    w, h = size
    t = np.clip((np.arange(h)[::-1] / (h - 1) - .48) / .52, 0, 1)[:, None]
    rgb = np.array([220, 220, 218]) + t * np.array([23, 22, 21])
    return Image.fromarray(np.repeat(rgb.round().astype('uint8')[:, None, :], w, axis=1)).convert('RGBA')


if __name__ == '__main__':
    only = set(sys.argv[1:])
    tmp = Path(tempfile.mkdtemp())
    for name, shot in shots.items():
        if only and name not in only:
            continue
        rig = Rig(shot['model'])
        q = pose_for(shot, rig)
        still = tmp / (name + '.glb')
        Cover(shot['model']).still(rig, q, still)
        if shot['model'] == 'synca':
            shot = dict(shot, pose=q)
            if 'clip' in shot:
                clip = json.loads((OUT / 'synca.json').read_text())['clips'][shot['clip']]
                if 'prop' in clip:
                    p = clip['placement']
                    shot['prop'] = dict(file=clip['prop'] + '.glb', parent=p['parent'], translation=p['translation'])
        plate = tmp / (name + '.png')
        if shot['model'] == 'synca':
            # stage_render reads its shot from stage_shots.json; pass the resolved pose through a side file.
            data = json.loads((here / 'stage_shots.json').read_text())
            data[name] = shot
            (tmp / 'stage_shots.json').write_text(json.dumps(data))
        subprocess.run(['blender', '-b', '--factory-startup', '--python-exit-code', '1', '-P', str(here / 'stage_render.py'),
                        '--', name, str(still), str(plate)] + ([str(tmp / 'stage_shots.json')] if shot['model'] == 'synca' else []),
                       check=True, stdout=subprocess.DEVNULL)
        img = Image.open(plate).convert('RGBA')
        out = backdrop(img.size)
        out.alpha_composite(img)
        dest = ROOT / 'docs/xynova' / (name + '.jpg')
        out.convert('RGB').save(dest, quality=93, subsampling=0)
        print(name, '->', dest.relative_to(ROOT), flush=True)
