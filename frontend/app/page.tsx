"use client";
import { useEffect, useRef, useState } from "react";
import {
  Orbit,
  Plus,
  Feather,
  PanelLeft,
  ArrowRight,
  Paperclip,
  LoaderCircle,
  BookOpenCheck,
  FileSearch,
  Check,
  ArrowUp,
  ArrowDown,
  Trash2,
} from "lucide-react";
import {
  type Episode,
  type Recent,
  type Chapter,
  type Props,
  stages,
  jobs,
  toggle,
  getTitle,
  writingGroups,
  writeInterrupted,
} from "./episode";
import { Evidence } from "./evidence";
import Draft from "./editor";
import { subtitles } from "./subtitles";

const root = "/api/v1/episodes";
async function api(path: string, body?: object) {
  const res = await fetch(root + path, {
    method: body ? "POST" : "GET",
    headers: { "X-Studio": "local", "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  const data = await res.json();
  if (!res.ok) throw Error(data.error?.message || "服务暂时不可用");
  return data;
}
function Progress({ s }: { s: Episode }) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const timer = setInterval(
      () =>
        setElapsed(Math.max(0, Math.floor((Date.now() - s.updated) / 1000))),
      1000,
    );
    return () => clearInterval(timer);
  }, [s.updated]);
  const checking = s.job === "check" || s.job === "recheck";
  return (
    <div className="running" role="status">
      <LoaderCircle />
      <div>
        <b>{jobs[s.job]}</b> · {s.job === "write" ? "本批 " : ""}
        {elapsed} 秒<br />
        <small>
          {s.job === "write" && s.writing
            ? "正在写第 " +
              s.writing.groups[s.writing.done].join("、") +
              " 章。每批完成后自动保存，全部写完再独立审稿。"
            : checking
              ? "正在核查 " +
                s.queries?.length +
                " 个问题。核查完成后，你可以先看原文，再决定是否写稿。"
              : "可以离开本页，完成后自动保存。"}
        </small>
      </div>
    </div>
  );
}
export default function Home() {
  const [list, setList] = useState<Recent[]>([]),
    [s, set] = useState<Episode | null>(null),
    [waiting, wait] = useState(false),
    [error, fail] = useState(""),
    [menu, show] = useState(false);
  const seq = useRef(0),
    locked = useRef(false);
  function recent() {
    api("")
      .then(setList)
      .catch(() => fail("连接失败，请检查本机服务。"));
  }
  function open(id = "", push = true) {
    const n = ++seq.current;
    show(false);
    fail("");
    set(null);
    if (push) window.history.pushState(null, "", id ? "?id=" + id : "/");
    if (id)
      api("/" + id)
        .then((d) => {
          if (seq.current === n) set(d);
        })
        .catch((e) => fail(e.message));
  }
  useEffect(() => {
    function read() {
      open(new URLSearchParams(location.search).get("id") || "", false);
      recent();
    }
    const timer = setTimeout(read, 0);
    window.addEventListener("popstate", read);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("popstate", read);
    };
  }, []);
  useEffect(() => {
    if (!s?.job) return;
    let alive = true;
    const t = setInterval(
      () =>
        api("/" + s.id)
          .then((d) => {
            if (alive && d.rev > s.rev) {
              fail("");
              set(d);
              recent();
            }
          })
          .catch(() => fail("连接中断，正在重连…")),
      1800,
    );
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [s]);
  async function act(action: string, data: Record<string, unknown> = {}) {
    if (locked.current || s?.job) return;
    locked.current = true;
    wait(true);
    fail("");
    const n = seq.current;
    try {
      let d = s;
      if (!d) {
        d = (await api("", {
          text: data.text,
          id: crypto.randomUUID(),
        })) as Episode;
        if (n === seq.current) {
          set(d);
          window.history.replaceState(null, "", "?id=" + d.id);
        }
      }
      if (action !== "local")
        d = await api("/" + d.id, {
          rev: d.rev,
          action,
          ...data,
          consent: true,
          web: ["check", "recheck"].includes(action),
        });
      if (n === seq.current) {
        set(d);
        if (!["lock", "ignore", "edit", "cite"].includes(action))
          window.scrollTo(0, 0);
      }
      recent();
    } catch (e) {
      fail((e as Error).message);
      window.scrollTo(0, 0);
    } finally {
      locked.current = false;
      wait(false);
    }
  }
  const key = s ? s.id + "-" + s.rev : "home";
  const recovered = s && list.find((x) => x.recoveredFrom === s.id);
  const activeStage =
    s && (s.job === "write" || s.writing) ? "draft" : s?.stage;
  return (
    <div className="desk">
      {menu && (
        <button
          className="mask"
          onClick={() => show(false)}
          aria-label="关闭导航"
        />
      )}
      <aside className={menu ? "shown" : ""}>
        <div className="brand">
          <Orbit />
          科普编导
        </div>
        <button className="primary new" onClick={() => open()}>
          <Plus />
          新建创作
        </button>
        <div className="caption">最近创作</div>
        <nav>
          {list.map((x) => (
            <button
              className={s?.id === x.id ? "current" : ""}
              key={x.id}
              onClick={() => open(x.id)}
            >
              <span>{x.title || "未命名"}</span>
              <small>
                {x.job ? "处理中" : stages[x.stage]} ·{" "}
                {new Date(x.updated).toLocaleDateString("zh-CN")}
              </small>
            </button>
          ))}
          {!list.length && <small>保存后可以在这里继续</small>}
        </nav>
        <footer>
          <span className="dot" />
          本机测试 · Codex 账号
          <br />
          <small>仅使用账号额度，额度不足即停</small>
        </footer>
      </aside>
      <main>
        <header>
          <button
            className="mobile"
            onClick={() => show(true)}
            aria-label="打开导航"
          >
            <PanelLeft />
          </button>
          <span>创作工作台</span>
          {s && (
            <>
              {" "}
              / <b>{getTitle(s)}</b>
            </>
          )}
          <small>{waiting ? "保存中" : s ? "已存至本机" : "本地工作区"}</small>
        </header>
        <article className={!s || s.stage === "input" ? "start" : ""}>
          {s && s.stage !== "input" && (
            <div className="rail">
              {(s.stage === "reference"
                ? ["choose", "reference"]
                : s.chapters.length === 0 && s.stage === "draft"
                  ? ["choose", "draft"]
                  : ["choose", "outline", "evidence", "draft"]
              ).map((k, i) => (
                <span key={k} className={activeStage === k ? "here" : ""}>
                  {i + 1}　{stages[k]}
                </span>
              ))}
            </div>
          )}
          {recovered && writeInterrupted(s) && (
            <div className="running">
              <div>
                <strong>已用这份大纲和资料另存长稿副本</strong>
                <br />
                原来的写稿记录仍保留在这里，查看副本不会调用模型。
              </div>
              <button onClick={() => open(recovered.id)}>
                查看已完成的初稿
              </button>
            </div>
          )}
          {s?.recoveredFrom && (
            <div className="running">
              <div>长稿副本 · 采用原来确认的大纲和资料，原项目保持不变。</div>
              <button onClick={() => open(s.recoveredFrom!)}>查看原项目</button>
            </div>
          )}
          {error && (
            <div role="alert">
              {error}{" "}
              <button onClick={() => open(s?.id, false)}>读取最新版本</button>
            </div>
          )}
          {!error &&
            s?.error &&
            !writeInterrupted(s) &&
            !(s.stage === "outline" && s.runs.at(-1)?.task === "check") && (
              <div role="alert">{s.error}</div>
            )}
          {s?.job && <Progress key={"progress-" + key} s={s} />}
          <fieldset
            disabled={waiting || (!!s?.job && s.stage !== "draft")}
            key={key}
          >
            {!s || s.stage === "input" ? (
              <Input text={s?.text || ""} act={act} />
            ) : s.stage === "choose" ? (
              <Choose s={s} act={act} />
            ) : s.stage === "reference" ? (
              <>
                <h1>这条视频怎么讲</h1>
                <div className="paper">
                  <h3>{s.breakdown?.technique}</h3>
                  {s.breakdown?.steps.map((t, i) => (
                    <p key={i}>
                      {i + 1}. {t}
                    </p>
                  ))}
                  <blockquote>{s.breakdown?.reusable}</blockquote>
                  <button onClick={() => act("back")}>返回</button>{" "}
                  <button className="primary" onClick={() => act("reuse")}>
                    只借讲法，另起选题
                  </button>
                </div>
              </>
            ) : s.stage === "draft" ? (
              <Draft s={s} act={act} />
            ) : (
              <Outline s={s} act={act} />
            )}
          </fieldset>
          {s && s.runs.length > 0 && (
            <details className="log">
              <summary>调用记录 · {s.runs.length} 次</summary>
              {s.runs.map((r, i) => (
                <p key={i}>
                  {jobs[r.task]}{" "}
                  {r.chapters ? "第 " + r.chapters.join("、") + " 章" : ""} ·{" "}
                  {r.recovered ? "从实测记录恢复" : r.ok ? "完成" : "未完成"} ·{" "}
                  {r.duration || 0}s · 输入 {r.input_tokens ?? "—"} / 缓存{" "}
                  {r.cached_input_tokens ?? "—"} / 输出 {r.output_tokens ?? "—"}{" "}
                  tokens {r.searches ? "· 联网 " + r.searches + " 次" : ""}
                </p>
              ))}
            </details>
          )}
        </article>
      </main>
    </div>
  );
}
function Input({ text, act }: { text: string; act: Props["act"] }) {
  const [v, set] = useState(text),
    [err, error] = useState("");
  return (
    <>
      <div className="hero">
        <div>
          <div className="eyebrow">SCIENCE　/　STUDIO</div>
          <h1>{text ? "继续这期创作" : "这期，想讲点什么？"}</h1>
          <p>一句想法、一份大纲，或者一篇想打磨的旧稿。</p>
        </div>
        <svg
          width="164"
          height="118"
          viewBox="0 0 164 118"
          fill="none"
          aria-hidden
        >
          <circle cx="86" cy="58" r="40" fill="#dc643e" />
          <g stroke="#373a34" strokeWidth="1.6">
            <ellipse
              cx="86"
              cy="58"
              rx="78"
              ry="16"
              transform="rotate(-28 86 58)"
            />
            <path d="M17 35h14m-7-7v14M134 89h18m-9-9v18M123 9h10m-5-5v10" />
            <circle cx="39" cy="87" r="4" fill="#fbf9f3" />
          </g>
          <path
            d="M60 44Q72 24 94 25"
            stroke="#f99f77"
            strokeWidth="3"
            strokeLinecap="round"
          />
        </svg>
      </div>
      <section className="composer">
        <textarea
          aria-label="创作素材"
          maxLength={30000}
          autoFocus
          value={v}
          onChange={(e) => set(e.target.value)}
          placeholder="比如，为什么空间站里的人会飘起来？我想讲给初中生听。"
        />
        <div className="bar">
          <label className="upload">
            <Paperclip />
            导入文件
            <input
              type="file"
              hidden
              accept=".txt,.srt,.vtt,.md,.docx,.mp4,.mov"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f)
                  try {
                    if (/\.(mov|mp4)$/i.test(f.name)) {
                      error("正在本机提取字幕…");
                      const content = await subtitles(f);
                      if (content.length > 30000)
                        throw Error("字幕超过三万字，请分段导入。");
                      set(content);
                      error("");
                      return;
                    }
                    if (f.size > 3000000) throw Error("文件不能超过 3 MB");
                    const t = f.name.toLowerCase().endsWith(".docx")
                      ? (
                          await api("/import/docx", {
                            content: await new Promise((resolve) => {
                              const reader = new FileReader();
                              reader.onload = () =>
                                resolve(String(reader.result).split(",")[1]);
                              reader.readAsDataURL(f);
                            }),
                          })
                        ).text
                      : await f.text();
                    if (t.length > 30000)
                      throw Error("请分段导入，每次最多三万字。");
                    set(t);
                    error("");
                  } catch (x) {
                    error((x as Error).message);
                  }
              }}
            />
          </label>
          <small>{v.length} 字</small>
          <div className="spacer" />
          <button
            disabled={!v.trim() || (!!text && text === v)}
            onClick={() => act(text ? "store" : "local", { text: v })}
          >
            仅保存
          </button>
          <button
            className="primary"
            disabled={!v.trim()}
            onClick={() => act("intent", { text: v })}
          >
            分析意图 <ArrowRight />
          </button>
        </div>
      </section>
      {/^https:\/\/\S+$/.test(v.trim()) && (
        <p>
          <button
            onClick={async () => {
              try {
                error("正在读取公开网页…");
                const out = await api("/import/link", { url: v.trim() });
                set(out.text);
                error(
                  out.trimmed
                    ? "仅提取前三万字，请检查正文。"
                    : "已读取网页，请检查正文后再发送。",
                );
              } catch (e) {
                error((e as Error).message);
              }
            }}
          >
            读取公开链接正文
          </button>{" "}
          仅访问该网页，不调用模型
        </p>
      )}
      {err && <p>{err}</p>}
      <small>
        支持 Word、文本、公开网页、字幕和带文本字幕的 MP4 /
        MOV。仅保存不调用模型，分析只发送文字。
      </small>
      <details>
        <summary>已有大纲或旧稿？手动选任务，跳过意图分析</summary>
        <div className="bar">
          {[
            ["create", "自定选题"],
            ["outline", "沿用大纲"],
            ["review", "审旧稿或选段"],
            ["reference", "拆讲法"],
          ].map(([mode, label]) => (
            <button
              disabled={!v.trim()}
              key={mode}
              onClick={() => act("manual", { mode, text: v })}
            >
              {label}
            </button>
          ))}
        </div>
      </details>
      <div className="roles">
        {[
          [<Feather key="i" />, "内容编导", "选题、结构与逐字稿"],
          [<FileSearch key="i" />, "资料核查", "查原文，标明证据边界"],
          [<BookOpenCheck key="i" />, "独立审稿", "逐句批注，由你决定修改"],
        ].map(([i, k, t]) => (
          <div key={String(k)}>
            {i}
            <strong>{k}</strong>
            <small>{t}</small>
          </div>
        ))}
      </div>
    </>
  );
}
function Choose({ s, act }: Props) {
  const [mode, select] = useState(s.mode),
    [brief, set] = useState(s.brief),
    [reply, answer] = useState("");
  const create = ["create", "outline"].includes(mode),
    payload = { brief, mode };
  const labels: Record<string, string> = {
    create: "新写一期",
    outline: "沿用大纲",
    review: "只审旧稿",
    improve: "优化旧稿",
    reference: "拆解讲法",
  };
  function field(k: keyof typeof brief, label: string, placeholder = "") {
    return (
      <label>
        {label}
        <input
          list={
            k === "platform"
              ? "channels"
              : k === "seconds"
                ? "durations"
                : undefined
          }
          placeholder={placeholder}
          type={typeof brief[k] === "number" ? "number" : "text"}
          value={brief[k] || ""}
          onChange={(e) =>
            set({
              ...brief,
              [k]:
                typeof brief[k] === "number"
                  ? Number(e.target.value)
                  : e.target.value,
            })
          }
        />
      </label>
    );
  }
  return (
    <>
      <h1>先确定这期怎么讲</h1>
      <p>{s.intent?.summary || "选择你要做的事情"}</p>
      <div className="bar modes">
        {Object.entries(labels).map(([k, t]) => (
          <button
            key={k}
            className={mode === k ? "active" : ""}
            onClick={() => select(k)}
          >
            {t}
          </button>
        ))}
      </div>
      <details>
        <summary>查看输入素材</summary>
        <p className="raw">{s.text || "只复用讲法，不带入参考片事实。"}</p>
      </details>
      {mode === "clarify" ? (
        <section className="paper">
          <h3>{s.intent?.question}</h3>
          <input value={reply} onChange={(e) => answer(e.target.value)} />
          <button
            disabled={!reply.trim()}
            onClick={() => act("intent", { text: s.text + "\n" + reply })}
          >
            补充后分析
          </button>
        </section>
      ) : (
        <>
          {create && (
            <>
              <div className="options">
                {s.intent?.options.map((o, i) => (
                  <button
                    key={i}
                    className={
                      brief.title === o.title && brief.angle === o.angle
                        ? "active"
                        : ""
                    }
                    onClick={() =>
                      set({ ...brief, title: o.title, angle: o.angle })
                    }
                  >
                    <strong>{o.title}</strong>
                    <span>{o.angle}</span>
                    <small>开场试想 · {o.hook}</small>
                  </button>
                ))}
              </div>
              <section className="paper">
                {field("title", "本期标题", "写下确定的选题或标题")}
                <label>
                  讲法
                  <textarea
                    rows={2}
                    value={brief.angle}
                    onChange={(e) => set({ ...brief, angle: e.target.value })}
                  />
                </label>
              </section>
            </>
          )}
          {mode !== "reference" && (
            <section className="paper">
              <datalist id="channels">
                {["B站", "抖音", "小红书", "视频号", "YouTube"].map((x) => (
                  <option value={x} key={x} />
                ))}
              </datalist>
              <datalist id="durations">
                {[30, 60, 90, 120, 180, 300, 600].map((x) => (
                  <option value={x} key={x} />
                ))}
              </datalist>
              <div className="grid">
                {field("platform", "发布平台", "如 B站、抖音")}
                {field("seconds", "时长（秒）")}
                {field("audience", "目标观众", "如 初中生")}
                {field("goal", "看完希望观众明白什么", "如 理解自由落体")}
              </div>
              <details>
                <summary>我的表达习惯 · {brief.speed} 字 / 分</summary>
                {field("speed", "语速（字 / 分）")}
                {field("style", "称呼、术语、禁用词等")}
                <button
                  onClick={() =>
                    localStorage.setItem(
                      "author",
                      JSON.stringify({
                        style: brief.style,
                        speed: brief.speed,
                      }),
                    )
                  }
                >
                  记在本浏览器
                </button>{" "}
                <button
                  onClick={() =>
                    set({
                      ...brief,
                      ...JSON.parse(localStorage.getItem("author") || "{}"),
                    })
                  }
                >
                  使用已存习惯
                </button>{" "}
                <button onClick={() => localStorage.removeItem("author")}>
                  清除记忆
                </button>
              </details>
            </section>
          )}
          <div className="bar">
            <button onClick={() => act("choose", payload)}>保存选择</button>
            <div className="spacer" />
            {!create && mode !== "reference" && (
              <button onClick={() => act("import", payload)}>
                先选段，不审全文
              </button>
            )}
            <button
              className="primary"
              onClick={() =>
                act(
                  create
                    ? "plan"
                    : mode === "reference"
                      ? "reference"
                      : "critique",
                  payload,
                )
              }
            >
              {create
                ? "确认选题，拟结构"
                : mode === "reference"
                  ? "只拆解讲法"
                  : mode === "improve"
                    ? "先审稿，给优化建议"
                    : "独立审全文"}{" "}
              <ArrowRight />
            </button>
          </div>
        </>
      )}
    </>
  );
}

