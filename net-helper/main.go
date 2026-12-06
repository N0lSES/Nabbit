// nabbit-net: Nabbit's own Tailscale connection (Settings → Remote access), so it doesn't need the
// Tailscale app. It runs Tailscale in-process (tsnet: userspace networking, no driver, no admin
// rights, no network adapter) as its own device, with its sign-in kept in the folder Nabbit gives it.
//
// It only talks to Nabbit, over stdin / stdout, one JSON object per line:
//
//	out  {"type":"state","state":"NeedsLogin|Starting|Running|Stopped|NoState","name":…,"dns":…,"ips":[…],"login":…}
//	     {"type":"serve","id":…,"ok":true,"url":…}  or  {"type":"serve","id":…,"error":…,"enable":…}
//	     {"type":"log","text":…}
//	in   {"cmd":"serve","id":"share","path":"/nabbit","port":12345,"funnel":true}
//	     {"cmd":"unserve","id":"share"}   {"cmd":"login"}   {"cmd":"logout"}   {"cmd":"quit"}
//
// What it serves: only the paths Nabbit names, each forwarded to Nabbit's own server on 127.0.0.1 at
// the port it names. funnel: also reachable from the internet (Tailscale Funnel); otherwise only from
// your own devices. Nothing else on the PC is reachable through it.
package main

import (
	"bufio"
	"context"
	"crypto/tls"
	"encoding/json"
	"flag"
	"fmt"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"strings"
	"sync"
	"time"

	"tailscale.com/ipn"
	"tailscale.com/tsnet"
)

var (
	outMu sync.Mutex
	enc   = json.NewEncoder(os.Stdout)
)

func emit(v map[string]any) {
	outMu.Lock()
	defer outMu.Unlock()
	_ = enc.Encode(v)
}

func logf(format string, args ...any) {
	emit(map[string]any{"type": "log", "text": fmt.Sprintf(format, args...)})
}

type route struct {
	id     string
	path   string
	port   int
	funnel bool
}

type helper struct {
	srv *tsnet.Server

	mu       sync.Mutex
	routes   map[string]route
	ln       net.Listener
	lnFunnel bool
	httpSrv  *http.Server
}

type ctxKey struct{}

// isFunnel: the connection came in from the internet (Tailscale Funnel), not from your own devices.
func isFunnel(c net.Conn) bool {
	if tc, ok := c.(*tls.Conn); ok {
		c = tc.NetConn()
	}
	_, ok := c.(*ipn.FunnelConn)
	return ok
}

func (h *helper) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	funnel, _ := r.Context().Value(ctxKey{}).(bool)
	h.mu.Lock()
	var best route
	for _, rt := range h.routes {
		if (r.URL.Path == rt.path || strings.HasPrefix(r.URL.Path, strings.TrimSuffix(rt.path, "/")+"/")) && len(rt.path) > len(best.path) {
			best = rt
		}
	}
	h.mu.Unlock()
	if best.port == 0 || (funnel && !best.funnel) {
		http.NotFound(w, r)
		return
	}
	target := &url.URL{Scheme: "http", Host: fmt.Sprintf("127.0.0.1:%d", best.port)}
	p := httputil.NewSingleHostReverseProxy(target)
	p.ErrorHandler = func(w http.ResponseWriter, r *http.Request, err error) {
		http.Error(w, "Nabbit isn't answering.", http.StatusBadGateway)
	}
	p.ServeHTTP(w, r)
}

// listen makes (or remakes) the one HTTPS listener on :443: through Funnel when any route wants the
// internet, else for your devices only.
func (h *helper) listen() error {
	h.mu.Lock()
	wantFunnel := false
	for _, rt := range h.routes {
		if rt.funnel {
			wantFunnel = true
		}
	}
	have := h.ln != nil
	same := have && h.lnFunnel == wantFunnel
	h.mu.Unlock()
	if same {
		return nil
	}
	h.closeListener()
	var ln net.Listener
	var err error
	if wantFunnel {
		ln, err = h.srv.ListenFunnel("tcp", ":443")
	} else {
		ln, err = h.srv.ListenTLS("tcp", ":443")
	}
	if err != nil {
		return err
	}
	hs := &http.Server{
		Handler:           h,
		ReadHeaderTimeout: 20 * time.Second,
		ConnContext: func(ctx context.Context, c net.Conn) context.Context {
			return context.WithValue(ctx, ctxKey{}, isFunnel(c))
		},
	}
	h.mu.Lock()
	h.ln, h.lnFunnel, h.httpSrv = ln, wantFunnel, hs
	h.mu.Unlock()
	go func() { _ = hs.Serve(ln) }()
	return nil
}

func (h *helper) closeListener() {
	h.mu.Lock()
	hs, ln := h.httpSrv, h.ln
	h.httpSrv, h.ln = nil, nil
	h.mu.Unlock()
	if hs != nil {
		_ = hs.Close()
	}
	if ln != nil {
		_ = ln.Close()
	}
}

