// nabbit-vsthost: Nabbit's VST3 plugin host. Nabbit's player sends it blocks of audio; it runs them
// through the loaded effects in order and sends them back. It also opens each plugin's own window.
//
// Talks to Nabbit (main.js) over stdin / stdout in frames: u32 magic "NBX1", u32 type, u32 length,
// then the payload (all little-endian).
//   type 1 (to the host): a command, tab-separated UTF-8 text
//     init   <sampleRate> <maxBlock> <Nabbit's window handle>
//     load   <req> <id> <path> <componentState base64> <controllerState base64>
//     unload <id>
//     order  <id,id,...>            (the plugins that are on, in order)
//     editor <id>                   (open or bring forward the plugin's window)
//     state  <req> <id>
//     quit
//   type 1 (from the host): one JSON object
//     {"re":req,"ok":true,...} answers; {"ev":"state",...} when a plugin window closes; {"ev":"log",...}
//   type 2 (both ways): u32 seq, u32 frames, float left[frames], float right[frames]
//
// Audio runs on the reading thread; plugin windows, loading and unloading on the main (window) thread.
// Written for Nabbit against the VST3 SDK's hosting helpers (MIT licence).

#define NOMINMAX
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <ole2.h> // OleInitialize (left out by WIN32_LEAN_AND_MEAN)

#include <algorithm>
#include <atomic>
#include <cstdio>
#include <cstdint>
#include <cmath>
#include <cstring>
#include <map>
#include <memory>
#include <mutex>
#include <sstream>
#include <string>
#include <thread>
#include <vector>

#include "pluginterfaces/base/funknown.h"
#include "pluginterfaces/gui/iplugview.h"
#include "pluginterfaces/vst/ivstaudioprocessor.h"
#include "pluginterfaces/vst/ivstcomponent.h"
#include "pluginterfaces/vst/ivsteditcontroller.h"
#include "pluginterfaces/vst/ivstprocesscontext.h"
#include "public.sdk/source/common/memorystream.h"
#include "public.sdk/source/vst/hosting/hostclasses.h"
#include "public.sdk/source/vst/hosting/module.h"
#include "public.sdk/source/vst/hosting/parameterchanges.h"
#include "public.sdk/source/vst/hosting/plugprovider.h" // PluginContextFactory
#include "pluginterfaces/vst/ivstmessage.h"
#include "public.sdk/source/vst/hosting/processdata.h"

using namespace Steinberg;
using namespace Steinberg::Vst;

static const uint32_t MAGIC = 0x3158424E; // "NBX1"
static const UINT WM_COMMAND_TEXT = WM_APP + 1;
static const UINT WM_QUIT_HOST = WM_APP + 3;
// Everything for the window thread goes to a hidden message window, not to the thread itself: thread
// messages are lost while a window is being moved or clicked (Windows runs its own message loop then),
// window messages and timers aren't.
static HWND gMsgWnd = nullptr;
static DWORD gUiThread = 0;
static double gRate = 48000;
static int32 gMaxBlock = 4096;
static HWND gOwner = nullptr; // Nabbit's window: the plugins' windows belong to it, so they stay above it

// ---------- Output to Nabbit ----------
static std::mutex gOutMx;
static void writeAll(const void* p, DWORD n) {
	HANDLE h = GetStdHandle(STD_OUTPUT_HANDLE);
	const char* c = static_cast<const char*>(p);
	while (n) {
		DWORD w = 0;
		if (!WriteFile(h, c, n, &w, nullptr) || !w) return;
		c += w;
		n -= w;
	}
}
static void sendFrame(uint32_t type, const void* data, uint32_t len) {
	std::lock_guard<std::mutex> l(gOutMx);
	uint32_t head[3] = {MAGIC, type, len};
	writeAll(head, sizeof head);
	if (len) writeAll(data, len);
}
static std::string jsonStr(const std::string& s) {
	std::string o = "\"";
	for (unsigned char c : s) {
		if (c == '"' || c == '\\') { o += '\\'; o += char(c); }
		else if (c == '\n') o += "\\n";
		else if (c == '\r') o += "\\r";
		else if (c == '\t') o += "\\t";
		else if (c < 0x20) { char b[8]; snprintf(b, sizeof b, "\\u%04x", c); o += b; }
		else o += char(c);
	}
	return o + "\"";
}
static void sendJson(const std::string& json) { sendFrame(1, json.data(), uint32_t(json.size())); }
static void logMsg(const std::string& m) { sendJson("{\"ev\":\"log\",\"msg\":" + jsonStr(m) + "}"); }

