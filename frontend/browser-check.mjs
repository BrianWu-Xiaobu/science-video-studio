import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
page.setDefaultTimeout(9000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("response", (r) => {
  if (r.status() > 399) console.log(r.status(), r.url());
});
const go = async () => {
  await page.goto("http://127.0.0.1:3000", { waitUntil: "networkidle" });
};
const btn = (name) => page.getByRole("button", { name, exact: true });
const snap = async (name) =>
  page.screenshot({
    path: "../docs/evidence/阶段2-1/" + name + ".png",
    fullPage: true,
  });
const field = page.getByLabel("创作内容");
const testName = "本机保存测试 · " + Date.now();
try {
  await go();
  await snap("01-桌面首页");
  for (const width of [320, 390, 768, 1024, 1400]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
    if (width === 390) {
      await snap("02-窄屏首页");
      await btn("切换侧栏").click();
      await btn("使用指南").click();
      await btn("关闭").click();
      await btn("关闭侧栏").click();
    }
  }
  await btn("换一组").click();
  await field.fill(testName);
  await btn("仅保存").click();
  await page.getByText("已保存", { exact: true }).waitFor();
  await go();
  await page.getByRole("button", { name: testName }).click();
  assert.equal(await page.locator(".prose").textContent(), testName);
  await btn("新建创作").click();
  await field.fill("我对睡眠很感兴趣");
  await btn("找选题").waitFor();
  await page.getByLabel("创作模式").selectOption("rewrite");
  await field.fill(
    "记忆是一个有趣的话题。今天我们要讲讲它。\n这是第二段，请保留原话。",
  );
  await btn("润色稿件").click();
  await page.locator("dialog select.field").selectOption("0");
  await page.locator("dialog textarea").fill("请把开头改成一个生动的问题。");
  assert(!(await page.locator(".excerpt").innerText()).includes("第二段"));
  await snap("03-发送前确认");
  if (process.argv.includes("--live")) {
    await btn("确认发送").click();
    await page.locator(".notice, .answer").first().waitFor();
    await page
      .locator(".answer, .notice:not(:has(svg))")
      .first()
      .waitFor({ timeout: 120000 });
    console.log(await page.locator(".output").innerText());
    assert(
      (await page.locator(".revision").innerText()).endsWith(
        "这是第二段，请保留原话。",
      ),
    );
    await snap("04-真实改稿预览");
    await btn("采纳结果").click();
    await btn("继续编辑").waitFor();
    await go();
    await page.locator(".history .row").first().click();
    await page.getByText("已采纳", { exact: true }).waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await snap("05-重开已采纳稿");
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  }
  assert.deepEqual(errors, []);
  console.log("browser flows OK");
} finally {
  await browser.close();
}
