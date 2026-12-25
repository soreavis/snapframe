// @ts-check
const { test, expect } = require("@playwright/test");
const dgram = require("dgram");
const dns = require("dns");
const http = require("http");
const net = require("net");
const { promisify } = require("util");

// Everything stays on loopback: the names below resolve to these addresses in this
// process, and a connection to outside.localhost or slow.localhost ends at a local server.
const OUTSIDE = "outside.localhost";
const SLOW = "slow.localhost"; // resolves when a test calls answerSlow()
const ADDRESSES = {
  [OUTSIDE]: ["203.0.113.10"],
  [SLOW]: ["203.0.113.10"],
  "outside-ipv6.localhost": ["2001:db8::1"],
  "internal.localhost": ["127.0.0.1"],
  "localhost.": ["127.0.0.1"],
  "mapped.localhost": ["::ffff:169.254.169.254"],
  "nat64.localhost": ["64:ff9b::a9fe:a9fe"],
  "unspecified.localhost": ["::"],
  "unique-local.localhost": ["fc01::1"],
  "link-local.localhost": ["fe90::1"],
  "azure.localhost": ["168.63.129.16"],
  "second.localhost": ["203.0.113.10", "10.0.0.1"],
  "unreachable.localhost": ["224.0.0.1", "255.255.255.255"], // the system refuses both at once
};

const PAGES = {
  "/refresh": (target) => `<meta http-equiv="refresh" content="0;url=${target}">`,
  "/script": (target) => `<script>location.href = "${target}"</script>`,
  "/late": (target) => `<script>setTimeout(() => { location.href = "${target}" }, 800)</script>`,
  "/stripped": (target) => `<header>Site</header><script>
    new MutationObserver(() => { location.href = "${target}" })
      .observe(document.querySelector("header"), { attributes: true });
  </script>`,
  "/late-image": (target) => `<script>setTimeout(() => { new Image().src = "${target}" }, 800)</script>`,
  "/image": (target) => `<img src="${target}">`,
  "/frame": (target) => `<iframe src="${target}"></iframe>`,
  "/fetch": (target) => `<script>fetch("${target}").catch(() => {})</script>`,
  "/socket": (target) => `<script>new WebSocket("${target.replace("http", "ws")}")</script>`,
  "/webrtc": (target) => `<script>
    const peer = new RTCPeerConnection({ iceServers: [{ urls: "stun:${new URL(target).host}" }] });
    peer.createDataChannel("");
    peer.createOffer().then((offer) => peer.setLocalDescription(offer));
  </script>`,
};

const { connect } = net;
let capture, outside, internal, internalUdp, outsideUrl, internalPort, internalConnections, answerSlow;

function listen(server) {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));
}

test.beforeAll(async () => {
  const lookup = promisify(dns.lookup);
  dns.lookup[promisify.custom] = async (hostname, options) => {
    if (!ADDRESSES[hostname]) return lookup(hostname, options);
    if (hostname === SLOW) await new Promise((resolve) => { answerSlow = resolve; });
    const entries = ADDRESSES[hostname].map((address) => ({ address, family: net.isIP(address) }));
    return options?.all ? entries : entries[0];
  };
  net.connect = (options, ...rest) =>
    connect([OUTSIDE, SLOW].includes(options.host) ? { host: "127.0.0.1", port: options.port } : options, ...rest);

  delete require.cache[require.resolve("../lib/capture")];
  capture = require("../lib/capture");

  internal = http.createServer((req, res) => res.end("internal"));
  internal.on("connection", () => internalConnections++);
  internalPort = await listen(internal);
  internalUdp = dgram.createSocket("udp4").bind(internalPort, "127.0.0.1");
  internalUdp.on("message", () => internalConnections++);

  outside = http.createServer((req, res) => {
    const { pathname, searchParams } = new URL(req.url, outsideUrl);
    const target = `http://${searchParams.get("host")}:${internalPort}/`;
    const status = Number(pathname.slice(1));
    if (status) return res.writeHead(status, { Location: target }).end();
    res.setHeader("Content-Type", "text/html");
    res.end(PAGES[pathname](target));
  });
  outsideUrl = `http://${OUTSIDE}:${await listen(outside)}`;
});

