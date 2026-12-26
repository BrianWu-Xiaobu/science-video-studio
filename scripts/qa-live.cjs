// Explicit opt-in only. Run with a disposable backend on 8137; never point this at personal projects.
const { chromium } = require("../frontend/node_modules/playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const host = "http://127.0.0.1:8137",
  root = "/api/v1/episodes",
  dir = "data/audit";
const ui = "http://127.0.0.1:" + (process.env.QA_PORT || 3000);
const log = (...v) => console.log(new Date().toISOString().slice(11, 19), ...v);
let token;
async function state(id) {
  let res = await fetch(host + root + "/" + id, {
    headers: { "X-Studio": "local", Authorization: "Bearer " + token },
  });
  assert.equal(res.status, 200);
  return res.json();
}
async function main() {
  assert.equal(
    process.env.STUDIO_LIVE_TEST,
    "yes",
    "Live QA bills your API account; explicit opt-in required",
  );
  fs.mkdirSync(dir, { recursive: true });
  const browser = await chromium.launch({ channel: "chrome", headless: false });
  const p = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(10000);
  const by = (t) => p.getByRole("button", { name: t }).first();
  const id = () => new URL(p.url()).searchParams.get("id");
  let quota = false;
  const actions = [];
  await p.route("**/api/v1/**", async (route) => {
    const req = route.request();
    if (req.method() === "POST" && !req.url().endsWith("/session")) {
      const a = req.postDataJSON().action || "new";
      actions.push(a);
      log("POST", a);
    }
    const r = await route.fetch({ url: req.url().replace(ui, host) });
    if (!r.ok()) log(r.status(), await r.text());
    await route.fulfill({ response: r });
  });
  async function doIt(btn, action) {
    const sent = p.waitForResponse(
      (r) =>
        r.request().method() === "POST" &&
        r.request().postDataJSON()?.action === action,
    );
    await (typeof btn === "string" ? by(btn) : btn).click();
    const r = await sent;
    assert.ok(r.ok(), await r.text());
    const d = await r.json();
    let s = d;
    if (s.job) {
      await p.locator(".running[role=status]").first().waitFor();
      let seq = -1;
      for (let n = 0; s.job && n < 1300; n++) {
        if (seq !== s.rev) {
          seq = s.rev;
          log(s.id.slice(0, 6), s.stage, s.job, s.writing?.done ?? "");
        }
        await p.waitForTimeout(1000);
        s = await state(d.id);
      }
      assert.equal(s.job, "");
      await p
        .locator(".running[role=status]")
        .first()
        .waitFor({ state: "hidden" });
      let r = s.runs.at(-1);
      log(s.stage, r.task, r.ok, r.duration, s.error || "");
    }
    await p.waitForTimeout(350);
    if (s.error) {
      quota = /额度不足|请求受限/.test(s.error);
      throw Error(s.error);
    }
    assert.equal(id(), s.id);
    return s;
  }
  const newText = async (t) => {
    await p.goto(ui + "/", { waitUntil: "networkidle" });
    await p.getByLabel("创作素材").fill(t);
  };
  async function creation(name, text, seconds) {
    await newText(text);
    const initial = await doIt("开始策划", "intent");
    log(initial.mode, initial.brief, initial.intent.options.length);
    assert.equal(initial.brief.seconds, seconds);
    assert.ok(initial.intent.options.length >= 2);
    assert.equal(initial.mode, "create");
    assert.equal(initial.brief.title, text.match(/《([^》]+)》/)[1]);
    await doIt("下一步，选择角度", "choose");
    assert.equal(await p.locator(".cards>button").count(), 4);
    await p.locator(".cards>button").nth(1).click();
    let s = await doIt("确认角度，生成结构", "plan");
    log(
      "plan",
      s.chapters.map((c) => [c.title, c.seconds, c.questions.length]),
    );
    assert.equal(s.lines.length, 0);
    assert.equal(s.findings.length, 0);
    await p.reload({ waitUntil: "networkidle" });
    s = await doIt("确认结构，开始调研", "check");
    log(
      "evidence",
      s.findings.map((f) => [
        f.id,
        f.status,
        f.sources.filter((z) => z.verified).length,
      ]),
    );
    assert.ok(
      s.findings.every(
        (f) => f.status === "未能核实" || f.sources.some((a) => a.verified),
      ),
    );
    assert.equal(s.lines.length, 0);
    const checks = p.locator("section.paper .check input:enabled");
    for (const box of await checks.all()) await box.check();
    assert.ok((await checks.count()) > 0, "no usable references");
    if (name === "short") {
      await by("最终大纲").click();
      s = await doIt("让编导按所选证据调整大纲", "refine");
    }
    s = await doIt("确认资料，写逐字稿", "write");
    const size = s.lines.reduce((n, l) => n + l.text.length, 0);
    log(
      "result",
      s.id,
      s.lines.length,
      size,
      Math.round((size * 60) / s.brief.speed),
      s.review?.comments.length,
      s.review?.summary,
    );
    assert.equal(s.stage, "draft");
    assert.ok(s.review);
    assert.equal(await p.locator(".spoken").count(), s.lines.length);
    await p.screenshot({ path: dir + "/" + name + ".png" });
    if (name === "short") {
      const packed = await doIt("确认稿件，制作封面", "package");
      assert.ok(packed.pack?.titles.length);
      log(packed.pack);
      await by("确认封面，查看下载").click();
      const dl = p.waitForEvent("download");
      await by("下载压缩包").click();
      await (await dl).saveAs(dir + "/" + name + "-v6.zip");
    }
    assert.ok(
      Math.abs((size * 60) / s.brief.speed / seconds - 1) <= 0.15,
      "length drift",
    );
  }
  const cases = {
    station: () =>
      creation(
        "station",
        "给普通用户做一期B站120秒科普，题目就叫《为什么空间站里面的人会飘起来？》。希望观众看懂轨道上的失重现象。",
        120,
      ),
    short: () =>
      creation(
        "short",
        "给初中生做一期60秒的B站科普，题目就叫《为什么月亮白天也能看见？》。让观众明白白天看到月亮的条件。",
        60,
      ),
    long: () =>
      creation(
        "long",
        "我想在B站给普通观众做一期10分钟的科普《为什么月球总是同一面朝向地球？》，用人在房间绕椅子走的演示，讲清自转、公转与潮汐锁定的区别，别把月背叫做永夜。",
        600,
      ),
    vague: async () => {
      await newText("想聊聊深海，有意思就行。");
      let s = await doIt("开始策划", "intent");
      log(
        s.mode,
        s.intent.options.map((o) => o.title),
      );
      assert.ok(s.intent.options.length >= 2);
    },
    unclear: async () => {
      await newText("帮我弄一下");
      let s = await doIt("开始策划", "intent");
      log(s.mode, s.intent.question);
      assert.equal(s.mode, "clarify");
      await p
        .locator(".paper textarea")
        .first()
        .fill(
          "帮我拆解下面这段参考字幕的讲法。00:00 你能猜出这滴水去了哪里吗？00:10 地上的水变成看不见的水汽。",
        );
      s = await doIt("补充后分析", "intent");
      log(s.mode);
      assert.equal(s.mode, "reference");
    },
    reference: async () => {
      await newText(
        "[0–3s] 你以为海底一直漆黑？\n[3–8s] 跟着镜头往下，蓝光却忽然亮了。\n[8–14s] 再看一遍开头，这回你能认出是谁在发光吗？",
      );
      await p.getByLabel("任务类型").selectOption("reference");
      await doIt("开始策划", "manual");
      const s = await doIt("只拆解讲法", "reference");
      log(s.breakdown);
      assert.ok(s.breakdown.steps.length);
      const u = await doIt("只借讲法，另起选题", "reuse");
      assert.equal(u.text, "");
    },
    outline: async () => {
      await newText(
        "已有大纲，请保留顺序，做一期面向小学生的B站90秒视频《为什么会有影子》，让他们认识影子。第一段，手影游戏。第二段，纸板与玻璃对照。第三段，回到手影。",
      );
      let s = await doIt("开始策划", "intent");
      log(s.mode, s.brief);
      assert.equal(s.mode, "outline");
      assert.equal(s.brief.title, "为什么会有影子");
      await doIt("下一步，选择角度", "choose");
      s = await doIt("确认角度，生成结构", "plan");
      log(s.chapters.map((c) => c.title));
      assert.equal(s.chapters.length, 3);
    },
    review: async () => {
      await newText(
        "抬头看，今晚的月亮真亮。月球自己发光，所以月亮每天都是圆的。我们刚刚已经知道了，月球自己发光。",
      );
      await p.getByLabel("任务类型").selectOption("review");
      await doIt("开始策划", "manual");
      await by("优化旧稿").click();
      let s = await doIt("先审稿，给优化建议", "critique");
      log(s.review);
      assert.ok(s.review.comments.some((c) => c.recheck));
      await by("独立审稿").click();
      const i = s.review.comments.findIndex((c) => c.line === 2);
      assert.ok(i >= 0);
      await p.getByLabel("选择建议" + (i + 1), { exact: true }).check();
      s = await doIt("预览所选修改", "patch");
      log(s.preview);
      assert.equal(s.preview[0].line, 2);
      s = await doIt("确认采纳修改", "accept");
      assert.ok(s.lines[1].pending);
      await p.getByLabel("选择第2句").check({ force: true });
      s = await doIt("联网复核选句", "recheck");
      log(s.findings.map((f) => [f.status, f.boundary]));
      if (s.findings.at(-1).status === "支持")
        s = await doIt("关联到这一句", "cite");
      await p.getByLabel("选择第2句").check({ force: true });
      s = await doIt("只审这 1 句", "review");
      assert.deepEqual(s.reviewScope, [2]);
      assert.ok(
        s.review.comments.every((c) =>
          s.lines[c.line - 1].text.includes(c.quote),
        ),
      );
    },
    falsehood: async () => {
      await newText("地球每一天都会离太阳近一倍。");
      await p.getByLabel("任务类型").selectOption("review");
      await doIt("开始策划", "manual");
      await doIt("先选段，不审全文", "import");
      await p.getByLabel("选择第1句").check({ force: true });
      const s = await doIt("联网复核选句", "recheck");
      const f = s.findings[0];
      log(f.status, f.boundary);
      assert.ok(!f.adopt && f.status !== "支持");
    },
  };
  try {
    await p.goto(ui + "/");
    log("在测试浏览器连接自己的测试密钥，连接后将执行付费测试。");
    await p.locator(".composer").waitFor({ timeout: 180000 });
    token = await p.evaluate(() => sessionStorage.getItem("studio:access"));
    assert.ok(token);
    for (const c of process.argv.slice(2)) {
      if (quota) break;
      const before = actions.length;
      log("START", c);
      try {
        await cases[c]();
        log("PASS", c, actions.slice(before));
      } catch (e) {
        log("FAIL", c, id(), e.message.slice(0, 600));
        process.exitCode = 1;
        await p.screenshot({ path: dir + "/failed-" + c + ".png" });
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    if (token)
      await fetch(host + "/api/v1/session", {
        method: "DELETE",
        headers: { "X-Studio": "local", Authorization: "Bearer " + token },
      }).catch(() => {});
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
