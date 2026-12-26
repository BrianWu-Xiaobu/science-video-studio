import { scoped } from "./session";
import { useState, useRef } from "react";
import { ArrowDown, ArrowUp, Trash2, ArrowUpRight } from "lucide-react";
import {
  type Chapter,
  type Finding,
  toggle,
  writeInterrupted,
  usable,
} from "./episode";
import { useTabValue } from "./tabDraft";
import { Evidence } from "./evidence";
import {
  type StepProps,
  Title,
  Footer,
  Modal,
  Icon,
  Voice,
  kinds,
  time,
  num,
  duration,
} from "./ui";

const styles = ["案例追踪", "互动实验", "数据对比", "实操演示"];
const routes = [
  "提出案例 → 追踪原因 → 核对结论",
  "观众选择 → 改变条件 → 揭晓结果",
  "直觉预测 → 对照数据 → 解释差异",
  "展示现象 → 拆开步骤 → 动手验证",
];
const angles = [
  "用一个具体场景引出问题，追踪原因，再回到开头验证。",
  "邀请观众先猜答案，只改变一个条件，看看结果如何变化。",
  "从直觉和可核查数据的反差切入，解释数字背后的原因。",
  "设计一个可操作的演示，逐步展示现象和背后的原理。",
];
const channels = ["B站", "小红书", "抖音", "视频号", "YouTube"];
const people = ["普通科技爱好者", "中学生", "零基础观众", "AI 从业者"];
export function Position({
  s,
  act,
  go,
  angle,
}: StepProps & { angle: boolean }) {
  const key = s.id + "-" + s.rev;
  const [b, set] = useTabValue(key + "/brief", {
    ...s.brief,
    platform: s.brief.platform || "B站",
    audience: s.brief.audience || people[0],
    seconds:
      !s.intent?.seconds &&
      !s.positioned &&
      !s.chapters.length &&
      s.brief.seconds === 120
        ? 600
        : s.brief.seconds,
  });
  const [choice, pick] = useTabValue(key + "/choice", s.direction ?? 0);
  const [mode, select] = useTabValue(key + "/mode", s.mode);
  const [modal, show] = useState(""),
    [raw, edit] = useTabValue(key + "/raw", s.text),
    [reply, answer] = useTabValue(key + "/reply", "");
  const [extra, custom] = useState(""),
    [message, notify] = useState("");
  const old = ["review", "improve"].includes(mode),
    ref = mode === "reference";
  const platforms = b.platform.split("、").filter(Boolean);
  const entries = [...new Set([...channels, ...platforms])];
  const options = styles.map((name, i) => {
    const opt = s.intent?.options[i],
      existing = (s.direction ?? 0) === i && s.chapters.length > 0;
    return {
      name,
      title: existing
        ? s.brief.title
        : opt?.title || b.title || s.text.slice(0, 60),
      angle: existing
        ? s.brief.angle
        : opt?.angle || (i === 0 && b.angle) || angles[i],
      hook: opt?.hook?.includes("→") ? opt.hook : routes[i],
    };
  });
  const [overrides, update] = useTabValue<
    Record<number, { title: string; angle: string }>
  >(key + "/override", {});
  const current = { ...options[choice], ...overrides[choice] };
  function submit() {
    if (old || ref)
      return act(ref ? "reference" : "critique", { mode, brief: b });
    if (!angle) {
      if (
        (s.positioned || s.chapters.length) &&
        JSON.stringify(b) === JSON.stringify(s.brief) &&
        s.mode === mode
      )
        return go(2);
      return act("choose", { brief: b, mode, positioned: true });
    }
    const brief = {
      ...b,
      title: current.title.trim(),
      angle: current.angle.trim(),
      goal: b.goal.trim() || "讲清楚" + current.title,
    };
    if (
      s.stage !== "choose" &&
      s.chapters.length &&
      JSON.stringify(brief) === JSON.stringify(s.brief) &&
      choice === (s.direction ?? 0)
    )
      return go(3);
    act("plan", { mode, brief, direction: choice });
  }
  function chips(items: string[], val: string, choose: (v: string) => void) {
    return items.map((x) => (
      <button key={x} aria-pressed={x === val} onClick={() => choose(x)}>
        {x}
      </button>
    ));
  }
  if (s.stage === "reference" && angle)
    return (
      <>
        <Title name="拆解参考讲法">
          提取结构与节奏，原片事实不会用于新选题。
        </Title>
        <section className="paper">
          <h2>{s.breakdown?.technique}</h2>
          {s.breakdown?.steps.map((t, i) => (
            <p key={i}>
              {num(i + 1)}　{t}
            </p>
          ))}
          <blockquote>{s.breakdown?.reusable}</blockquote>
        </section>
        <Footer
          back={() => act("back")}
          next="只借讲法，另起选题"
          submit={() => act("reuse")}
        />
      </>
    );
  if (mode === "clarify")
    return (
      <>
        <Title name="再补充一点想法">{s.intent?.question}</Title>
        <section className="paper">
          <p>{s.text}</p>
          <textarea
            aria-label="补充说明"
            rows={4}
            value={reply}
            onChange={(e) => answer(e.target.value)}
          />
        </section>
        <Footer
          back={() => go(0)}
          next="补充后分析"
          disabled={!reply.trim()}
          submit={() => act("intent", { text: s.text + "\n" + reply })}
        />
      </>
    );
  return (
    <>
      <Title
        name={
          angle
            ? "这期视频，从哪个角度讲？"
            : old
              ? "这篇稿子，想怎么审？"
              : ref
                ? "想借鉴什么讲法？"
                : "这期视频，想讲给谁听？"
        }
      >
        {angle
          ? "同一个选题有四种讲法。选一个，下一步会按这个角度安排章节。"
          : old || ref
            ? s.intent?.summary || "检查素材，选择要执行的任务。"
            : "根据你的想法预填了创作定位，确认后再选这期的切入角度。"}
      </Title>
      <div className={"paper idea " + (angle ? "compact" : "")}>
        <div className="face" />
        <div className="grow">
          {!angle && <small>本期想法</small>}
          <strong>
            {angle
              ? b.title || s.text.slice(0, 60)
              : s.text || b.title || "写下新的选题"}
          </strong>
        </div>
        {angle ? (
          <>
            <span>
              {b.platform}　 ·　 {duration(b.seconds)}　 ·　 {b.audience}
            </span>
            <button className="ghost" onClick={() => show("编辑角度")}>
              编辑
            </button>
          </>
        ) : (
          <button className="ghost" onClick={() => show("修改想法")}>
            修改
          </button>
        )}
      </div>
      {angle ? (
        <div className="cards">
          {options.map((o, i) => {
            const item = { ...o, ...overrides[i] };
            return (
              <button
                key={i}
                aria-pressed={choice === i}
                onClick={() => pick(i)}
              >
                <div className="bar">
                  <b>{"ABCD"[i]}</b>
                  {item.name}
                  <div className="spacer" />
                  <i />
                </div>
                <h2>{item.title}</h2>
                <p>{item.angle}</p>
                <small>{item.hook.split("→").join("　→　")}</small>
              </button>
            );
          })}
        </div>
      ) : ref ? (
        <div className="paper raw">{s.text}</div>
      ) : (
        <section className="paper profile">
          {old && (
            <div className="bar">
              {chips(
                ["只审旧稿", "优化旧稿"],
                mode === "review" ? "只审旧稿" : "优化旧稿",
                (v) => select(v === "只审旧稿" ? "review" : "improve"),
              )}
              <button onClick={() => act("import", { mode, brief: b })}>
                先选段，不审全文
              </button>
            </div>
          )}
          <div className="profileRow">
            <div>
              <Icon name="Monitor" size={24} />
              <strong>发布平台</strong>
              <small>可多选</small>
            </div>
            <div className="bar">
              {entries.map((x) => (
                <button
                  key={x}
                  aria-pressed={platforms.includes(x)}
                  onClick={() =>
                    set({
                      ...b,
                      platform: (platforms.includes(x)
                        ? platforms.filter((y) => y !== x)
                        : [...platforms, x]
                      ).join("、"),
                    })
                  }
                >
                  {x === "B站" ? "B 站" : x}
                  {platforms[0] === x ? " · 主平台" : ""}
                </button>
              ))}
            </div>
          </div>
          <div className="profileRow">
            <div>
              <Icon name="Clock3" size={24} />
              <strong>视频时长</strong>
              <small>可调整</small>
            </div>
            <div>
              <div className="bar">
                {[
                  ...new Set([
                    600,
                    180,
                    300,
                    ...(b.seconds && extra !== "time" ? [b.seconds] : []),
                  ]),
                ].map((t) => (
                  <button
                    key={t}
                    aria-pressed={b.seconds === t && extra !== "time"}
                    onClick={() => {
                      custom("");
                      set({ ...b, seconds: t });
                    }}
                  >
                    {duration(t)}
                  </button>
                ))}
                {s.text.match(/\[(\d+\.?\d*)–(\d+\.?\d*)s\]/) && (
                  <button
                    onClick={() => {
                      custom("");
                      set({
                        ...b,
                        seconds: Math.max(
                          10,
                          Math.ceil(
                            Number(
                              [...s.text.matchAll(/–([\d.]+)s\]/g)].at(-1)?.[1],
                            ),
                          ),
                        ),
                      });
                    }}
                  >
                    跟随参考片
                  </button>
                )}
                <button onClick={() => custom("time")}>自定义</button>
                {extra === "time" && (
                  <input
                    aria-label="时长（秒）"
                    type="number"
                    value={b.seconds || ""}
                    onChange={(e) => set({ ...b, seconds: +e.target.value })}
                  />
                )}
              </div>
              <small>
                {extra === "time"
                  ? "输入秒数，支持 10–1200 秒。"
                  : b.seconds === 600
                    ? "推荐 10 分钟，留出时间讲案例、拆原因、演示核查。"
                    : "预计约 " +
                      Math.round((b.seconds * b.speed) / 60) +
                      " 字，按每分钟 " +
                      b.speed +
                      " 字估算。"}
              </small>
            </div>
          </div>
          <div className="profileRow">
            <div>
              <Icon name="Users" size={24} />
              <strong>目标受众</strong>
              <small>可自填</small>
            </div>
            <div className="bar">
              {chips(people, b.audience, (v) => {
                custom("");
                set({ ...b, audience: v });
              })}
              {extra === "who" || !people.includes(b.audience) ? (
                <input
                  aria-label="目标观众"
                  value={b.audience}
                  placeholder="自定义受众"
                  onChange={(e) => set({ ...b, audience: e.target.value })}
                />
              ) : (
                <button
                  onClick={() => {
                    custom("who");
                    set({ ...b, audience: "" });
                  }}
                >
                  自定义
                </button>
              )}
            </div>
          </div>
          <div className="profileRow">
            <div>
              <Icon name="PenLine" size={24} />
              <strong>创作目的</strong>
              <small>选填</small>
            </div>
            <input
              aria-label="创作目的"
              placeholder="比如，让观众学会核实 AI 给出的引用"
              value={b.goal}
              onChange={(e) => set({ ...b, goal: e.target.value })}
            />
          </div>
        </section>
      )}
      <Footer
        back={() => go(angle ? 1 : 0)}
        label={angle ? "上一步" : "返回首页"}
        disabled={
          !ref &&
          !old &&
          (!platforms.length ||
            !b.audience.trim() ||
            !Number.isInteger(b.seconds) ||
            b.seconds < 10 ||
            b.seconds > 1200 ||
            (angle && (!current.title.trim() || !current.angle.trim())))
        }
        next={
          angle
            ? "确认角度，生成结构"
            : ref
              ? "只拆解讲法"
              : old
                ? mode === "improve"
                  ? "先审稿，给优化建议"
                  : "独立审全文"
                : "下一步，选择角度"
        }
        submit={submit}
      >
        {!angle && (
          <>
            <button className="ghost" onClick={() => show("创作设置")}>
              创作设置
            </button>
            <button
              className="ghost"
              onClick={() => act("choose", { brief: b, mode })}
            >
              保存选择
            </button>
          </>
        )}
        {angle && s.lines.length > 0 && "改动后将另存版本，原稿会保留。"}
      </Footer>
      {modal && (
        <Modal name={modal} close={() => show("")}>
          {modal === "编辑角度" ? (
            <>
              <label>
                本期标题
                <input
                  value={current.title}
                  onChange={(e) =>
                    update({
                      ...overrides,
                      [choice]: { title: e.target.value, angle: current.angle },
                    })
                  }
                />
              </label>
              <label>
                讲法
                <textarea
                  rows={4}
                  value={current.angle}
                  onChange={(e) =>
                    update({
                      ...overrides,
                      [choice]: { title: current.title, angle: e.target.value },
                    })
                  }
                />
              </label>
              <button className="primary" onClick={() => show("")}>
                完成
              </button>
            </>
          ) : modal === "修改想法" ? (
            <>
              <textarea
                rows={6}
                maxLength={30000}
                value={raw}
                onChange={(e) => edit(e.target.value)}
              />
              <button
                className="primary"
                disabled={!raw.trim()}
                onClick={() => {
                  show("");
                  act("intent", { text: raw });
                }}
              >
                重新分析想法
              </button>
            </>
          ) : (
            <>
              <label>
                创作任务
                <select value={mode} onChange={(e) => select(e.target.value)}>
                  {Object.entries({ ...kinds, improve: "优化旧稿" })
                    .filter(
                      ([k]) => k !== "intent" && (s.text || k === "create"),
                    )
                    .map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                发布平台（首项为主平台）
                <input
                  value={b.platform}
                  onChange={(e) => set({ ...b, platform: e.target.value })}
                />
              </label>
              <Voice value={b} set={(v) => set({ ...b, ...v })} />
              <div className="bar">
                <button
                  disabled={b.speed < 80 || b.speed > 450}
                  onClick={() => {
                    localStorage.setItem(
                      scoped("author"),
                      JSON.stringify({ style: b.style, speed: b.speed }),
                    );
                    notify("已保存");
                  }}
                >
                  记在本浏览器
                </button>
                <button
                  onClick={() => {
                    set({
                      ...b,
                      ...JSON.parse(
                        localStorage.getItem(scoped("author")) || "{}",
                      ),
                    });
                    notify("已应用");
                  }}
                >
                  使用已存习惯
                </button>
                <button
                  onClick={() => {
                    localStorage.removeItem(scoped("author"));
                    notify("已清除");
                  }}
                >
                  清除记忆
                </button>
                <button className="primary" onClick={() => show("")}>
                  完成
                </button>
              </div>
              <small>{message}</small>
            </>
          )}
        </Modal>
      )}
    </>
  );
}

