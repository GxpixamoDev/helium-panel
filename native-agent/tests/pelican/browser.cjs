const { chromium } = require("playwright-core");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const assert = require("node:assert/strict");
const path = require("node:path");
const lab = process.env.HELIUM_TEST_DIR;
const cfg = JSON.parse(fs.readFileSync(path.join(lab, "fixture.json")));
const node = JSON.parse(fs.readFileSync(path.join(lab, "node.json")));
const origin = node.Issuer;
let rec;
function fixture(command) {
  execFileSync("php", [path.join(__dirname, "fixture.php"), command]);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(check, what) {
  for (let i = 0; i < 80; i++) {
    if (await check()) return;
    await sleep(250);
  }
  throw Error("timeout: " + what);
}
async function login(browser, email) {
  const context = await browser.newContext({
    viewport: { width: 1500, height: 1000 },
  });
  const p = await context.newPage();
  p.on("pageerror", (e) => console.log("browser error", e.message));
  p.on("response", (r) => {
    if (r.status() >= 500)
      console.log("HTTP", r.status(), r.url().split("?")[0]);
  });
  await p.goto(origin + "/login");
  await p.locator("input[type=text]:visible").first().fill(email);
  await p.locator("input[type=password]").fill(cfg.password);
  await p.locator("button[type=submit]").click();
  await p.waitForURL((u) => !u.pathname.includes("login"), { timeout: 30000 });
  return p;
}
function kernel() {
  const output = execFileSync(
    process.env.HELIUM_NODE_EXEC,
    [
      "systemctl show helium-" +
        rec.uuid +
        ".service -p MainPID -p MemoryCurrent -p ActiveState",
    ],
    { encoding: "utf8" },
  );
  return Object.fromEntries(
    output
      .trim()
      .split("\n")
      .map((line) => line.split("=")),
  );
}
async function test() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
    args: [
      "--enable-unsafe-swiftshader",
      ...(process.env.HELIUM_TEST_NO_SANDBOX === "1" ? ["--no-sandbox"] : []),
    ],
  });
  try {
    const page = await login(browser, "admin@fixture.test");
    await page.goto(origin + "/admin/servers/create");
    await page.evaluate(async (cfg) => {
      const component = [...document.querySelectorAll("[wire\\:id]")]
        .map((e) => e.__livewire)
        .find((c) => c?.snapshot.memo.name.endsWith("CreateServer"));
      const w = component.$wire;
      await w.$set("data", {
        ...w.data,
        name: "Phase 3 Java",
        node_id: cfg.node,
        owner_id: cfg.owner,
        egg_id: cfg.egg,
        startup: "java Fixture",
        select_startup: "java Fixture",
        image: "helium/java-fixture:1",
        select_image: "helium/java-fixture:1",
        skip_scripts: "1",
        start_on_completion: "0",
        unlimited_cpu: "0",
        unlimited_mem: "0",
        disk: 0,
        swap: 0,
        io: 500,
        allocation_additional: [],
        environment: [],
        server_variables: [],
      });
      await w.$set("data.cpu", 25, false);
      await w.$set("data.memory", 192, false);
      await w.$set("data.allocation_id", cfg.allocation, false);
      await w.create();
    }, cfg);
    await page.waitForURL((u) => /\/admin\/servers\/\d+$/.test(u.pathname));
    fixture("viewer");
    rec = JSON.parse(fs.readFileSync(path.join(lab, "record.json")));
    assert.match(rec.uuid, /^[0-9a-f-]{36}$/);
    console.log("Admin form creation and installation callback passed.");
    const url = origin + "/server/" + rec.short + "/console";
    const frames = [];
    page.on("websocket", (ws) =>
      ws.on("framereceived", (m) => {
        try {
          frames.push(JSON.parse(m.payload));
        } catch {}
      }),
    );
    await page.goto(url);
    await until(
      () => frames.some((f) => f.event === "auth success"),
      "owner websocket authentication",
    );
    console.log("Console authenticated");
    const state = () => page.evaluate(() => window.ServerStats.state());
    if ((await state()) !== "running") {
      await page.getByRole("button", { name: "Start", exact: true }).click();
      await until(async () => (await state()) === "running", "start");
    }
    const before = kernel();
    assert.ok(+before.MainPID > 0);
    const input = page.locator('input[wire\\:model="input"]');
    const cmd = "load p3-" + Date.now();
    await input.fill(cmd);
    await input.press("Enter");
    await until(
      () =>
        frames.some(
          (f) => f.event === "console output" && f.args[0].includes(cmd),
        ),
      "console echo",
    );
    assert.ok(
      frames.some(
        (f) => f.event === "stats" && JSON.parse(f.args[0]).cpu_absolute > 0,
      ),
      "positive CPU sample during workload",
    );
    const download = page.waitForEvent("download");
    await page.locator("#console-download").click();
    const file = await (await download).path();
    assert.ok(fs.readFileSync(file, "utf8").includes("echo helium-one " + cmd));
    await until(
      async () =>
        await page.evaluate(
          () =>
            window.ServerStats.latest()?.memory > 0 &&
            window.ServerStats.latest()?.uptime > 0,
        ),
      "resource widgets",
    );
    console.log(
      "Start, terminal echo and rendered memory/uptime passed:",
      await page.evaluate(() => ({
        memory: window.ServerStats.latest().memory,
        uptime: window.ServerStats.latest().uptime,
      })),
    );
    await page.getByRole("button", { name: "Restart", exact: true }).click();
    await until(() => {
      const k = kernel();
      return +k.MainPID > 0 && k.MainPID !== before.MainPID;
    }, "new process after restart");
    const viewer = await login(browser, "viewer@fixture.test");
    let token;
    let viewerClosed = false;
    viewer.on("websocket", (ws) => {
      ws.on("framesent", (m) => {
        const f = JSON.parse(m.payload);
        if (f.event === "auth") token = f.args[0];
      });
      ws.on("close", () => (viewerClosed = true));
    });
    await viewer.goto(url);
    await until(() => !!token, "viewer credential");
    assert.equal(
      await viewer.getByRole("button", { name: "Start", exact: true }).count(),
      0,
    );
    const denied = await viewer.evaluate(
      async ({ token, id, address }) =>
        new Promise((resolve, reject) => {
          const ws = new WebSocket(
            address.replace(/^http/, "ws") + "/api/servers/" + id + "/ws",
          );
          const send = (event, arg) =>
            ws.send(JSON.stringify({ event, args: [arg] }));
          let errors = 0;
          const timer = setTimeout(() => {
            ws.close();
            reject(Error("authorization test timeout"));
          }, 5000);
          ws.onopen = () => send("auth", token);
          ws.onmessage = (e) => {
            const f = JSON.parse(e.data);
            if (f.event === "auth success") {
              send("set state", "stop");
              send("send command", "forbidden");
            }
            if (
              f.event === "daemon error" &&
              f.args[0] === "permission denied" &&
              ++errors === 2
            ) {
              clearTimeout(timer);
              ws.close();
              resolve(errors);
            }
          };
        }),
      { token, id: rec.uuid, address: node.Audience },
    );
    assert.equal(denied, 2);
    assert.equal(kernel().ActiveState, "active");
    fixture("revoke");
    await until(() => viewerClosed, "subuser revocation");
    await viewer.context().close();
    console.log(
      "Restart, signed read-only permissions and active revocation passed.",
    );
    await page.getByRole("button", { name: "Stop", exact: true }).click();
    await until(async () => (await state()) === "offline", "graceful stop");
    assert.equal(kernel().MainPID, "0");
    await page.goto(origin + "/admin/servers/" + rec.id + "/edit");
    const edit = page
      .locator('[wire\\:click*="mountAction"][wire\\:click*="Delete"]')
      .first();
    await edit.click();
    await page
      .locator(".fi-modal-window:visible")
      .getByRole("button", { name: "Delete", exact: true })
      .click();
    await page.waitForURL((u) => u.pathname === "/admin/servers", {
      timeout: 20000,
    });
    fixture("verify-delete");
    execFileSync(process.env.HELIUM_NODE_EXEC, [
      `test ! -e /var/lib/helium-data/${rec.uuid} && test ! -e /var/lib/helium-registry/${rec.uuid}.json && test ! -e /run/helium-agent/${rec.uuid}.stdin`,
    ]);
    assert.equal(kernel().MainPID, "0");
    console.log(
      "Stop, confirmed admin deletion, allocation release and node cleanup passed.",
    );
  } finally {
    await browser.close();
  }
}
test().catch((e) => {
  console.error(e.stack);
  process.exitCode = 1;
});
