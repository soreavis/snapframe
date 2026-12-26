# Snapframe

[![CI](https://github.com/soreavis/snapframe/actions/workflows/ci.yml/badge.svg)](https://github.com/soreavis/snapframe/actions/workflows/ci.yml)
![Version](https://img.shields.io/badge/version-1.0.0-blue)
![License](https://img.shields.io/badge/license-MIT-blue)
![Node](https://img.shields.io/badge/node-%3E%3D20.9-green?logo=nodedotjs&logoColor=white)

**Capture any webpage in every viewport with one click.**

![.snapframe demo](demo.gif)

---

## Why .snapframe?

Stop resizing your browser manually. Paste a URL, pick your viewports, and get pixel-perfect screenshots in seconds.

## Features

- **Multi-viewport capture** — desktop, tablet, mobile in one go
- **Social presets** — YouTube, LinkedIn, X, Facebook, Instagram ready
- **PNG, JPEG, WebP** — download in any format, convert on the fly
- **PDF export** — full-page pageless PDF with a single click
- **Batch mode** — capture multiple viewports at once
- **Cookie cleanup** — auto-dismiss consent banners
- **Chrome strip** — remove page header/nav, accessibility widgets, chat bubbles, and other fixed or sticky elements for content-only captures (CLI and API only)
- **Animation reveal** — force-show scroll-triggered hidden elements
- **Live preview** — tabbed results with sticky toolbar
- **Headless CLI** — scriptable `snapframe` command for CI and agentic tools
- **Runs locally** — your URLs never leave your machine

## Quick Start

```bash
# 1. Clone
git clone https://github.com/soreavis/snapframe.git
cd snapframe

# 2. Install
npm install && npx playwright install chromium

# 3a. Run the web UI
npm start                     # open http://localhost:3005

# 3b. …or install the CLI globally
npm link                      # then: snapframe https://example.com -o shot.png
```

The web UI listens on `127.0.0.1` only, so another device or a published container port cannot reach it. Pages on localhost or a private network cannot be captured, from the web UI or the CLI, and a captured page cannot load anything from them.

## CLI Usage

`.snapframe` also ships as a headless CLI — perfect for scripts, CI, and agentic tools (Claude Code, etc.) that need a screenshot on demand without opening a browser.

```bash
# From a cloned repo
npm link                      # installs `snapframe` globally

# Single screenshot
snapframe https://example.com -o shot.png

# Use a social preset
snapframe https://example.com -p yt-thumb -o thumb.jpg -f jpeg

# Multi-viewport batch
snapframe https://example.com --batch desktop,mobile,yt-thumb --output-dir ./shots

# Full content capture — kill cookie banners, headers, chat widgets, a11y widgets
snapframe https://example.com --full-page --clean --strip -o clean-content.png

# Full-page PDF
snapframe https://example.com --pdf -o page.pdf

# List built-in presets
snapframe presets

# Or run the web UI from the CLI
snapframe serve

# On another port (PORT=8080 npm start does the same)
snapframe serve --port 8080
```

`--strip` takes out a header or navigation that starts in the first 200px of the page, known widgets, and other fixed or sticky elements. The header of an article, section, aside or `<main>` goes only when it is fixed, sticky there or marked `role="banner"`. The other fixed and sticky elements stay when they cover at least 60% of the screen, are or hold `<main>`, or stick inside `<main>`, an article or a table. `role="main"` counts as `<main>`. In a grid, an element that goes can leave its empty column, row or gap behind.

A page without `<main>` can lose content: a box with a class like `scroll-top-enabled` counts as a back-to-top button and goes with everything in it. On a page that scrolls inside a box and is opened at an anchor, a header or navigation from further down can count as one at the top and go, too. `--strip` does not reach into iframes and shadow roots, a header or navigation with `display: contents` is not recognised as one, and a widget whose script puts it back stays in the capture. So does a closed sheet inside a box with a CSS `transform` when it is at least 60% as large as the screen.

Pipe binary output when no `-o` is given:

```bash
# With no -o, the PNG goes to stdout — redirect it yourself
snapframe https://example.com --full-page --clean > shot.png
```

Exit codes: `0` success, `1` bad arguments, `2` URL rejected (invalid or blocked network), `3` capture failed.

Run `snapframe --help` for the full flag list.

## Social Presets

| Preset | CLI name | Viewport | Use case |
|--------|----------|----------|----------|
| YT Banner | `yt-banner` | 2560 x 1440 | YouTube channel art |
| YT Thumb | `yt-thumb` | 1280 x 720 | YouTube thumbnail |
| LinkedIn Post | `linkedin-post` | 1200 x 627 | LinkedIn feed image |
| LinkedIn Cover | `linkedin-cover` | 1584 x 396 | LinkedIn profile banner |
| X Post | `x-post` | 1600 x 900 | Twitter/X card image |
| X Header | `x-header` | 1500 x 500 | Twitter/X profile banner |
| FB Cover | `fb-cover` | 820 x 312 | Facebook cover photo |
| FB Post | `fb-post` | 1200 x 630 | Facebook feed image |
| IG Post | `ig-post` | 1080 x 1080 | Instagram square post |
| IG Story | `ig-story` | 1080 x 1920 | Instagram story |

Device presets also available from the CLI: `retina`, `desktop`, `laptop`, `tablet`, `tablet-portrait`, `mobile`, `mobile-small`. Run `snapframe presets` to list all.

## Tech Stack

| Tool | Role |
|------|------|
| Playwright | Browser automation |
| Sharp | Image conversion (WebP, JPEG) |
| Express | Local web server |
| Vanilla JS | Frontend — no frameworks |

All capture logic lives in `lib/capture.js`. `server.js` (web UI) and `bin/snapframe.js` (CLI) are thin wrappers — see [CONTRIBUTING.md](CONTRIBUTING.md) for architecture notes.

## Contributing

We'd love your help! Check out [CONTRIBUTING.md](CONTRIBUTING.md) to get started.

## License

[MIT](LICENSE) — Built by [Julian Soreavis](https://github.com/soreavis) with [Claude Code](https://claude.ai/claude-code)
