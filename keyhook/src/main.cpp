// nabbit-keys: for Nabbit's typing effect on OpenRGB keyboards (Settings → Lights & screens → OpenRGB →
// Typing → Everywhere). Writes one line to its output for each key that goes down:
//     d <virtual-key code> <1 if it's an extended key (the number pad's Enter…), else 0>
// That's all: which key, never what's typed into what, and nothing is kept. Nabbit only lights the key.
// A held key's repeats aren't sent. It quits when Nabbit closes its input (Nabbit quits or turns it off).
#include <windows.h>
#include <cstdio>
#include <thread>

static bool down[256];
static DWORD mainThread;

static LRESULT CALLBACK onKey(int code, WPARAM wp, LPARAM lp) {
  if (code == HC_ACTION) {
    const KBDLLHOOKSTRUCT* k = reinterpret_cast<KBDLLHOOKSTRUCT*>(lp);
    const DWORD vk = k->vkCode & 0xff;
    if (wp == WM_KEYDOWN || wp == WM_SYSKEYDOWN) {
      if (!down[vk]) {
        down[vk] = true;
        std::printf("d %lu %d\n", static_cast<unsigned long>(vk), (k->flags & LLKHF_EXTENDED) ? 1 : 0);
        std::fflush(stdout);
      }
    } else if (wp == WM_KEYUP || wp == WM_SYSKEYUP) {
      down[vk] = false;
    }
  }
  return CallNextHookEx(nullptr, code, wp, lp);
}

int WINAPI wWinMain(HINSTANCE, HINSTANCE, PWSTR, int) {
  mainThread = GetCurrentThreadId();
  // Nabbit gone (its end of our input closed): quit.
  std::thread([] {
    char buf[64];
    HANDLE in = GetStdHandle(STD_INPUT_HANDLE);
    DWORD n = 0;
    while (ReadFile(in, buf, sizeof buf, &n, nullptr) && n > 0) {}
    PostThreadMessage(mainThread, WM_QUIT, 0, 0);
  }).detach();
  HHOOK hook = SetWindowsHookExW(WH_KEYBOARD_LL, onKey, GetModuleHandleW(nullptr), 0);
  if (!hook) return 1;
  MSG msg;
  while (GetMessageW(&msg, nullptr, 0, 0) > 0) { TranslateMessage(&msg); DispatchMessageW(&msg); }
  UnhookWindowsHookEx(hook);
  return 0;
}
