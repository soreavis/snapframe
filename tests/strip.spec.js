// @ts-check
const { test, expect } = require("@playwright/test");
const { execFile, spawn } = require("child_process");
const { once } = require("events");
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

let fixture, webUi, pageUrl, webUiUrl;

async function colours(image) {
  const at = async (left, top) =>
    (await sharp(image).extract({ left, top, width: 1, height: 1 }).removeAlpha().raw().toBuffer()).toString("hex");
  return { bar: await at(10, 10), overlay: await at(310, 190), content: await at(10, 190) };
}

async function cli(...args) {
  const { stdout } = await run(process.execPath, [...PRELOAD, "bin/snapframe.js", ...args], { cwd: ROOT, encoding: "buffer" });
  return stdout;
}

test.beforeAll(async () => {
  fixture = http.createServer((req, res) => res.setHeader("Content-Type", "text/html").end(PAGE)).listen(0, "127.0.0.1");
  await once(fixture, "listening");
  pageUrl = `http://outside.localhost:${fixture.address().port}/`;

  const serve = `require("./server").app.listen(0, "127.0.0.1", function () { process.stdout.write(String(this.address().port)); })`;
  webUi = spawn(process.execPath, [...PRELOAD, "-e", serve], { cwd: ROOT, stdio: ["ignore", "pipe", "inherit"] });
  const [port] = await once(webUi.stdout, "data");
  webUiUrl = `http://127.0.0.1:${port}`;
});

test.afterAll(() => {
  webUi.kill();
  fixture.close();
});

test.describe("--strip on the command line", () => {
  test("takes a fixed bar and an overlay out of the capture", async () => {
    const size = ["-w", "320", "--height", "200", "--quiet"];
    expect(await colours(await cli(pageUrl, ...size))).toEqual(WHOLE_PAGE);
    // In front of the URL, a flag that took a value would swallow it
    expect(await colours(await cli("--strip", pageUrl, ...size))).toEqual(CONTENT_ONLY);
  });

  test("is listed in the help", async () => {
    expect((await cli("--help")).toString()).toMatch(/^ +--strip +\w/m);
  });
});

test.describe("strip parameter of the web UI", () => {
  for (const [route, params] of [
    ["screenshot", { width: "320", height: "200" }],
    ["batch", { presets: JSON.stringify([{ w: 320, h: 200 }]) }],
  ]) {
    test(`/api/${route} strips on true and on nothing else`, async ({ request }) => {
      const capture = async (strip) => {
        const res = await request.get(`${webUiUrl}/api/${route}`, { params: { url: pageUrl, strip, ...params } });
        const [, image] = (await res.text()).match(/data:image\/png;base64,([^"]+)/);
        return colours(Buffer.from(image, "base64"));
      };
      expect(await capture("true")).toEqual(CONTENT_ONLY);
      expect(await capture("yes")).toEqual(WHOLE_PAGE);
    });
  }
});