export function Structure({
  s,
  act,
  go,
  final,
  hasCopy,
}: StepProps & { final: boolean; hasCopy: boolean }) {
  const key = s.id + "-" + s.rev;
  const facts = s.findings.filter((f) => !f.line);
  const fs = facts.filter(usable);
  const omitted = facts.filter((f) => !usable(f));
  const needsSources =
    facts.length > 0 || (!!s.queries?.length && s.stage === "evidence");
  const [chapters, set] = useTabValue(key + "/chapters", s.chapters),
    [picked, pick] = useTabValue(
      key + "/inclusions",
      fs.filter((f) => f.adopt).map((f) => f.id),
    );
  const ids = picked.filter((id) => fs.some((f) => f.id === id));
  const [index, focus] = useState(0),
    [edit, editing] = useState(false),
    [panel, open] = useState(""),
    [source, see] = useState<Finding | null>(null),
    [newQ, ask] = useState("");
  const drag = useRef(0);
  const i = Math.min(index, chapters.length - 1),
    c = chapters[i];
  const start = chapters.slice(0, i).reduce((a, b) => a + b.seconds, 0),
    total = chapters.reduce((a, b) => a + b.seconds, 0);
  const qs = chapters.flatMap((ch, n) =>
    ch.questions
      .filter((q) => q.trim())
      .map((q) => ({ chapter: n + 1, question: q.trim() })),
  );
  const reusable = qs.filter((q) =>
    fs.some((f) => f.chapter === q.chapter && f.question === q.question),
  ).length;
  const same = JSON.stringify(chapters) === JSON.stringify(s.chapters),
    changed = !same || fs.some((f) => ids.includes(f.id) !== f.adopt);
  const valid = chapters.every(
    (ch) =>
      ch.title.trim() &&
      ch.content.trim() &&
      Number.isInteger(ch.seconds) &&
      ch.seconds > 0 &&
      ch.seconds <= 1200,
  );
  const w = s.writing,
    done = w?.groups.slice(0, w.done).flat() || [],
    count = qs.length;
  const refs = new Set(
    fs.flatMap((f) => f.sources.filter((a) => a.verified).map((a) => a.url)),
  );
  const canContinue = s.stage === "draft" && !changed;
  const ready = valid && (final ? !needsSources || !!ids.length : count <= 12);
  function change(v: Partial<Chapter>) {
    set(chapters.map((ch, n) => (n === i ? { ...ch, ...v } : ch)));
  }
  function move(from: number, to: number) {
    const a = [...chapters];
    a.splice(to, 0, ...a.splice(from, 1));
    set(a);
    focus(to);
  }
  function submit(action: string, all = false) {
    if (
      action === "check" &&
      !all &&
      same &&
      ["evidence", "draft"].includes(s.stage) &&
      count === reusable
    )
      return go(4);
    if (action === "write" && canContinue) return go(5);
    if (
      action === "write" &&
      hasCopy &&
      !changed &&
      !confirm(
        "已有完成的初稿副本。重新写稿会再次使用你的 API 额度，确认继续吗？",
      )
    )
      return;
    if (action === "write" && w && !changed) return act("resume");
    const discard =
      !!done.length && (changed || ["check", "refine"].includes(action));
    if (discard && !confirm("更改大纲或资料会放弃已写章节。继续吗？")) return;
    act(action, {
      chapters,
      ids,
      discard_partial: discard,
      reuse: !all && action === "check" && reusable > 0,
    });
  }
  const next = final
    ? canContinue
      ? "返回逐字稿"
      : w && !changed && done.length
        ? "从第 " + (done.length + 1) + " 章续写"
        : hasCopy && !changed
          ? "重新写稿并审稿"
          : "确认资料，写逐字稿"
    : !count
      ? "确认结构，继续"
      : reusable
        ? reusable === count
          ? "沿用资料，不调用模型"
          : "只核查变动和未核实项"
        : "确认结构，开始调研";
  const inspector = (
    <section className="paper inspector">
      <div className="bar">
        <b className="badge">第 {num(i + 1)} 章</b>
        <small>
          {time(start)} – {time(start + c.seconds)}
        </small>
        <div className="spacer" />
        <button className="ghost" onClick={() => editing(!edit)}>
          {edit ? "完成" : "编辑"}
        </button>
      </div>
      {edit ? (
        <div className="chapterEdit">
          <div className="bar">
            <label className="grow">
              章标题
              <input
                value={c.title}
                onChange={(e) => change({ title: e.target.value })}
              />
            </label>
            <label>
              秒数
              <input
                type="number"
                min="1"
                max="1200"
                value={c.seconds || ""}
                onChange={(e) => change({ seconds: +e.target.value })}
              />
            </label>
          </div>
          {(["content", "purpose", "bridge"] as const).map((k, j) => (
            <label key={k}>
              {["讲什么", "为什么这样讲", "过渡到下一章"][j]}
              <textarea
                rows={2}
                value={c[k]}
                onChange={(e) => change({ [k]: e.target.value })}
              />
            </label>
          ))}
          {!final && (
            <>
              <label>
                公开核查问题 · 只填需要依据的事实，每行一个
                <textarea
                  rows={3}
                  value={c.questions.join("\n")}
                  onChange={(e) =>
                    change({ questions: e.target.value.split("\n") })
                  }
                />
              </label>
              <div className="bar">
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
                  disabled={chapters.length === 1}
                  onClick={() => {
                    if (c.content && !confirm("删除本章和对应问题？")) return;
                    set(chapters.filter((_, n) => n !== i));
                    focus(Math.max(0, i - 1));
                    editing(false);
                  }}
                >
                  <Trash2 />
                  删章
                </button>
              </div>
            </>
          )}
        </div>
      ) : (
        <>
          <h2>{c.title}</h2>
          <div>
            <small>讲什么</small>
            <p>{c.content}</p>
            <small>为什么这样讲</small>
            <p>{c.purpose || "未填写"}</p>
            <small>过渡到下一章</small>
            <p>{c.bridge || "本章收束"}</p>
          </div>
          <div className="questions">
            <small>
              <Icon name="FileSearch" /> 将由资料核查员查证
            </small>
            {c.questions.filter(Boolean).map((q, j) => (
              <p key={j}>{q}</p>
            ))}
            {!c.questions.some(Boolean) && <p>本章没有需要单独查证的结论</p>}
          </div>
        </>
      )}
    </section>
  );
  const layout = (
    <div className="outlineGrid">
      <section className="paper chapterList">
        <div className="bar">
          <h2>章节大纲</h2>
          <small>共 {chapters.length} 章</small>
          <div className="spacer" />
          {!final && (
            <button
              className="ghost"
              disabled={chapters.length >= 20}
              onClick={() => {
                set([
                  ...chapters,
                  {
                    title: "",
                    seconds: 30,
                    bridge: "",
                    purpose: "",
                    content: "",
                    questions: [],
                  },
                ]);
                focus(chapters.length);
                editing(true);
              }}
            >
              ＋ 添加章节
            </button>
          )}
        </div>
        <div>
          {chapters.map((ch, n) => (
            <button
              draggable={!final}
              key={n}
              aria-pressed={n === i}
              onDragStart={() => (drag.current = n)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (!final) move(drag.current, n);
              }}
              onClick={() => focus(n)}
            >
              {!final && <Icon name="GripVertical" />}
              <small>{num(n + 1)}</small>
              <strong>{ch.title || "新章节"}</strong>
              {time(ch.seconds)}
              <Icon name={n === i ? "ChevronRight" : "ChevronRight1"} />
            </button>
          ))}
        </div>
        <small>
          {final ? "点击章节查看或调整内容" : "拖动左侧手柄调整顺序"}
        </small>
      </section>
      {inspector}
    </div>
  );
  return (
    <>
      {writeInterrupted(s) && !hasCopy && (
        <div className="running">
          <div>
            <b>写稿中断 · 已保留大纲与资料</b>
            <p>
              {s.error} 已保存 {done.length} 章。
              {changed
                ? "内容有变，需重新确认。"
                : "可以继续剩余批次，完成后自动审稿。"}
            </p>
          </div>
          <button
            disabled={changed || !ids.length}
            onClick={() => submit("write")}
          >
            继续写稿
          </button>
        </div>
      )}
      {w && (
        <section className="paper">
          <h2>
            写稿进度 · 已保存 {done.length} / {chapters.length} 章
          </h2>
          {chapters.map((ch, j) =>
            done.includes(j + 1) ? (
              <details key={j}>
                <summary>已保存 · {ch.title}</summary>
                {w.lines
                  .filter((l) => l.chapter === j + 1)
                  .map((l, k) => (
                    <p key={k}>{l.text}</p>
                  ))}
              </details>
            ) : (
              <p key={j}>
                {s.job === "write" && w.groups[w.done]?.includes(j + 1)
                  ? "写作中"
                  : "待写"}{" "}
                · {ch.title}
              </p>
            ),
          )}
        </section>
      )}
      {final ? (
        <>
          <Title
            name="调研资料"
            actions={
              <button onClick={() => open("补充资料")}>＋ 补充资料</button>
            }
          >
            {fs.length ? (
              <>
                {" "}
                {fs.length} 条结论 · {refs.size}{" "}
                份原文　已自动选用有依据的结论。可查看出处，或取消本期不想讲的内容。
              </>
            ) : !needsSources ? (
              "这期没有需要引用的外部事实，已跳过联网检索。"
            ) : (
              "暂时没有可以直接写进稿子的事实依据。"
            )}
          </Title>
          {!needsSources && (
            <section className="paper">
              <h2>按结构写稿</h2>
              <p>
                提问、转场和个人观点可直接写。审稿时若发现新增的事实，会再查找依据。
              </p>
            </section>
          )}
          {!fs.length && needsSources && !s.job && (
            <p>
              已暂停写稿，避免编造案例或数据。可以让核查员换来源补查，或调整内容结构。
            </p>
          )}
          {fs.length > 0 && !ids.length && (
            <p>选择至少一条想讲的结论即可继续。</p>
          )}
          <div className="research">
            {chapters.map((ch, j) => {
              const matches = fs.filter((f) => f.chapter === j + 1);
              if (!matches.length) return null;
              return (
                <section className="paper" key={j}>
                  <div className="chapterTop">
                    <small>{num(j + 1)}</small>
                    <h2>{ch.title}</h2>
                  </div>
                  {matches.map((f) => {
                    const links = f.sources.filter((a) => a.verified),
                      a = links[0];
                    return (
                      <div className="resultRow" key={f.id}>
                        <label className="check">
                          <input
                            type="checkbox"
                            checked={ids.includes(f.id)}
                            aria-label={"写入稿件 · " + f.safe_claim}
                            onChange={() => pick(toggle(ids, f.id))}
                          />
                          <span>
                            {f.safe_claim}
                            <small>{a.title}</small>
                          </span>
                        </label>
                        <button
                          className="ghost abstract"
                          onClick={() => see(f)}
                        >
                          {f.boundary || f.question}
                          <small>
                            {[a.publisher, a.date].filter(Boolean).join(" · ")}
                          </small>
                        </button>
                        <div>
                          {a && a.url.startsWith("https://") ? (
                            <a
                              className="button"
                              target="_blank"
                              rel="noreferrer"
                              href={a.url}
                            >
                              查看原文
                              <ArrowUpRight />
                            </a>
                          ) : null}
                          <button
                            className="ghost detail"
                            onClick={() => see(f)}
                          >
                            查看摘录
                            {links.length > 1 ? " · " + links.length : ""}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </section>
              );
            })}
          </div>
          {omitted.length > 0 && !s.job && (
            <div className="paper exclusions">
              <details>
                <summary>
                  {omitted.length} 项缺少可靠依据，已从写稿资料中排除
                </summary>
                {omitted.map((f) => (
                  <p key={f.id}>
                    第 {f.chapter} 章 · {f.question}
                  </p>
                ))}
              </details>
              {s.stage === "evidence" && !w && !changed && (
                <button onClick={() => act("supplement")}>换来源补查</button>
              )}
            </div>
          )}
          {source && (
            <Modal name="证据与引用边界" close={() => see(null)}>
              <Evidence f={source} />
            </Modal>
          )}
          {panel === "补充资料" && (
            <Modal name={panel} close={() => open("")}>
              <p>如有额外想讲的事实，选好章节，核查员会为它查找依据。</p>
              <select value={i} onChange={(e) => focus(+e.target.value)}>
                {chapters.map((ch, j) => (
                  <option value={j} key={j}>
                    {ch.title}
                  </option>
                ))}
              </select>
              <textarea
                rows={4}
                placeholder="写下要补充核查的问题"
                value={newQ}
                onChange={(e) => ask(e.target.value)}
              />
              <button
                className="primary"
                disabled={!newQ.trim() || count >= 12}
                onClick={() => {
                  change({ questions: [...c.questions, newQ.trim()] });
                  ask("");
                  open("");
                  editing(true);
                  go(3);
                }}
              >
                加入待查问题
              </button>
              {count >= 12 && <p>已达 12 问，请先回到结构页调整。</p>}
            </Modal>
          )}
          {panel === "最终大纲" && (
            <Modal wide name={panel} close={() => open("")}>
              {layout}
              <div className="bar">
                <button disabled={!ids.length} onClick={() => submit("refine")}>
                  让编导按所选证据调整大纲
                </button>
                {s.beforeRefine && (
                  <button onClick={() => set(s.beforeRefine!)}>
                    还原调整前版本
                  </button>
                )}
                <button onClick={() => open("")}>完成</button>
              </div>
            </Modal>
          )}
        </>
      ) : (
        <>
          <Title
            name="内容结构"
            actions={<span className="estimate">预计 {duration(total)}</span>}
          >
            {s.direction != null
              ? "已选 " +
                "ABCD"[s.direction] +
                " · " +
                styles[s.direction] +
                "　"
              : ""}
            从「{chapters[0].title}」开始，核对章节顺序和时长。
          </Title>
          {layout}
        </>
      )}
      <Footer
        back={() => {
          editing(false);
          go(final ? 3 : 2);
        }}
        next={next}
        submit={() => submit(final ? "write" : "check")}
        disabled={!ready}
      >
        {!valid
          ? "请补齐每章标题、内容与秒数。"
          : final
            ? canContinue
              ? "可以直接返回原稿。"
              : "确认后写稿并独立审稿，仅为新增或存疑的事实联网补证。"
            : !ready
              ? "每期最多核查 12 个事实。"
              : !count
                ? "没有需要引用的结论，将跳过检索。"
                : reusable
                  ? "将沿用 " + reusable + " 条核查记录。"
                  : "只检索关键事实，找不到依据时自动换来源。原始文件留在本机。"}
        {final && (
          <button className="ghost" onClick={() => open("最终大纲")}>
            最终大纲
          </button>
        )}
        {!final && !!reusable && (
          <button
            className="ghost"
            disabled={!ready}
            onClick={() => submit("check", true)}
          >
            全部重新检索
          </button>
        )}
        <button
          className="ghost"
          disabled={!valid}
          onClick={() => submit("save")}
        >
          保存
        </button>
      </Footer>
    </>
  );
}
