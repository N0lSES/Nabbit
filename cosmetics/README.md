# Nabbit's cosmetics catalog

Approved cosmetics only. Each item is a pair of files:

- `<id>.png`: 40 × 40, the item alone (no Nabbit), drawn where it sits on him standing. Grey pixels take
  the clothes colour (the most used grey is the colour itself, darker greys shade it, lighter ones highlight
  it); any other colour stays as drawn.
- `<id>.json`: `{ "name", "slot": "hat" | "eyes" | "neck" | "body", "layer": "front" | "back", "dye": true, "author" }`

The file name is the item's id, so don't rename an item once it's out (unlocks are kept by id).
Every item is locked until unlocked (settings `cosmeticsUnlocked`); nothing in the app's window can
unlock one. Makers: see the Cosmetics kit in the Nabbit Resource Pack.
