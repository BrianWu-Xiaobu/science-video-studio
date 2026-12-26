export type Brief = {
  title: string;
  angle: string;
  platform: string;
  audience: string;
  goal: string;
  seconds: number;
  speed: number;
  style: string;
};
export type Chapter = {
  title: string;
  purpose: string;
  content: string;
  seconds: number;
  bridge: string;
  questions: string[];
};
export type Finding = {
  id: number;
  chapter: number;
  line?: number;
  question: string;
  claim: string;
  status: string;
  boundary: string;
  safe_claim: string;
  adopt: boolean;
  derived?: boolean;
  supplemented?: boolean;
  stale?: boolean;
  checked: string;
  sources: {
    verified: boolean;
    url: string;
    title: string;
    publisher: string;
    date: string;
    quote: string;
    locator: string;
  }[];
};
export type Sentence = {
  chapter: number;
  text: string;
  refs: number[];
  kind: string;
  visual: string;
  pending?: boolean;
};
export type Recent = {
  recoveredFrom?: string;
  researchFrom?: string;
  id: string;
  updated: number;
  stage: string;
  title: string;
  job: string;
};
export type Episode = Recent & {
  rev: number;
  positioned?: boolean;
  direction?: number | null;
  final?: { chapters: Chapter[]; ids: number[] };
  text: string;
  mode: string;
  brief: Brief;
  error: string;
  intent?: {
    seconds?: number;
    summary: string;
    question: string;
    options: { title: string; angle: string; hook: string }[];
  };
  breakdown?: { technique: string; steps: string[]; reusable: string };
  chapters: Chapter[];
  writing?: { groups: number[][]; done: number; lines: Sentence[] };
  queries?: { question: string }[];
  approved?: Chapter[];
  beforeRefine?: Chapter[];
  findings: Finding[];
  lines: Sentence[];
  runs: {
    task: string;
    duration: number;
    chapters?: number[];
    timed_out?: boolean;
    input_tokens: number;
    output_tokens: number;
    cached_input_tokens: number;
    ok: boolean;
    searches?: number;
    recovered?: boolean;
  }[];
  history: { label: string; time: string; lines: Sentence[] }[];
  review?: {
    summary: string;
    comments: {
      line: number;
      priority: string;
      quote: string;
      issue: string;
      impact: string;
      suggestion: string;
      recheck: boolean;
      checkedBy?: number;
    }[];
  };
  auditLines?: number[];
  auditResult?: { linked: number; removed: number };
  reviewScope?: number[];
  ignored: number[];
  preview: { line: number; text: string }[];
  locks: Record<string, string>;
  pack?: { titles: string[]; cover: string; idea: string };
};
export type Act = (action: string, data?: Record<string, unknown>) => void;
export type Props = { s: Episode; act: Act };
export const stages: Record<string, string> = {
  input: "素材",
  choose: "选题定位",
  outline: "拟定结构",
  evidence: "核查与定纲",
  draft: "写稿与审稿",
  reference: "讲法拆解",
};
export const jobs: Record<string, string> = {
  intent: "内容编导 · 分析意图",
  plan: "内容编导 · 拟定结构",
  reference: "内容编导 · 拆解讲法",
  check: "资料核查 · 检索与核对原文",
  supplement: "资料核查 · 正在换来源补查",
  audit: "资料核查 · 正在核实稿中的事实",
  refine: "内容编导 · 按资料调整结构",
  write: "内容编导 · 撰写逐字稿",
  review: "独立审稿 · 逐句检查",
  patch: "内容编导 · 拟修改建议",
  recheck: "资料核查 · 复核选句",
  package: "内容编导 · 标题和封面",
};
export const toggle = (a: number[], n: number) =>
  a.includes(n) ? a.filter((x) => x !== n) : [...a, n];
export const getTitle = (s: Episode) =>
  s.brief.title || s.text.slice(0, 30) || "本期创作";
export function download(name: string, url: string) {
  const link = document.createElement("a");
  link.href = url;
  link.download = name.replace(/[\\/:*?"<>|]/g, "_");
  link.click();
}
export function usable(f: Finding) {
  return (
    f.status === "支持" &&
    !f.stale &&
    !f.derived &&
    !!f.safe_claim.trim() &&
    !!f.sources.length &&
    f.sources.every((a) => a.verified)
  );
}
export function reviewFlags(s: Episode) {
  return new Set(
    s.review?.comments.filter((c) => c.recheck).map((c) => c.line) ?? [],
  );
}
export function manuscript(s: Episode, format: "txt" | "md" | "board") {
  const md = format === "md";
  const flags = reviewFlags(s);
  const ids = new Set(s.lines.flatMap((l) => l.refs));
  const body = s.lines
    .map(
      (l, i) =>
        l.text.trim() +
        (md
          ? (l.kind === "推论" ? "【推论】" : "") +
            l.refs
              .map(
                (id) => (l.kind === "推论" ? "【推论依据" : "【源") + id + "】",
              )
              .join("") +
            (l.pending || flags.has(i + 1) ? "【待复核】" : "")
          : format === "board"
            ? "\n画面 · " + (l.visual || "待补")
            : ""),
    )
    .filter((x) => x)
    .join("\n\n");
  if (!md) return body;
  return (
    "# " +
    getTitle(s) +
    "\n\n" +
    body +
    "\n\n## 引用与边界\n\n" +
    s.findings
      .filter((f) => ids.has(f.id))
      .map(
        (f) =>
          "### 【源" +
          f.id +
          "】" +
          f.safe_claim +
          "\n\n" +
          f.status +
          " · " +
          f.boundary +
          "\n\n" +
          f.sources
            .filter((a) => a.verified)
            .map(
              (a) =>
                "[" +
                a.title +
                "](" +
                a.url +
                ") · " +
                a.publisher +
                " · " +
                a.date +
                " · " +
                a.locator +
                " · 核查 " +
                f.checked +
                "\n\n> " +
                a.quote,
            )
            .join("\n\n"),
      )
      .join("\n\n")
  );
}

export function writingGroups(chapters: Chapter[], speed: number) {
  const groups: number[][] = [];
  let seconds = 0;
  chapters.forEach((chapter, n) => {
    if (!groups.length || (seconds + chapter.seconds) * speed > 1100 * 60) {
      groups.push([]);
      seconds = 0;
    }
    groups[groups.length - 1].push(n + 1);
    seconds += chapter.seconds;
  });
  return groups;
}
export function writeInterrupted(s: Episode) {
  const last = s.runs.at(-1);
  return (
    s.stage === "evidence" &&
    !s.job &&
    !!(s.writing || (s.error && last?.task === "write" && !last.ok))
  );
}
