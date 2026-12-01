# nabbit-vsthost

The small helper program that lets Nabbit's player use **VST3** effect plugins. Nabbit sends it the
music a block at a time; it runs the blocks through your plugins (in the order set in the player's
Effects panel) and sends them back. It also opens each plugin's own window.

It's a separate program on purpose: plugins are native Windows code, and if one crashes, only the
helper goes down. Nabbit notices, switches the plugins off and keeps playing.

## Build it (once)

You need **Visual Studio 2022** (the free Community edition, with "Desktop development with C++")
and **Git**. In a *Developer PowerShell for VS 2022*:

```powershell
cd F:\Apps\DL\vsthost
git clone --recursive https://github.com/steinbergmedia/vst3sdk
cmake -B build -G "Visual Studio 17 2022" -A x64
cmake --build build --config Release
```

The last step copies the program to `F:\Apps\DL\bin\nabbit-vsthost.exe`, where Nabbit finds it.
Restart Nabbit afterwards. To update the SDK later: `cd vst3sdk; git pull --recurse-submodules`, then
build again.

## What it supports

- **VST3** effects (`.vst3`), 64-bit, stereo. Plugins are found in
  `C:\Program Files\Common Files\VST3` and any folder you add in the Effects panel.
- Each plugin's own window, with its settings saved when you close the window (and restored the next
  time Nabbit starts).
- Not supported: VST2 (`.dll`) plugins (Steinberg no longer licenses the VST2 SDK, so there's no
  legitimate way to build a host for them; most plugins also come as VST3), instruments, side-chain
  inputs and surround.

## How it talks to Nabbit

Frames over stdin / stdout: `u32 "NBX1"`, `u32 type`, `u32 length`, then the payload.
Type 1 is a command (tab-separated text) to the host, or a JSON answer / event from it; type 2 is
audio (`u32 seq`, `u32 frames`, then the left and right samples as 32-bit floats). See the top of
`src/main.cpp`.

The VST3 SDK is © Steinberg Media Technologies, MIT licence. VST is a registered trademark of
Steinberg Media Technologies GmbH.