// ---------- Base64 (plugin states) ----------
static const char* B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
static std::string b64enc(const char* d, size_t n) {
	std::string o;
	o.reserve((n + 2) / 3 * 4);
	for (size_t i = 0; i < n; i += 3) {
		uint32_t v = uint8_t(d[i]) << 16 | (i + 1 < n ? uint8_t(d[i + 1]) << 8 : 0) | (i + 2 < n ? uint8_t(d[i + 2]) : 0);
		o += B64[v >> 18 & 63];
		o += B64[v >> 12 & 63];
		o += i + 1 < n ? B64[v >> 6 & 63] : '=';
		o += i + 2 < n ? B64[v & 63] : '=';
	}
	return o;
}
static std::vector<char> b64dec(const std::string& s) {
	std::vector<char> o;
	uint32_t v = 0;
	int bits = 0;
	for (char c : s) {
		const char* p = strchr(B64, c);
		if (!p || !c) continue;
		v = v << 6 | uint32_t(p - B64);
		bits += 6;
		if (bits >= 8) { bits -= 8; o.push_back(char(v >> bits & 0xFF)); }
	}
	return o;
}
static std::wstring wide(const std::string& s) {
	int n = MultiByteToWideChar(CP_UTF8, 0, s.c_str(), -1, nullptr, 0);
	std::wstring w(n > 0 ? n - 1 : 0, L'\0');
	if (n > 1) MultiByteToWideChar(CP_UTF8, 0, s.c_str(), -1, &w[0], n);
	return w;
}

// ---------- Plugins ----------
struct Plugin;
// The plugin's controller reports knob moves here; they reach the processor with the next block.
struct Handler : public IComponentHandler {
	Plugin* p = nullptr;
	tresult PLUGIN_API beginEdit(ParamID) override { return kResultOk; }
	tresult PLUGIN_API performEdit(ParamID id, ParamValue v) override;
	tresult PLUGIN_API endEdit(ParamID) override;
	tresult PLUGIN_API restartComponent(int32) override; // e.g. a preset loaded in the plugin's window
	tresult PLUGIN_API queryInterface(const TUID _iid, void** obj) override {
		QUERY_INTERFACE(_iid, obj, FUnknown::iid, IComponentHandler)
		QUERY_INTERFACE(_iid, obj, IComponentHandler::iid, IComponentHandler)
		*obj = nullptr;
		return kNoInterface;
	}
	uint32 PLUGIN_API addRef() override { return 1000; }
	uint32 PLUGIN_API release() override { return 1000; }
};
// The plugin's window asks to change size here.
struct Frame : public IPlugFrame {
	Plugin* p = nullptr;
	tresult PLUGIN_API resizeView(IPlugView* view, ViewRect* r) override;
	tresult PLUGIN_API queryInterface(const TUID _iid, void** obj) override {
		QUERY_INTERFACE(_iid, obj, FUnknown::iid, IPlugFrame)
		QUERY_INTERFACE(_iid, obj, IPlugFrame::iid, IPlugFrame)
		*obj = nullptr;
		return kNoInterface;
	}
	uint32 PLUGIN_API addRef() override { return 1000; }
	uint32 PLUGIN_API release() override { return 1000; }
};

// The link between a plugin's processor and its controller (its window). Messages sent from the audio
// thread (an analyser's data, meters) are queued and delivered on the window thread, where the
// controller expects them; the SDK's own proxy drops them instead.
struct QueuedConnection;
static std::mutex gMsgMx;
static std::vector<std::pair<IPtr<IConnectionPoint>, IPtr<IMessage>>> gMsgs;
// After each block the window thread is asked to deliver (a window message, so never lost); a timer
// catches up as well. The plugins' windows get their analyser data as often as audio arrives.
static const UINT WM_FLUSH = WM_APP + 2;
static std::atomic<bool> gFlushPosted{false};
static void postFlush() { if (gMsgWnd && !gFlushPosted.exchange(true)) PostMessageW(gMsgWnd, WM_FLUSH, 0, 0); }
struct QueuedConnection : public IConnectionPoint {
	std::atomic<uint32> refs{1};
	IPtr<IConnectionPoint> dst;
	explicit QueuedConnection(IConnectionPoint* to) : dst(to) {}
	virtual ~QueuedConnection() = default;
	tresult PLUGIN_API connect(IConnectionPoint*) override { return kResultTrue; }
	tresult PLUGIN_API disconnect(IConnectionPoint*) override { return kResultTrue; }
	tresult PLUGIN_API notify(IMessage* m) override {
		if (!dst || !m) return kResultFalse;
		if (GetCurrentThreadId() == gUiThread) return dst->notify(m);
		{
			std::lock_guard<std::mutex> l(gMsgMx);
			if (gMsgs.size() < 4096) gMsgs.emplace_back(dst, IPtr<IMessage>(m));
		}
		postFlush();
		return kResultOk;
	}
	tresult PLUGIN_API queryInterface(const TUID _iid, void** obj) override {
		QUERY_INTERFACE(_iid, obj, FUnknown::iid, IConnectionPoint)
		QUERY_INTERFACE(_iid, obj, IConnectionPoint::iid, IConnectionPoint)
		*obj = nullptr;
		return kNoInterface;
	}
	uint32 PLUGIN_API addRef() override { return ++refs; }
	uint32 PLUGIN_API release() override { uint32 r = --refs; if (!r) delete this; return r; }
};