function Outline({ s, act }: Props) {
  const final = s.stage === "evidence";
  const [chapters, set] = useState(s.chapters),
    [ids, pick] = useState(s.findings.filter((f) => f.adopt).map((f) => f.id));
  const total = chapters.reduce((a, b) => a + b.seconds, 0);
  function edit(i: number, data: Partial<Chapter>) {
    set(chapters.map((c, n) => (i === n ? { ...c, ...data } : c)));
  }
  const last = s.runs.at(-1);
  const failed = !final && s.error && last?.task === "check" && !last.ok;
  const interrupted = writeInterrupted(s);
  const changed =
    JSON.stringify(chapters) !== JSON.stringify(s.chapters) ||
    s.findings.some((f) => ids.includes(f.id) !== f.adopt);
  const groups = writingGroups(chapters, s.brief.speed);
  const w = s.writing;
  const completed = w?.groups.slice(0, w.done).flat() ?? [];
  const missing = chapters.flatMap((_, i) =>
    s.findings.some((f) => ids.includes(f.id) && f.chapter === i + 1)
      ? []
      : [i + 1],
  );
  function submit(action: string) {
    const discard =
      !!completed.length &&
      (changed || action === "back" || action === "refine");
    if (
      discard &&
      !window.confirm(
        "改变大纲或资料后，已写章节将无法接着使用。确定放弃已写内容吗？",
      )
    )
      return;
    if (action === "write" && w && !changed) {
      act("resume");
      return;
    }
    act(action, { chapters, ids, discard_partial: discard });
  }
  const count = chapters
    .flatMap((c) => c.questions)
    .filter((q) => q.trim()).length;
  function move(i: number, k: number) {
    const a = [...chapters];
    a.splice(k, 0, ...a.splice(i, 1));
    set(a);
  }
  return (
    <>
      {interrupted && (
        <div role="alert" className="failure">
          <div>
            <strong>逐字稿未写完</strong>
            <p>
              {s.error.includes("等待时间过长")
                ? "上一次写稿在 " +
                  Math.round(last?.duration || 0) +
                  " 秒时超时。"
                : s.error}
            </p>
            <p>
              大纲和资料已保存。
              {completed.length
                ? "已保存 " +
                  completed.length +
                  " 章，下次从第 " +
                  (completed.length + 1) +
                  " 章继续。"
                : "暂无可用稿件，不需要重新查资料。"}
              独立审稿尚未开始。
            </p>
            <small>
              将使用账号额度完成剩余{" "}
              {groups.length - (changed ? 0 : (w?.done ?? 0))} 批写稿和 1
              次审稿。
            </small>
          </div>
          <button
            className="primary"
            disabled={changed || !ids.length}
            onClick={() => submit("write")}
          >
            {changed
              ? "请在下方确认改动"
              : completed.length
                ? "从第 " + (completed.length + 1) + " 章续写"
                : "只重试写稿，完成后审稿"}
          </button>
        </div>
      )}
      {w && (
        <section className="paper">
          <h2>
            写稿进度 · 已保存 {completed.length} / {chapters.length} 章
          </h2>
          <progress
            max={chapters.length}
            value={completed.length}
            style={{ width: "100%", accentColor: "var(--green)" }}
          />
          {chapters.map((c, i) => (
            <div key={i}>
              {completed.includes(i + 1) ? (
                <details>
                  <summary>
                    已保存 · 第 {i + 1} 章　{c.title}
                  </summary>
                  {w.lines
                    .filter((l) => l.chapter === i + 1)
                    .map((l, n) => (
                      <p key={n}>{l.text}</p>
                    ))}
                </details>
              ) : (
                <p>
                  {s.job === "write" && w.groups[w.done].includes(i + 1)
                    ? "写作中"
                    : "待写"}{" "}
                  · 第 {i + 1} 章　{c.title}
                </p>
              )}
            </div>
          ))}
        </section>
      )}
      {failed && (
        <div role="alert" className="failure">
          <div>
            <strong>资料核查未完成</strong>
            <p>你的选题和大纲已保存，还没有写稿。</p>
            <p>
              {s.error.includes("未授权")
                ? "工作台未能确认这次检索的工具记录，未采用返回的资料。无需修改账号权限。"
                : s.error}
            </p>
            <small>
              只重试资料核查会再次使用账号额度。重试前可在下方调整公开问题。
            </small>
          </div>
          <button
            className="primary"
            disabled={count === 0 || count > 12}
            onClick={() => act("check", { chapters, ids })}
          >
            仅重试核查（{count} 问）
          </button>
        </div>
      )}
      <h1>
        {s.job === "write"
          ? "已确认的资料与大纲"
          : final
            ? "核对资料，定下最终大纲"
            : "这期分几段讲？"}
      </h1>
      <p>
        {s.brief.title} · {s.brief.audience} · {s.brief.platform}
      </p>
      {final && (
        <>
          <p>
            已选 {ids.length} / {s.findings.length}{" "}
            项。引文已匹配不代表结论一定成立。请核对条件，勾选可用于写稿的说法。
          </p>
          {!!missing.length && (
            <p className="bad">
              第 {missing.join("、")}{" "}
              章没有直接选中的资料。可以勾选适用来源或调整大纲，未采纳的结论不会作为写稿依据。
            </p>
          )}
          {s.findings.map((f) => (
            <section className="paper" key={f.id}>
              <Evidence f={f} />
              {["支持", "部分支持"].includes(f.status) && f.safe_claim && (
                <label className="check">
                  <input
                    type="checkbox"
                    checked={ids.includes(f.id)}
                    onChange={() => pick(toggle(ids, f.id))}
                  />
                  采纳限定后的说法
                </label>
              )}
            </section>
          ))}
          <div className="bar">
            <h2>最终大纲</h2>
            <div className="spacer" />
            <button disabled={!ids.length} onClick={() => submit("refine")}>
              让编导按所选证据调整大纲
            </button>
            {s.beforeRefine && (
              <button onClick={() => set(s.beforeRefine!)}>
                还原调整前版本
              </button>
            )}
          </div>
          <small>可直接编辑。请逐章检查后再确认写稿。</small>
        </>
      )}
      <p>
        预计 {total} 秒 / 目标 {s.brief.seconds} 秒 · 约{" "}
        {Math.round((total * s.brief.speed) / 60)} 字
      </p>
      {chapters.map((c, i) => (
        <section key={i} className="paper chapter">
          <div className="bar">
            <b>{String(i + 1).padStart(2, "0")}</b>
            <input
              aria-label="章标题"
              value={c.title}
              onChange={(e) => edit(i, { title: e.target.value })}
            />
            <input
              type="number"
              aria-label="秒数"
              value={c.seconds || ""}
              onChange={(e) => edit(i, { seconds: +e.target.value })}
            />
            秒
            {!final && (
              <>
                <button
                  aria-label="上移"
                  disabled={!i}
                  onClick={() => move(i, i - 1)}
                >
                  <ArrowUp />
                </button>
                <button
                  aria-label="下移"
                  disabled={i === chapters.length - 1}
                  onClick={() => move(i, i + 1)}
                >
                  <ArrowDown />
                </button>
                <button
                  aria-label="删章"
                  disabled={chapters.length === 1}
                  onClick={() => set(chapters.filter((_, n) => n !== i))}
                >
                  <Trash2 />
                </button>
              </>
            )}
          </div>
          {final &&
            s.findings
              .filter((f) => f.chapter === i + 1)
              .map((f) => (
                <p className={ids.includes(f.id) ? "good" : "bad"} key={f.id}>
                  源 {f.id} ·{" "}
                  {ids.includes(f.id)
                    ? f.safe_claim
                    : "此项未采纳，请移除相关断言或改成提问。"}
                </p>
              ))}
          <label>
            目的
            <input
              value={c.purpose}
              onChange={(e) => edit(i, { purpose: e.target.value })}
            />
          </label>
          <label>
            讲什么
            <textarea
              rows={3}
              value={c.content}
              onChange={(e) => edit(i, { content: e.target.value })}
            />
          </label>
          <label>
            转场
            <input
              value={c.bridge}
              onChange={(e) => edit(i, { bridge: e.target.value })}
            />
          </label>
          {!final ? (
            <label>
              公开核查问题 · 每行一个
              <textarea
                rows={2}
                value={c.questions.join("\n")}
                onChange={(e) =>
                  edit(i, { questions: e.target.value.split("\n") })
                }
              />
            </label>
          ) : (
            JSON.stringify(s.approved?.[i]) !== JSON.stringify(c) && (
              <details>
                <summary>对照调研前结构</summary>
                <p>
                  {s.approved?.[i].title} · {s.approved?.[i].purpose} ·{" "}
                  {s.approved?.[i].content} · {s.approved?.[i].bridge}
                </p>
              </details>
            )
          )}
        </section>
      ))}
      {!final && (
        <button
          onClick={() =>
            set([
              ...chapters,
              {
                title: "",
                content: "",
                purpose: "",
                questions: [],
                seconds: 15,
                bridge: "",
              },
            ])
          }
        >
          <Plus />
          加一章
        </button>
      )}
      <p>
        {final
          ? "确认后将调用编导 " +
            (groups.length - (changed ? 0 : (w?.done ?? 0))) +
            " 次，每批写完自动保存。完整稿件再交给独立审稿 1 次。"
          : "仅把列出的问题发给资料核查并公开检索。请删去隐私信息。"}
      </p>
      <div className="bar">
        <button onClick={() => submit("back")}>
          {final ? "返回调整问题" : "返回定位"}
        </button>
        <button onClick={() => submit("save")}>保存</button>
        <div className="spacer" />
        <button
          className="primary"
          disabled={final && !ids.length}
          onClick={() => submit(final ? "write" : "check")}
        >
          <Check />
          {final
            ? completed.length && !changed
              ? "继续写稿并审稿"
              : "确认最终大纲，写稿并审稿"
            : "按这份结构查资料"}
        </button>
      </div>
    </>
  );
}
