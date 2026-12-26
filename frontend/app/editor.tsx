"use client";
import { useState } from "react";
import { ChevronRight, ArrowUpRight, Lock } from "lucide-react";
import {
  getTitle,
  manuscript,
  toggle,
  reviewFlags,
  usable,
  type Finding,
  download,
} from "./episode";
import { useTabValue } from "./tabDraft";
import { type StepProps, Modal, Footer, Title, duration } from "./ui";
import { Evidence } from "./evidence";

export default function Draft({
  s,
  act,
  go,
  showCheck,
}: StepProps & { showCheck: boolean }) {
  const key = s.id + "-" + s.rev;
  const [edit, start] = useTabValue(key + "/line", 0),
    [text, set] = useTabValue(key + "/edit", "");
  const [ids, pick] = useState<number[]>([]),
    [notes, mark] = useState<number[]>([]),
    [visual, show] = useState(false),
    [modal, open] = useState(""),
    [source, see] = useState<Finding | null>(null),
    [copied, copy] = useState(false);
  const flags = reviewFlags(s);
  const count = s.lines.reduce((a, l) => a + l.text.trim().length, 0);
  const issues = s.review ? s.review.comments.length - s.ignored.length : 0;
  const last = s.runs.at(-1);
  const rechecked = showCheck;
  const [dismiss, hide] = useState(false);
  const rows: number[][] = [];
  let chars = 0;
  s.lines.forEach((l, n) => {
    if (
      !n ||
      l.chapter !== s.lines[n - 1].chapter ||
      chars + l.text.length > 106 ||
      s.lines[n - 1].text.includes("\n")
    ) {
      rows.push([]);
      chars = 0;
    }
    rows.at(-1)!.push(n);
    chars += l.text.length;
  });
  function save(format: "txt" | "md" | "board") {
    const u = URL.createObjectURL(
      new Blob([manuscript(s, format)], { type: "text/plain;charset=utf-8" }),
    );
    download(
      getTitle(s) + (format === "board" ? "-分镜.txt" : "." + format),
      u,
    );
    setTimeout(() => URL.revokeObjectURL(u), 1500);
  }
  function close() {
    open("");
    hide(true);
    see(null);
    start(0);
  }
  function navigate(i: number) {
    close();
    document.getElementById("line" + i)?.scrollIntoView({ block: "center" });
    pick([i]);
  }
  return (
    <>
      <Title
        name="审阅逐字稿"
        actions={
          <>
            <button onClick={() => open("独立审稿")}>
              独立审稿{issues ? " · " + issues : ""}
            </button>
            <button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(manuscript(s, "txt"));
                  copy(true);
                  setTimeout(() => copy(false), 1800);
                } catch {
                  open("复制口播");
                }
              }}
            >
              {copied ? "已复制" : "复制逐字稿"}
            </button>
          </>
        }
      >
        直接在正文里修改，点击右侧出处核对原文。复制时只保留口播文字。
      </Title>
      {s.auditResult && (
        <p className="auditSummary">
          核查员已为 {s.auditResult.linked} 句补上出处。
          {s.auditResult.removed > 0 && (
            <>
              另有 {s.auditResult.removed}{" "}
              句缺少可靠依据，已移出正文，初稿保留在历史版本中。
            </>
          )}
        </p>
      )}
      {s.error && last?.task === "review" && (
        <button onClick={() => act("review", { ids: [] })}>只重试审稿</button>
      )}
      {s.preview.length > 0 && (
        <section className="paper">
          <h2>修改预览 · 尚未改动原稿</h2>
          {s.preview.map((e) => (
            <div key={e.line}>
              <small>第 {e.line} 句</small>
              <p>
                <del>{s.lines[e.line - 1].text}</del>
              </p>
              <p className="good">{e.text}</p>
            </div>
          ))}
          <p>采纳后仅改这些句子，标为待复核。保留画面和历史版本。</p>
          <button onClick={() => act("discard")}>放弃</button>{" "}
          <button className="primary" onClick={() => act("accept")}>
            确认采纳修改
          </button>
        </section>
      )}
      <section className="paper body">
        <h2>{getTitle(s)}</h2>
        <div className="manuscriptRow meta">
          <div className="bar">
            <small>
              约 {count.toLocaleString()} 字　·　预计口播{" "}
              {duration(Math.round((count * 60) / s.brief.speed))}
            </small>
            <button className="ghost" onClick={() => open("稿件工具")}>
              稿件工具
            </button>
            {(flags.size > 0 || s.lines.some((l) => l.pending)) && (
              <button
                className="ghost bad"
                onClick={() => {
                  pick(
                    s.lines.flatMap((l, j) =>
                      l.pending || flags.has(j + 1) ? [j + 1] : [],
                    ),
                  );
                }}
              >
                待复核{" "}
                {s.lines.filter((l, j) => l.pending || flags.has(j + 1)).length}{" "}
                句
              </button>
            )}
          </div>
          <small>引用出处</small>
        </div>
        {!!ids.length && (
          <div className="bar selection">
            <b>已选 {ids.length} 句</b>
            <button onClick={() => act("review", { ids })}>
              只审这 {ids.length} 句
            </button>
            <button
              disabled={ids.length > 8}
              onClick={() => act("recheck", { ids })}
            >
              联网复核选句
            </button>
            {ids.length > 8 && <small>每次至多 8 句</small>}
            <button onClick={() => pick([])}>清空</button>
          </div>
        )}
        {rows.map((row) => {
          const refs = [...new Set(row.flatMap((n) => s.lines[n].refs))];
          return (
            <div className="manuscriptRow" key={row[0]}>
              <div className="prose">
                {row.map((n) => {
                  const i = n + 1,
                    l = s.lines[n];
                  return (
                    <span key={n} className="sentence" id={"line" + i}>
                      <input
                        type="checkbox"
                        aria-label={"选择第" + i + "句"}
                        checked={ids.includes(i)}
                        onChange={() => pick(toggle(ids, i))}
                      />
                      <button
                        aria-label={"编辑第" + i + "句"}
                        className={
                          "spoken " + (ids.includes(i) ? "selected" : "")
                        }
                        onClick={() => {
                          set(l.text);
                          start(i);
                        }}
                      >
                        {l.text}
                      </button>
                      {s.locks[i] && <Lock />}
                      {(l.pending || flags.has(i)) && (
                        <button
                          className="bad flag"
                          onClick={() => pick(toggle(ids, i))}
                        >
                          待复核
                        </button>
                      )}
                      {visual && (
                        <small className="direction">
                          画面 · {l.visual || "待补"}
                        </small>
                      )}
                    </span>
                  );
                })}
              </div>
              <div className="margin">
                {refs.map((r) => {
                  const f = s.findings.find((f) => f.id === r),
                    a = f?.sources.find((a) => a.verified);
                  return (
                    f && (
                      <div key={r}>
                        <button
                          className="tag"
                          onClick={() => see(f)}
                          title={f.question}
                        >
                          {f.question.slice(0, 22)}
                          {f.question.length > 22 ? "…" : ""} ↗
                        </button>
                        {a && (
                          <a
                            target="_blank"
                            rel="noreferrer"
                            href={
                              a.url.startsWith("https://") ? a.url : undefined
                            }
                          >
                            {a.publisher} · {a.date} <ArrowUpRight />
                          </a>
                        )}
                      </div>
                    )
                  );
                })}
              </div>
            </div>
          );
        })}
      </section>
      <Footer
        back={() => go(s.chapters.length ? 4 : 0)}
        label={s.chapters.length ? "上一步" : "返回首页"}
        next="确认稿件，制作封面"
        submit={() => (s.pack ? go(6) : act("package"))}
      >
        稿件已保存到本机，确认后仍可返回编辑。
        <button className="ghost" onClick={() => go(6)}>
          手动设计封面
        </button>
      </Footer>
      {edit > 0 && (
        <Modal name={"编辑第 " + edit + " 句"} close={close}>
          <textarea
            autoFocus
            rows={5}
            value={text}
            onChange={(e) => set(e.target.value)}
          />
          {s.locks[edit] && <p>已锁定 · {s.locks[edit]}</p>}
          {(s.lines[edit - 1]?.refs || []).map((id) => (
            <small key={id}>
              源 {id} · {s.findings.find((f) => f.id === id)?.question}
            </small>
          ))}
          <div className="bar">
            <button
              onClick={() => {
                const t = s.locks[edit]
                  ? ""
                  : window.prompt(
                      "锁定整句，或只保留要锁定的连续原文",
                      s.lines[edit - 1].text,
                    );
                if (t !== null) act("lock", { ids: [edit], text: t });
              }}
            >
              {s.locks[edit] ? "解锁" : "锁定"}
            </button>
            <button
              onClick={() => {
                pick(toggle(ids, edit));
                close();
              }}
            >
              {ids.includes(edit) ? "取消选择" : "选择这句"}
            </button>
            <div className="spacer" />
            <button onClick={close}>取消</button>
            <button
              className="primary"
              disabled={
                !text.trim() ||
                text === s.lines[edit - 1]?.text ||
                (!!s.locks[edit] && !text.includes(s.locks[edit]))
              }
              onClick={() => act("edit", { ids: [edit], text })}
            >
              保存并标记复核
            </button>
          </div>
        </Modal>
      )}
      {source && (
        <Modal name="引用出处" close={close}>
          <Evidence f={source} />
          <p>对应原句</p>
          {s.lines.map(
            (l, j) =>
              l.refs.includes(source.id) && (
                <p key={j}>
                  {j + 1} · {l.kind}　{l.text}
                </p>
              ),
          )}
        </Modal>
      )}
      {modal === "复制口播" && (
        <Modal name={modal} close={close}>
          <textarea
            readOnly
            onFocus={(e) => e.target.select()}
            rows={12}
            value={manuscript(s, "txt")}
          />
        </Modal>
      )}
      {(modal === "独立审稿" || (!dismiss && rechecked)) && (
        <Modal name="独立审稿与复核" wide close={close}>
          <div className="bar">
            <button onClick={() => act("review", { ids: [] })}>
              独立审全文
            </button>
            <button onClick={close}>返回选句</button>
          </div>
          <section className="paper review">
            <h2>独立审稿</h2>
            {s.review ? (
              <>
                <small>
                  {s.reviewScope?.length
                    ? "已审第 " + s.reviewScope.join("、") + " 句"
                    : "已审全文"}{" "}
                  · 原稿未改动
                </small>
                <p>{s.review.summary}</p>
                {s.review.comments.map((c, i) =>
                  s.ignored.includes(i) ? null : (
                    <div className="note" key={i}>
                      <label className="check">
                        <input
                          aria-label={"选择建议" + (i + 1)}
                          type="checkbox"
                          checked={notes.includes(i)}
                          onChange={() => mark(toggle(notes, i))}
                        />
                        <strong
                          className={c.priority === "优先处理" ? "bad" : ""}
                        >
                          {c.priority}
                        </strong>{" "}
                        <button
                          className="ghost"
                          onClick={() => navigate(c.line)}
                        >
                          第 {c.line} 句
                        </button>
                      </label>
                      <blockquote>{c.quote}</blockquote>
                      <b>{c.issue}</b>
                      <p>{c.impact}</p>
                      <p className="good">{c.suggestion}</p>
                      <button onClick={() => act("ignore", { ids: [i] })}>
                        忽略
                      </button>{" "}
                      {c.checkedBy && <small>已复核 · 源 {c.checkedBy}</small>}
                      {c.recheck && (
                        <button
                          onClick={() => act("recheck", { ids: [c.line] })}
                        >
                          联网复核这句
                        </button>
                      )}
                    </div>
                  ),
                )}
                {s.review.comments.length > s.ignored.length && (
                  <button
                    className="primary"
                    disabled={!notes.length}
                    onClick={() => act("patch", { ids: notes })}
                  >
                    预览所选修改 <ChevronRight />
                  </button>
                )}
              </>
            ) : (
              <p>
                {s.job
                  ? s.job === "review"
                    ? "稿件已保存，正在独立审稿。"
                    : "稿件已保存。"
                  : "可勾选左侧句子，只审选段或审全文。"}
              </p>
            )}
          </section>
          {s.findings
            .filter((f) => f.line)
            .reverse()
            .map((f) => (
              <section className="paper" key={f.id}>
                <Evidence f={f} />
                {f.stale && <small>原句或核查结果已更新，仅供历史对照</small>}
                {f.adopt && <small>已关联至第 {f.line} 句</small>}
                {!f.stale &&
                  !f.adopt &&
                  usable(f) &&
                  f.question === s.lines[f.line! - 1].text && (
                    <button onClick={() => act("cite", { id: f.id })}>
                      关联到这一句
                    </button>
                  )}
              </section>
            ))}
        </Modal>
      )}
      {modal === "稿件工具" && (
        <Modal name={modal} close={close} wide>
          <div className="bar">
            <button onClick={() => save("txt")}>纯口播 TXT</button>
            <button onClick={() => save("md")}>带来源 MD</button>
            <button onClick={() => save("board")}>分镜</button>
            <label className="check">
              <input
                type="checkbox"
                checked={visual}
                onChange={(e) => show(e.target.checked)}
              />
              看画面
            </label>
          </div>
          <details className="paper">
            <summary>历史版本 · {s.history.length}</summary>
            {s.history.map((h, i) => (
              <details key={i}>
                <summary>
                  {i + 1} · {h.label} · {h.time}
                </summary>
                {h.lines.map((l, j) => (
                  <p key={j}>
                    {l.text === s.lines[j].text ? (
                      l.text
                    ) : (
                      <>
                        <del>{l.text}</del>
                        <br />
                        {s.lines[j].text}
                      </>
                    )}
                  </p>
                ))}
              </details>
            ))}
          </details>
        </Modal>
      )}
    </>
  );
}