// watch reports the connection's state whenever it changes (and asks for a sign-in link when one is needed).
func (h *helper) watch(ctx context.Context) {
	lc, err := h.srv.LocalClient()
	if err != nil {
		logf("local client: %v", err)
		return
	}
	last := ""
	asked := false
	for {
		select {
		case <-ctx.Done():
			return
		case <-time.After(1 * time.Second):
		}
		st, err := lc.StatusWithoutPeers(ctx)
		if err != nil {
			continue
		}
		if st.BackendState == "NeedsLogin" && st.AuthURL == "" && !asked {
			asked = true
			if err := lc.StartLoginInteractive(ctx); err != nil {
				logf("sign-in: %v", err)
			}
		}
		if st.BackendState == "Running" {
			asked = false
		}
		m := map[string]any{"type": "state", "state": st.BackendState, "login": st.AuthURL}
		if st.Self != nil {
			m["name"] = st.Self.HostName
			m["dns"] = strings.TrimSuffix(st.Self.DNSName, ".")
			ips := []string{}
			for _, ip := range st.Self.TailscaleIPs {
				ips = append(ips, ip.String())
			}
			m["ips"] = ips
		}
		b, _ := json.Marshal(m)
		if string(b) != last {
			last = string(b)
			emit(m)
		}
	}
}

func (h *helper) serveURL(path string) string {
	lc, err := h.srv.LocalClient()
	if err != nil {
		return ""
	}
	st, err := lc.StatusWithoutPeers(context.Background())
	if err != nil || st.Self == nil {
		return ""
	}
	return "https://" + strings.TrimSuffix(st.Self.DNSName, ".") + path
}

func main() {
	dir := flag.String("dir", "", "where this device's Tailscale state is kept")
	host := flag.String("hostname", "nabbit", "this device's name on your tailnet")
	control := flag.String("control", "", "your own control server (Headscale); empty: Tailscale's")
	flag.Parse()
	if *dir == "" {
		fmt.Fprintln(os.Stderr, "nabbit-net: --dir is needed")
		os.Exit(2)
	}
	if err := os.MkdirAll(*dir, 0o700); err != nil {
		fmt.Fprintln(os.Stderr, "nabbit-net:", err)
		os.Exit(1)
	}
	s := &tsnet.Server{
		Dir:        *dir,
		Hostname:   *host,
		ControlURL: *control,
		Logf:       func(string, ...any) {}, // (Tailscale's own chatter: not needed)
		UserLogf:   func(format string, args ...any) { logf(format, args...) },
	}
	h := &helper{srv: s, routes: map[string]route{}}
	if err := s.Start(); err != nil {
		emit(map[string]any{"type": "state", "state": "Error", "error": err.Error()})
		os.Exit(1)
	}
	ctx, cancel := context.WithCancel(context.Background())
	go h.watch(ctx)

	// Nabbit closing our stdin (it quit or crashed): stop too.
	in := bufio.NewScanner(os.Stdin)
	in.Buffer(make([]byte, 64*1024), 64*1024)
	for in.Scan() {
		var c struct {
			Cmd    string `json:"cmd"`
			ID     string `json:"id"`
			Path   string `json:"path"`
			Port   int    `json:"port"`
			Funnel bool   `json:"funnel"`
		}
		if json.Unmarshal(in.Bytes(), &c) != nil {
			continue
		}
		switch c.Cmd {
		case "serve":
			if c.ID == "" || c.Port <= 0 || c.Port > 65535 || !strings.HasPrefix(c.Path, "/") {
				emit(map[string]any{"type": "serve", "id": c.ID, "error": "bad serve request"})
				continue
			}
			h.mu.Lock()
			h.routes[c.ID] = route{id: c.ID, path: c.Path, port: c.Port, funnel: c.Funnel}
			h.mu.Unlock()
			if err := h.listen(); err != nil {
				h.mu.Lock()
				delete(h.routes, c.ID)
				h.mu.Unlock()
				e := map[string]any{"type": "serve", "id": c.ID, "error": err.Error()}
				if c.Funnel {
					e["enable"] = "https://login.tailscale.com/admin/settings/features"
				}
				emit(e)
				continue
			}
			emit(map[string]any{"type": "serve", "id": c.ID, "ok": true, "url": h.serveURL(c.Path)})
		case "unserve":
			h.mu.Lock()
			delete(h.routes, c.ID)
			n := len(h.routes)
			h.mu.Unlock()
			if n == 0 {
				h.closeListener()
			} else if err := h.listen(); err != nil {
				logf("serve: %v", err)
			}
		case "login":
			if lc, err := s.LocalClient(); err == nil {
				if err := lc.StartLoginInteractive(ctx); err != nil {
					logf("sign-in: %v", err)
				}
			}
		case "logout":
			if lc, err := s.LocalClient(); err == nil {
				if err := lc.Logout(ctx); err != nil {
					logf("sign-out: %v", err)
				}
			}
		case "quit":
			cancel()
			h.closeListener()
			_ = s.Close()
			return
		}
	}
	cancel()
	h.closeListener()
	_ = s.Close()
}
