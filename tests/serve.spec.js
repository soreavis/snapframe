const { test, expect } = require("@playwright/test");
const { spawn } = require("child_process");
const net = require("net");
const path = require("path");

const ROOT = path.join(__dirname, "..");

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

function run(args, env = {}) {
  const child = spawn(process.execPath, args, {
    cwd: ROOT,
    env: { ...process.env, PORT: "", ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const out = { stdout: "", stderr: "" };
  child.stdout.on("data", (d) => (out.stdout += d));
  child.stderr.on("data", (d) => (out.stderr += d));
  const exited = new Promise((resolve) => child.once("exit", resolve));
  return { child, out, exited };
}

async function expectServing(args, env, port) {
  const { child, out, exited } = run(args, env);
  try {
    await expect.poll(() => out.stdout, { timeout: 10_000 }).toContain(`http://localhost:${port}`);
    const res = await fetch(`http://127.0.0.1:${port}/`);
    expect(res.status).toBe(200);
  } finally {
    child.kill();
    await exited;
  }
}

test("serve --port listens on the given port", async () => {
  const port = await freePort();
  await expectServing(["bin/snapframe.js", "serve", "--port", String(port)], {}, port);
});

test("PORT sets the port of the web UI", async () => {
  const port = await freePort();
  await expectServing(["server.js"], { PORT: String(port) }, port);
});

async function expectRefused(args, env, message) {
  const { child, out, exited } = run(args, env);
  const timer = setTimeout(() => child.kill(), 10_000);
  try {
    expect(await exited).toBe(1);
    expect(out.stderr).toContain(message);
    expect(out.stderr).not.toContain("    at ");
    expect(out.stdout).toBe("");
  } finally {
    clearTimeout(timer);
  }
}

for (const bad of ["abc", "0", "70000", "80.5"]) {
  test(`serve --port ${bad} is refused`, async () => {
    await expectRefused(["bin/snapframe.js", "serve", "--port", bad], {}, `Invalid port: ${bad}`);
  });
}

test("serve --port without a value is refused", async () => {
  await expectRefused(["bin/snapframe.js", "serve", "--port"], {}, "--port needs a value");
});

test("an invalid PORT stops node server.js", async () => {
  await expectRefused(["server.js"], { PORT: "abc" }, "Invalid port: abc");
});

test("a port in use is reported, not announced as running", async () => {
  const taken = net.createServer();
  await new Promise((resolve) => taken.listen(0, "127.0.0.1", resolve));
  try {
    const port = String(taken.address().port);
    await expectRefused(["bin/snapframe.js", "serve", "--port", port], {}, "EADDRINUSE");
    await expectRefused(["server.js"], { PORT: port }, "EADDRINUSE");
  } finally {
    await new Promise((resolve) => taken.close(resolve));
  }
});
