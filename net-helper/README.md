# nabbit-net

Nabbit's built-in Tailscale connection (Settings → Remote access). It runs Tailscale inside a small
helper program ([tsnet](https://tailscale.com/kb/1244/tsnet): userspace networking, no driver, no admin
rights, no network adapter), as its own device on your tailnet. Share links go through it, with no
Tailscale app needed. Tailscale's code is BSD-3-Clause licensed.

Nabbit starts it and talks to it over stdin / stdout (JSON lines; see `main.go`). It only serves the
paths Nabbit names, each forwarded to Nabbit's own server on 127.0.0.1.

## Build it

You need [Go](https://go.dev/dl/) (`winget install GoLang.Go`). Then run `net-helper\build.bat`
(or, by hand: `go get tailscale.com@latest`, `go mod tidy`, `go build -o ..\bin\nabbit-net.exe .`).
`build.bat` at the top builds it too when Go is installed. Restart Nabbit afterwards.

Its sign-in is kept in `%APPDATA%\Nabbit\tailscale`. Settings → Remote access → Sign out removes the
device's key; deleting that folder starts over.
