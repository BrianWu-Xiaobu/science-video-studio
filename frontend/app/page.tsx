"use client";
import {
  useState,
  useEffect,
  useRef,
  useCallback,
  type ReactNode,
} from "react";
import {
  ArrowUpRight,
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  CircleHelp,
  Clock3,
  Copy,
  Database,
  FileText,
  History,
  Lightbulb,
  LoaderCircle,
  LockKeyhole,
  PanelLeft,
  PenLine,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Target,
  X,
  Bookmark,
  PencilLine,
  RotateCcw,
  ChevronLeft,
} from "lucide-react";
import { Planning } from "./planning";
import { Manuscript } from "./manuscript";
import {
  modes,
  labels,
  api,
  suggest,
  type Draft,
  type Summary,
  type Mode,
} from "./studio";

const examples = [
  [
    "为什么一走进房间，就忘了自己要拿什么？",
    "把纸飞机带到太空扔出去，它能一路滑翔到月球吗？",
    "雨后那股泥土的香味，到底从哪儿来？",
  ],
  [
    "给小学生讲讲为什么看不见空气。",
    "人为什么听录音会觉得自己的声音很陌生？",
    "坐车看书为什么容易晕车？",
  ],
  [
    "为什么闻到一种味道，突然想起了小时候？",
    "为什么清晨的月亮看起来还能那么亮？",
    "海水为什么是咸的？用生活中的例子讲。",
  ],
];
const icons = {
  auto: Sparkles,
  script: FileText,
  idea: Lightbulb,
  topic: Target,
  research: Search,
  rewrite: PencilLine,
  save: Bookmark,
};
const entries = ["auto", "auto", "auto"] as const;
const err = (e: unknown) =>
  e instanceof Error ? e.message : "操作没有完成，请再试一次。";