struct Plugin {
	int id = 0;
	std::string name, vendor;
	VST3::Hosting::Module::Ptr module;
	bool separateController = false;
	IPtr<IConnectionPoint> compCP, ctrlCP;
	IPtr<QueuedConnection> toCtrl, toComp;
	ParameterChanges outParams; // meters and other values the processor reports back
	std::mutex outMx;
	std::vector<std::pair<ParamID, ParamValue>> outPending;
	int64 samplePos = 0;
	IPtr<IComponent> component;
	IPtr<IEditController> controller;
	IPtr<IAudioProcessor> processor;
	HostProcessData data;
	ParameterChanges params;
	std::mutex paramMx;
	std::vector<std::pair<ParamID, ParamValue>> pending;
	Handler handler;
	Frame frame;
	IPtr<IPlugView> view;
	HWND hwnd = nullptr;
	int32 inCh = 0, outCh = 0;
	// What it's doing, reported to Nabbit about once a second: blocks run, the last result, levels.
	uint32_t blocks = 0;
	// When its settings last changed (0: saved). Reported to Nabbit once they've been still for a moment.
	std::atomic<ULONGLONG> dirtyAt{0};
	tresult lastResult = kResultOk;
	float peakIn = 0, peakOut = 0;
};
tresult PLUGIN_API Handler::performEdit(ParamID id, ParamValue v) {
	std::lock_guard<std::mutex> l(p->paramMx);
	p->pending.emplace_back(id, v);
	p->dirtyAt = GetTickCount64();
	return kResultOk;
}
tresult PLUGIN_API Handler::endEdit(ParamID) { p->dirtyAt = GetTickCount64(); return kResultOk; }
tresult PLUGIN_API Handler::restartComponent(int32) { p->dirtyAt = GetTickCount64(); return kResultOk; }

static std::mutex gChainMx; // held while audio runs, and while plugins are added or removed
static std::map<int, std::unique_ptr<Plugin>> gPlugins;
static std::vector<int> gOrder;

static HostApplication* gHostApp = nullptr;

static std::string stateOf(Plugin& p, bool controllerState) {
	IPtr<MemoryStream> s = owned(new MemoryStream());
	tresult r = controllerState ? (p.controller ? p.controller->getState(s) : kResultFalse) : p.component->getState(s);
	if (r != kResultOk) return "";
	return b64enc(s->getData(), size_t(s->getSize()));
}
static std::string stateJson(Plugin& p) {
	return "\"comp\":" + jsonStr(stateOf(p, false)) + ",\"ctrl\":" + jsonStr(stateOf(p, true));
}

