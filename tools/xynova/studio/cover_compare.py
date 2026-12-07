"""Assemble two reference plates from page one and Blender RGBA output."""
import json
import sys
from pathlib import Path
import numpy as np
from PIL import Image,ImageDraw,ImageFont,ImageOps
from rig import ROOT
temp=Path(sys.argv[1])
shots=json.loads(Path(__file__).with_name('cover_shots.json').read_text())
font=ImageFont.truetype('/System/Library/Fonts/STHeiti Medium.ttc',30)
for model,title in [('flex2','Flex 2   白色针织'),('prima1','Prima 1   石墨黑')]:
    # The source crop remains in the orientation printed in the manual.
    source=Image.open(temp/(model+'.png')).convert('RGB')
    scale=source.width/910
    source=source.crop(tuple(round(c*scale) for c in shots[model]['crop']))
    plate=ImageOps.mirror(Image.open(temp/(model+'-plate.png')).convert('RGBA'))
    w,h=plate.size
    t=np.clip(1-np.arange(h)[:,None]/(.52*(h-1)),0,1)
    rgb=np.array([220,220,218])+t*np.array([23,22,21])
    background=Image.fromarray(np.repeat(rgb.round().astype('uint8')[:,None,:],w,axis=1))
    background.paste(plate,mask=plate.getchannel('A'))
    page=Image.new('RGB',(2*w+2,h+72),'#F3F2EF')
    page.paste(source.resize((w,h),Image.Resampling.LANCZOS),(0,72))
    page.paste(background,(w+2,72))
    draw=ImageDraw.Draw(page)
    draw.text((24,18),title+'　｜　手册封面局部',font=font,fill='#353638')
    draw.text((w+26,18),'右手模型　｜　Blender 渲染（镜像对照）',font=font,fill='#353638')
    page.save(ROOT/'docs/xynova'/(model+'-cover-comparison.jpg'),quality=96,subsampling=0)
