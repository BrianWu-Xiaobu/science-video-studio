"use client";
import { useState, useRef, useEffect } from "react";
import {
  Lock,
  PenLine,
  Download,
  ChevronRight,
  Unlock,
  Check,
} from "lucide-react";
import {
  type Props,
  type Episode,
  getTitle,
  toggle,
  download,
  manuscript,
  reviewFlags,
} from "./episode";
import { useTabValue } from "./tabDraft";
import { Evidence } from "./evidence";

function Cover({ s }: { s: Episode }) {
  const [title, setTitle] = useState(s.pack?.cover || getTitle(s)),
    [portrait, flip] = useState(false),
    [picture, load] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = canvas.current!,
      ctx = c.getContext("2d")!,
      w = c.width,
      h = c.height;
    let valid = true;
    function paint(img?: HTMLImageElement) {
      if (!valid) return;
      ctx.fillStyle = "#182f35";
      ctx.fillRect(0, 0, w, h);
      if (img) {
        const ratio = Math.max(w / img.width, h / img.height);
        ctx.drawImage(
          img,
          (w - img.width * ratio) / 2,
          (h - img.height * ratio) / 2,
          img.width * ratio,
          img.height * ratio,
        );
        ctx.fillStyle = "rgba(5,18,28,.52)";
        ctx.fillRect(0, 0, w, h);
      } else {
        ctx.fillStyle = "#d95633";
        ctx.beginPath();
        ctx.arc(w * 0.86, h * 0.26, w * 0.31, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#f8e7c4";
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.ellipse(
          w * 0.86,
          h * 0.26,
          w * 0.47,
          w * 0.12,
          -0.52,
          0,
          Math.PI * 2,
        );
        ctx.stroke();
      }
      ctx.fillStyle = "#f9f6e8";
      ctx.font = "bold " + w * 0.025 + "px sans-serif";
      ctx.fillText("SCIENCE   /   科普", w * 0.07, h * 0.13);
      const size = Math.min(
        w * 0.115,
        (w * 0.82) /
          Math.max(4, Math.ceil(Array.from(title).length / (portrait ? 4 : 2))),
      );
      ctx.font = "bold " + size + "px sans-serif";
      const rows: string[] = [];
      let line = "";
      for (const ch of title) {
        if (ctx.measureText(line + ch).width > w * 0.87) {
          rows.push(line);
          line = "";
        }
        line += ch;
      }
      rows.push(line);
      rows.forEach((row, i) =>
        ctx.fillText(
          row,
          w * 0.065,
          h * 0.83 - (rows.length - i - 1) * size * 1.2,
        ),
      );
    }
    if (picture) {
      const img = new Image();
      img.onload = () => paint(img);
      img.src = picture;
    } else paint();
    return () => {
      valid = false;
    };
  }, [title, portrait, picture]);
  return (
    <section className="paper">
      <h2>封面工作台</h2>
      {s.pack && (
        <>
          <p>{s.pack.idea}</p>
          {s.pack.titles.map((t) => (
            <button key={t} onClick={() => setTitle(t)}>
              {t}
            </button>
          ))}
        </>
      )}
      <label>
        封面文字
        <input
          value={title}
          maxLength={48}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <canvas
        ref={canvas}
        width={portrait ? 1080 : 1600}
        height={portrait ? 1920 : 900}
      />
      <div className="bar">
        <label className="upload">
          本机背景图
          <input
            type="file"
            hidden
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) {
                const r = new FileReader();
                r.onload = () => load(String(r.result));
                r.readAsDataURL(f);
              }
            }}
          />
        </label>
        <button onClick={() => flip(!portrait)}>
          {portrait ? "改为横版" : "改为竖版"}
        </button>
        <button
          className="primary"
          onClick={() => download(title + ".png", canvas.current!.toDataURL())}
        >
          下载 PNG
        </button>
      </div>
    </section>
  );
}