function Dialog({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="dialog-in">
        <div className="flex items-center justify-between gap-3">
          <h2>{title}</h2>
          <button className="icon" aria-label="关闭" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
function Group({
  item,
  choose,
  research,
  open,
  changed,
  edit,
  busy,
}: {
  item: Draft;
  research: (text: string, index?: number) => void;
  open: (id: string) => void;
  changed: (d: Draft) => void;
  choose: (yes: boolean, idx?: number) => void;
  edit: (value: string, mode: Mode) => void;
  busy: boolean;
}) {
  const [pick, setPick] = useState(item.choice ?? 0);
  const [copied, setCopied] = useState(false);
  const { mode, status, result: r } = item;
  const selected = item.choice ?? pick;
  const idea = mode === "idea",
    rewrite = mode === "rewrite";
  const ready = status === "ready",
    accepted = status === "accepted";
  if (mode === "research" && r)
    return <Planning item={item} open={open} changed={changed} />;
  if (mode === "script" && r && status !== "generating")
    return (
      <>
        <div className="output mb-4">
          {item.parent ? (
            <button className="flat" onClick={() => open(item.parent!)}>
              <ChevronLeft /> 查看已确认结构与来源
            </button>
          ) : (
            <div className="notice">
              旧版历史稿 · 未经结构确认
              <button
                className="alt"
                onClick={() => edit(item.text, "research")}
              >
                返回选题调研
              </button>
            </div>
          )}
        </div>
        <Manuscript item={item} edit={(t) => edit(t, "rewrite")} />
      </>
    );
  const value =
    accepted && r
      ? idea
        ? r.points[selected].title
        : rewrite
          ? r.revision
          : item.text
      : item.text;
  const text =
    r && (ready || accepted)
      ? rewrite
        ? r.revision
        : [r.summary, ...r.points.map((p) => p.title + "\n" + p.detail)].join(
            "\n\n",
          )
      : item.text;
  async function copy() {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }
  return (
    <article className="output">
      <div className="flex items-center gap-3">
        <span className="tag">{labels[status]}</span>
        <span className="muted">
          {modes[mode]} ·{" "}
          {new Date(item.updated).toLocaleString("zh-CN", { hour12: false })}
        </span>
      </div>
      <h1>{item.title}</h1>
      {status === "generating" && (
        <div className="notice">
          <LoaderCircle className="animate-spin" />
          <div>
            {mode === "script"
              ? "正在写逐字稿和分镜…"
              : mode === "research"
                ? "正在查阅公开资料、拆解讲法并拟定结构…"
                : idea
                  ? "正在整理备选角度…"
                  : "正在整理你的文字…"}
            <small>已保存原文。不需要重复提交，稍后可从最近创作中查看。</small>
          </div>
        </div>
      )}
      {item.error && <div className="notice">{item.error}</div>}
      {mode === "script" && item.parent && (
        <button className="alt mb-4" onClick={() => open(item.parent!)}>
          回到已确认结构
        </button>
      )}
      <div className="paper">
        <div className="flex items-center justify-between">
          <h3>{r && status !== "rejected" ? "原文" : "我的文字"}</h3>
          {(!r || status === "rejected") && (
            <button className="flat" onClick={copy}>
              <Copy />
              {copied ? "已复制" : "复制"}
            </button>
          )}
        </div>
        <p className="prose">{item.text}</p>
        {item.instruction && <small>修改要求 · {item.instruction}</small>}
      </div>
      {r && status !== "rejected" && (
        <div className="paper answer">
          <div className="flex items-center justify-between">
            <h3>
              {idea ? "备选方向" : rewrite ? "修改后全文" : "选题与待查证问题"}
            </h3>
            <button className="flat" onClick={copy}>
              <Copy />
              {copied ? "已复制" : "复制结果"}
            </button>
          </div>
          <p className="prose">{r.summary}</p>
          {r.revision && <p className="prose revision">{r.revision}</p>}
          {r.points.map((p, i) => {
            const body = (
              <>
                <b>{p.title}</b>
                <p>{p.detail}</p>
              </>
            );
            return idea ? (
              <button
                type="button"
                disabled={accepted}
                aria-pressed={selected === i}
                className={"point " + (selected === i ? "picked" : "")}
                key={i}
                onClick={() => setPick(i)}
              >
                {body}
                {selected === i && <Check size={18} />}
              </button>
            ) : (
              <div className="point" key={i}>
                {body}
              </div>
            );
          })}
          <small>Codex 生成 · 尚未联网核实，请自行复核。</small>
        </div>
      )}
      {status === "rejected" && (
        <p className="muted">已放弃这次建议，保留原文。</p>
      )}
      {(idea && r && (ready || accepted)) ||
      (mode === "topic" && r && (ready || accepted)) ? (
        <section className="paper next-step">
          <b>下一步 · 调研与结构设计</b>
          <p className="prose">
            {idea ? r!.points[selected].title : item.text}
          </p>
          <small>
            将以上选题交给 Codex
            检索公开资料，返回依据、讲法拆解和分段大纲。确认结构前不写稿。
          </small>
          <div className="flex gap-3 justify-end flex-wrap mt-4">
            {ready && (
              <button
                className="flat"
                disabled={busy}
                onClick={() => choose(false)}
              >
                放弃建议
              </button>
            )}
            <button
              className="alt"
              disabled={busy}
              onClick={() =>
                edit(idea ? r!.points[selected].title : item.text, "research")
              }
            >
              修改选题
            </button>
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                research(
                  idea ? r!.points[selected].title : item.text,
                  idea && ready ? selected : undefined,
                )
              }
            >
              {idea && ready ? "选定并调研" : "查看或开始调研"} <ArrowRight />
            </button>
          </div>
        </section>
      ) : (
        mode !== "script" && (
          <div className="flex justify-end gap-3 flex-wrap">
            {ready ? (
              <>
                <button
                  className="alt"
                  disabled={busy}
                  onClick={() => choose(false)}
                >
                  放弃建议
                </button>
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => choose(true, idea ? selected : undefined)}
                >
                  <Check /> {idea ? "采纳所选方向" : "采纳结果"}
                </button>
              </>
            ) : (
              status !== "generating" && (
                <button
                  className="primary"
                  onClick={() => edit(value, mode === "save" ? "auto" : mode)}
                >
                  {item.error ? <RotateCcw /> : <PenLine />}
                  {item.error
                    ? "返回编辑并重试"
                    : accepted && idea
                      ? "修改选题"
                      : "继续编辑"}
                </button>
              )
            )}
          </div>
        )
      )}
    </article>
  );
}

