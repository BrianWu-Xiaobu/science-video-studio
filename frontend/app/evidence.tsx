import type { Finding } from "./episode";
import { ExternalLink } from "lucide-react";
export function Evidence({ f }: { f: Finding }) {
  return (
    <div className="source" id={"source" + f.id}>
      <div className="bar">
        <b>源 {f.id}</b>
        <span className={f.status === "支持" ? "good" : "bad"}>{f.status}</span>
        {f.derived && <b>含推算，请核对条件</b>}
        <small>
          {f.line ? "第 " + f.line + " 句" : "第 " + f.chapter + " 章"} · 核查于{" "}
          {f.checked}
        </small>
      </div>
      <strong>{f.question}</strong>
      <p>{f.safe_claim || f.claim}</p>
      <small>证据边界 · {f.boundary}</small>
      {f.sources.map((a, i) => (
        <div className="citation" key={i}>
          {a.url.startsWith("https://") ? (
            <a href={a.url} target="_blank" rel="noreferrer">
              {a.title}
              <ExternalLink size={13} />
            </a>
          ) : (
            a.title
          )}
          <small>
            {a.publisher} · {a.date} · {a.locator}
          </small>
          {a.verified ? (
            <blockquote>{a.quote}</blockquote>
          ) : (
            <small className="bad">原文未匹配，不作引用</small>
          )}
        </div>
      ))}
    </div>
  );
}
