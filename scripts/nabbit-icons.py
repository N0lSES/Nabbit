# Builds the app and tray icons from the PNGs saved from scripts/nabbit-icons.html (icon-16.png …
# icon-256.png in the folder given, default: this one): src/assets/icon.png (256), icon.ico (16–256),
# tray.png (16) and tray@2x.png (32).
import os, sys
from PIL import Image
here = os.path.dirname(os.path.abspath(__file__))
src = sys.argv[1] if len(sys.argv) > 1 else here
assets = os.path.join(here, '..', 'src', 'assets')
sizes = [16, 24, 32, 48, 64, 128, 256]
ims = {s: Image.open(os.path.join(src, f'icon-{s}.png')).convert('RGBA') for s in sizes}
ims[256].save(os.path.join(assets, 'icon.png'))
ims[16].save(os.path.join(assets, 'tray.png'))
ims[32].save(os.path.join(assets, 'tray@2x.png'))
ims[256].save(os.path.join(assets, 'icon.ico'), sizes=[(s, s) for s in sizes], append_images=[ims[s] for s in sizes[:-1]])
print('icons written to', os.path.normpath(assets))