// ---------- Plugin windows ----------
static void fitWindow(HWND hwnd, int w, int h) {
	RECT r{0, 0, w, h};
	DWORD style = DWORD(GetWindowLongPtrW(hwnd, GWL_STYLE)), ex = DWORD(GetWindowLongPtrW(hwnd, GWL_EXSTYLE));
	AdjustWindowRectEx(&r, style, FALSE, ex);
	SetWindowPos(hwnd, nullptr, 0, 0, r.right - r.left, r.bottom - r.top, SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE);
}
tresult PLUGIN_API Frame::resizeView(IPlugView* view, ViewRect* r) {
	if (!p->hwnd || !r) return kInvalidArgument;
	fitWindow(p->hwnd, r->getWidth(), r->getHeight());
	view->onSize(r);
	return kResultOk;
}
static void closeEditor(Plugin& p, bool tellNabbit) {
	if (p.view) { p.view->setFrame(nullptr); p.view->removed(); p.view = nullptr; }
	if (p.hwnd) { HWND h = p.hwnd; p.hwnd = nullptr; DestroyWindow(h); }
	if (tellNabbit) sendJson("{\"ev\":\"state\",\"id\":" + std::to_string(p.id) + "," + stateJson(p) + "}");
}
static LRESULT CALLBACK editorProc(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp) {
	auto* p = reinterpret_cast<Plugin*>(GetWindowLongPtrW(hwnd, GWLP_USERDATA));
	switch (msg) {
	case WM_SIZE:
		if (p && p->view) {
			ViewRect r(0, 0, LOWORD(lp), HIWORD(lp));
			p->view->onSize(&r);
		}
		return 0;
	case WM_CLOSE:
		if (p) closeEditor(*p, true);
		else DestroyWindow(hwnd);
		return 0;
	}
	return DefWindowProcW(hwnd, msg, wp, lp);
}
static void openEditor(Plugin& p) {
	if (p.hwnd) { ShowWindow(p.hwnd, SW_SHOWNORMAL); SetForegroundWindow(p.hwnd); return; }
	if (!p.controller) return;
	IPtr<IPlugView> view = owned(p.controller->createView(ViewType::kEditor));
	if (!view || view->isPlatformTypeSupported(kPlatformTypeHWND) != kResultTrue) { logMsg(p.name + " has no window of its own."); return; }
	ViewRect size;
	if (view->getSize(&size) != kResultOk || size.getWidth() <= 0) size = ViewRect(0, 0, 640, 400);
	DWORD style = WS_OVERLAPPED | WS_CAPTION | WS_SYSMENU | WS_MINIMIZEBOX | WS_CLIPCHILDREN;
	if (view->canResize() == kResultTrue) style |= WS_THICKFRAME | WS_MAXIMIZEBOX;
	RECT r{0, 0, size.getWidth(), size.getHeight()};
	AdjustWindowRectEx(&r, style, FALSE, 0);
	std::wstring title = wide(p.name + " \xE2\x80\x94 Nabbit");
	// Owned by Nabbit's window: always above it, minimised and restored with it.
	HWND owner = gOwner && IsWindow(gOwner) ? gOwner : nullptr;
	HWND hwnd = CreateWindowExW(0, L"NabbitVstEditor", title.c_str(), style, CW_USEDEFAULT, CW_USEDEFAULT, r.right - r.left, r.bottom - r.top,
	                            owner, nullptr, GetModuleHandleW(nullptr), nullptr);
	if (!hwnd) return;
	SetWindowLongPtrW(hwnd, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(&p));
	p.hwnd = hwnd;
	p.view = view;
	p.frame.p = &p;
	view->setFrame(&p.frame);
	if (view->attached(hwnd, kPlatformTypeHWND) != kResultOk) { logMsg(p.name + "'s window couldn't open."); closeEditor(p, false); return; }
	ShowWindow(hwnd, SW_SHOWNORMAL);
	SetForegroundWindow(hwnd);
}

