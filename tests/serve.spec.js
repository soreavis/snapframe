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

for (const bad of ["abc", "0", "70000", "80.5"]) {
  test(`serve --port ${bad} is refused`, async () => {
    const { out, exited } = run(["bin/snapframe.js", "serve", "--port", bad]);
    expect(await exited).toBe(1);
    expect(out.stderr).toContain(`Invalid port: ${bad}`);
    expect(out.stdout).toBe("");
  });
}
