# nabbit-keys

A tiny helper for Nabbit's **typing effect** on OpenRGB keyboards (Settings → Lights & screens →
OpenRGB → Typing → "Everywhere, not only in Nabbit"). Without it, keys light up only while Nabbit's
window is in front.

It tells Nabbit **which key** goes down (its key code), nothing else: not what's typed, not into what,
and nothing is saved. Nabbit uses it only to light that key. It runs only while that option is on, and
quits when Nabbit does.

## Build it (once)

You need **Visual Studio 2022** (the free Community edition, with "Desktop development with C++"), the
same as for `vsthost`. In a *Developer PowerShell for VS 2022*:

```powershell
cd F:\Apps\DL\keyhook
cmake -B build -G "Visual Studio 17 2022" -A x64
cmake --build build --config Release
```

The last step copies it to `F:\Apps\DL\bin\nabbit-keys.exe`, where Nabbit finds it. Restart Nabbit.

Some antivirus programs are wary of any program that watches the keyboard. If yours stops it, allow
`nabbit-keys.exe` (it's built from the source here, which you can read: `src/main.cpp`).