// ---------- Loading ----------
static std::string loadPlugin(int id, const std::string& path, const std::string& comp64, const std::string& ctrl64, Plugin*& out) {
	std::string err;
	auto module = VST3::Hosting::Module::create(path, err);
	if (!module) return err.empty() ? "Couldn't open the plugin." : err;
	const auto& factory = module->getFactory();
	factory.setHostContext(gHostApp);
	VST3::Hosting::ClassInfo pick;
	bool found = false;
	for (const auto& ci : factory.classInfos()) {
		if (ci.category() != kVstAudioEffectClass) continue;
		if (ci.subCategoriesString().find("Instrument") != std::string::npos) continue;
		pick = ci;
		found = true;
		break;
	}
	if (!found) return "No audio effect in this file (instruments aren't supported).";
	auto p = std::make_unique<Plugin>();
	p->id = id;
	p->name = pick.name();
	p->vendor = pick.vendor();
	p->module = module;
	// The processor (component) and its controller, created and joined here.
	p->component = factory.createInstance<IComponent>(pick.ID());
	if (!p->component || p->component->initialize(gHostApp) != kResultOk) return "The plugin wouldn't start.";
	TUID cid;
	if (p->component->getControllerClassId(cid) == kResultTrue) {
		p->controller = factory.createInstance<IEditController>(VST3::UID::fromTUID(cid));
		if (p->controller) {
			if (p->controller->initialize(gHostApp) == kResultOk) p->separateController = true;
			else p->controller = nullptr;
		}
	}
	if (!p->controller) { FUnknownPtr<IEditController> single(p->component); if (single) p->controller = single; }
	if (p->separateController) {
		p->compCP = FUnknownPtr<IConnectionPoint>(p->component);
		p->ctrlCP = FUnknownPtr<IConnectionPoint>(p->controller);
		if (p->compCP && p->ctrlCP) {
			p->toCtrl = owned(new QueuedConnection(p->ctrlCP));
			p->toComp = owned(new QueuedConnection(p->compCP));
			p->compCP->connect(p->toCtrl);
			p->ctrlCP->connect(p->toComp);
		}
		// The controller starts from the processor's settings.
		IPtr<MemoryStream> s = owned(new MemoryStream());
		if (p->component->getState(s) == kResultOk) { s->seek(0, IBStream::kIBSeekSet, nullptr); p->controller->setComponentState(s); }
	}
	p->processor = FUnknownPtr<IAudioProcessor>(p->component);
	if (!p->processor) return "Not an audio effect.";
	if (p->component->getBusCount(kAudio, kInput) < 1 || p->component->getBusCount(kAudio, kOutput) < 1) return "This plugin has no audio input (instruments aren't supported).";

	// Stereo in, stereo out (else whatever the plugin insists on).
	SpeakerArrangement st = SpeakerArr::kStereo;
	SpeakerArrangement ins = st, outs = st;
	if (p->processor->setBusArrangements(&ins, 1, &outs, 1) != kResultTrue) {
		p->processor->getBusArrangement(kInput, 0, ins);
		p->processor->getBusArrangement(kOutput, 0, outs);
	}
	p->inCh = SpeakerArr::getChannelCount(ins);
	p->outCh = SpeakerArr::getChannelCount(outs);
	p->component->activateBus(kAudio, kInput, 0, true);
	p->component->activateBus(kAudio, kOutput, 0, true);

	// Saved settings
	if (!comp64.empty()) {
		auto bytes = b64dec(comp64);
		IPtr<MemoryStream> s = owned(new MemoryStream(bytes.data(), TSize(bytes.size())));
		if (p->component->setState(s) == kResultOk && p->controller) {
			s->seek(0, IBStream::kIBSeekSet, nullptr);
			p->controller->setComponentState(s);
		}
	}
	if (!ctrl64.empty() && p->controller) {
		auto bytes = b64dec(ctrl64);
		IPtr<MemoryStream> s = owned(new MemoryStream(bytes.data(), TSize(bytes.size())));
		p->controller->setState(s);
	}

	ProcessSetup setup{kRealtime, kSample32, gMaxBlock, gRate};
	if (p->processor->setupProcessing(setup) != kResultOk) return "The plugin can't run at this sample rate.";
	p->data.prepare(*p->component, gMaxBlock, kSample32);
	p->params.setMaxParameters(p->controller ? std::max<int32>(64, p->controller->getParameterCount()) : 64);
	p->outParams.setMaxParameters(p->controller ? std::max<int32>(64, p->controller->getParameterCount()) : 64);
	if (p->component->setActive(true) != kResultOk) return "The plugin wouldn't switch on.";
	p->processor->setProcessing(true);
	p->handler.p = p.get();
	if (p->controller) p->controller->setComponentHandler(&p->handler);

	std::lock_guard<std::mutex> l(gChainMx);
	out = p.get();
	gPlugins[id] = std::move(p);
	return "";
}
static void unloadPlugin(int id) {
	std::unique_ptr<Plugin> p;
	{
		std::lock_guard<std::mutex> l(gChainMx);
		auto it = gPlugins.find(id);
		if (it == gPlugins.end()) return;
		p = std::move(it->second);
		gPlugins.erase(it);
		gOrder.erase(std::remove(gOrder.begin(), gOrder.end(), id), gOrder.end());
	}
	closeEditor(*p, false);
	{
		std::lock_guard<std::mutex> l(gMsgMx); // nothing queued may reach it after this
		gMsgs.erase(std::remove_if(gMsgs.begin(), gMsgs.end(), [&](auto& e) { return e.first.get() == p->compCP.get() || e.first.get() == p->ctrlCP.get(); }), gMsgs.end());
	}
	if (p->controller) p->controller->setComponentHandler(nullptr);
	p->processor->setProcessing(false);
	p->component->setActive(false);
	if (p->compCP && p->toCtrl) p->compCP->disconnect(p->toCtrl);
	if (p->ctrlCP && p->toComp) p->ctrlCP->disconnect(p->toComp);
	p->toCtrl = nullptr; p->toComp = nullptr; p->compCP = nullptr; p->ctrlCP = nullptr;
	p->data.unprepare();
	p->processor = nullptr;
	if (p->controller && p->separateController) p->controller->terminate();
	p->controller = nullptr;
	p->component->terminate();
	p->component = nullptr;
	p->module = nullptr;
}