test.afterAll(() => {
  delete dns.lookup[promisify.custom];
  net.connect = connect;
  internal.close();
  internalUdp.close();
  outside.close();
});

test.beforeEach(() => {
  internalConnections = 0;
});

test.describe("SSRF protection for the first URL", () => {
  for (const host of [
    "mapped.localhost",
    "nat64.localhost",
    "unspecified.localhost",
    "unique-local.localhost",
    "link-local.localhost",
    "azure.localhost",
    "second.localhost",
    "[::1]",
    "[::ffff:127.0.0.1]",
  ]) {
    test(`blocks ${host}`, async () => {
      const { valid, error } = await capture.validateUrl(`http://${host}/`);
      expect(valid).toBe(false);
      expect(error).toContain("private/internal");
    });
  }

  for (const host of [OUTSIDE, "outside-ipv6.localhost", "[2001:db8::1]"]) {
    test(`allows ${host}`, async () => {
      expect((await capture.validateUrl(`http://${host}/`)).valid).toBe(true);
    });
  }
});

test.describe("SSRF protection after the first URL", () => {
  for (const [way, host] of [
    ["301", "127.0.0.1"],
    ["302", "127.0.0.1"],
    ["307", "127.0.0.1"],
    ["refresh", "127.0.0.1"],
    ["script", "127.0.0.1"],
    ["late", "127.0.0.1"],
    ["302", "2130706433"],
    ["302", "0x7f000001"],
    ["302", "[::ffff:127.0.0.1]"],
    ["302", "localhost."],
    ["302", "internal.localhost"],
  ]) {
    test(`blocks ${way} to ${host}`, async () => {
      const error = await capture.captureOne({ url: `${outsideUrl}/${way}?host=${host}`, delay: 1500 }).catch((err) => err);
      expect(internalConnections).toBe(0);
      expect(error.code).toBe("INVALID_URL");
      expect(error.message).toContain("private/internal");
    });
  }

  test("blocks a navigation that --strip sets off", async () => {
    const error = await capture.captureOne({ url: `${outsideUrl}/stripped?host=127.0.0.1`, strip: true }).catch((err) => err);
    expect(internalConnections).toBe(0);
    expect(error.code).toBe("INVALID_URL");
  });

  test("blocks a redirect in batch and PDF captures", async () => {
    const url = `${outsideUrl}/302?host=127.0.0.1`;
    await expect(capture.captureBatch({ url, presets: [{ w: 320, h: 200 }] })).rejects.toThrow("private/internal");
    await expect(capture.capturePdf({ url })).rejects.toThrow("private/internal");
    expect(internalConnections).toBe(0);
  });

  for (const kind of ["image", "frame", "fetch", "socket", "webrtc"]) {
    test(`captures a page without its internal ${kind}`, async () => {
      const { buffer } = await capture.captureOne({ url: `${outsideUrl}/${kind}?host=127.0.0.1` });
      expect(internalConnections).toBe(0);
      expect(buffer.length).toBeGreaterThan(0);
    });
  }

  test("captures a page with an image on an unreachable host", async () => {
    const { buffer } = await capture.captureOne({ url: `${outsideUrl}/image?host=unreachable.localhost` });
    expect(buffer.length).toBeGreaterThan(0);
  });

  test("does not connect to a host that resolves after the capture", async () => {
    await capture.captureOne({ url: `${outsideUrl}/late-image?host=${SLOW}`, delay: 1500 });
    answerSlow();
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(internalConnections).toBe(0);
  });

  test("reports an outside host that refuses the connection", async () => {
    const closed = http.createServer();
    const port = await listen(closed);
    await new Promise((resolve) => closed.close(resolve));
    const error = await capture.captureOne({ url: `http://${OUTSIDE}:${port}/` }).catch((err) => err);
    expect(error.message).toBe("Could not connect to host");
    expect(capture.safeError("Screenshot failed", error)).toBe("Screenshot failed: could not connect");
  });
});
