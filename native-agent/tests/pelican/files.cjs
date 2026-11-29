// Chromium E2E against the two disposable servers from file-fixture.php.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { randomBytes } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const lab = process.env.HELIUM_TEST_DIR;
const cfg = require(lab + "/fixture.json");
const origin = require(lab + "/node.json").Issuer;
const [first, second] = require(lab + "/file-servers.json");
const folder = "files-" + randomBytes(4).toString("hex");
const content = randomBytes(1048591);
const base = (s) => origin + "/server/" + s.short + "/files";
async function visit(page, url) {
  await page.goto(url, { waitUntil: "domcontentloaded" });
}
async function login(browser, email) {
  const page = await browser.newPage({
    viewport: { width: 1500, height: 1000 },
  });
  page.setDefaultTimeout(45000);
  await visit(page, origin + "/login");
  await page.locator("input[type=text]:visible").first().fill(email);
  await page.locator("input[type=password]").fill(cfg.password);
  await page.locator("button[type=submit]").click();
  await page.waitForURL((u) => !u.pathname.includes("login"), {
    waitUntil: "domcontentloaded",
  });
  return page;
}
async function create(page, action, data) {
  await page
    .locator('[wire\\:click*="' + action + '"]')
    .first()
    .click();
  await page
    .locator('input[id="mountedActionSchema0.name"]:visible')
    .first()
    .fill(data.name);
  if (data.editor) {
    await page.evaluate(async (text) => {
      const c = [...document.querySelectorAll("[wire\\:id]")]
        .map((e) => e.__livewire)
        .find((c) => c.$wire?.mountedActions?.[0]?.name === "new_file");
      await c.$wire.$set("mountedActions.0.data.editor", text, false);
    }, data.editor);
  }
  await page
    .locator(".fi-modal-window:visible button[type=submit]")
    .last()
    .click();
  await page.getByText(data.name, { exact: true }).first().waitFor();
}
async function download(page, server, name) {
  const response = await page.request.get(base(server) + "/download/" + name, {
    maxRedirects: 0,
  });
  assert.ok(
    [302, 303].includes(response.status()),
    "Panel download redirect " + response.status(),
  );
  const url = response.headers().location;
  const pending = page.waitForEvent("download");
  await page.evaluate((url) => {
    const a = document.createElement("a");
    a.href = url;
    document.body.append(a);
    a.click();
    a.remove();
  }, url);
  const file = await pending;
  assert.equal(file.suggestedFilename(), name.split("/").pop());
  const bytes = fs.readFileSync(await file.path());
  assert.equal(
    (await page.request.get(url)).status(),
    403,
    "signed download is single-use",
  );
  return bytes;
}
async function api(page, s, method, op, data) {
  return page.evaluate(
    async ({ id, method, op, data }) => {
      const xsrf = document.cookie
        .split("; ")
        .find((v) => v.startsWith("XSRF-TOKEN="));
      const headers = {
        Accept: "application/json",
        "X-Requested-With": "XMLHttpRequest",
      };
      if (xsrf) headers["X-XSRF-TOKEN"] = decodeURIComponent(xsrf.slice(11));
      if (data) headers["Content-Type"] = "application/json";
      const res = await fetch("/api/client/servers/" + id + "/files/" + op, {
        method,
        headers,
        body: data ? JSON.stringify(data) : undefined,
      });
      return res.status;
    },
    { id: s.uuid, method, op, data },
  );
}
async function test() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
    args: process.env.HELIUM_TEST_NO_SANDBOX === "1" ? ["--no-sandbox"] : [],
  });
  try {
    const owner = await login(browser, "admin@fixture.test");
    await visit(owner, base(first));
    await create(owner, "new_folder", { name: folder });
    await visit(owner, base(first) + "/" + folder);
    await create(owner, "new_file", { name: "note.txt", editor: "original" });
    assert.equal(
      (await download(owner, first, folder + "/note.txt")).toString(),
      "original",
    );
    console.log("Folder browsing and file creation passed.");
    await visit(owner, base(first) + "/edit/" + folder + "/note.txt/");
    await owner.getByRole("button", { name: "Save", exact: true }).waitFor();
    await owner.evaluate(async () => {
      const c = [...document.querySelectorAll("[wire\\:id]")]
        .map((e) => e.__livewire)
        .find((c) => c.$wire?.data?.editor === "original");
      await c.$wire.$set("data.editor", "edited", false);
    });
    await Promise.all([
      owner.waitForResponse(
        (r) => r.request().method() === "POST" && r.url().includes("/update"),
      ),
      owner.getByRole("button", { name: "Save", exact: true }).click(),
    ]);
    assert.equal(
      (await download(owner, first, folder + "/note.txt")).toString(),
      "edited",
    );
    console.log("Editor save and signed download passed.");
    await visit(owner, base(first) + "/" + folder);
    const transfer = owner.waitForResponse(
      (r) =>
        r.request().method() === "POST" &&
        new URL(r.url()).pathname === "/upload/file",
    );
    await owner
      .locator("input[type=file][x-ref=fileInput]")
      .setInputFiles({
        name: "bytes.bin",
        mimeType: "application/octet-stream",
        buffer: content,
      });
    assert.equal((await transfer).status(), 204);
    assert.deepEqual(
      await download(owner, first, folder + "/bytes.bin"),
      content,
    );
    console.log("Browser upload and byte-exact binary download passed.");
    await visit(owner, base(second));
    await create(owner, "new_folder", { name: folder });
    await visit(owner, base(second) + "/" + folder);
    await create(owner, "new_file", { name: "note.txt", editor: "second" });
    assert.equal(
      (await download(owner, second, folder + "/note.txt")).toString(),
      "second",
    );
    const viewer = await login(browser, "viewer@fixture.test");
    await visit(viewer, base(first) + "/" + folder);
    await viewer.getByText("note.txt", { exact: true }).first().waitFor();
    assert.equal(
      (await download(viewer, first, folder + "/note.txt")).toString(),
      "edited",
    );
    for (const [method, op, data] of [
      ["GET", "upload"],
      ["POST", "write?file=/" + folder + "/note.txt"],
      ["POST", "delete", { root: "/" + folder, files: ["note.txt"] }],
    ]) {
      assert.equal(await api(viewer, first, method, op, data), 403, op);
    }
    assert.ok(
      [403, 404].includes(
        await api(
          viewer,
          second,
          "GET",
          "contents?file=/" + folder + "/note.txt",
        ),
      ),
    );
    console.log(
      "Read-only subuser can browse and download, is denied write, upload, deletion and access to the second server.",
    );
    const fixture = (command) =>
      execFileSync("php", [
        require("node:path").join(__dirname, "file-fixture.php"),
        command,
      ]);
    fixture("grant-create");
    try {
      assert.equal(
        await api(viewer, first, "POST", "write?file=/" + folder + "/note.txt"),
        409,
      );
      await visit(viewer, base(first) + "/" + folder);
      for (const [name, status] of [
        ["added.txt", 204],
        ["note.txt", 400],
      ]) {
        const upload = viewer.waitForResponse(
          (r) =>
            r.request().method() === "POST" &&
            new URL(r.url()).pathname === "/upload/file",
        );
        await viewer
          .locator("input[type=file][x-ref=fileInput]")
          .setInputFiles({
            name,
            mimeType: "text/plain",
            buffer: Buffer.from("added"),
          });
        assert.equal((await upload).status(), status);
      }
      assert.equal(
        (await download(viewer, first, folder + "/added.txt")).toString(),
        "added",
      );
      assert.equal(
        (await download(viewer, first, folder + "/note.txt")).toString(),
        "edited",
      );
    } finally {
      fixture("read-only");
    }
    console.log(
      "Create-only grant permitted a new upload and protected existing contents from both write paths.",
    );
    const remote = process.env.HELIUM_NODE_EXEC;
    for (const s of [first, second]) assert.match(s.uuid, /^[0-9a-f-]{36}$/);
    const roots = [first, second].map((s) => "/var/lib/helium-data/" + s.uuid);
    const accounts = execFileSync(
      remote,
      ["stat -c '%U %a' " + roots.join(" ")],
      { encoding: "utf8" },
    )
      .trim()
      .split("\n");
    assert.notEqual(accounts[0], accounts[1]);
    for (let i = 0; i < 2; i++) {
      const [user, mode] = accounts[i].split(" ");
      assert.match(user, /^helium-[a-z]+$/);
      assert.equal(mode, "700");
      execFileSync(remote, [
        "runuser -u " +
          user +
          " -- test ! -r " +
          roots[1 - i] +
          "/" +
          folder +
          "/note.txt",
      ]);
    }
    console.log(
      "Independent contents at identical paths and mutual Linux account isolation passed.",
    );
    await visit(owner, base(first));
    const row = owner
      .locator("tr")
      .filter({ has: owner.getByText(folder, { exact: true }) });
    await row
      .locator('[wire\\:click*="delete"],[x-on\\:click*="delete"]')
      .first()
      .click();
    await owner
      .locator(".fi-modal-window:visible button[type=submit]")
      .last()
      .click();
    await row.waitFor({ state: "detached" });
    assert.equal(
      (await download(owner, second, folder + "/note.txt")).toString(),
      "second",
    );
    execFileSync(remote, ["test ! -e " + roots[0] + "/" + folder]);
    console.log(
      "Recursive UI deletion passed; the second server retained its file.",
    );
  } finally {
    await browser.close();
  }
}
test().catch((e) => {
  console.error(e.message.replace(/token=[^\s]+/g, "token=[redacted]"));
  process.exitCode = 1;
});
