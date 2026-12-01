Nabbit's Discord app (for Settings -> Discord, "Listening to Nabbit")

1. https://discord.com/developers/applications -> New Application, named "Nabbit"
   (that name is what Discord shows after "Listening to"). Give it src/assets/icon.png as its icon.
2. Its Application ID is built in (DISCORD_APP_ID in main.js: 1575729957387116544). Settings -> Discord
   can use another app instead.
3. Rich Presence -> Art Assets: upload the eight PNGs in this folder, keeping their names
   (nabbit_ff2a1f ... nabbit_ff3fa4). They're the ready-made Nabbits, one per accent colour, used
   when Share links are off. Discord can take a few minutes to show new assets.

The PNGs are made from src/nabbit-pet.js (NabbitArt.draw, 512 px on #141218).