export default function Draft({ s, act: submit }: Props) {
  const draftKey = s.id + "-" + s.rev;
  const act: Props["act"] = (action, payload) => {
    if (
      edit &&
      action !== "edit" &&
      !window.confirm(
        "正在编辑第 " + edit + " 句，继续会放弃本次编辑。继续吗？",
      )
    )
      return;
    return submit(action, payload);
  };
  const [ids, pick] = useState<number[]>([]),
    [notes, mark] = useState<number[]>([]),
    [edit, start] = useTabValue(draftKey + "/line", 0),
    [text, set] = useTabValue(draftKey + "/edit", ""),
    [ref, see] = useState({ id: 0, line: 0 }),
    [visual, show] = useState(false),
    [cover, pack] = useState(false);
  const length = s.lines.reduce((n, l) => n + l.text.trim().length, 0);
  function save(format: "txt" | "md" | "board") {
    const url = URL.createObjectURL(
      new Blob([manuscript(s, format)], { type: "text/plain;charset=utf-8" }),
    );
    download(
      getTitle(s) + (format === "board" ? "-分镜.txt" : "." + format),
      url,
    );
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const flags = reviewFlags(s);
  const pending = s.lines.filter((l) => l.pending).length;
  const selected = s.findings.find((f) => f.id === ref.id);
  return (
    <>
      <h1>{getTitle(s)}</h1>
      <div className="bar">
        <small>
          {length} 字 · 约 {Math.round((length * 60) / s.brief.speed)} 秒 · 第{" "}
          {s.history.length} 版
        </small>
        <div className="spacer" />
        {(["txt", "md", "board"] as const).map((k, i) => (
          <button key={k} disabled={false} onClick={() => save(k)}>
            <Download />
            {["纯口播 TXT", "带来源 MD", "分镜"][i]}
          </button>
        ))}
      </div>
      <fieldset disabled={!!s.job}>
        {flags.size > 0 && (
          <p className="bad">
            审稿发现 {flags.size} 处事实疑点。
            {[...flags].map((i) => (
              <a key={i} href={"#line" + i}>
                第 {i} 句　
              </a>
            ))}
            可勾选后联网复核。
          </p>
        )}
        {pending > 0 && (
          <p className="bad">
            {pending} 句已变动或存疑，旧引用已移除。请勾选后复核。
          </p>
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
        <div className="draftgrid">
          <section className="paper body">
            <div className="bar">
              <h2>逐字稿</h2>
              <div className="spacer" />
              <label className="check">
                <input
                  type="checkbox"
                  checked={visual}
                  onChange={() => show(!visual)}
                />
                看画面
              </label>
            </div>
            <div className="tools bar">
              <button onClick={() => act("review", { ids })}>
                {ids.length ? "只审这 " + ids.length + " 句" : "独立审全文"}
              </button>
              <button
                disabled={!ids.length}
                onClick={() => act("recheck", { ids })}
              >
                联网复核选句
              </button>
              {!!ids.length && <button onClick={() => pick([])}>清空</button>}
            </div>
            {s.lines.map((l, n) => {
              const i = n + 1,
                locked = s.locks[i],
                active = ids.includes(i);
              return (
                <div key={i}>
                  {l.chapter !== s.lines[n - 1]?.chapter &&
                    s.chapters.length > 0 && (
                      <h3>
                        {l.chapter}　{s.chapters[l.chapter - 1]?.title}
                      </h3>
                    )}
                  <div
                    id={"line" + i}
                    className={"sentence " + (active ? "selected" : "")}
                  >
                    <label>
                      <input
                        type="checkbox"
                        aria-label={"选择第" + i + "句"}
                        checked={active}
                        onChange={() => pick(toggle(ids, i))}
                      />
                      {i}
                    </label>
                    <div>
                      {edit === i ? (
                        <>
                          <textarea
                            rows={4}
                            value={text}
                            onChange={(e) => set(e.target.value)}
                          />
                          <button onClick={() => start(0)}>取消</button>{" "}
                          <button
                            onClick={() => act("edit", { ids: [i], text })}
                          >
                            保存并标记复核
                          </button>
                        </>
                      ) : (
                        <>
                          <span className="spoken">{l.text}</span>{" "}
                          {l.refs.map((r) => (
                            <button
                              className="tag"
                              key={r}
                              onClick={() =>
                                see(
                                  ref.id === r && ref.line === i
                                    ? { id: 0, line: 0 }
                                    : { id: r, line: i },
                                )
                              }
                            >
                              {l.kind === "推论" ? "推论依据" : "源"} {r}
                            </button>
                          ))}
                          <small
                            className={l.pending || flags.has(i) ? "bad" : ""}
                          >
                            {l.pending || flags.has(i) ? "待复核" : l.kind}
                          </small>
                        </>
                      )}
                      {visual && (
                        <p className="direction">{l.visual || "暂无画面"}</p>
                      )}
                      <div className="minibar">
                        <button
                          aria-label={"编辑第" + i + "句"}
                          disabled={!!edit || !!s.job}
                          onClick={() => {
                            start(i);
                            set(l.text);
                          }}
                        >
                          <PenLine />
                          编辑
                        </button>
                        <button
                          onClick={() => {
                            const sub = locked
                              ? ""
                              : window.prompt(
                                  "锁定整句，或只保留要锁定的连续原文",
                                  l.text,
                                );
                            if (sub !== null)
                              act("lock", { ids: [i], text: sub });
                          }}
                        >
                          {locked ? <Lock /> : <Unlock />}
                          {locked ? "已锁定" : "锁定"}
                        </button>
                      </div>
                      {selected &&
                        ref.line === i &&
                        l.refs.includes(ref.id) && <Evidence f={selected} />}
                    </div>
                  </div>
                </div>
              );
            })}
          </section>
          <div>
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
                          <a href={"#line" + c.line}>第 {c.line} 句</a>
                        </label>
                        <blockquote>{c.quote}</blockquote>
                        <b>{c.issue}</b>
                        <p>{c.impact}</p>
                        <p className="good">{c.suggestion}</p>
                        <button onClick={() => act("ignore", { ids: [i] })}>
                          忽略
                        </button>{" "}
                        {c.checkedBy && (
                          <small>已复核 · 源 {c.checkedBy}</small>
                        )}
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
                    f.status === "支持" &&
                    f.question === s.lines[f.line! - 1].text && (
                      <button onClick={() => act("cite", { id: f.id })}>
                        关联到这一句
                      </button>
                    )}
                </section>
              ))}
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
            {s.chapters.length > 0 && (
              <details className="paper">
                <summary>已确认的大纲与调研</summary>
                {s.chapters.map((c, i) => (
                  <p key={i}>
                    {c.title} · {c.content}
                  </p>
                ))}
                {s.findings
                  .filter((f) => !f.line)
                  .map((f) => (
                    <Evidence key={f.id} f={f} />
                  ))}
              </details>
            )}
          </div>
        </div>
        <div className="bar">
          <button onClick={() => pack(!cover)}>手动设计封面</button>
          <div className="spacer" />
          <button className="primary" onClick={() => act("package")}>
            <Check />
            确认稿件，给标题与封面建议
          </button>
        </div>
        {(cover || s.pack) && <Cover s={s} />}
      </fieldset>
    </>
  );
}
