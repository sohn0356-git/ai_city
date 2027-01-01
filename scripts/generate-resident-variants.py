"""Create the optional display-only resident atlas from the existing v12 art.
Requires Pillow for regeneration only; the app has no new runtime dependency.
"""
from pathlib import Path
from colorsys import rgb_to_hsv, hsv_to_rgb
from PIL import Image
ROOT = Path(__file__).resolve().parents[1]
source = Image.open(ROOT / 'public/tiles/residents-v12.png').convert('RGBA')
atlas = Image.new('RGBA', (384, 448))
# Natural garment palettes, distinct by variant group.
hues = [0.56, 0.40, 0.78, 0.96, 0.12, 0.48, 0.04, 0.65]
for i in range(168):
    template, palette = i % 21, i // 21
    x, y = (template % 5)*32, (template // 5)*32
    cell = source.crop((x, y, x+32, y+32))
    for py in range(13, 31):
        for px in range(6, 26):
            r,g,b,a = cell.getpixel((px,py))
            if not a: continue
            h,s,v = rgb_to_hsv(r/255,g/255,b/255)
            # Preserve skin, pale fabric, highlights, darkest outlines and boots.
            skin = 0.035 < h < 0.15 and r > g > b and v > .58 and s < .65
            if skin or v < .20 or s < .18 or (py >= 27 and h < .17): continue
            new_h = hues[(palette + template * 3) % len(hues)]
            new_s = min(.62, max(.27, s * .72))
            nr,ng,nb = hsv_to_rgb(new_h,new_s,v)
            cell.putpixel((px,py),(round(nr*255),round(ng*255),round(nb*255),a))
    atlas.alpha_composite(cell, ((i%12)*32,(i//12)*32))
atlas.save(ROOT/'public/tiles/resident-variants-v23.png', optimize=True)
