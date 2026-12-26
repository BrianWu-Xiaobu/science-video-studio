// Only connects to local disposable QA server at 8140 (no model or outbound calls).
const { chromium } = require("../frontend/node_modules/playwright");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const app = "http://127.0.0.1:" + (process.env.QA_PORT || 3138),
  api = "http://127.0.0.1:8140/api/v1/episodes";
const folder = "data/audit";
fs.mkdirSync(folder, { recursive: true });
const ff = (args) => execFileSync("ffmpeg", ["-y", "-v", "error", ...args]);
fs.writeFileSync(
  folder + "/s.srt",
  "1\n00:00:00,000 --> 00:00:01,400\n小球入水\n",
);
ff([
  "-f",
  "lavfi",
  "-i",
  "color=c=black:s=64x48:d=2",
  "-c:v",
  "mpeg4",
  folder + "/silent.mp4",
]);
for (const ext of ["mp4", "mov"])
  ff([
    "-i",
    folder + "/silent.mp4",
    "-i",
    folder + "/s.srt",
    "-map",
    "0:v",
    "-map",
    "1:s",
    "-c:v",
    "copy",
    "-c:s",
    "mov_text",
    folder + "/sub." + ext,
  ]);
execFileSync("python3", [
  "-c",
  `import zipfile
with zipfile.ZipFile("data/audit/real.docx","w") as z:
 z.writestr("word/document.xml","<w:document xmlns:w='http://schemas.openxmlformats.org/wordprocessingml/2006/main'><w:body><w:p><w:r><w:t>一条鱼。</w:t></w:r></w:p><w:p><w:r><w:t>两条鱼。</w:t></w:r></w:p></w:body></w:document>")`,
]);
async function main() {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const p = await browser.newPage({ viewport: { width: 1350, height: 900 } });
  p.setDefaultTimeout(7000);
  const err = [],
    posts = [];
  const get = (t) => p.getByText(t, { exact: true }).first();
  const click = (t) => get(t).click();
  const box = p.getByLabel("创作素材");
  const file = p.locator("input[type=file]").first();
  let tests = 0,
    errors = 0;
  const state = async () => {
    const id = new URL(p.url()).searchParams.get("id");
    return (
      await fetch(api + "/" + id, { headers: { "X-Studio": "local" } })
    ).json();
  };
  let disconnected = false;
  await p.route("**/api/v1/**", async (r) => {
    const request = r.request();
    if (disconnected && request.method() === "GET")
      return r.abort("internetdisconnected");
    if (request.method() === "POST")
      posts.push(request.postDataJSON().action || "new");
    const url = request.url().replace(app, "http://127.0.0.1:8140");
    await r.fulfill({
      response: await r.fetch({
        url,
        headers: { ...request.headers(), origin: "http://127.0.0.1:3138" },
      }),
    });
  });
  p.on("pageerror", (e) => err.push(e.message));
  const home = async (t = "") => {
    await p.goto(app + "/", { waitUntil: "networkidle", timeout: 35000 });
    await box.fill(t);
  };
  const manual = async (t, m) => {
    await home(t);
    await p.locator("article summary").first().click();
    await click(m);
    await get("先确定这期怎么讲").waitFor();
  };
  const startOld = async () => {
    await manual("第一句。第二句。第三句。", "审旧稿或选段");
    await click("先选段，不审全文");
    await get("逐字稿").waitFor();
  };
  const settle = async () => {
    await p.waitForTimeout(320);
    await p
      .locator("article .running[role=status]")
      .waitFor({ state: "hidden", timeout: 13000 });
    await p.waitForTimeout(150);
  };
  const submit = async (t) => {
    await click(t);
    await settle();
  };
  async function testcase(name, fn) {
    if (process.argv.length > 2 && !process.argv.slice(2).includes(name))
      return;
    tests++;
    try {
      await fn();
      console.log("PASS", name);
    } catch (e) {
      console.log("FAIL", name, e.message.slice(0, 370));
      errors++;
      await p.screenshot({ path: folder + "/debug-" + name + ".png" });
    }
  }
  try {
    await testcase("imports", async () => {
      await home();
      for (const [name, t] of [
        ["a.txt", "这是一段"],
        ["a.md", "# 文章"],
        ["a.vtt", "WEBVTT\n\n00:00.000 --> 00:01.000\n月亮"],
        ["a.srt", "1\n00:00:01,000 --> 00:00:02,000\n字幕"],
      ]) {
        await file.setInputFiles({
          name,
          mimeType: "text/plain",
          buffer: Buffer.from(t),
        });
        await p.waitForFunction(
          (t) => document.querySelector("textarea")?.value === t,
          t,
        );
      }
      await file.setInputFiles(folder + "/real.docx");
      await p.waitForFunction(() =>
        document.querySelector("textarea").value.includes("两条鱼"),
      );
      assert.equal(await box.inputValue(), "一条鱼。\n两条鱼。");
      await file.setInputFiles({
        name: "bad.docx",
        mimeType: "application/zip",
        buffer: Buffer.from("bad"),
      });
      await p.getByText(/无法读取此 Word/).waitFor();
      await box.fill("https://example.org/test");
      await click("读取公开链接正文");
      await p.waitForFunction(
        () => document.querySelector("textarea").value === "网页正文测试",
      );
      await box.fill("https://invalid.invalid/");
      await click("读取公开链接正文");
      await p.getByText(/无法读取该公开网页/).waitFor();
      const n = posts.length;
      for (const ext of ["mp4", "mov"]) {
        await box.fill("");
        await file.setInputFiles(folder + "/sub." + ext);
        await p.waitForFunction(() =>
          document.querySelector("textarea").value.includes("小球入水"),
        );
      }
      await file.setInputFiles(folder + "/silent.mp4");
      await p.getByText(/没有读到可提取/).waitFor();
      assert.equal(posts.length, n);
    });
    await testcase("save", async () => {
      await home("只保存在本机");
      await click("仅保存");
      await settle();
      assert.equal((await state()).runs.length, 0);
      await box.fill("改过了");
      await click("仅保存");
      await settle();
      await p.reload({ waitUntil: "networkidle" });
      assert.equal(await box.inputValue(), "改过了");
      await click("新建创作");
      assert.equal(await box.inputValue(), "");
      await p.locator("nav button").first().click();
      await settle();
      assert.equal(await box.inputValue(), "改过了");
    });
    await testcase("navigation", async () => {
      await home("未提交的想法");
      await p.reload({ waitUntil: "networkidle" });
      assert.equal(await box.inputValue(), "未提交的想法");
      await click("新建创作");
      assert.equal(await box.inputValue(), "");
    });
    await testcase("reference", async () => {
      await manual("示例内容", "拆讲法");
      await submit("只拆解讲法");
      await click("只借讲法，另起选题");
      await settle();
      let s = await state();
      assert.equal(s.mode, "create");
      assert.ok(!s.text);
      assert.ok(s.brief.angle);
    });
    await testcase("validation", async () => {
      await home("资料全部不支持的测试");
      await submit("分析意图");
      await p.getByLabel("目标观众").fill("");
      assert.ok(await get("确认选题，拟结构").isDisabled());
      await p.getByLabel("目标观众").fill("初中生");
      await submit("确认选题，拟结构");
      const qs = p.getByLabel(/公开核查问题/);
      for (const q of await qs.all()) await q.fill("");
      assert.ok(await get("按这份结构查资料").isDisabled());
      await qs.first().fill("错误结论");
      await qs.last().fill("不可读");
      await submit("按这份结构查资料");
      await p.getByText(/写稿至少需要一项资料/).waitFor();
      assert.ok(await get("确认最终大纲，写稿并审稿").isDisabled());
      await submit("返回调整问题");
      assert.equal((await state()).stage, "outline");
    });
    await testcase("outline", async () => {
      await home("故事的开头");
      await submit("分析意图");
      await p.locator(".options button").last().click();
      await p.locator("summary").filter({ hasText: "我的表达习惯" }).click();
      await p.getByLabel("称呼、术语、禁用词等").fill("不用大家好");
      await click("记在本浏览器");
      await click("保存选择");
      await settle();
      assert.equal((await state()).brief.title, "另一颗球");
      await submit("确认选题，拟结构");
      await p.getByLabel("下移").first().click();
      assert.equal(await p.getByLabel("章标题").first().inputValue(), "段落 2");
      await p.getByLabel("上移").nth(1).click();
      await click("加一章");
      await p.getByLabel("章标题").last().fill("删掉");
      await p.getByLabel("删章").last().click();
      const questions = p.getByLabel(/公开核查问题/);
      await questions.nth(1).fill("错误");
      await questions.nth(2).fill("不可读");
      await submit("保存");
      await p.reload({ waitUntil: "networkidle" });
      assert.equal(await questions.nth(1).inputValue(), "错误");
      await submit("按这份结构查资料");
      let s = await state();
      assert.deepEqual(
        s.findings.map((f) => f.status),
        ["支持", "与原文冲突", "未能核实"],
      );
      assert.equal(s.lines.length, 0);
      const adopt = p.locator(".check input");
      assert.equal(await adopt.count(), 1);
      await adopt.first().uncheck();
      assert.ok(await get("确认最终大纲，写稿并审稿").isDisabled());
      await adopt.first().check();
      await submit("让编导按所选证据调整大纲");
      await click("还原调整前版本");
      await submit("保存");
      await submit("确认最终大纲，写稿并审稿");
      s = await state();
      assert.equal(s.lines.length, 3);
      assert.equal(s.review.comments.length, 3);
      await p.locator(".tag").first().click();
      assert.equal(await p.locator(".body .source").count(), 1);
      await p.getByLabel("看画面").check();
      assert.ok((await p.locator(".direction").count()) > 0);
    });
    await testcase("resume", async () => {
      await home("长篇");
      await submit("分析意图");
      await p.getByLabel("本期标题").fill("超时测试");
      await p.getByLabel("时长（秒）").fill("900");
      await submit("确认选题，拟结构");
      await submit("按这份结构查资料");
      await submit("确认最终大纲，写稿并审稿");
      await p.reload({ waitUntil: "networkidle" });
      await submit("从第 2 章续写");
      const s = await state();
      assert.equal(s.stage, "draft");
      assert.deepEqual(
        s.runs.filter((r) => r.task === "write").map((r) => r.chapters),
        [[1], [2], [2], [3]],
      );
      assert.equal(s.runs.filter((r) => r.task === "review").length, 1);
    });
    await testcase("edits", async () => {
      await startOld();
      p.once("dialog", async (d) => d.accept("第一句"));
      await p.getByText("锁定", { exact: true }).first().click();
      await settle();
      await p.getByLabel("编辑第1句").click();
      await p.locator(".sentence textarea").fill("替换");
      await click("保存并标记复核");
      await p.locator("article [role=alert]").waitFor();
      assert.equal((await state()).lines[0].text, "第一句。");
      await click("取消");
      await p.getByLabel("选择第2句").check();
      await submit("只审这 1 句");
      assert.deepEqual((await state()).reviewScope, [2]);
      await submit("独立审全文");
      await submit("忽略");
      assert.equal(await p.locator(".note").count(), 2);
      await p.getByLabel("选择建议2").check();
      await submit("预览所选修改");
      assert.equal((await state()).lines[1].text, "第二句。");
      await submit("放弃");
      await p.getByLabel("选择建议2").check();
      await p.getByLabel("选择建议3").check();
      await submit("预览所选修改");
      await submit("确认采纳修改");
      const s = await state();
      assert.equal(s.lines[0].text, "第一句。");
      assert.equal(s.lines[1].text, "改过的第二句。");
      assert.equal(s.history.length, 2);
      await click("历史版本 · 2");
      await p.locator(".draftgrid details details summary").first().click();
      assert.ok((await p.locator("del").count()) >= 2);
    });
    await testcase("preserveNotes", async () => {
      await startOld();
      await submit("独立审全文");
      await p.getByLabel("编辑第1句").click();
      await p.locator(".sentence textarea").fill("改写第一句。");
      await p.reload({ waitUntil: "networkidle" });
      await p.locator(".sentence textarea").waitFor();
      assert.equal(
        await p.locator(".sentence textarea").inputValue(),
        "改写第一句。",
      );
      await submit("保存并标记复核");
      assert.equal((await state()).review?.comments.length, 2);
    });
    await testcase("flags", async () => {
      await startOld();
      await submit("独立审全文");
      await submit("联网复核这句");
      await submit("关联到这一句");
      assert.equal(await p.locator("#line1 small.bad").count(), 0);
    });
    await testcase("files", async () => {
      await startOld();
      await submit("确认稿件，给标题与封面建议");
      for (const t of [
        "纯口播 TXT",
        "带来源 MD",
        "分镜",
        "下载 PNG",
        "下载 PNG",
      ]) {
        const [d] = await Promise.all([p.waitForEvent("download"), click(t)]);
        const b = fs.readFileSync(await d.path());
        if (t === "下载 PNG") {
          const vertical = await get("改为横版").isVisible();
          assert.equal(b.readUInt32BE(16), vertical ? 1080 : 1600);
          assert.equal(b.readUInt32BE(20), vertical ? 1920 : 900);
          if (!vertical) {
            await p.locator("input[type=file]").setInputFiles(await d.path());
            await click("改为竖版");
          }
        } else assert.ok(b.toString().includes("第二句。"));
      }
    });
    await testcase("mobile", async () => {
      await p.setViewportSize({ width: 375, height: 800 });
      await startOld();
      await submit("独立审全文");
      assert.ok(
        await p.evaluate(() => document.body.scrollWidth <= innerWidth),
      );
      await p.getByLabel("打开导航").click();
      await click("新建创作");
      assert.ok(
        await p.evaluate(() => document.body.scrollWidth <= innerWidth),
      );
      await p.setViewportSize({ width: 1350, height: 900 });
    });
    await testcase("stale", async () => {
      await startOld();
      const other = await browser.newPage();
      await other.route("**/api/v1/**", async (r) =>
        r.fulfill({
          response: await r.fetch({
            url: r.request().url().replace(app, "http://127.0.0.1:8140"),
            headers: {
              ...r.request().headers(),
              origin: "http://127.0.0.1:3138",
            },
          }),
        }),
      );
      await other.goto(p.url(), { waitUntil: "networkidle" });
      await p.getByLabel("编辑第1句").click();
      await p.locator(".sentence textarea").fill("更新的第一句。");
      await submit("保存并标记复核");
      await other.getByLabel("编辑第1句").click();
      await other.locator(".sentence textarea").fill("过时内容。");
      await other.getByText("保存并标记复核").click();
      await other.locator("article [role=alert]").waitFor({ timeout: 5000 });
      assert.equal((await state()).lines[0].text, "更新的第一句。");
      await other.close();
    });
    await testcase("reuse", async () => {
      await home("查三个问题");
      await submit("分析意图");
      await submit("确认选题，拟结构");
      await submit("按这份结构查资料");
      await p.locator(".check input").first().uncheck();
      await submit("返回调整问题");
      await p
        .getByLabel(/公开核查问题/)
        .last()
        .fill("新问题");
      await p.reload({ waitUntil: "networkidle" });
      assert.equal(
        await p
          .getByLabel(/公开核查问题/)
          .last()
          .inputValue(),
        "新问题",
      );
      await submit("只核查变动和未核实项");
      const current = await state();
      assert.deepEqual(
        current.findings.map((f) => f.adopt),
        [false, true, true],
      );
      assert.equal(current.findings.at(-1).question, "新问题");
      await submit("返回调整问题");
      await submit("沿用资料，不调用模型");
      assert.equal((await state()).runs.length, current.runs.length);
      await submit("返回调整问题");
      await submit("全部重新检索");
      assert.equal((await state()).runs.length, current.runs.length + 1);
    });
    await testcase("prefs", async () => {
      await home("选题偏好");
      await submit("分析意图");
      await p.locator("summary").filter({ hasText: "表达习惯" }).click();
      await p.getByLabel("语速（字 / 分）").fill("270");
      await p.getByLabel("称呼、术语、禁用词等").fill("直接说主题");
      await click("记在本浏览器");
      await click("保存选择");
      await settle();
      await home("下一期");
      await submit("分析意图");
      await p.locator("summary").filter({ hasText: "表达习惯" }).click();
      assert.equal(await p.getByLabel("语速（字 / 分）").inputValue(), "250");
      await click("使用已存习惯");
      assert.equal(await p.getByLabel("语速（字 / 分）").inputValue(), "270");
      await click("清除记忆");
      assert.equal(
        await p.evaluate(() => localStorage.getItem("author")),
        null,
      );
    });
    await testcase("disconnect", async () => {
      await home("模拟断线");
      const n = posts.length;
      await click("分析意图");
      await p.locator("article .running[role=status]").waitFor();
      disconnected = true;
      try {
        await p
          .getByText(/连接中断/)
          .first()
          .waitFor({ timeout: 4500 });
      } finally {
        disconnected = false;
      }
      await get("先确定这期怎么讲").waitFor();
      assert.equal(posts.length - n, 2);
      assert.equal((await state()).runs.length, 1);
    });
    await testcase("evidenceHistory", async () => {
      await startOld();
      await p.getByLabel("选择第1句").check();
      await submit("联网复核选句");
      await p.getByLabel("编辑第1句").click();
      await p.locator(".sentence textarea").fill("不同的内容");
      await submit("保存并标记复核");
      assert.ok((await state()).findings[0].stale);
      assert.equal(await get("关联到这一句").count(), 0);
      await p.getByLabel("选择第1句").check();
      await submit("联网复核选句");
      await submit("关联到这一句");
      assert.deepEqual((await state()).lines[0].refs, [2]);
    });
    console.log({ tests, errors, err });
    if (errors || err.length) process.exitCode = 1;
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
