// Offline check. Use only against the disposable test server, never a user's account.
import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({
  viewport: { width: 1360, height: 925 },
  permissions: ["clipboard-read", "clipboard-write"],
});
const base = "http://127.0.0.1:3000";
const btn = (name) => page.getByRole("button", { name, exact: true });
const request = page.request;
const backend = "http://127.0.0.1:8210";
await page.route("**/api/v1/**", async (route) => {
  const response = await route.fetch({
    url: route.request().url().replace(base, backend),
  });
  await route.fulfill({ response });
});
const stop = async () => {
  const r = await request.get(backend + "/offline-test", {
    headers: { "X-Studio": "local" },
  });
  assert(r.ok());
  return (await r.json()).calls;
};
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const snap = (name) =>
  page.screenshot({
    path: "../docs/evidence/阶段2-1/" + name + ".png",
    fullPage: true,
  });
page.setDefaultTimeout(8000);
try {
  assert.deepEqual(await stop(), []);
  await page.goto(base, { waitUntil: "networkidle" });
  const field = page.getByLabel("创作内容");
  const title = "把纸飞机带到太空扔出去，它能一路滑翔到月球吗？";
  await field.fill("一张纸飞机到月球的距离。");
  await btn("找选题").click();
  await btn("确认发送").click();
  await page.getByRole("button", { name: /把纸飞机带到太空/ }).click();
  assert.deepEqual(await stop(), ["idea"]);
  await btn("选定并调研").click();
  await page.locator(".planning").waitFor();
  assert.equal(await page.locator(".reading").count(), 0);
  assert.deepEqual(await stop(), ["idea", "research"]);
  await page.reload({ waitUntil: "networkidle" });
  await btn("分段结构").count();
  await page.locator(".planning").waitFor();
  await page
    .getByLabel("讲述要点1", { exact: true })
    .fill("只做隔离测试，不是正式稿件。".repeat(10));
  await page.getByLabel("秒数1", { exact: true }).fill("17");
  await btn("下移第2段").click();
  await btn("上移第3段").click();
  await btn("添加一段").click();
  await page.locator("button[aria-label^='删除第']").last().click();
  await btn("保存结构").click();
  await page.getByText("已保存，尚未写稿").waitFor();
  await page.reload({ waitUntil: "networkidle" });
  assert.equal(
    await page.getByLabel("秒数1", { exact: true }).inputValue(),
    "17",
  );
  assert.deepEqual(await stop(), ["idea", "research"]);
  for (const width of [320, 390, 1360]) {
    await page.setViewportSize({ width, height: 844 });
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  }
  await btn("确认结构并写稿").click();
  await page.locator(".reading").waitFor();
  const content = await page.locator(".reading").innerText();
  assert(content.includes("只做隔离测试"));
  assert.deepEqual(await stop(), ["idea", "research", "script"]);
  await btn("复制逐字稿").click();
  assert.equal(
    await page.evaluate(() => navigator.clipboard.readText()),
    content,
  );
  const d = page.waitForEvent("download");
  await btn("下载 TXT").click();
  const file = await d;
  assert(file.suggestedFilename().endsWith(".txt"));
  const { readFile } = await import("node:fs/promises");
  assert.equal(await readFile(await file.path(), "utf8"), content);
  await btn("分镜建议").click();
  assert((await page.locator(".shot").count()) >= 2);
  await btn("核对与来源").click();
  await page.locator(".facts").waitFor();
  await page.reload({ waitUntil: "networkidle" });
  assert.equal(await page.locator(".reading").innerText(), content);
  await btn("查看已确认结构与来源").click();
  await btn("查看写稿进度与稿件").click();
  await page.locator(".reading").waitFor();
  await btn("新建创作").click();
  await field.fill(title);
  await btn("调研选题").click();
  await btn("确认联网调研").click();
  await page.locator(".cache").waitFor();
  await page.locator(".planning").waitFor();
  assert.deepEqual(await stop(), ["idea", "research", "script"]);
  await page.setViewportSize({ width: 390, height: 844 });
  await btn("回到工作台").click();
  await field.fill("另一个题目是什么？");
  await btn("调研选题").click();
  await btn("确认联网调研").click();
  await page.locator(".planning").waitFor();
  await btn("回到工作台").click();
  await field.fill("先存一下，不调用模型");
  await btn("仅保存").click();
  await page.getByText("已保存", { exact: true }).waitFor();
  assert.deepEqual(await stop(), ["idea", "research", "script", "research"]);
  assert.deepEqual(errors, []);
  console.log(
    "Offline UI passed. Select topic, research, edit/save, reload, explicit confirmation, copy/TXT, history, new topic, local save.",
  );
} finally {
  await browser.close();
}
