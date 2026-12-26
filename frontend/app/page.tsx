"use client";
import { studioPath } from "./path";
import { useEffect, useState, useRef } from "react";
import { LoaderCircle, PanelLeft } from "lucide-react";
import {
  type Episode,
  type Recent,
  type Props,
  getTitle,
  jobs,
  writeInterrupted,
} from "./episode";
import { Icon, kinds, Modal } from "./ui";
import { clearDraft, useTabValue } from "./tabDraft";
import { subtitles } from "./subtitles";
import { Position, Structure } from "./steps";
import Draft from "./editor";
import { headers, expired, scoped, type Account } from "./session";
import Connection from "./connection";
import Delivery from "./delivery";
const steps = [
  "首页",
  "创作定位",
  "选择角度",
  "内容结构",
  "调研资料",
  "逐字稿",
  "标题与封面",
  "打包下载",
];
function stage(s: Episode | null) {
  if (!s || s.stage === "input") return 0;
  if (s.stage === "draft") return s.pack ? 6 : 5;
  if (s.stage === "evidence") return 4;
  if (s.stage === "outline") return 3;
  if (s.stage === "reference" || s.positioned) return 2;
  return 1;
}
const root = studioPath + "/api/v1/episodes";
async function api(path: string, body?: object) {
  const res = await fetch(root + path, {
    method: body ? "POST" : "GET",
    headers: headers(),
    redirect: "error",
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  if (res.status === 401) expired();
  const data = await res.json().catch(() => null);
  if (!data) throw Error("工作台连接中断，请检查本机服务后重试。");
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
            : s.job === "supplement"
              ? "保留已有依据，只为缺少依据的结论换来源。仍缺乏依据的内容会自动排除。"
              : s.job === "audit"
                ? "独立审稿发现了需要补证的表述。核查员正在查找能支持原句的资料。"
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
  return (
    <Connection>
      {(account, leave) => (
        <Workspace key={account.workspace} account={account} leave={leave} />
      )}
    </Connection>
  );
}

function Workspace({
  account,
  leave,
}: {
  account: Account;
  leave: () => Promise<void>;
}) {
  const [disconnectError, report] = useState("");
  const [list, setList] = useState<Recent[]>([]),
    [s, set] = useState<Episode | null>(null),
    [waiting, wait] = useState(false),
    [error, fail] = useState(""),
    [menu, show] = useState(false);
  const controls = (
    <>
      <p>
        {account.provider === "deepseek" ? "DeepSeek" : "OpenAI"} ·{" "}
        {account.model} · •••• {account.suffix}
      </p>
      <small>
        模型和联网检索由此密钥的 API 账户付费。闲置 1 小时或连接满 8
        小时将退出。更换密钥会切换工作区。
      </small>
      <button
        onClick={async () => {
          if (
            (s?.job || list.some((x) => x.job)) &&
            !confirm(
              "已发出的请求仍可能产生费用。断开后会停止后续调用，继续吗？",
            )
          )
            return;
          try {
            await leave();
          } catch {
            report("连接中断，请稍后再试。");
          }
        }}
      >
        断开或更换 API Key
      </button>
      {disconnectError && <p role="alert">{disconnectError}</p>}
    </>
  );
  const [view, viewAs] = useState<number | null>(null),
    [collapsed, collapse] = useState(false),
    [dialog, popup] = useState(""),
    [query, search] = useState("");
  const [checked, checkedAt] = useState("");
  const [epoch, resetHome] = useState(0);
  const seq = useRef(0),
    locked = useRef(false);
  function recent() {
    api("")
      .then(setList)
      .catch(() => fail("连接失败，请检查本机服务。"));
  }
  function open(id = "", push = true) {
    if (!id && push) {
      clearDraft(scoped("home"));
      resetHome((x) => x + 1);
    }
    const n = ++seq.current;
    show(false);
    popup("");
    viewAs(null);
    checkedAt("");
    fail("");
    set(null);
    window.scrollTo(0, 0);
    if (push)
      window.history.pushState(null, "", id ? "?id=" + id : studioPath + "/");
    if (id)
      api("/" + id)
        .then((d) => {
          if (seq.current === n) {
            set(d);
            const step = Number(
              new URLSearchParams(location.search).get("step"),
            );
            if (
              !d.job &&
              !(d.stage === "reference" && step === 1) &&
              step >= 1 &&
              step <= Math.max(stage(d), d.stage === "draft" ? 7 : 0) &&
              Number.isInteger(step) &&
              !(d.stage === "draft" && !d.chapters.length && step < 5)
            )
              viewAs(step);
            window.scrollTo(0, 0);
          }
        })
        .catch((e) => {
          if (seq.current === n) fail(e.message);
        });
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
            if (alive) fail("");
            if (alive && d.rev > s.rev) {
              fail("");
              if (s.job === "recheck" && !d.job && !d.error)
                checkedAt(d.id + "-" + d.rev);
              set(d);
              recent();
            }
          })
          .catch(() => {
            if (alive) fail("连接中断，正在重连…");
          }),
      1800,
    );
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [s]);
  async function act(action: string, data: Record<string, unknown> = {}) {
    if (locked.current || s?.job) return;
    const backTo = at <= 2 ? "choose" : at === 3 ? "outline" : "evidence";
    if (s?.writing?.lines.length && at < 4 && !data.discard_partial) {
      if (!confirm("修改前面步骤会放弃已写章节。确认修改吗？")) return;
      data = { ...data, discard_partial: true };
    }
    if (
      s &&
      at >= 1 &&
      at <= 4 &&
      at < stage(s) &&
      s.stage !== backTo &&
      s.stage !== "reference"
    ) {
      if (
        s.stage === "draft" &&
        !confirm("修改前面的步骤将另存为新项目，已完成的稿件保持不变。继续吗？")
      )
        return;
      data = { ...data, branch: backTo };
    }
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
          web: [
            "check",
            "recheck",
            "supplement",
            "write",
            "resume",
            "audit",
          ].includes(action),
        });
      if (!d) throw Error("未读取到项目，请重新打开。");
      clearDraft(key);
      if (n === seq.current) {
        set(d);
        viewAs(d.stage === "draft" && action !== "package" ? 5 : null);
        window.history.replaceState(
          null,
          "",
          "?id=" +
            d.id +
            (d.stage === "draft" && action !== "package" ? "&step=5" : ""),
        );
        if (!["lock", "ignore", "edit", "cite"].includes(action))
          window.scrollTo(0, 0);
      }
      recent();
    } catch (e) {
      if (n !== seq.current) return;
      document
        .querySelector<HTMLDialogElement>("dialog[open]")
        ?.dispatchEvent(new Event("cancel"));
      fail((e as Error).message);
      window.scrollTo(0, 0);
    } finally {
      locked.current = false;
      wait(false);
    }
  }
  const key = s ? s.id + "-" + s.rev : scoped("home");
  const recovered =
    s &&
    list.find(
      (x) =>
        x.recoveredFrom === s.id &&
        x.stage === "draft" &&
        x.updated >= s.updated,
    );
  const at = view ?? stage(s);
  const home = at === 0;
  const old = s?.stage === "draft" && !s.chapters.length;
  const groups = [
    ["今天", 0],
    ["过去 7 天", 1],
    ["更早", 2],
  ] as const;
  function go(i: number) {
    if (!i) return open();
    if (s?.stage === "reference" && i === 1) return act("back");
    if (s && !s.job) {
      viewAs(i);
      checkedAt("");
      fail("");
      window.history.pushState(null, "", "?id=" + s.id + "&step=" + i);
      window.scrollTo(0, 0);
    }
  }
  const log = s && s.runs.length > 0 && (
    <details className="log">
      <summary>调用记录 · {s.runs.length} 次</summary>
      {s.runs.map((r, i) => (
        <p key={i}>
          {jobs[r.task]} · {r.ok ? "完成" : "未完成"} · {r.duration || 0}s ·
          输入 {r.input_tokens ?? "—"} / 缓存 {r.cached_input_tokens ?? "—"} /
          输出 {r.output_tokens ?? "—"} tokens{" "}
          {r.searches ? "· 联网 " + r.searches + " 次" : ""}
        </p>
      ))}
    </details>
  );
  function projects(rows: Recent[]) {
    return rows.map((r) => (
      <button
        key={r.id}
        className={s?.id === r.id ? "current" : ""}
        onClick={() => open(r.id)}
      >
        <Icon name="FileText" />
        <span>{r.title || "未命名"}</span>
        {r.job && <LoaderCircle className="spin" />}
      </button>
    ));
  }
  return (
    <div
      className={
        "desk " + (home ? "home " : "flow ") + (collapsed ? "collapsed " : "")
      }
    >
      {home && (
        <>
          {menu && (
            <button
              className="mask"
              aria-label="关闭导航"
              onClick={() => show(false)}
            />
          )}
          <aside className={menu ? "shown" : ""}>
            <div className="brand">
              <Icon name="Brand" size={33} />
              科普编导
              <div className="spacer" />
              <button
                className="ghost"
                aria-label="收起导航"
                onClick={() => {
                  collapse(true);
                  show(false);
                }}
              >
                <Icon name="PanelLeft" />
              </button>
            </div>
            <button className="new" onClick={() => open()}>
              <span aria-hidden>＋</span>新建创作
            </button>
            <button
              className="ghost search"
              onClick={() => {
                search("");
                popup("搜索创作");
              }}
            >
              <Icon name="Search" />
              搜索创作
            </button>
            <nav>
              {groups.map(([name, g]) => {
                const rows = list.filter((x) => {
                  const days = Math.round(
                    (new Date().setHours(0, 0, 0, 0) -
                      new Date(x.updated).setHours(0, 0, 0, 0)) /
                      86400000,
                  );
                  return g === (days <= 0 ? 0 : days <= 7 ? 1 : 2);
                });
                return rows.length ? (
                  <section key={name}>
                    <small>{name}</small>
                    {projects(rows)}
                  </section>
                ) : null;
              })}
            </nav>
            <button className="ghost search" onClick={() => popup("使用指南")}>
              <Icon name="CircleHelp" />
              使用指南
            </button>
            <button
              className="workspace ghost"
              onClick={() => popup("API Key 设置")}
            >
              <Icon name="HardDrive" />
              API Key 设置
              <div className="spacer" />
              <Icon name="Settings" />
            </button>
          </aside>
          <button
            className="expand ghost"
            aria-label="打开导航"
            onClick={() => {
              collapse(false);
              show(true);
            }}
          >
            <PanelLeft />
          </button>
        </>
      )}
      {dialog && (
        <Modal name={dialog} close={() => popup("")}>
          {dialog === "项目记录" ? (
            <>
              {controls}
              {log || <p>暂无调用记录</p>}
              <p>项目保存在本机。未提交的编辑只在当前标签页保留。</p>
            </>
          ) : dialog === "搜索创作" ? (
            <>
              <input
                autoFocus
                placeholder="按标题或想法搜索"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              <nav>
                {projects(
                  list.filter((x) =>
                    x.title.toLowerCase().includes(query.trim().toLowerCase()),
                  ),
                )}
                {!list.some((x) =>
                  x.title.toLowerCase().includes(query.trim().toLowerCase()),
                ) && <p>没有匹配的创作</p>}
              </nav>
            </>
          ) : dialog === "使用指南" ? (
            <>
              <h3>从想法开始</h3>
              <p>
                输入一句话，或点 ＋ 导入 Word、文本、字幕、带文本字幕的 MP4 /
                MOV。粘贴公开网页地址后可读取正文。视频和音频留在本机。
              </p>
              <p>
                先确定平台、时长和受众，再选角度、调整结构。核查员会为关键事实查找公开资料，确认后再写稿，独立审稿的建议由你决定是否采纳。
              </p>
              <h3>已经有稿子了？</h3>
              <p>
                将“自动选择”切换为“审旧稿或选段”，可以只审一部分。仅保存不调用模型。
              </p>
            </>
          ) : (
            <>
              {controls}
              <p>当前工作区有 {list.length} 个项目。</p>
              <button
                onClick={() => {
                  localStorage.removeItem(scoped("author"));
                  popup("");
                }}
              >
                清除已记住的表达习惯
              </button>
            </>
          )}
        </Modal>
      )}
      <main>
        {home ? (
          <div className="lights" aria-hidden>
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
          </div>
        ) : (
          s && (
            <header>
              <button
                className="project ghost"
                onClick={() => open()}
                title="返回首页"
              >
                <Icon name="PanelLeft2" />
                <span>{getTitle(s)}</span>
              </button>
              <div className="steps">
                {steps.map((name, i) => {
                  if (
                    !i ||
                    ((old ||
                      ["review", "improve", "reference"].includes(s.mode)) &&
                      i > 1 &&
                      i < 5 &&
                      s.stage !== "reference") ||
                    (s.mode === "reference" && i > 2)
                  )
                    return null;
                  const current = s.job === "write" ? 5 : at,
                    done = i < current;
                  return (
                    <button
                      key={i}
                      className={i === current ? "here" : done ? "done" : ""}
                      disabled={
                        !!s.job ||
                        waiting ||
                        i > stage(s) ||
                        i === at ||
                        (old && i < 5)
                      }
                      onClick={() => go(i)}
                      aria-current={i === current ? "step" : undefined}
                    >
                      <b>{done ? <Icon name="TipsCheck" /> : i}</b>
                      {s.mode === "reference" && i === 2 ? "拆解讲法" : name}
                    </button>
                  );
                })}
              </div>
              <button
                className="ghost status"
                onClick={() => popup("项目记录")}
              >
                <Icon name={at >= 5 ? "CircleCheck6" : "CircleCheck"} />
                {waiting ? "保存中" : s.job ? "处理中" : "已保存到本机"}
              </button>
            </header>
          )
        )}
        <article>
          {s && recovered && writeInterrupted(s) && (
            <div className="running">
              <div>已按这份大纲另存初稿，查看副本不会再次调用模型。</div>
              <button className="primary" onClick={() => open(recovered.id)}>
                查看已完成的初稿
              </button>
            </div>
          )}
          {(s?.recoveredFrom || s?.researchFrom) && (
            <div className="running">
              {s.researchFrom ? "补查副本" : "长稿副本"} · 原项目保持不变。
              <button onClick={() => open(s.researchFrom || s.recoveredFrom!)}>
                查看原项目
              </button>
            </div>
          )}
          {error && (
            <div role="alert">
              {error}
              <button
                onClick={() =>
                  open(
                    s?.id ||
                      new URLSearchParams(location.search).get("id") ||
                      "",
                    false,
                  )
                }
              >
                读取最新版本
              </button>
            </div>
          )}
          {!error && s?.error && !writeInterrupted(s) && (
            <div role="alert">
              {s.error}
              {s.stage === "outline" && " 已保留结构，可以继续调研。"}
            </div>
          )}
          {s?.job && <Progress key={"progress-" + key} s={s} />}
          <fieldset key={s ? key : key + epoch} disabled={waiting || !!s?.job}>
            {home || !s ? (
              <Input draftKey={key} text={s?.text || ""} act={act} />
            ) : at < 3 ? (
              <Position s={s} act={act} go={go} angle={at === 2} />
            ) : at < 5 ? (
              <Structure
                s={s}
                act={act}
                go={go}
                final={at === 4}
                hasCopy={!!recovered && writeInterrupted(s)}
              />
            ) : s.auditLines?.length ? (
              <section className="paper">
                <h2>初稿已保存</h2>
                <p>
                  核查员只检查审稿发现的 {s.auditLines.length}{" "}
                  处事实疑点。核实后会自动关联原文，缺少依据的句子会移出正文。
                </p>
                {!s.job && (
                  <button className="primary" onClick={() => act("audit")}>
                    继续补证
                  </button>
                )}
              </section>
            ) : at === 5 ? (
              <Draft s={s} act={act} go={go} showCheck={checked === key} />
            ) : (
              <Delivery s={s} act={act} go={go} bundle={at === 7} />
            )}
          </fieldset>
          {home && log}
        </article>
      </main>
    </div>
  );
}
function Input({
  draftKey,
  text,
  act,
}: {
  draftKey: string;
  text: string;
  act: Props["act"];
}) {
  const [v, set] = useTabValue(draftKey + "/text", text),
    [mode, choose] = useTabValue(draftKey + "/mode", "intent"),
    [err, error] = useState(""),
    [n, example] = useState(0);
  const file = useRef<HTMLInputElement>(null);
  const ideas = [
    "我想做一期 AI 幻觉科普",
    "为什么空间站里的人会飘起来？",
    "雨后的泥土为什么这么香？",
    "为什么坐车看书会晕？",
  ];
  const url = /^https:\/\/\S+$/.test(v.trim());
  return (
    <div className="intro">
      <div className="hello">
        <i />
        <i />
        <i />
      </div>
      <h1>这期，想讲点什么？</h1>
      <section className="composer">
        <textarea
          aria-label="创作素材"
          maxLength={30000}
          value={v}
          onChange={(e) => set(e.target.value)}
          placeholder="写下一个选题，或粘贴一段想润色的稿子…"
        />
        <div className="bar">
          <button
            className="add"
            onClick={() => file.current?.click()}
            aria-label="导入文件"
            title="导入 Word、文本、字幕或带文本字幕的视频"
          >
            <Icon name="Plus" size={20} />
          </button>
          <input
            ref={file}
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
                          content: await new Promise((resolve, reject) => {
                            const reader = new FileReader();
                            reader.onerror = () =>
                              reject(Error("无法读取文件，请重新选择。"));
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
          <select
            aria-label="任务类型"
            value={mode}
            onChange={(e) => choose(e.target.value)}
          >
            {Object.entries(kinds).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
          <div className="spacer" />
          <button
            className="ghost save"
            disabled={!!text && v === text}
            onClick={() =>
              v.trim()
                ? act(text ? "store" : "local", { text: v })
                : error("写下想法后即可仅保存。")
            }
          >
            <Icon name="Bookmark" />
            仅保存
          </button>
          {url ? (
            <button
              className="primary"
              onClick={async () => {
                try {
                  error("正在读取公开网页…");
                  const r = await api("/import/link", { url: v.trim() });
                  set(r.text);
                  error(
                    r.trimmed
                      ? "只读取了前三万字，请检查正文。"
                      : "已读取网页，请检查正文后再发送。",
                  );
                } catch (e) {
                  error((e as Error).message);
                }
              }}
            >
              读取公开链接正文
            </button>
          ) : (
            <button
              className="primary"
              onClick={() =>
                v.trim()
                  ? act(mode === "intent" ? "intent" : "manual", {
                      text: v,
                      mode,
                    })
                  : error("请先写下一个想法，或者点 ＋ 导入素材。")
              }
            >
              开始策划 <span aria-hidden>→</span>
            </button>
          )}
        </div>
      </section>
      {err && <p role="status">{err}</p>}
      {v ? (
        <small>{v.length} / 30000 字 · 仅发送文字，视频和音频留在本机</small>
      ) : (
        <div className="suggest">
          <button
            className="ghost"
            onClick={() => {
              set(ideas[n]);
              error("");
            }}
          >
            <Icon name="Lightbulb" />
            {ideas[n]}
          </button>
          <button
            className="ghost"
            onClick={() => example((n + 1) % ideas.length)}
          >
            <Icon name="RefreshCw" />
            换一个
          </button>
        </div>
      )}
    </div>
  );
}