// ---------- Audio ----------
static float peakOf(const float* L, const float* R, int32 n) {
	float pk = 0;
	for (int32 i = 0; i < n; i++) { float a = fabsf(L[i]), b = fabsf(R[i]); if (a > pk) pk = a; if (b > pk) pk = b; }
	return pk;
}
static ULONGLONG gReportAt = 0;
static void report() {
	std::string j = "{\"ev\":\"proc\",\"order\":" + std::to_string(gOrder.size()) + ",\"plugins\":[";
	bool first = true;
	for (int id : gOrder) {
		auto it = gPlugins.find(id);
		if (it == gPlugins.end()) continue;
		Plugin& p = *it->second;
		if (!first) j += ",";
		first = false;
		char b[200];
		snprintf(b, sizeof b, "{\"id\":%d,\"blocks\":%u,\"res\":%d,\"in\":%.6f,\"out\":%.6f,\"inCh\":%d,\"outCh\":%d}",
		         p.id, p.blocks, int(p.lastResult), p.peakIn, p.peakOut, int(p.data.numInputs > 0 ? p.data.inputs[0].numChannels : 0), int(p.data.numOutputs > 0 ? p.data.outputs[0].numChannels : 0));
		j += b;
		p.blocks = 0;
		p.peakIn = p.peakOut = 0;
	}
	j += "]}";
	sendJson(j);
}
static void processBlock(float* L, float* R, int32 n) {
	std::lock_guard<std::mutex> l(gChainMx);
	ULONGLONG now = GetTickCount64();
	if (now - gReportAt >= 1000) { gReportAt = now; report(); }
	for (int id : gOrder) {
		auto it = gPlugins.find(id);
		if (it == gPlugins.end()) continue;
		Plugin& p = *it->second;
		auto& d = p.data;
		if (d.numInputs < 1 || d.numOutputs < 1 || !d.inputs[0].channelBuffers32 || !d.outputs[0].channelBuffers32) continue;
		for (int32 c = 0; c < d.inputs[0].numChannels; c++) memcpy(d.inputs[0].channelBuffers32[c], c == 0 ? L : R, sizeof(float) * n);
		p.params.clearQueue();
		{
			std::lock_guard<std::mutex> pl(p.paramMx);
			for (auto& e : p.pending) {
				int32 qi = 0, pi = 0;
				if (IParamValueQueue* q = p.params.addParameterData(e.first, qi)) q->addPoint(0, e.second, pi);
			}
			p.pending.clear();
		}
		// A running transport: some plugins' analysers and meters only move while time moves on.
		ProcessContext ctx{};
		ctx.sampleRate = gRate;
		ctx.state = ProcessContext::kPlaying | ProcessContext::kSystemTimeValid | ProcessContext::kContTimeValid | ProcessContext::kTempoValid | ProcessContext::kTimeSigValid;
		ctx.projectTimeSamples = p.samplePos;
		ctx.continousTimeSamples = p.samplePos;
		ctx.tempo = 120;
		ctx.timeSigNumerator = 4;
		ctx.timeSigDenominator = 4;
		{ LARGE_INTEGER f, c; QueryPerformanceFrequency(&f); QueryPerformanceCounter(&c); ctx.systemTime = int64(double(c.QuadPart) * 1e9 / double(f.QuadPart)); }
		p.samplePos += n;
		p.outParams.clearQueue();
		d.numSamples = n;
		d.inputParameterChanges = &p.params;
		d.outputParameterChanges = &p.outParams;
		d.processContext = &ctx;
		p.peakIn = std::max(p.peakIn, peakOf(L, R, n));
		p.lastResult = p.processor->process(d);
		p.blocks++;
		// Values the processor reported (meters …): their latest value goes to the controller on the window thread.
		if (p.controller && p.outParams.getParameterCount() > 0) {
			std::lock_guard<std::mutex> ol(p.outMx);
			for (int32 i = 0; i < p.outParams.getParameterCount(); i++) {
				IParamValueQueue* q = p.outParams.getParameterData(i);
				int32 pts = q ? q->getPointCount() : 0;
				int32 off = 0;
				ParamValue v = 0;
				if (pts > 0 && q->getPoint(pts - 1, off, v) == kResultOk) p.outPending.emplace_back(q->getParameterId(), v);
			}
			postFlush();
		}
		if (p.lastResult != kResultOk) continue;
		int32 oc = d.outputs[0].numChannels;
		if (oc >= 1) memcpy(L, d.outputs[0].channelBuffers32[0], sizeof(float) * n);
		if (oc >= 2) memcpy(R, d.outputs[0].channelBuffers32[1], sizeof(float) * n);
		else if (oc == 1) memcpy(R, L, sizeof(float) * n);
		p.peakOut = std::max(p.peakOut, peakOf(L, R, n));
	}
}

