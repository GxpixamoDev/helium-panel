// Requires the two operations.php servers, including "prepare" for backup permissions.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");
const { createHash, randomBytes } = require("node:crypto");
const path = require("node:path");
const lab = process.env.HELIUM_TEST_DIR;
const { password } = require(lab + "/fixture.json");
const origin = require(lab + "/node.json").Issuer;
const { java, luanti } = require(lab + "/operations.json").servers;
const token = randomBytes(6).toString("hex");
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function login(browser, email) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  page.setDefaultTimeout(25000);
  await page.goto(origin + "/login", {waitUntil:"domcontentloaded"});
  await page.locator("input[type=text]:visible").first().fill(email);
  await page.locator("input[type=password]").fill(password);
  await page.locator("button[type=submit]").click();
  await page.waitForURL(u => !u.pathname.includes("login"), {waitUntil:"domcontentloaded"});
  return page;
}
async function api(page, method, suffix, body, server = java) {
  const url = origin + "/api/client/servers/" + server + "/" + suffix;
  const xsrf = (await page.context().cookies(origin)).find(c => c.name === "XSRF-TOKEN");
  const headers = {Accept:"application/json", "X-Requested-With":"XMLHttpRequest"};
  if (xsrf) headers["X-XSRF-TOKEN"] = decodeURIComponent(xsrf.value);
  if (typeof body === "string") headers["Content-Type"] = "text/plain";
  return page.request.fetch(url, {method, headers, data:body});
}
async function good(res) {
  if (!res.ok()) throw new Error(res.status()+" "+(await res.text()).slice(0,300));
  return res;
}
async function poll(fn, label) {
  let last;
  for (let i=0; i<70; i++) {
    try { last = await fn(); if (last) return last; } catch(e) { last=e.message; }
    await pause(1000);
  }
  throw new Error("Timeout waiting for "+label+" ("+last+")");
}
async function backups(page) {
  return (await (await good(await api(page,"GET","backups"))).json()).data.map(i=>i.attributes);
}
const files = { original: "original-"+token, changed:"changed-"+token };
const file = "proof-"+token+".txt";
const extra = "new-"+token+".txt";
async function write(page, name, value) {
  await good(await api(page,"POST","files/write?file="+encodeURIComponent(name),value));
}
async function read(page,name) {
  return (await good(await api(page,"GET","files/contents?file="+encodeURIComponent(name)))).text();
}
async function run(browser) {
  const owner = await login(browser,"admin@fixture.test");
  await write(owner,file,files.original);
  await good(await api(owner,"POST","files/copy",{location:file}));
  const copy=file.replace(/\.txt$/," copy.txt");
  await good(await api(owner,"PUT","files/rename",{root:"/",files:[{from:copy,to:"copied-"+file}]}));
  await good(await api(owner,"POST","files/chmod",{root:"/",files:[{file:"copied-"+file,mode:"0600"}]}));
  assert.equal(await read(owner,"copied-"+file),files.original);
  console.log("Panel copy, rename and chmod passed");
  await write(owner,file+".skip","excluded");
  const view = origin+"/server/"+java.slice(0,8)+"/backups";
  await owner.goto(view,{waitUntil:"domcontentloaded"});
  const create = owner.locator('[wire\\:click*="mountAction"][wire\\:click*="create"]:visible').first();
  await create.click();
  const modal = owner.locator(".fi-modal-window:visible");
  await modal.locator('input[id$=".name"]').fill("UI "+token);
  await modal.locator('textarea[id$=".ignored"]').fill("*.skip");
  await modal.locator('button[type=submit]').last().click();
  const b = await poll(async()=> (await backups(owner)).find(i=>i.name==="UI "+token && i.is_successful), "successful backup callback");
  console.log("Existing backup UI created archive and recorded its callback");
  const endpoint = "backups/"+b.uuid;
  const dl = await (await good(await api(owner,"GET",endpoint+"/download"))).json();
  const link = dl.attributes.url;
  const res = await owner.request.get(link);
  await good(res);
  const bytes = await res.body();
  assert.equal("sha256:"+createHash("sha256").update(bytes).digest("hex"),b.checksum);
  assert.equal(bytes.length,b.bytes);
  const list = execFileSync("tar",["-tzf","-"],{input:bytes}).toString().split("\n");
  assert.ok(list.includes(file)); assert.ok(!list.includes(file+".skip"));
  assert.equal((await owner.request.get(link)).status(),403);
  console.log("Signed download, SHA-256, archive size, ignores and token replay passed");
  const viewer = await login(browser,"viewer@fixture.test");
  await good(await api(viewer,"GET","backups"));
  for(const [method,op,body] of [["GET","/download"],["POST","/restore",{truncate:true}],["DELETE",""]]) {
    assert.equal((await api(viewer,method,endpoint+op,body)).status(),403);
  }
  assert.ok([403,404].includes((await api(owner,"GET",endpoint,undefined,luanti)).status()));
  await viewer.close();
  await write(owner,file,files.changed);
  await write(owner,extra,"keep-on-overlay");
  await good(await api(owner,"POST",endpoint+"/restore",{truncate:false}));
  await poll(async()=> (await read(owner,file))===files.original,"overlay restore");
  assert.equal(await read(owner,extra),"keep-on-overlay");
  await poll(async()=>{const r=await api(owner,"GET",endpoint);return r.ok()}, "server accessible");
  await write(owner,file,files.changed);
  await good(await api(owner,"POST",endpoint+"/restore",{truncate:true}));
  await poll(async()=> (await read(owner,file))===files.original,"truncate restore");
  assert.equal((await api(owner,"GET","files/contents?file="+extra)).status(),404);
  console.log("Overlay and truncate restored original contents; subuser and peer access checks passed");
  await good(await api(owner,"DELETE",endpoint));
  assert.ok(!(await backups(owner)).some(i=>i.uuid===b.uuid));
  console.log("Backup deletion passed");
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||"/usr/bin/chromium",args:["--disable-dev-shm-usage","--renderer-process-limit=2",...(process.env.HELIUM_TEST_NO_SANDBOX==="1"?["--no-sandbox"]:[])]});
 try {await run(browser);} finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
