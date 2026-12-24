import { useState } from "react";
import { Check, Copy, Download, PenLine } from "lucide-react";
import type { Draft } from "./studio";

export function Manuscript({
  item,
  edit,
}: {
  item: Draft;
  edit: (text: string) => void;
}) {
  const r = item.result!;
  const [panel, setPanel] = useState(0);
  const [copyStatus, setCopyStatus] = useState("");
  const length = r.revision.replace(/[\s\p{P}]/gu, "").length;
  function timing(i: number) {
    if (!r.outline.length) return "";
    const from = r.outline.slice(0, i).reduce((n, s) => n + s.seconds, 0);
    return (
      "　" +
      from +
      "–" +
      (from + r.outline[i].seconds) +
      " 秒 · " +
      r.outline[i].title
    );
  }
  const scenes = r.scenes
    .map(
      (s, i) =>
        "### 镜头 " +
        (i + 1) +
        timing(i) +
        "\n\n画面建议　" +
        s.visual +
        "\n\n口播　" +
        s.narration,
    )
    .join("\n\n");
  const confirmed = r.references.length > 0;
  const researched = r.facts.length > 0;
  const checks =
    r.checks.map((x) => "- " + x).join("\n") +
    "\n\n" +
    r.facts
      .map(
        (x) =>
          "- " +
          x.claim +
          " · " +
          x.locator +
          " [" +
          x.label +
          "](" +
          x.url +
          ")",
      )
      .join("\n") +
    r.references.map((x) => "- [" + x.label + "](" + x.url + ")").join("\n");
  const markdown = [
    "# " + r.summary,
    "## 逐字稿",
    r.revision,
    "## 分镜",
    scenes,
    confirmed || researched
      ? "## 本期核对与来源"
      : "## 录制前待核对（未联网验证）",
    checks,
  ].join("\n\n");
  function download() {
    const url = URL.createObjectURL(
      new Blob([panel === 0 ? r.revision : markdown], {
        type: "text/plain;charset=utf-8",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download =
      r.summary.replace(/[\\/:*?"<>|]/g, "").slice(0, 60) +
      (panel === 0 ? "·逐字稿.txt" : "·完整脚本.md");
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(
        panel === 0 ? r.revision : panel === 1 ? scenes : checks,
      );
      setCopyStatus("已复制");
    } catch {
      setCopyStatus("请选中文本复制");
    }
    setTimeout(() => setCopyStatus(""), 2000);
  }
  return (
    <article className="output manuscript">
      <div className="flex items-center gap-3 flex-wrap">
        <span className="tag">
          <Check />
          已保存到本机
        </span>
        <span className="muted">
          {length} 字 · 预计口播 {Math.round((length / 220) * 60)} 秒
        </span>
      </div>
      <h1>{r.summary}</h1>
      <section className="paper">
        <div className="tabs">
          {[
            "逐字稿",
            "分镜建议",
            confirmed || researched ? "核对与来源" : "事实待核",
          ].map((v, i) => (
            <button
              key={i}
              aria-pressed={i === panel}
              onClick={() => {
                setPanel(i);
                setCopyStatus("");
              }}
            >
              {v}
            </button>
          ))}
        </div>
        <div className="actions">
          <button className="primary" onClick={copy}>
            <Copy />
            {copyStatus || ["复制逐字稿", "复制分镜", "复制核对项"][panel]}
          </button>
          <button className="flat" onClick={download}>
            <Download />
            {panel === 0 ? "下载 TXT" : "下载完整稿 MD"}
          </button>
        </div>
        {panel === 0 && <div className="reading">{r.revision}</div>}
        {panel === 1 &&
          r.scenes.map((s, i) => (
            <div className="shot" key={i}>
              <b>
                镜头 {i + 1}
                {timing(i)}　{s.visual}
              </b>
              <p>{s.narration}</p>
            </div>
          ))}
        {panel === 2 && (
          <div className="facts">
            <b>
              {confirmed
                ? "本期已对照下列资料核对关键事实"
                : researched
                  ? "调研来源已附，成稿仍需核对以下细节。"
                  : "以下是需要核对的说法，尚未联网核验。"}
            </b>
            {r.checks.map((c, i) => (
              <p key={i}>{c}</p>
            ))}
            {r.facts.map((f, i) => (
              <a key={i} target="_blank" rel="noreferrer" href={f.url}>
                {f.label} · {f.locator} ↗
              </a>
            ))}
            {r.references.map((ref) => (
              <a key={ref.url} target="_blank" rel="noreferrer" href={ref.url}>
                {ref.label} ↗
              </a>
            ))}
          </div>
        )}
      </section>
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <span className="muted">
          {confirmed
            ? "本期经编辑复核 · 资料见「核对与来源」"
            : researched
              ? "已按确认的结构撰写 · 请查看「核对与来源」"
              : "本稿未联网核验 · 录制前请查看「事实待核」"}
        </span>
        <button className="alt" onClick={() => edit(r.revision)}>
          <PenLine />
          编辑正文
        </button>
      </div>
      <details>
        <summary>查看原始输入</summary>
        <div className="prose">{item.text}</div>
      </details>
    </article>
  );
}
