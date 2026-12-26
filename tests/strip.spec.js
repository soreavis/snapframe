// @ts-check
const { test, expect } = require("@playwright/test");
const { execFile, spawn } = require("child_process");
const { once } = require("events");
const fs = require("fs");
const http = require("http");
const path = require("path");
const sharp = require("sharp");
const { promisify } = require("util");

const run = promisify(execFile);
const ROOT = path.join(__dirname, "..");
const PRELOAD = ["-r", path.join(__dirname, "outside-host.js")];

// A green page with a fixed red bar on top and a fixed blue box in the bottom right corner
const PAGE = `<body style="margin: 0; background: #0f0">
  <div style="position: fixed; top: 0; width: 100%; height: 40px; background: #f00"></div>
  <div style="position: fixed; bottom: 0; right: 0; width: 160px; height: 130px; background: #00f"></div>
</body>`;
const WHOLE_PAGE = { bar: "ff0000", overlay: "0000ff", content: "00ff00" };
const CONTENT_ONLY = { bar: "00ff00", overlay: "00ff00", content: "00ff00" };

const SIZE = ["-w", "320", "--height", "200", "--quiet"];

// A PDF of it is 1001px high, and 901px without the header: one is added to the page's height
const LONG_PAGE = `<body style="margin: 0"><header style="height: 100px"></header><main style="height: 900px"></main></body>`;
const pdfHeight = (pdf) => Math.round(pdf.toString("latin1").match(/\/MediaBox\s*\[0 0 \S+ ([\d.]+)/)[1] / 0.75);

let fixture, webUi, pageUrl, webUiUrl;
let served; // what the fixture server answers: { body, headers }

/** Pixels of pure green, which stands for content, and of pure red, which stands for furniture */
async function count(image) {
  const pixels = (await sharp(image).removeAlpha().raw().toBuffer()).toString("hex").match(/.{6}/g);
  const of = (colour) => pixels.filter((pixel) => pixel === colour).length;
  return { content: of("00ff00"), furniture: of("ff0000") };
}

async function colours(image) {
  const at = async (left, top) =>
    (await sharp(image).extract({ left, top, width: 1, height: 1 }).removeAlpha().raw().toBuffer()).toString("hex");
  return { bar: await at(10, 10), overlay: await at(310, 190), content: await at(10, 190) };
}

async function cli(...args) {
  const { stdout } = await run(process.execPath, [...PRELOAD, "bin/snapframe.js", ...args], {
    cwd: ROOT,
    encoding: "buffer",
    timeout: 50_000, // ends a hung capture before the test's own limit does
  });
  return stdout;
}

test.beforeEach(() => {
  served = { body: PAGE };
});

test.beforeAll(async () => {
  fixture = http.createServer((req, res) =>
    res.writeHead(200, { "Content-Type": "text/html", ...served.headers }).end(served.body)).listen(0, "127.0.0.1");
  await once(fixture, "listening");
  pageUrl = `http://outside.localhost:${fixture.address().port}/`;

  const serve = `require("./server").app.listen(0, "127.0.0.1", function () { process.stdout.write(String(this.address().port)); })`;
  webUi = spawn(process.execPath, [...PRELOAD, "-e", serve], { cwd: ROOT, stdio: ["ignore", "pipe", "inherit"] });
  const [port] = await once(webUi.stdout, "data");
  webUiUrl = `http://127.0.0.1:${port}`;
});

test.afterAll(() => {
  webUi.kill("SIGKILL"); // SIGTERM does not end it during a capture
  fixture.close();
});

test.describe("--strip on the command line", () => {
  test("takes a fixed bar and an overlay out of the capture", async () => {
    expect(await colours(await cli(pageUrl, ...SIZE))).toEqual(WHOLE_PAGE);
    // In front of the URL, a flag that took a value would swallow it
    expect(await colours(await cli("--strip", pageUrl, ...SIZE))).toEqual(CONTENT_ONLY);
  });

  test("works with --batch and --pdf", async () => {
    const dir = test.info().outputPath();
    const file = (await cli("--strip", pageUrl, "--batch", "mobile-small", "--output-dir", dir, "--quiet")).toString().trim();
    expect(await count(file)).toEqual({ content: 360 * 640, furniture: 0 });

    served = { body: LONG_PAGE };
    const pdf = path.join(dir, "page.pdf");
    await cli("--strip", pageUrl, "--pdf", "--quiet", "-o", pdf);
    expect(pdfHeight(fs.readFileSync(pdf))).toBe(901);
  });

  test("takes a header that only shows in print out of a PDF", async () => {
    served = {
      body: `<style>body { margin: 0 } header { display: none; height: 100px } main { height: 900px } @media print { header { display: block } }</style>
        <header></header><main></main>`,
    };
    // The page is as high as main, so a header above it takes a second one
    const pages = async (...args) => {
      const pdf = test.info().outputPath("page.pdf");
      await cli(pageUrl, "--pdf", "--quiet", "-o", pdf, ...args);
      return fs.readFileSync(pdf, "latin1").match(/\/MediaBox/g).length;
    };
    expect(await pages()).toBe(2);
    expect(await pages("--strip")).toBe(1);
  });

  test("works on a page with a strict Content-Security-Policy, like every option that adds CSS", async () => {
    served = {
      headers: { "Content-Security-Policy": "default-src 'none'; style-src 'nonce-fixture'" },
      body: `<!doctype html><style nonce="fixture">
        body { margin: 0 } div { height: 20px; background: #f00 } main { height: 100px; background: #0f0 }
      </style><div class="intercom-launcher"></div><div class="cookie-banner"></div><div class="tooltip"></div><main></main>`,
    };
    const image = await cli(pageUrl, ...SIZE, "--strip", "--clean", "--full-page", "--reveal", "--max-width", "160");
    expect(await count(image)).toEqual({ content: 160 * 100, furniture: 0 });
  });

  test("works on an SVG", async () => {
    served = {
      headers: { "Content-Type": "image/svg+xml" },
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="100"><rect width="320" height="100" fill="#0f0"/></svg>`,
    };
    expect(await count(await cli(pageUrl, ...SIZE, "--strip", "--clean"))).toEqual({ content: 320 * 100, furniture: 0 });
  });

  test("ends on an XML page, also when an element is called header", async () => {
    served = { headers: { "Content-Type": "text/xml" }, body: "<feed><header><title>t</title></header></feed>" };
    const image = await cli(pageUrl, ...SIZE, "--strip", "--clean");
    expect(await sharp(image).metadata()).toMatchObject({ width: 320, height: 200 });
  });

  test("is listed in the help", async () => {
    expect((await cli("--help")).toString()).toMatch(/^ +--strip +\w/m);
  });
});

test.describe("what --strip keeps, in green, and takes out, in red", () => {
  for (const [name, content, body] of [
    ["the header of an article or another block stays, the header of the site goes", 320 * 100, `
      <header class="red" style="height: 40px"></header>
      <article><header class="green" style="height: 20px"></header></article>
      <aside><header class="green" style="height: 20px"></header></aside>
      <section><header class="green" style="height: 20px"></header></section>
      <main><header class="green" style="height: 20px"></header></main>
      <div role="main"><header class="green" style="height: 20px"></header></div>`],
    ["navigation and boxes with the role of a header go, also when the page's CSS insists on them", 320 * 50, `
      <style>nav { display: flex !important }</style>
      <nav class="red" style="height: 20px"></nav>
      <div class="red" role="banner" style="height: 20px"></div>
      <div class="red" role="navigation" style="height: 20px"></div>
      <div class="green" style="height: 50px"></div>`],
    ["a site header inside main goes when it is sticky or has the banner role", 320 * 50, `
      <main>
        <header class="red" style="position: sticky; top: 0; height: 40px"></header>
        <header class="red" role="banner" style="height: 40px"></header>
        <div class="green" style="height: 50px"></div>
      </main>`],
    ["a header that starts below 200px stays, even when it moves up", 320 * 50, `
      <header class="red" style="height: 180px"></header><nav class="red" style="height: 10px"></nav>
      <div><header class="green" style="height: 50px; margin-top: 20px"></header></div>`],
    ["navigation without a box of its own further down stays", 320 * 200, `
      <div class="green" style="height: 150px"></div>
      <footer><nav style="display: contents"><div class="green" style="height: 50px"></div></nav></footer>`],
    ["headers and navigation further down stay, also when they stick inside main", 320 * 150, `
      <style>html { scroll-behavior: smooth }</style>
      <div style="height: 600px"></div>
      <header id="here" class="green" style="height: 50px"></header>
      <main style="height: 600px">
        <nav class="green" style="position: sticky; top: 0; height: 50px"></nav>
        <section><header class="green" style="position: sticky; top: 0; height: 50px"></header></section>
      </main>`],
    ["a site header and navigation that stick inside main go from a page scrolled down, too", 320 * 200, `
      <main>
        <header class="red" style="position: sticky; top: 0; height: 40px"></header>
        <nav class="red" style="position: sticky; top: 40px; height: 40px"></nav>
        <div style="height: 600px"></div><div id="here" class="green" style="height: 600px"></div>
      </main>`],
    ["a fixed main stays, the side bar next to it goes", 240 * 200, `
      <aside class="red" style="position: fixed; inset: 0 auto 0 0; width: 80px"></aside>
      <main class="green" style="position: fixed; inset: 0 0 0 80px"></main>`],
    ["a fixed box around main stays, a fixed button inside main goes", 240 * 200, `
      <div style="position: fixed; inset: 0 0 0 80px"><main class="green" style="height: 200px">
        <button class="red" style="position: fixed; right: 0; bottom: 0"></button>
      </main></div>`],
    ["main content that is marked by its role stays, fixed or in a fixed box", 240 * 200, `
      <aside class="red" style="position: fixed; inset: 0 auto 0 0; width: 80px"></aside>
      <div role="main" class="green" style="position: fixed; inset: 0 0 100px 80px"></div>
      <div style="position: fixed; inset: 100px 0 0 80px"><div role="main" class="green" style="height: 100px"></div></div>`],
    ["a fixed page stays", 320 * 50, `
      <html style="position: fixed; width: 100%"><body style="position: fixed; width: 100%">
      <div class="green" style="height: 50px"></div>`],
    ["sticky blocks stay in main, article and table, a sticky bar above them goes", 320 * 160, `
      <div class="red" style="position: sticky; top: 0; height: 20px"></div>
      <main><div class="green" style="position: sticky; top: 0; height: 40px"></div></main>
      <div role="main"><div class="green" style="position: sticky; top: 0; height: 40px"></div></div>
      <article><div class="green" style="position: sticky; top: 0; height: 40px"></div></article>
      <table style="border-collapse: collapse"><tr>
        <th class="green" style="position: sticky; top: 0; width: 320px; height: 40px; padding: 0"></th>
      </tr></table>`],
    ["content in a grid keeps its column when the box beside it goes", 240 * 60, `
      <style>body { display: grid; grid-template-columns: 80px 1fr } .red { padding: 5px; transition: all 5s }</style>
      <nav class="red"><i class="red" style="position: absolute">menu</i></nav><main class="green" style="height: 40px"></main>
      <aside class="red" style="position: sticky; top: 0"></aside><div class="green" style="height: 20px"></div>`],
    ["content in a grid keeps its column when the navigation beside it has a wrapper without a box", 240 * 40, `
      <style>body { display: grid; grid-template-columns: 80px 1fr } div { display: contents }</style>
      <div><div><nav class="red" style="height: 40px"></nav></div></div><main class="green" style="height: 40px"></main>`],
    ["a modal dialog in a grid goes together with its backdrop", 320 * 200, `
      <style>body { display: grid }</style>
      <main class="green" style="height: 200px"></main><dialog class="red">news</dialog>
      <script>document.querySelector("dialog").showModal()</script>`],
    ["a bar, navigation and a widget that fade out when they are hidden go at once", 320 * 200, `
      <style>.red { height: 20px; transition: all 5s allow-discrete }</style>
      <div class="red" style="position: fixed; bottom: 0; width: 100%"></div>
      <nav class="red"></nav><div class="red intercom-launcher"></div>
      <div class="green" style="height: 200px"></div>`],
    ["a page stays when its own class names a widget, the widget goes", 320 * 50, `
      <html class="has-scroll-top"><body class="has-back-to-top">
      <a class="red back-to-top" style="display: block; height: 20px"></a>
      <div class="green" style="height: 50px"></div>`],
    ["main content stays when its own class or that of a box around it names a widget", 320 * 100, `
      <div class="has-back-to-top"><main class="green with-scroll-top" style="height: 50px"></main></div>
      <div class="has-back-to-top"><div role="main" class="green with-scroll-top" style="height: 50px"></div></div>`],
    ["a widget that forces itself visible goes", 320 * 50, `
      <access-widget-ui><template shadowrootmode="open">
        <style>:host { display: block !important; visibility: visible !important; opacity: 1 !important }</style>
        <div style="height: 20px; background: #f00"></div>
      </template></access-widget-ui>
      <div class="green" style="height: 50px"></div>`],
    ["every widget the CHANGELOG names goes", 320 * 50, `
      <style>.named * { display: block; height: 5px; background: #f00 }</style>
      <div class="named">
        <userway-widget></userway-widget><i id="userwayAccessibilityIcon"></i><i class="acsb-trigger"></i><i id="INDMenu"></i>
        <i class="intercom-launcher"></i><i id="drift-widget"></i><i class="crisp-client"></i><i id="tawkchat-container"></i>
        <i id="hubspot-messages-iframe-container"></i><i id="tidio-chat"></i><i class="zEWidget-launcher"></i>
        <i id="chat-widget-container"></i><i class="fb_dialog"></i><i class="back-to-top"></i><i class="scroll-top"></i>
      </div>
      <div class="green" style="height: 50px"></div>`],
    ["an overlay that covers most of the screen stays", 288 * 140, `
      <div class="green" style="position: fixed; width: 288px; height: 140px"></div>`],
    ["boxes just under 60% of the screen go, wide or high", 320 * 200, `
      <div class="red" style="position: fixed; width: 320px; height: 119px"></div>
      <div class="red" style="position: fixed; right: 0; width: 191px; height: 200px"></div>
      <div class="green" style="height: 200px"></div>`],
    ["a large sheet and a large drawer go when only their edge is on the screen", 320 * 200, `
      <div class="red" style="position: fixed; bottom: -90px; width: 320px; height: 130px"></div>
      <div class="red" style="position: fixed; left: -232px; width: 272px; height: 200px"></div>
      <div class="green" style="height: 200px"></div>`],
    ["sticky bars go also when they are longer than the screen", 320 * 200, `
      <div class="red" style="position: sticky; top: 0; width: 1000px; height: 40px"></div>
      <div class="red" style="position: sticky; top: 0; float: left; width: 80px; height: 1000px"></div>
      <div class="green" style="height: 200px"></div>`],
    ["a fixed content pane stays without main, the bars around it go, also when they are longer than the screen", 240 * 160, `
      <div class="red" style="position: fixed; top: 0; width: 1000px; height: 40px"></div>
      <div class="red" style="position: fixed; top: 40px; width: 80px; height: 1000px"></div>
      <div class="green" style="position: fixed; inset: 40px 0 0 80px"></div>`],
    ["a sticky form with a field named style goes", 320 * 50, `
      <form class="red" style="position: sticky; top: 0; height: 20px"><input type="hidden" name="style"></form>
      <div class="green" style="height: 50px"></div>`],
    ["sticky forms with a field named matches or closest go", 320 * 50, `
      <form class="red" role="navigation" style="position: sticky; top: 0; height: 20px"><input type="hidden" name="matches"></form>
      <form class="red" style="position: sticky; top: 0; height: 20px"><input type="hidden" name="closest"></form>
      <div class="green" style="height: 50px"></div>`],
    ["an SVG that covers the screen stays", 320 * 200, `
      <svg class="green" style="position: fixed; inset: 0; width: 100%; height: 100%"></svg>`],
  ]) {
    test(name, async () => {
      served = { body: `<!doctype html><style>body { margin: 0 } .green { background: #0f0 } .red { background: #f00 }</style>${body}` };
      // A page that has the id is captured scrolled down to it
      expect(await count(await cli("--strip", `${pageUrl}#here`, ...SIZE))).toEqual({ content, furniture: 0 });
    });
  }

  test("a widget that appears on scrolling goes", async () => {
    served = {
      body: `<body style="margin: 0"><main style="height: 300px; background: #0f0"></main><script>
        addEventListener("scroll", () => document.body.insertAdjacentHTML("beforeend",
          '<div style="position: fixed; right: 0; bottom: 0; width: 40px; height: 40px; background: #f00"></div>'), { once: true });
      </script></body>`,
    };
    expect(await count(await cli("--strip", "--full-page", pageUrl, ...SIZE))).toEqual({ content: 320 * 300, furniture: 0 });
  });

  test("closed sheets beside the screen go, blocks further down the page stay", async () => {
    served = {
      body: `<!doctype html><style>body { margin: 0 } div { width: 100%; height: 130px; background: #0f0 }</style>
        <div style="width: 700px; height: 300px"></div>
        <div style="position: sticky; top: 0"></div>
        <section style="transform: translateZ(0); height: 130px"><div style="position: fixed"></div></section>
        <div style="position: fixed; top: 100vh; background: #f00"></div>
        <div style="position: fixed; top: 200vh; left: 200vw; height: 200px; background: #f00"></div>`,
    };
    expect(await count(await cli("--strip", "--full-page", pageUrl, ...SIZE))).toEqual({ content: 700 * 300 + 320 * 260, furniture: 0 });
  });

  test("a header and a long side bar leave no empty space in a grid", async () => {
    served = {
      body: `<!doctype html><style>body { margin: 0; display: grid; grid-template-columns: 80px 1fr }</style>
        <header style="grid-column: 1 / -1; height: 40px; min-height: 20px; margin: 5px; border: 5px solid; padding: 5px; transition: all 5s"></header>
        <nav><div style="height: 900px"></div><div style="position: absolute; top: 0; height: 900px">menu</div></nav><main style="height: 300px; background: #0f0"></main>`,
    };
    const image = await cli("--strip", "--full-page", pageUrl, ...SIZE);
    expect(await count(image)).toEqual({ content: 240 * 300, furniture: 0 });
    expect(await sharp(image).metadata()).toMatchObject({ width: 320, height: 300 });
  });
});

test.describe("strip parameter of the web UI", () => {
  for (const [route, params] of [
    ["screenshot", { width: "320", height: "200" }],
    ["batch", { presets: JSON.stringify([{ w: 320, h: 200 }]) }],
  ]) {
    test(`/api/${route} strips on true and on nothing else, and says which`, async ({ request }) => {
      const capture = async (strip) => {
        const res = await request.get(`${webUiUrl}/api/${route}`, { params: { url: pageUrl, strip, ...params } });
        const { image, meta } = JSON.parse((await res.text()).match(/^data: (.*"image":.*)$/m)[1]);
        return { ...(await colours(Buffer.from(image.split(",")[1], "base64"))), strip: meta.strip };
      };
      expect(await capture("true")).toEqual({ ...CONTENT_ONLY, strip: true });
      expect(await capture("yes")).toEqual({ ...WHOLE_PAGE, strip: false });
    });
  }

  test("/api/pdf strips on true and on nothing else, and says which", async ({ request }) => {
    served = { body: LONG_PAGE };
    const capture = async (options) => {
      const res = await request.post(`${webUiUrl}/api/pdf`, { data: { url: pageUrl, ...options } });
      const { pdf, meta } = await res.json();
      return { ...meta, height: pdfHeight(Buffer.from(pdf.split(",")[1], "base64")) };
    };
    expect(await capture({ strip: true })).toMatchObject({ strip: true, clean: false, height: 901 });
    expect(await capture({ strip: "yes", clean: true })).toMatchObject({ strip: false, clean: true, height: 1001 });
  });
});
