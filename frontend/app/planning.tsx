import { useState, useRef, useEffect } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2, ArrowRight } from "lucide-react";
import { api, type Draft, type OutlinePart } from "./studio";

export function Planning({
  item,
  open,
  changed,
}: {
  item: Draft;
  open: (id: string) => void;
  changed: (d: Draft) => void;
}) {
  const r = item.result!;
  const [parts, setParts] = useState(r.outline);
  const [problem, setProblem] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(false);
  const lock = useRef(false);
  const locked = !!r.script_id && !retry;
  useEffect(() => {
    let live = true;
    if (r.script_id)
      api<Draft>("/" + r.script_id)
        .then((d) => {
          if (live) setRetry(["failed", "interrupted"].includes(d.status));
        })
        .catch(() => {
          if (live) setProblem("暂时无法读取稿件进度。");
        });
    return () => {
      live = false;
    };
  }, [r.script_id]);
  const total = parts.reduce((n, p) => n + p.seconds, 0);
  function update(list: OutlinePart[]) {
    setSaved(false);
    setProblem("");
    setParts(list);
  }
  function change(i: number, values: Partial<OutlinePart>) {
    update(parts.map((s, n) => (n === i ? { ...s, ...values } : s)));
  }
  function move(i: number, by: number) {
    const a = parts.slice();
    a.splice(i + by, 0, ...a.splice(i, 1));
    update(a);
  }
  async function submit(confirm: boolean) {
    if (lock.current || locked) return;
    if (
      parts.some(
        (s) =>
          !s.title.trim() ||
          s.detail.trim().length < 2 ||
          !Number.isInteger(s.seconds) ||
          s.seconds < 1 ||
          s.seconds > 3600,
      )
    )
      return setProblem(
        "请填写每段标题、讲述要点和 1 到 3600 之间的整数秒数。",
      );
    if (!parts.some((p) => p.source))
      return setProblem("至少一段需要关联调研依据。");
    lock.current = true;
    setBusy(true);
    setProblem("");
    try {
      const d = await api<Draft>("/" + item.id + "/outline", {
        version: item.updated,
        outline: parts,
        confirm,
        consent: confirm,
      });
      if (confirm) {
        open(d.id);
      } else {
        changed(d);
        setSaved(true);
        setRetry(false);
      }
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "保存未成功，请稍后重试。");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <article className="output planning">
      <div className="flex gap-3 items-center flex-wrap">
        <span className="tag">
          {locked
            ? "结构已确认"
            : retry
              ? "写稿中断 · 结构已保留"
              : "待确认结构"}
        </span>
        <span className="muted">
          选题　/　调研与拆解　/　分段结构　/　逐字稿与分镜
        </span>
      </div>
      <h1>{item.text}</h1>
      <p className="plan-lead">{r.summary}</p>
      <nav className="plan-links">
        {["调研依据", "讲法拆解", "分段结构"].map((name, i) => (
          <button
            key={name}
            onClick={() =>
              document
                .getElementById("step" + i)
                ?.scrollIntoView({ behavior: "smooth" })
            }
          >
            0{i + 1}　{name}
          </button>
        ))}
      </nav>
      <section className="paper" id="step0">
        <h2>01　调研依据</h2>
        <small>以下是公开资料与调研摘要，可点开原文核对。</small>
        {r.facts.map((f, i) => (
          <div className="finding" key={i}>
            <b>
              〔{i + 1}〕 {f.claim}
            </b>
            <p>{f.locator}</p>
            <a target="_blank" rel="noreferrer" href={f.url}>
              {f.label} ↗
            </a>
          </div>
        ))}
        <div className="cautions">
          <b>证据边界与待核问题</b>
          {r.checks.map((c, i) => (
            <p key={i}>{c}</p>
          ))}
        </div>
      </section>
      <section className="paper" id="step1">
        <h2>02　讲法拆解</h2>
        {r.points.map((p, i) => (
          <div className="finding" key={i}>
            <b>{p.title}</b>
            <p>{p.detail}</p>
          </div>
        ))}
      </section>
      <section className="paper" id="step2">
        <h2>03　分段结构</h2>
        <p className="muted mt-2">
          {parts.length} 段 · 共 {total} 秒　
          {locked ? "写稿以此版为准" : "可直接调整顺序、时长和每段要讲的内容。"}
        </p>
        <fieldset disabled={busy || locked}>
          {parts.map((s, i) => (
            <div className="part" key={i}>
              <div className="flex items-center gap-2">
                <strong>{String(i + 1).padStart(2, "0")}</strong>
                <input
                  className="field grow min-w-0"
                  aria-label={"段落标题" + (i + 1)}
                  value={s.title}
                  maxLength={150}
                  onChange={(e) => change(i, { title: e.target.value })}
                />
                <input
                  type="number"
                  className="field seconds"
                  aria-label={"秒数" + (i + 1)}
                  min={1}
                  max={3600}
                  value={s.seconds || ""}
                  onChange={(e) =>
                    change(i, { seconds: Number(e.target.value) })
                  }
                />{" "}
                秒
              </div>
              <textarea
                rows={3}
                className="field"
                aria-label={"讲述要点" + (i + 1)}
                maxLength={1200}
                value={s.detail}
                onChange={(e) => change(i, { detail: e.target.value })}
              />
              <div className="flex gap-2 items-center justify-between flex-wrap mt-2">
                <select
                  className="source"
                  aria-label={"调研依据" + (i + 1)}
                  value={s.source}
                  onChange={(e) => change(i, { source: +e.target.value })}
                >
                  <option value={0}>叙事过渡</option>
                  {r.facts.map((f, j) => (
                    <option key={j} value={j + 1}>
                      依据 {j + 1} · {f.label}
                    </option>
                  ))}
                </select>
                {!locked && (
                  <div className="flex">
                    <button
                      className="icon"
                      aria-label={"上移第" + (i + 1) + "段"}
                      disabled={!i}
                      onClick={() => move(i, -1)}
                    >
                      <ArrowUp />
                    </button>
                    <button
                      className="icon"
                      aria-label={"下移第" + (i + 1) + "段"}
                      disabled={i === parts.length - 1}
                      onClick={() => move(i, 1)}
                    >
                      <ArrowDown />
                    </button>
                    <button
                      className="icon"
                      aria-label={"删除第" + (i + 1) + "段"}
                      disabled={parts.length <= 2}
                      onClick={() => update(parts.filter((_, n) => n !== i))}
                    >
                      <Trash2 />
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
          {!locked && (
            <button
              className="flat"
              disabled={parts.length >= 30}
              onClick={() =>
                update([
                  ...parts,
                  { title: "", detail: "", source: 0, seconds: 15 },
                ])
              }
            >
              <Plus /> 添加一段
            </button>
          )}
        </fieldset>
        {problem && (
          <p className="warning" role="alert">
            {problem}
          </p>
        )}
        {locked ? (
          <button className="primary mt-4" onClick={() => open(r.script_id!)}>
            查看写稿进度与稿件 <ArrowRight />
          </button>
        ) : (
          <>
            <div className="cautions">
              <b>写稿前请确认这 {parts.length} 段的内容与顺序</b>
              <p>
                保存结构只存本机。确认写稿会把本期选题、调研依据、讲法拆解和当前结构发送给
                你配置的 API，按 {total} 秒写逐字稿与分镜。
              </p>
            </div>
            <div className="flex gap-3 justify-end flex-wrap mt-4 items-center">
              {saved && <span role="status">已保存，尚未写稿</span>}
              <button
                className="alt"
                disabled={busy}
                onClick={() => submit(false)}
              >
                保存结构
              </button>
              <button
                className="primary"
                disabled={busy}
                onClick={() => submit(true)}
              >
                {retry ? "确认结构并重试写稿" : "确认结构并写稿"} <ArrowRight />
              </button>
            </div>
          </>
        )}
      </section>
    </article>
  );
}