export default function Home() {
  const [list, setList] = useState<Summary[]>([]);
  const [reused, setReused] = useState(false);
  const [active, setActive] = useState<Draft | null>(null);
  const [value, setValue] = useState("");
  const [mode, setMode] = useState<Mode>("auto");
  const [line, setLine] = useState<number | null>(null);
  const [instruction, setInstruction] = useState("");
  const [example, setExample] = useState(0);
  const [collapsed, setCollapsed] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState<
    "guide" | "confirm" | "search" | "reset" | null
  >(null);
  const [query, setQuery] = useState("");
  const [problem, setProblem] = useState("");
  const [offline, setOffline] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const current = useRef(0);
  const lock = useRef(false);
  useEffect(() => {
    function route() {
      const id = location.hash.slice(1);
      if (!/^[a-f0-9]{32}$/.test(id)) {
        current.current++;
        setActive(null);
        return;
      }
      const turn = ++current.current;
      api<Draft>("/" + id)
        .then((d) => {
          if (turn === current.current) {
            setActive(d);
            setReused(false);
          }
        })
        .catch((e) => setProblem(err(e)));
    }
    if (location.hash) route();
    window.addEventListener("hashchange", route);
    return () => window.removeEventListener("hashchange", route);
  }, []);
  function address(id = "") {
    window.history.replaceState(
      null,
      "",
      location.pathname + (id ? "#" + id : ""),
    );
  }

  const refresh = useCallback(async () => {
    try {
      const data = await api<Summary[]>();
      setList(data);
      setOffline(false);
    } catch {
      setOffline(true);
    }
  }, []);
  useEffect(() => {
    const t = setTimeout(refresh, 0);
    return () => clearTimeout(t);
  }, [refresh]);
  const waiting =
    list.some((i) => i.status === "generating") ||
    active?.status === "generating";
  useEffect(() => {
    if (!waiting) return;
    const id = setInterval(async () => {
      if (active?.status === "generating") {
        try {
          const d = await api<Draft>("/" + active.id);
          setActive((prev) =>
            prev?.id === d.id && prev.status === "generating" ? d : prev,
          );
          setOffline(false);
          if (d.status !== "generating") refresh();
        } catch {
          setOffline(true);
        }
      } else refresh();
    }, 1600);
    return () => clearInterval(id);
  }, [active?.id, active?.status, waiting, refresh]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobile(false);
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []);
  const found =
    mode === "auto" || suggest(value) === "save" ? suggest(value) : mode;
  const parts = value.split("\n");
  const ModeIcon = icons[mode];
  const isSave = found === "save";
  function compose(
    next = "",
    kind: Mode = "auto",
    instruction = "",
    sel: number | null = null,
  ) {
    current.current++;
    address();
    setReused(false);
    setValue(next);
    setMode(kind);
    setLine(sel);
    setInstruction(instruction);
    setActive(null);
    setProblem("");
    setMobile(false);
    setModal(null);
    window.scrollTo(0, 0);
    setTimeout(() => box.current?.focus(), 50);
  }
  function start() {
    if (value.trim() && !active) setModal("reset");
    else compose();
  }
  async function open(id: string) {
    const turn = ++current.current;
    setModal(null);
    setMobile(false);
    setProblem("");
    try {
      const d = await api<Draft>("/" + id);
      if (turn !== current.current) return;
      setReused(false);
      address(d.id);
      setActive(d);
      window.scrollTo(0, 0);
    } catch (e) {
      setProblem(err(e));
    }
  }
  function send() {
    if (!value.trim()) {
      box.current?.focus();
      setProblem("先写下一句话，再开始创作。");
      return;
    }
    setProblem("");
    if (isSave) submit(true);
    else {
      if (found === "rewrite" && !instruction)
        setInstruction("润色表达，让口播更自然，保留原意。");
      setModal("confirm");
    }
  }
  async function submit(save: boolean, direct?: string, pick?: number) {
    if (busy || lock.current) return;
    const source = direct ?? value;
    const task = save ? "save" : direct ? "research" : found;
    if (!source.trim()) {
      setProblem("先写下一点内容，就能保存在本机。");
      box.current?.focus();
      return;
    }
    lock.current = true;
    setBusy(true);
    setProblem("");
    current.current++;
    try {
      if (pick !== undefined && active?.mode === "idea") {
        const chosen = await api<Draft>("/" + active.id + "/decision", {
          accept: true,
          index: pick,
        });
        setActive(chosen);
      }
      const d = await api<Draft>("", {
        web_consent: task === "research",
        text: source,
        mode: task,
        consent: !save,
        ...(task === "rewrite" ? { instruction, line } : {}),
      });
      setReused(!save && d.status !== "generating");
      address(d.id);
      setActive(d);
      setModal(null);
      setValue("");
      setMobile(false);
      window.scrollTo(0, 0);
      await refresh();
    } catch (e) {
      setProblem(err(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function decide(accept: boolean, index?: number) {
    if (!active || busy) return;
    setBusy(true);
    setProblem("");
    try {
      const d = await api<Draft>("/" + active.id + "/decision", {
        accept,
        index,
      });
      setActive((prev) => (prev?.id === d.id ? d : prev));
      await refresh();
    } catch (e) {
      setProblem(err(e));
    } finally {
      setBusy(false);
    }
  }
  const rows = (arr: Summary[]) =>
    arr.map((d) => (
      <button
        key={d.id}
        disabled={busy}
        className={"row " + (active?.id === d.id ? "selected" : "")}
        onClick={() => open(d.id)}
      >
        <FileText />
        <span className="truncate">
          {d.mode === "script"
            ? "逐字稿 · "
            : d.mode === "research"
              ? d.status === "accepted"
                ? "已确认 · "
                : d.status === "ready"
                  ? "待确认 · "
                  : "调研 · "
              : d.mode === "topic"
                ? "策划 · "
                : d.mode === "idea"
                  ? "灵感 · "
                  : d.mode === "rewrite"
                    ? "润色 · "
                    : "已存 · "}
          {d.title}
        </span>
        {(d.status === "generating" ||
          (d.status === "ready" && d.mode !== "script")) && (
          <i aria-label={labels[d.status]} />
        )}
      </button>
    ));
  const selector = (confirm: boolean) => (
    <label className={"select " + (confirm ? "dialog-select" : "")}>
      <ModeIcon size={17} />
      {modes[mode]}
      <ChevronDown size={15} />
      <select
        aria-label={confirm ? "本次操作" : "创作模式"}
        value={mode}
        onChange={(e) => {
          const next = e.target.value as Mode;
          setMode(next);
          setLine(null);
          if (next === "rewrite" && !instruction)
            setInstruction("润色表达，让口播更自然，保留原意。");
        }}
      >
        {(["auto", "idea", "research", "topic", "rewrite"] as Mode[]).map(
          (m) => (
            <option key={m} value={m}>
              {modes[m]}
            </option>
          ),
        )}
      </select>
    </label>
  );
  return (
    <div
      className={
        "shell " + (collapsed ? "collapsed " : "") + (mobile ? "mobile" : "")
      }
    >
      {mobile && (
        <button
          aria-label="收起导航"
          className="veil"
          onClick={() => setMobile(false)}
        />
      )}
      <aside>
        <div className="brand">
          <span className="logo" />
          科普编导
          <button
            aria-label="关闭侧栏"
            className="icon only-mobile"
            onClick={() => setMobile(false)}
          >
            <X />
          </button>
        </div>
        <button className="create" onClick={start} disabled={busy}>
          <Plus />
          新建创作
        </button>
        <div className="nav-title">
          <span>
            <History />
            最近创作
          </span>
          <button
            aria-label="搜索创作"
            className="icon"
            onClick={() => {
              setQuery("");
              setModal("search");
            }}
          >
            <Search />
          </button>
        </div>
        <div className="history">
          {list.length ? (
            rows(list)
          ) : (
            <div className="empty">
              {offline ? "暂时无法读取记录" : "还没有创作记录"}
            </div>
          )}
        </div>
        <div className="aside-footer">
          <button className="guide" onClick={() => setModal("guide")}>
            <CircleHelp />
            使用指南
          </button>
          <div className="storage">
            <span className="store-icon">
              <Database />
            </span>
            <div>
              <b>本地工作区</b>
              <small>{offline ? "连接中断" : "数据保存在这台电脑"}</small>
            </div>
          </div>
        </div>
      </aside>
      <main>
        <header>
          <button
            aria-label="切换侧栏"
            className="icon"
            onClick={() =>
              matchMedia("(max-width: 800px)").matches
                ? setMobile(!mobile)
                : setCollapsed(!collapsed)
            }
          >
            <PanelLeft />
          </button>
          <span className="bar" />
          {active ? (
            <button
              className="flat"
              onClick={() => {
                current.current++;
                setReused(false);
                address();
                setActive(null);
                setProblem("");
              }}
            >
              <ChevronLeft />
              回到工作台
            </button>
          ) : (
            <span className="crumb">创作工作台</span>
          )}
          <button className="account" onClick={() => setModal("guide")}>
            <i className={offline ? "down" : ""} />
            {offline ? "服务未连接" : "本机内测"}
            <span className="bar" />
            Codex
          </button>
        </header>
        {offline && (
          <div className="warning">
            无法连接本地服务 <button onClick={refresh}>重新连接</button>
          </div>
        )}
        <div className="workspace">
          {problem && !modal && (
            <p className="warning" role="alert">
              {problem}
            </p>
          )}
          {active && reused && (
            <p className="cache" role="status">
              已打开相同内容的历史结果，本次没有调用模型。
            </p>
          )}
          {active ? (
            <Group
              key={active.id}
              item={active}
              choose={decide}
              research={(v, i) => submit(false, v, i)}
              open={open}
              changed={(d) => {
                setActive((prev) => (prev?.id === d.id ? d : prev));
                setReused(false);
                refresh();
              }}
              busy={busy}
              edit={(v, m) =>
                compose(
                  v,
                  m,
                  active.instruction,
                  active.status === "accepted" ? null : active.line,
                )
              }
            />
          ) : (
            <>
              <section className="hero">
                <div className="orbit" aria-hidden />
                <div className="hero-copy">
                  <h1>
                    这期，想讲点<span>什么</span>？
                  </h1>
                  <p>选题 → 调研与拆解 → 确认结构 → 逐字稿与分镜</p>
                </div>
              </section>
              <section className="composer">
                <textarea
                  ref={box}
                  maxLength={18000}
                  aria-label="创作内容"
                  value={value}
                  placeholder="例如：为什么雪是白色的？给小学生讲，2 分钟。"
                  onChange={(e) => {
                    setValue(e.target.value);
                    setLine(null);
                    setProblem("");
                  }}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") send();
                  }}
                />
                <div className="tools">
                  {selector(false)}
                  <div className="flex items-center gap-2">
                    {!isSave && (
                      <button
                        className="flat save"
                        onClick={() => submit(true)}
                        disabled={busy}
                      >
                        <Bookmark />
                        仅保存
                      </button>
                    )}
                    <button className="primary" disabled={busy} onClick={send}>
                      {isSave
                        ? "仅保存"
                        : found === "research"
                          ? "调研选题"
                          : modes[found]}
                      {isSave ? <Bookmark /> : <ArrowRight />}
                    </button>
                  </div>
                </div>
              </section>
              {value.trim() && (
                <div className="hint">
                  <LockKeyhole />
                  {isSave
                    ? "只在本机保存，不调用模型。"
                    : found === "research"
                      ? "将先调研公开资料，拆解讲法，给你一份可改的大纲。确认结构前不写稿。"
                      : "将按「" + modes[found] + "」处理，发送前可确认范围。"}
                  <span>{value.length} / 18000</span>
                </div>
              )}
              {!value.trim() && (
                <section className="starts">
                  <div className="section-head">
                    <h2>试试这些灵感</h2>
                    <button
                      className="flat"
                      onClick={() =>
                        setExample((example + 1) % examples.length)
                      }
                    >
                      <RefreshCw />
                      换一组
                    </button>
                  </div>
                  <div className="cards">
                    {entries.map((kind, i) => (
                      <button
                        className="sample"
                        key={i}
                        onClick={() => compose(examples[example][i], kind)}
                      >
                        <div
                          className="illustration"
                          style={{
                            backgroundImage:
                              "url(/" +
                              ["idea", "topic", "rewrite"][i] +
                              ".svg)",
                          }}
                        />
                        <ArrowUpRight className="arr" />
                        <h3>
                          {
                            [
                              ["大脑与记忆", "太空实验", "身边的气味"],
                              ["看不见的空气", "声音的秘密", "旅行冷知识"],
                              ["气味与记忆", "白昼的月亮", "海洋之谜"],
                            ][example][i]
                          }
                        </h3>
                        <p>{examples[example][i]}</p>
                      </button>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </main>
      {modal === "guide" && (
        <Dialog title="科普编导使用指南" close={() => setModal(null)}>
          <div className="help">
            <BookOpen />
            <div>
              <b>从你手头的文字开始</b>
              <p>
                只有想法就先选角度，题目已定就开始调研。调研页会列出依据、讲法和可调整的结构。每段时长都可编辑。
              </p>
            </div>
          </div>
          <div className="help">
            <LockKeyhole />
            <div>
              <b>由你确认结构</b>
              <p>
                只有「确认结构并写稿」才会提交写稿任务。相同请求优先打开历史进度。保存结构、查看来源和重开项目不消耗模型额度。
              </p>
            </div>
          </div>
          <div className="help">
            <Clock3 />
            <div>
              <b>从最近创作中继续</b>
              <p>
                重新打开已保存的记录无需调用模型。采纳、放弃或重新编辑都保留原稿。此版仅支持文字，未提交的输入刷新后会丢失。
              </p>
            </div>
          </div>
        </Dialog>
      )}
      {modal === "reset" && (
        <Dialog title="新建创作？" close={() => setModal(null)}>
          <p>当前输入尚未提交。你可以先返回并点击「仅保存」。</p>
          <div className="buttons">
            <button className="alt" onClick={() => setModal(null)}>
              返回
            </button>
            <button className="primary" onClick={() => compose()}>
              清空并新建
            </button>
          </div>
        </Dialog>
      )}
      {modal === "search" && (
        <Dialog title="查找最近创作" close={() => setModal(null)}>
          <input
            className="field"
            autoFocus
            placeholder="输入标题中的关键词"
            aria-label="搜索标题"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {list.some((d) => d.title.includes(query)) ? (
            rows(list.filter((d) => d.title.includes(query)))
          ) : (
            <p>暂无匹配记录</p>
          )}
        </Dialog>
      )}
      {modal === "confirm" && (
        <Dialog title="确认这次创作" close={() => !busy && setModal(null)}>
          <div className="flex items-center justify-between gap-2 flex-wrap">
            {selector(true)}
            <span className="muted">
              {mode === "auto" ? "建议 · " + modes[found] : "可以切换处理方式"}
            </span>
          </div>
          {found === "rewrite" && (
            <>
              <label>
                修改范围
                <select
                  className="field"
                  value={line ?? -1}
                  onChange={(e) =>
                    setLine(+e.target.value === -1 ? null : +e.target.value)
                  }
                >
                  <option value={-1}>完整稿件</option>
                  {parts.map(
                    (p, i) =>
                      p.trim() && (
                        <option key={i} value={i}>
                          第 {i + 1} 段 · {p.slice(0, 18)}
                        </option>
                      ),
                  )}
                </select>
              </label>
              <label>
                修改要求
                <textarea
                  className="field"
                  placeholder="例如，只改第一句，保留其他内容"
                  maxLength={500}
                  value={instruction}
                  onChange={(e) => setInstruction(e.target.value)}
                />
              </label>
            </>
          )}
          <div>
            <b>{isSave ? "保存到本机" : "将发送给 Codex 的正文"}</b>
            <div className="excerpt">
              {found === "rewrite" && line !== null ? parts[line] : value}
            </div>
          </div>
          <small>
            {isSave
              ? "不会调用模型。"
              : (found === "rewrite"
                  ? "仅发送以上正文和修改要求。"
                  : found === "research"
                    ? "授权 Codex 用以上选题的关键词检索公开网页。请删去私密内容。此次只调研、拆解和拟大纲，不写稿。"
                    : "仅发送以上正文和任务类型，不联网检索。") +
                "使用现有账号额度，无自动付费切换。原文保留在本机。"}
          </small>
          {problem && (
            <p role="alert" className="warning">
              {problem}
            </p>
          )}
          <div className="buttons">
            <button
              className="alt"
              disabled={busy}
              onClick={() => setModal(null)}
            >
              返回修改
            </button>
            <button
              className="primary"
              disabled={busy}
              onClick={() => submit(isSave)}
            >
              {isSave
                ? "仅保存"
                : found === "research"
                  ? "确认联网调研"
                  : "确认发送"}
              <ArrowRight />
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
