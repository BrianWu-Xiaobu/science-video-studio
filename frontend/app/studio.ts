import { studioPath } from "./path";
import { headers, expired } from "./session";
export const modes = {
  auto: "自动选择",
  script: "逐字稿",
  research: "调研选题",
  idea: "找选题",
  topic: "列待查问题",
  rewrite: "润色稿件",
  save: "仅保存",
};
export const labels = {
  saved: "已保存",
  generating: "生成中",
  ready: "待采纳",
  accepted: "已采纳",
  rejected: "已放弃",
  failed: "未完成",
  interrupted: "已中断",
};
export type Mode = keyof typeof modes;
export type Summary = {
  id: string;
  title: string;
  status: keyof typeof labels;
  mode: Exclude<Mode, "auto">;
  updated: number;
};
export type OutlinePart = {
  title: string;
  detail: string;
  seconds: number;
  source: number;
};
export type Draft = Summary & {
  text: string;
  instruction: string;
  line: number | null;
  parent: string | null;
  result: {
    script_id: string | null;
    facts: { label: string; url: string; claim: string; locator: string }[];
    outline: OutlinePart[];
    summary: string;
    points: { title: string; detail: string }[];
    revision: string;
    scenes: { narration: string; visual: string }[];
    checks: string[];
    references: { url: string; label: string }[];
  } | null;
  choice: number | null;
  error: string | null;
};
export function suggest(value: string): Exclude<Mode, "auto"> {
  const v = value.trim();
  if (
    /只[想要需]?存(?:一下|起来|档)|仅保存|先存|先保存|只保存|暂时不用做|不要生成|别生成|别联网|不要联网|不联网|不调用|不要发|不用处理|只记下|存一下|只收藏/.test(
      v,
    )
  )
    return "save";
  if (/只改|请润色|帮我润色|只润色|只修改|仅改|只优化|仅润色/.test(v))
    return "rewrite";
  if (
    /只(找|做|给|要|推荐).{0,5}(灵感|选题|角度)|有哪些角度|哪些角度讲|帮我找选题|先发散|找几个角度|什么故事/.test(
      v,
    )
  )
    return "idea";
  if (/只列.{0,4}(问题|待查)/.test(v)) return "topic";
  if (/润色|帮我改|改写这|修改.{0,4}段/.test(v)) return "rewrite";
  if (
    /为什么|为何|怎么|如何|能否|是不是|到底|会不会|什么原理|[?？]|[呢吗么][。！]?$|这期(就|想)?讲|题目|定题|选题是|讲讲|调研|查证|核实|拆解|策划|大纲|结构|逐字稿|脚本|口播稿|[0-9一二三四五六七八九十]+\s*(分钟|秒)/.test(
      v,
    )
  )
    return "research";
  return "idea";
}
export async function api<T>(path = "", payload?: object): Promise<T> {
  const r = await fetch(studioPath + "/api/v1/projects" + path, {
    cache: "no-store",
    headers: headers(),
    redirect: "error",
    ...(payload ? { method: "POST", body: JSON.stringify(payload) } : {}),
  });
  if (r.status === 401) expired();
  const data = await r.json().catch(() => null);
  if (!r.ok || !data)
    throw Error(data?.error?.message || "本地服务暂时没有响应，请稍后重试。");
  return data;
}
