# Changelog

All notable changes to this project are documented here.

This project follows [Keep a Changelog](https://keepachangelog.com/) and [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Changed

- **Code examples follow one shape repo-wide.** Each block now opens with a one-line comment, the commands sit directly under it, and a blank line separates each group. Trailing comments past the command were the first thing a narrow viewport cut off, so the reason for a flag was lost while the flag survived.

- `-h` now shows help instead of setting `--height`. It previously consumed the next argument, so a bare `snapframe -h` set the height to `Number(undefined)` — `NaN` — and carried on. `--height` is unchanged as the long form; scripts passing `-h 900` must switch to `--height 900`.

### Fixed

- A captured page can no longer reach the internal network. Only the first URL was checked, so a redirect, a script, an image, a frame or a WebSocket could still connect to loopback, private and cloud metadata addresses. Every browser connection now passes the same check: a page that redirects to a blocked address fails with the blocked-network error, and a blocked sub-resource is left out of the capture. The check also covers IPv4-mapped and NAT64 IPv6 addresses, and every address a hostname resolves to instead of the first one. The browser connects directly, so a system-wide proxy is not used. When a site refuses the connection, the CLI and the web UI's image captures say "could not connect".

- `--clean`, `--full-page`, `--max-width` and `--pdf` work on a page whose Content-Security-Policy forbids inline styles. They add CSS to the page, and the capture failed.

- The same options no longer hang on an XML file, such as a feed or a sitemap. In the web UI each hung capture kept one of the three browser slots until a restart. `--clean` and `--max-width` also work on an SVG.

- The web UI listens on `127.0.0.1` only. It listened on every network interface, so anyone on the same network could use it. Opening it from another device or through a published container port no longer works.

- `snapframe serve` and `node server.js` stop with an error when the port is already in use. They printed the "running at" line and exited with code 0. `--port` without a value is refused too.

- `npx playwright install chromium` no longer hangs on Node 26, the current LTS. Playwright 1.58.2's unzip stalls after the download on Node 26; 1.61.1 has the fix and also supports Ubuntu 26.04.

- Help text lists `--output-dir` and the `--fullpage` alias, which the parser accepted but never documented. The README points at `--help` as the full flag list, so the omission made that claim false.

### Added
- Headless CLI (`snapframe`) for scripting and agentic tool usage — single capture, multi-viewport batch, PDF, and `serve` subcommand.
- Built-in preset names for the CLI (`yt-thumb`, `linkedin-post`, `desktop`, `mobile`, etc.) matching the web UI's social presets.
- `lib/capture.js` — transport-agnostic core shared by the HTTP server and CLI.
- `PORT` sets the web UI's port and skips the prompt. `snapframe serve --port` uses it; a port outside 1-65535 stops with an error.
- `--strip` flag (CLI) / `strip=true` query param of `/api/screenshot` and `/api/batch` / `strip` JSON field of `/api/pdf` — aggressive chrome removal for clean content screenshots. Hides a `<header>` or `<nav>` that starts in the first 200px of the page (but not the plain header of an article, section, aside or `<main>`), AccessiBe / UserWay / EqualWeb accessibility widgets, Intercom / Drift / Crisp / Tawk / HubSpot / Tidio / Zendesk / LiveChat / Facebook Messenger chat widgets, floating back-to-top / CTA buttons, and any other fixed or sticky element, except one that covers at least 60% of the screen, the main content itself, and what sticks inside it, an article or a table. Composes with `--clean`. A capture's metadata, in the API and with `--json` for a single capture or a PDF, says whether it ran, and for a PDF now also whether `clean` did. The web UI page has no switch for it and labels every result `strip: false`.

### Changed
- `server.js` refactored into a thin Express/SSE wrapper around `lib/capture.js`. API surface and frontend behavior are unchanged.
- The web UI's default port is `3005` (was `3000`). It asks for a port on startup; when stdin is non-interactive (CI / piped) it skips the question and uses the default.
- Node 20.9 or newer is required (was 18): sharp 0.35 dropped the older versions.

## [1.0.0] - 2026-03-15

### Added
- Multi-viewport capture — desktop, tablet, mobile in one go
- Social presets — YouTube, LinkedIn, X, Facebook, Instagram ready
- PNG, JPEG, WebP output — download in any format, convert on the fly
- PDF export — full-page pageless PDF with a single click
- Batch mode — capture multiple viewports at once
- Cookie cleanup — auto-dismiss consent banners and overlays
- Animation reveal — force-show scroll-triggered hidden elements
- Live preview — tabbed results with sticky toolbar
- Local-only — your URLs never leave your machine

[Unreleased]: https://github.com/soreavis/snapframe/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/soreavis/snapframe/releases/tag/v1.0.0