// ---------- Commands (on the window thread) ----------
static std::vector<std::string> split(const std::string& s, char c) {
	std::vector<std::string> o;
	std::string cur;
	for (char ch : s) { if (ch == c) { o.push_back(cur); cur.clear(); } else cur += ch; }
	o.push_back(cur);
	return o;
}
static void runCommand(const std::string& text) {
	auto f = split(text, '\t');
	const std::string& cmd = f[0];
	auto num = [&](size_t i) { return i < f.size() ? atoi(f[i].c_str()) : 0; };
	auto str = [&](size_t i) { return i < f.size() ? f[i] : std::string(); };
	if (cmd == "init") {
		gRate = f.size() > 1 ? atof(f[1].c_str()) : 48000;
		gMaxBlock = std::max(64, num(2));
		HWND owner = reinterpret_cast<HWND>(static_cast<uintptr_t>(_strtoui64(str(3).c_str(), nullptr, 10)));
		gOwner = owner && IsWindow(owner) ? owner : nullptr;
		for (auto& kv : gPlugins) if (kv.second->hwnd) SetWindowLongPtrW(kv.second->hwnd, GWLP_HWNDPARENT, reinterpret_cast<LONG_PTR>(gOwner));
	} else if (cmd == "load") {
		const std::string req = str(1);
		Plugin* p = nullptr;
		std::string err;
		try { err = loadPlugin(num(2), str(3), str(4), str(5), p); } catch (...) { err = "The plugin crashed while loading."; }
		if (!err.empty() || !p) { sendJson("{\"re\":" + req + ",\"ok\":false,\"error\":" + jsonStr(err) + "}"); return; }
		bool hasEditor = false;
		if (p->controller) {
			IPtr<IPlugView> v = owned(p->controller->createView(ViewType::kEditor));
			hasEditor = v && v->isPlatformTypeSupported(kPlatformTypeHWND) == kResultTrue;
		}
		sendJson("{\"re\":" + req + ",\"ok\":true,\"name\":" + jsonStr(p->name) + ",\"vendor\":" + jsonStr(p->vendor) + ",\"editor\":" + (hasEditor ? "true" : "false") + "}");
	} else if (cmd == "unload") {
		unloadPlugin(num(1));
	} else if (cmd == "order") {
		std::vector<int> o;
		for (auto& s : split(str(1), ',')) if (!s.empty()) o.push_back(atoi(s.c_str()));
		std::lock_guard<std::mutex> l(gChainMx);
		gOrder = o;
	} else if (cmd == "editor") {
		auto it = gPlugins.find(num(1));
		if (it != gPlugins.end()) openEditor(*it->second);
	} else if (cmd == "state") {
		const std::string req = str(1);
		auto it = gPlugins.find(num(2));
		if (it == gPlugins.end()) { sendJson("{\"re\":" + req + ",\"ok\":false}"); return; }
		sendJson("{\"re\":" + req + ",\"ok\":true," + stateJson(*it->second) + "}");
	} else if (cmd == "quit") {
		PostQuitMessage(0);
	}
}

// ---------- Reading from Nabbit (its own thread) ----------
static bool readAll(void* p, DWORD n) {
	HANDLE h = GetStdHandle(STD_INPUT_HANDLE);
	char* c = static_cast<char*>(p);
	while (n) {
		DWORD r = 0;
		if (!ReadFile(h, c, n, &r, nullptr) || !r) return false;
		c += r;
		n -= r;
	}
	return true;
}
static void reader() {
	std::vector<char> buf;
	std::vector<float> L, R;
	for (;;) {
		uint32_t head[3];
		if (!readAll(head, sizeof head) || head[0] != MAGIC || head[2] > 64u * 1024 * 1024) break;
		buf.resize(head[2]);
		if (head[2] && !readAll(buf.data(), head[2])) break;
		if (head[1] == 1) {
			auto* text = new std::string(buf.begin(), buf.end());
			if (!PostMessageW(gMsgWnd, WM_COMMAND_TEXT, 0, reinterpret_cast<LPARAM>(text))) delete text;
		} else if (head[1] == 2 && head[2] >= 8) {
			uint32_t seq, n;
			memcpy(&seq, buf.data(), 4);
			memcpy(&n, buf.data() + 4, 4);
			if (n > uint32_t(gMaxBlock) || head[2] < 8 + 8 * n) continue;
			L.assign(reinterpret_cast<float*>(buf.data() + 8), reinterpret_cast<float*>(buf.data() + 8) + n);
			R.assign(reinterpret_cast<float*>(buf.data() + 8 + 4 * n), reinterpret_cast<float*>(buf.data() + 8 + 4 * n) + n);
			try { processBlock(L.data(), R.data(), int32(n)); } catch (...) { /* send it back as it came */ }
			memcpy(buf.data() + 8, L.data(), 4 * n);
			memcpy(buf.data() + 8 + 4 * n, R.data(), 4 * n);
			sendFrame(2, buf.data(), 8 + 8 * n);
		}
	}
	PostMessageW(gMsgWnd, WM_QUIT_HOST, 0, 0); // Nabbit closed the pipe
}

