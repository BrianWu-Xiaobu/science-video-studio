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
  const auth = await fetch("http://127.0.0.1:8140/api/v1/session", {
    method: "POST",
    headers: { "X-Studio": "local", "Content-Type": "application/json" },
    body: JSON.stringify({ key: "sk-offline-fixture-only" }),
  });
  assert.equal(auth.status, 200);
  const { token, workspace } = await auth.json();
  const seed = (page) =>
    page.addInitScript(
      (t) => sessionStorage.setItem("studio:access", t),
      token,
    );
  const p = await browser.newPage({ viewport: { width: 1350, height: 900 } });
  await seed(p);
  p.setDefaultTimeout(7000);
  const err = [],
    posts = [];
  const get = (t) => p.getByText(t, { exact: true }).first();
  const btn = (t) =>
    p.getByRole("button", { name: t, exact: t === "保存" }).first();
  const click = (t) => btn(t).click();
  const chapter = (n) =>
    p
      .locator(".chapterList>div:nth-child(2) button")
      .nth(n - 1)
      .click();
  const review = () => click("独立审稿");
  const close = () => p.getByLabel("关闭", { exact: true }).click();
  const line = (n) => p.getByLabel("编辑第" + n + "句").click();
  const chooseLine = async (n) => {
    await line(n);
    await click("选择这句");
  };
  const plan = async () => {
    await submit("下一步，选择角度");
    await submit("确认角度，生成结构");
  };
  const outline = async () => {
    await home("选题样例");
    await submit("开始策划");
    await plan();
  };
  const research = () => submit("确认结构，开始调研");
  const question = p.getByLabel(/公开核查问题/);
  const writing = () => submit("确认资料，写逐字稿");
  const onScreen = async () =>
    assert.ok(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
  const fullReview = async () => {
    await review();
    await submit("独立审全文");
  };
  const reload = () => p.reload({ waitUntil: "networkidle" });

  const box = p.getByLabel("创作素材");
  const file = p.locator("input[type=file]").first();
  let tests = 0,
    errors = 0;
  const state = async () => {
    const id = new URL(p.url()).searchParams.get("id");
    return (
      await fetch(api + "/" + id, {
        headers: { "X-Studio": "local", Authorization: "Bearer " + token },
      })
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
  p.on("console", (m) => {
    if (
      m.type() === "error" &&
      /same key|hydration failed|uncaught/i.test(m.text())
    )
      err.push(m.text().slice(0, 180));
  });
  const home = async (t = "") => {
    await p.goto(app + "/", { waitUntil: "networkidle", timeout: 35000 });
    await box.fill(t);
  };
  const manual = async (t, m) => {
    await home(t);
    await p.getByLabel("任务类型").selectOption({ label: m });
    await submit("开始策划");
  };
  const startOld = async () => {
    await manual("第一句。第二句。第三句。", "审旧稿或选段");
    await click("先选段，不审全文");
    await get("审阅逐字稿").waitFor();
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
      await p.setViewportSize({ width: 1440, height: 960 });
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
      await submit("开始策划");
      await p.getByLabel("目标观众").fill("");
      assert.ok(await btn("下一步，选择角度").isDisabled());
      await p.getByLabel("目标观众").fill("初中生");
      await plan();
      await click("编辑");
      for (let i = 1; i <= 3; i++) {
        await chapter(i);
        await question.fill("");
      }
      assert.ok(await btn("确认结构，继续").isEnabled());
      await question.fill("错误结论\n不可读");
      await research();
      await p.getByText(/已暂停写稿/).waitFor();
      assert.equal(await p.locator(".resultRow").count(), 0);
      assert.equal((await state()).runs.at(-1).task, "supplement");
      assert.equal(await p.getByText(/需核对|核对引文|资料支持/).count(), 0);
      assert.ok(await btn("确认资料，写逐字稿").isDisabled());
      await click("上一步");
      await get("章节大纲").waitFor();
    });
    await testcase("narrative", async () => {
      await outline();
      await click("编辑");
      for (let i = 1; i <= 3; i++) {
        await chapter(i);
        await question.fill("");
      }
      await submit("确认结构，继续");
      await p.getByText(/已跳过联网检索/).waitFor();
      assert.equal(
        (await state()).runs.filter((r) => r.task === "check").length,
        0,
      );
      await writing();
      assert.equal((await state()).lines.length, 3);
      assert.equal(await p.locator(".tag").count(), 0);
    });
    await testcase("replaceSource", async () => {
      await outline();
      await click("编辑");
      await chapter(1);
      await question.fill("自动换源");
      await research();
      const result = await state();
      assert.equal(result.runs.at(-1).replaced, 1);
      assert.equal(
        result.findings[0].sources[0].url,
        "https://example.org/alternate",
      );
      assert.equal(await p.locator(".resultRow input:checked").count(), 3);
      await p.getByText(/3 条结论 · 2 份原文/).waitFor();
      await writing();
      const draft = await state();
      assert.equal(draft.auditResult.linked, 1);
      assert.equal(draft.lines[0].refs[0], 4);
      assert.equal(await p.locator(".sentence .bad").count(), 0);
    });
    await testcase("outline", async () => {
      await home("故事的开头");
      await submit("开始策划");
      await click("小红书");
      await submit("下一步，选择角度");
      for (let i = 0; i < 4; i++) {
        await p.locator(".cards button").nth(i).click();
        assert.equal(
          await p.locator(".cards button").nth(i).getAttribute("aria-pressed"),
          "true",
        );
      }
      await p.locator(".cards button").nth(1).click();
      await click("上一步");
      await click("下一步，选择角度");
      assert.equal(
        await p.locator(".cards button").nth(1).getAttribute("aria-pressed"),
        "true",
      );
      await submit("确认角度，生成结构");
      const s = await state();
      assert.equal(s.brief.title, "另一颗球");
      assert.equal(s.brief.angle, "互动");
      assert.equal(s.brief.platform, "B站、小红书");
      await click("编辑");
      await click("下移");
      assert.equal(
        await p.locator(".chapterList strong").first().innerText(),
        "段落 2",
      );
      await click("上移");
      await click("添加章节");
      await p.getByLabel("章标题").fill("删掉");
      await click("删章");
      await chapter(2);
      await click("编辑");
      await question.fill("错误");
      await chapter(3);
      await question.fill("不可读");
      await submit("保存");
      await reload();
      await chapter(2);
      await click("编辑");
      assert.equal(await question.inputValue(), "错误");
      await research();
      assert.deepEqual(
        (await state()).findings.map((f) => f.status),
        ["支持", "与原文冲突", "未能核实"],
      );
      assert.equal((await state()).lines.length, 0);
      const adopt = p.locator(".check input:enabled");
      assert.equal(await adopt.count(), 1);
      await adopt.uncheck();
      assert.ok(await btn("确认资料，写逐字稿").isDisabled());
      await adopt.check();
      await click("查看摘录");
      await p.locator("dialog .source").waitFor();
      await close();
      await click("最终大纲");
      await submit("让编导按所选证据调整大纲");
      await click("最终大纲");
      await click("还原调整前版本");
      await close();
      await submit("保存");
      await writing();
      const draft = await state();
      assert.equal(draft.lines.length, 3);
      assert.equal(draft.review.comments.length, 3);
      await p.locator(".tag").first().click();
      assert.equal(await p.locator(".source").count(), 1);
      await close();
      await click("稿件工具");
      await p.getByLabel("看画面").check();
      await close();
      assert.ok((await p.locator(".direction").count()) > 0);
      await click("上一步");
      await click("返回逐字稿");
      assert.equal((await state()).runs.length, draft.runs.length);
    });
    await testcase("resume", async () => {
      await home("长篇");
      await submit("开始策划");
      await btn("自定义").click();
      await p.getByLabel("时长（秒）").fill("900");
      await submit("下一步，选择角度");
      await click("编辑");
      await p.getByLabel("本期标题").fill("超时测试");
      await click("完成");
      await submit("确认角度，生成结构");
      await research();
      await writing();
      await reload();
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
      await line(1);
      p.once("dialog", (d) => d.accept("第一句"));
      await submit("锁定");
      await line(1);
      await p.locator("dialog textarea").fill("替换");
      assert.ok(await btn("保存并标记复核").isDisabled());
      await click("取消");
      await chooseLine(2);
      await submit("只审这 1 句");
      assert.deepEqual((await state()).reviewScope, [2]);
      await fullReview();
      await review();
      await submit("忽略");
      await review();
      assert.equal(await p.locator(".note").count(), 2);
      await p.getByLabel("选择建议2").check();
      await submit("预览所选修改");
      assert.equal((await state()).lines[1].text, "第二句。");
      await submit("放弃");
      await review();
      await p.getByLabel("选择建议2").check();
      await p.getByLabel("选择建议3").check();
      await submit("预览所选修改");
      await submit("确认采纳修改");
      const s = await state();
      assert.equal(s.lines[0].text, "第一句。");
      assert.equal(s.lines[1].text, "改过的第二句。");
      assert.equal(s.history.length, 2);
      await click("稿件工具");
      await get("历史版本 · 2").click();
      await p.locator("dialog details details summary").first().click();
      assert.ok((await p.locator("del").count()) >= 2);
    });
    await testcase("preserveNotes", async () => {
      await startOld();
      await fullReview();
      await line(1);
      await p.locator("dialog textarea").fill("改写第一句。");
      await reload();
      await p.locator("dialog textarea").waitFor();
      assert.equal(
        await p.locator("dialog textarea").inputValue(),
        "改写第一句。",
      );
      await submit("保存并标记复核");
      assert.equal((await state()).review?.comments.length, 2);
    });
    await testcase("flags", async () => {
      await startOld();
      await fullReview();
      await review();
      await submit("联网复核这句");
      await submit("关联到这一句");
      assert.equal(await p.locator("#line1 .bad").count(), 0);
    });
    await testcase("files", async () => {
      await startOld();
      await submit("确认稿件，制作封面");
      await click("调整排版");
      await p.getByLabel("文字位置").selectOption("右对齐");
      await click("完成");
      await click("换底图");
      await p
        .locator("dialog input[type=file]")
        .setInputFiles("frontend/public/v6/Hello.png");
      await p.locator("dialog").waitFor({ state: "hidden" });
      await p.getByLabel("封面文案").fill("今晚的月亮");
      await click("确认封面，查看下载");
      await reload();
      const {
        unzipSync,
        strFromU8,
      } = require("../frontend/node_modules/fflate");
      const download = async (t) => {
        const [d] = await Promise.all([p.waitForEvent("download"), click(t)]);
        return fs.readFileSync(await d.path());
      };
      const bundle = unzipSync(await download("下载压缩包"));
      assert.equal(Object.keys(bundle).length, 6);
      assert.ok(strFromU8(bundle["纯口播逐字稿.txt"]).includes("第二句。"));
      assert.ok(
        strFromU8(bundle["带引用稿与来源清单.md"]).includes("引用与边界"),
      );
      const xml = strFromU8(
        unzipSync(bundle["分镜脚本.xlsx"])["xl/worksheets/sheet1.xml"],
      );
      assert.ok(xml.includes("第二句。") && xml.includes("预计时间"));
      for (const [key, w, h] of [
        ["横版-16x9.png", 1920, 1080],
        ["竖版-9x16.png", 1080, 1920],
        ["标准-4x3.png", 1440, 1080],
      ]) {
        const buf = Buffer.from(bundle[key]);
        assert.equal(buf.readUInt32BE(16), w);
        assert.equal(buf.readUInt32BE(20), h);
      }
      await p.locator(".bundle input").first().uncheck();
      assert.equal(
        Object.keys(unzipSync(await download("下载压缩包"))).length,
        5,
      );
      assert.ok(
        (await download("下载纯口播逐字稿")).toString().includes("第二句。"),
      );
      await click("返回调整封面");
      assert.equal(await p.getByLabel("封面文案").inputValue(), "今晚的月亮");
    });
    await testcase("mobile", async () => {
      await p.setViewportSize({ width: 375, height: 800 });
      await home();
      await onScreen();
      await p.getByLabel("打开导航").click();
      await click("新建创作");
      await box.fill("在移动设备上写作");
      await submit("开始策划");
      await onScreen();
      await submit("下一步，选择角度");
      await onScreen();
      await submit("确认角度，生成结构");
      await onScreen();
      await research();
      await onScreen();
      await writing();
      await onScreen();
      await click("手动设计封面");
      await onScreen();
      await click("确认封面，查看下载");
      await onScreen();
    });
    await testcase("stale", async () => {
      await startOld();
      const other = await browser.newPage();
      await seed(other);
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
      await p.locator("dialog textarea").fill("更新的第一句。");
      await submit("保存并标记复核");
      await other.getByLabel("编辑第1句").click();
      await other.locator("dialog textarea").fill("过时内容。");
      await other.getByText("保存并标记复核").click();
      await other.locator("article [role=alert]").waitFor({ timeout: 5000 });
      assert.equal((await state()).lines[0].text, "更新的第一句。");
      await other.close();
    });
    await testcase("reuse", async () => {
      await outline();
      await research();
      await p.locator(".check input").first().uncheck();
      await click("上一步");
      await chapter(3);
      await click("编辑");
      await question.fill("新问题");
      await reload();
      await chapter(3);
      await click("编辑");
      assert.equal(await question.inputValue(), "新问题");
      await submit("只核查变动和未核实项");
      const current = await state();
      assert.deepEqual(
        current.findings.map((f) => f.adopt),
        [false, true, true],
      );
      assert.equal(current.findings.at(-1).question, "新问题");
      await click("上一步");
      await click("沿用资料，不调用模型");
      assert.equal((await state()).runs.length, current.runs.length);
      await click("上一步");
      await submit("全部重新检索");
      assert.equal((await state()).runs.length, current.runs.length + 1);
      await click("补充资料");
      await p.locator("dialog textarea").fill("新加问题");
      await click("加入待查问题");
      await submit("只核查变动和未核实项");
      assert.equal((await state()).findings.length, 4);
    });
    await testcase("prefs", async () => {
      await home("偏好");
      await submit("开始策划");
      await click("创作设置");
      await p.getByLabel("语速（字 / 分）").fill("270");
      await p.getByLabel("称呼、术语、禁用词等").fill("直接说主题");
      await click("记在本浏览器");
      await click("完成");
      await submit("保存选择");
      await home("下一期");
      await submit("开始策划");
      await click("创作设置");
      assert.equal(await p.getByLabel("语速（字 / 分）").inputValue(), "250");
      await click("使用已存习惯");
      assert.equal(await p.getByLabel("语速（字 / 分）").inputValue(), "270");
      await click("清除记忆");
      assert.equal(
        await p.evaluate(
          (w) => localStorage.getItem("studio:" + w + ":author"),
          workspace,
        ),
        null,
      );
    });
    await testcase("disconnect", async () => {
      await home("模拟断线");
      const n = posts.length;
      await click("开始策划");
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
      await get("这期视频，想讲给谁听？").waitFor();
      assert.equal(posts.length - n, 2);
      assert.equal((await state()).runs.length, 1);
    });
    await testcase("evidenceHistory", async () => {
      await startOld();
      await chooseLine(1);
      await submit("联网复核选句");
      await close();
      await p.getByLabel("编辑第1句").click();
      await p.locator("dialog textarea").fill("不同的内容");
      await submit("保存并标记复核");
      assert.ok((await state()).findings[0].stale);
      assert.equal(await get("关联到这一句").count(), 0);
      await chooseLine(1);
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
