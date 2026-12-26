// Isolated Playwright checks against qa-server.py. Only synthetic credentials.
const { chromium } = require("../frontend/node_modules/playwright");
const assert = require("node:assert/strict");
const fs = require("fs");
const app = "http://127.0.0.1:" + (process.env.QA_PORT || 3138);
const host = "http://127.0.0.1:8140",
  screens = "data/keyqa/";
const keyA = "sk-offline-isolated-one",
  keyB = "sk-offline-isolated-two";
async function main() {
  fs.mkdirSync(screens, { recursive: true });
  const b = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const errors = [];
    async function setup(width) {
      const p = await b.newPage({ viewport: { width, height: 900 } });
      p.setDefaultTimeout(4500);
      p.on("pageerror", (e) => errors.push(e.message));
      await p.route("**/api/v1/**", async (route) => {
        const req = route.request();
        if (!req.url().endsWith("/session"))
          for (const key of [keyA, keyB])
            assert.ok(
              !JSON.stringify([req.headers(), req.postData()]).includes(key),
            );
        await route.fulfill({
          response: await route.fetch({
            url: req.url().replace(app, host),
            headers: { ...req.headers(), origin: "http://127.0.0.1:3138" },
          }),
        });
      });
      await p.goto(app + "/", { waitUntil: "networkidle" });
      await p.locator("#providerKey").waitFor();
      assert.equal(await p.locator(".composer").count(), 0);
      assert.equal(
        await p.locator("#providerKey").getAttribute("type"),
        "password",
      );
      assert.ok(
        await p.evaluate(() => document.body.scrollWidth <= innerWidth),
      );
      await p.screenshot({ path: screens + width + ".png", fullPage: true });
      return p;
    }
    async function connect(p, key) {
      await p.fill("#providerKey", key);
      await p.getByText("连接并进入工作台").click();
    }
    const a = await setup(1440),
      b2 = await setup(390);
    await connect(a, "sk-invalid-never-connect");
    await a.getByRole("alert").waitFor();
    assert.equal(await a.locator(".composer").count(), 0);
    await Promise.all([connect(a, keyA), connect(b2, keyB)]);
    const input = a.getByLabel("创作素材");
    await input.fill("归第一个工作区");
    await b2.getByLabel("创作素材").waitFor();
    await a.getByText("仅保存", { exact: true }).click();
    await a.waitForURL(/id=/);
    await a.reload({ waitUntil: "networkidle" });
    assert.equal(await input.inputValue(), "归第一个工作区");
    for (const p of [a, b2]) {
      const storage = await p.evaluate(() =>
        JSON.stringify([sessionStorage, localStorage, document.cookie]),
      );
      assert.ok(!storage.includes(keyA) && !storage.includes(keyB));
    }
    await b2.goto(a.url(), { waitUntil: "networkidle" });
    assert.equal(await b2.getByLabel("创作素材").inputValue(), "");
    assert.ok(
      !(await b2.locator("body").innerText()).includes("归第一个工作区"),
    );
    await a.getByText("API Key 设置").click();
    assert.ok(!(await a.locator("dialog").innerText()).includes(keyA));
    await a.getByText("断开或更换 API Key").click();
    await a.locator("#providerKey").waitFor();
    await a.reload({ waitUntil: "networkidle" });
    await connect(a, keyB);
    await a.locator(".composer").waitFor();
    assert.ok(
      !(await a.locator("body").innerText()).includes("归第一个工作区"),
    );
    assert.equal(await input.inputValue(), "");
    assert.deepEqual(errors, []);
    console.log(
      "PASS access gate, invalid key, persistence, switch, two isolated browsers, mobile",
    );
  } finally {
    await b.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