// What the audio thread queued for the plugins' windows: messages (analysers) and reported values (meters).
static void flushToControllers() {
	std::vector<std::pair<IPtr<IConnectionPoint>, IPtr<IMessage>>> msgs;
	{ std::lock_guard<std::mutex> l(gMsgMx); msgs.swap(gMsgs); }
	for (auto& e : msgs) e.first->notify(e.second);
	for (auto& kv : gPlugins) {
		Plugin& p = *kv.second;
		std::vector<std::pair<ParamID, ParamValue>> vals;
		{ std::lock_guard<std::mutex> l(p.outMx); vals.swap(p.outPending); }
		if (p.controller) for (auto& v : vals) p.controller->setParamNormalized(v.first, v.second);
	}
}
static LRESULT CALLBACK msgProc(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp) {
	if (msg == WM_FLUSH || (msg == WM_TIMER && wp == 1)) {
		gFlushPosted = false;
		flushToControllers();
		// Settings changed in a plugin's window and then left alone for 0.8 s: sent to Nabbit to keep.
		if (msg == WM_TIMER) {
			ULONGLONG now = GetTickCount64();
			for (auto& kv : gPlugins) {
				Plugin& p = *kv.second;
				ULONGLONG at = p.dirtyAt;
				if (at && now - at > 800) { p.dirtyAt = 0; sendJson("{\"ev\":\"state\",\"id\":" + std::to_string(p.id) + "," + stateJson(p) + "}"); }
			}
		}
		return 0;
	}
	if (msg == WM_COMMAND_TEXT) {
		std::unique_ptr<std::string> text(reinterpret_cast<std::string*>(lp));
		try { runCommand(*text); } catch (...) { logMsg("A plugin command failed."); }
		return 0;
	}
	if (msg == WM_QUIT_HOST) { PostQuitMessage(0); return 0; }
	return DefWindowProcW(hwnd, msg, wp, lp);
}

int main() {
	// Sharp plugin windows on high-DPI screens (Windows 10 1703+).
	using SetCtx = BOOL(WINAPI*)(HANDLE);
	if (auto f = reinterpret_cast<SetCtx>(GetProcAddress(GetModuleHandleW(L"user32.dll"), "SetProcessDpiAwarenessContext")))
		f(reinterpret_cast<HANDLE>(-4)); // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2
	OleInitialize(nullptr);
	gUiThread = GetCurrentThreadId();
	MSG msg;

	WNDCLASSEXW wc{sizeof wc};
	wc.lpfnWndProc = editorProc;
	wc.hInstance = GetModuleHandleW(nullptr);
	wc.hCursor = LoadCursor(nullptr, IDC_ARROW);
	wc.hbrBackground = reinterpret_cast<HBRUSH>(GetStockObject(BLACK_BRUSH));
	wc.lpszClassName = L"NabbitVstEditor";
	wc.hIcon = LoadIcon(nullptr, IDI_APPLICATION);
	RegisterClassExW(&wc);
	WNDCLASSEXW mc{sizeof mc};
	mc.lpfnWndProc = msgProc;
	mc.hInstance = GetModuleHandleW(nullptr);
	mc.lpszClassName = L"NabbitVstHostMessages";
	RegisterClassExW(&mc);
	gMsgWnd = CreateWindowExW(0, L"NabbitVstHostMessages", L"", 0, 0, 0, 0, 0, HWND_MESSAGE, nullptr, GetModuleHandleW(nullptr), nullptr);
	SetTimer(gMsgWnd, 1, 30, nullptr);

	gHostApp = new HostApplication();
	PluginContextFactory::instance().setPluginContext(gHostApp);

	sendJson("{\"ev\":\"ready\"}");
	std::thread(reader).detach();
	while (GetMessageW(&msg, nullptr, 0, 0) > 0) {
		TranslateMessage(&msg);
		DispatchMessageW(&msg);
	}
	std::vector<int> ids;
	for (auto& kv : gPlugins) ids.push_back(kv.first);
	for (int id : ids) unloadPlugin(id);
	OleUninitialize();
	ExitProcess(0); // the reader thread may still be blocked on stdin
	return 0;
}
