# Nabbit, 16×16 pixel art: the app icon, tray icon and the mascot's moods.
from PIL import Image
PAL = {'k': '#26212c', 'w': '#f6f5f0', 's': '#d5d7dc', 'r': '#ff2a1f', 'R': '#c2160f', 'g': '#5d5766', 'h': '#0f0d12', 'p': '#ff8a80'}
BODY = [
  "....kk....kk....",
  "...kwwk..kwwk...",
  "...kwsk..kwsk...",
  "...kwsk..kwsk...",
  "...kwsk..kwsk...",
  "..kkwwkkkkwwkk..",
  ".kwwwwwwwwwwwwk.",
  ".kwwwkwwwwkwwsk.",
  ".kwwwkwwwwkwwsk.",
  ".kwwwwwwwwwwwsk.",
  "..kwwwwwwwwwsk..",
  "..krrrrrrrrrrk..",
  "..kRRRRRRrrRRk..",
]
HOLE = [
  "..gggggggggggg..",
  ".hhhhhhhhhhhhhh.",
  "..hhhhhhhhhhhh..",
]
def face(mood):
    b = [list(r) for r in BODY]
    def put(x, y, c): b[y][x] = c
    if mood in ('dance', 'cheer'):   # happy eyes: ^ ^
        for x in (5, 10): put(x, 7, 'w'); put(x, 8, 'w')
        for x, y in ((4, 8), (5, 7), (6, 8), (9, 8), (10, 7), (11, 8)): put(x, y, 'k')
    if mood == 'cheer':              # open mouth
        put(7, 9, 'k'); put(8, 9, 'k')
    if mood == 'sleep':              # closed eyes
        for x in (5, 10): put(x, 7, 'w')
        for x in (4, 5, 9, 10): put(x, 8, 'k')
    if mood in ('dance', 'cheer'):   # blush
        put(3, 9, 'p'); put(12, 9, 'p')
    return [''.join(r) for r in b]
def grid(mood='peek'):
    return face(mood) + HOLE
def png(rows, scale, pad=0):
    w, hgt = len(rows[0]), len(rows)
    im = Image.new('RGBA', (w * scale + pad * 2, hgt * scale + pad * 2), (0, 0, 0, 0))
    px = im.load()
    for y, row in enumerate(rows):
        for x, c in enumerate(row):
            if c == '.': continue
            col = PAL[c]; rgba = tuple(int(col[i:i + 2], 16) for i in (1, 3, 5)) + (255,)
            for dy in range(scale):
                for dx in range(scale):
                    px[pad + x * scale + dx, pad + y * scale + dy] = rgba
    return im
def svg_rects(rows, cell, ox=0, oy=0):
    out = []
    for y, row in enumerate(rows):
        x = 0
        while x < len(row):
            c = row[x]
            if c == '.': x += 1; continue
            x2 = x
            while x2 + 1 < len(row) and row[x2 + 1] == c: x2 += 1
            out.append(f'<rect x="{ox + x * cell}" y="{oy + y * cell}" width="{(x2 - x + 1) * cell}" height="{cell}" fill="{PAL[c]}"/>')
            x = x2 + 1
    return ''.join(out)
