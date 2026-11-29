const { chromium } = require("playwright-core");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const assert = require("node:assert/strict");
const path = require("node:path");
const lab = process.env.HELIUM_TEST_DIR;
const cfg = JSON.parse(fs.readFileSync(path.join(lab, "fixture.json")));
const node = JSON.parse(fs.readFileSync(path.join(lab, "node.json")));
const origin = node.Issuer;
const initialFailure = process.argv.includes("--initial-failure");
const testConfig = JSON.parse(
  fs.readFileSync(path.join(lab, "vanilla-fixture.json")),
);
const fixture = () =>
  JSON.parse(
    execFileSync(
      "php",
      [path.join(__dirname, "vanilla-fixture.php"), "state"],
      { encoding: "utf8" },
    ),
  );
const remote = (cmd) =>
  execFileSync(process.env.HELIUM_NODE_EXEC, [cmd], {
    encoding: "utf8",
  }).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(check, what) {
  for (let i = 0; i < 180; i++) {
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
    page.on("response", async (r) => {
      if (r.url().includes("/update"))
        try {
          for (const c of (await r.json()).components || []) {
            const errors = JSON.parse(c.snapshot).memo.errors;
            if (errors && Object.keys(errors).length)
              console.log("Form validation", errors);
          }
        } catch {}
    });
    await page.evaluate(
      async (cfg) => {
        const component = [...document.querySelectorAll("[wire\\:id]")]
          .map((e) => e.__livewire)
          .find((c) => c?.snapshot.memo.name.endsWith("CreateServer"));
        const w = component.$wire;
        await w.$set("data", {
          ...w.data,
          name: cfg.name,
          node_id: cfg.node,
          owner_id: cfg.owner,
          egg_id: cfg.vanillaEgg,
          startup:
            "java -Xms128M -XX:MaxRAMPercentage=95.0 -jar {{SERVER_JARFILE}}",
          select_startup:
            "java -Xms128M -XX:MaxRAMPercentage=95.0 -jar {{SERVER_JARFILE}}",
          image: "ghcr.io/pelican-eggs/yolks:java_21",
          select_image: "ghcr.io/pelican-eggs/yolks:java_21",
          skip_scripts: "0",
          start_on_completion: "0",
          unlimited_cpu: "0",
          unlimited_mem: "0",
          disk: 0,
          swap: 0,
          io: 500,
          allocation_additional: [],
          environment: {
            SERVER_JARFILE: "phase5.jar",
            VANILLA_VERSION: cfg.version,
          },
          server_variables: [],
        });
        await w.$set("data.cpu", 100, false);
        await w.$set("data.memory", 512, false);
        await w.$set("data.allocation_id", cfg.allocation, false);
        await w.create();
      },
      {
        ...cfg,
        name: testConfig.name,
        vanillaEgg: testConfig.egg,
        version: initialFailure ? "not-a-release" : "1.21.1",
      },
    );
    await page.waitForURL((u) => /\/admin\/servers\/\d+$/.test(u.pathname));
    const rec = fixture();
    assert.match(rec.uuid, /^[0-9a-f-]{36}$/);
    assert.match(testConfig.peer, /^[0-9a-f-]{36}$/);
    const root = "/var/lib/helium-data/" + rec.uuid;
    const peer = "/var/lib/helium-data/" + testConfig.peer;
    const unit = "helium-install-" + rec.uuid + ".service";
    const tenant = origin + "/server/" + rec.short;
    const statePath = "/var/lib/helium-registry/" + rec.uuid + ".install";
    const job = () => JSON.parse(remote("cat " + statePath));
    async function completion(prior, expected) {
      for (let i = 0; i < 180; i++) {
        const j = job();
        if (j.Attempt !== prior && j.Reported) {
          if (j.State !== expected)
            throw Error(
              "Unexpected installation " +
                j.State +
                "; " +
                remote(
                  "tail -c 1800 /var/lib/helium-registry/" +
                    rec.uuid +
                    ".install-log",
                ),
            );
          assert.equal(
            fixture().status,
            expected === "succeeded"
              ? null
              : j.Reinstall
                ? "reinstall_failed"
                : "install_failed",
          );
          return j.Attempt;
        }
        await sleep(1000);
      }
      throw Error("installation completion timeout");
    }
    async function logs(text) {
      await page.goto(origin + "/admin/servers/" + rec.id + "/edit", {
        waitUntil: "domcontentloaded",
      });
      await page
        .getByText("View Install Log", { exact: false })
        .first()
        .click();
      await page.waitForFunction(
        (text) =>
          [...document.querySelectorAll("[wire\\:id]")].some((e) =>
            e.__livewire?.$wire?.mountedActions?.[0]?.data?.logs?.includes(
              text,
            ),
          ),
        text,
        { timeout: 30000 },
      );
    }
    async function change(oldValue, newValue) {
      await page.goto(tenant + "/startup", { waitUntil: "domcontentloaded" });
      const field = page.locator("input").filter({ visible: true });
      const input = await field.evaluateAll(
        (els, v) => els.find((e) => e.value === v)?.id,
        oldValue,
      );
      assert.ok(input, "startup field " + oldValue);
      const el = page.locator("[id=" + JSON.stringify(input) + "]");
      await el.fill(newValue);
      await el.press("Tab");
      await page
        .getByText(oldValue + " -> " + newValue, { exact: true })
        .first()
        .waitFor();
    }
    async function reinstall() {
      await page.goto(tenant + "/settings", { waitUntil: "domcontentloaded" });
      await page
        .getByRole("button", { name: "Reinstall", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Yes, Reinstall", exact: true })
        .click();
    }
    if (initialFailure) {
      await completion(null, "failed");
      await logs("Unknown Minecraft version: not-a-release");
      assert.ok(
        await page.getByText("Install Failed", { exact: true }).count(),
      );
      remote("test ! -e " + root + "/phase5.jar");
      assert.equal(remote("cat " + peer + "/isolation.txt"), "peer data");
      console.log(
        "Initial failure status and install log passed. No JAR was published.",
      );
      return;
    }
    const pid = Number(
      remote("systemctl show " + unit + " -p MainPID --value"),
    );
    assert.ok(pid > 1, "live installer PID");
    remote(
      "test -d /proc/" +
        pid +
        "/root/mnt/server && test ! -e /proc/" +
        pid +
        "/root" +
        peer +
        " && test ! -e /proc/" +
        pid +
        "/root/etc/helium-node && test ! -e /proc/" +
        pid +
        "/root/run/helium-agent/control.sock",
    );
    const uid = remote("stat -c %u /proc/" + pid);
    assert.equal(uid, remote("stat -c %u " + root));
    assert.notEqual(uid, remote("stat -c %u " + peer));
    let attempt = await completion(null, "succeeded");
    const digest = remote("sha1sum " + root + "/phase5.jar").split(" ")[0];
    assert.equal(digest, "59353fb40c36d304f2035d51e7d6e6baa98dc05c");
    await logs("Verified Vanilla 1.21.1");
    console.log(
      "Initial install, admin logs, dedicated UID and installer mount isolation passed.",
      digest,
    );
    await page.goto(tenant + "/console", { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Start", exact: true }).click();
    await until(
      () =>
        remote(
          "journalctl -u helium-" +
            rec.uuid +
            ".service --no-pager -o cat -n 30",
        ).includes("eula"),
      "Minecraft Java first launch",
    );
    assert.match(
      remote("cat " + root + "/server.properties"),
      new RegExp("server-port=" + rec.port),
    );
    await change("phase5.jar", "reinstalled.jar");
    await reinstall();
    attempt = await completion(attempt, "succeeded");
    assert.equal(
      remote("sha1sum " + root + "/reinstalled.jar").split(" ")[0],
      digest,
    );
    await logs("Installed reinstalled.jar");
    console.log("Startup variables, Java launch and reinstall passed.");
    await page.goto(tenant + "/console", { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Start", exact: true }).click();
    await until(
      () =>
        remote(
          "p=$(systemctl show helium-" +
            rec.uuid +
            ".service -p MainPID --value); if test \"$p\" -gt 1; then tr '\\000' ' ' </proc/\"$p\"/cmdline; fi",
        ).endsWith("-jar reinstalled.jar"),
      "Java argv from edited startup variable",
    );
    await change("1.21.1", "not-a-release");
    await reinstall();
    await completion(attempt, "failed");
    await logs("Unknown Minecraft version: not-a-release");
    assert.ok(
      await page.getByText("Reinstall Failed", { exact: true }).count(),
      "admin server condition label",
    );
    assert.equal(
      remote("sha1sum " + root + "/reinstalled.jar").split(" ")[0],
      digest,
    );
    assert.equal(remote("cat " + peer + "/isolation.txt"), "peer data");
    console.log(
      "Pelican reported the failed reinstall and displayed the cause. Existing JAR and peer data survived.",
    );
  } finally {
    await browser.close();
  }
}
test().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
