import { expect, it } from "vitest";
import { manuscript, type Episode } from "./episode";
const example = {
  brief: { title: "示范" },
  lines: [
    { text: "第一句。", refs: [1, 2], visual: "画面一" },
    { text: "第二句。", refs: [], pending: true, visual: "画面二" },
  ],
  findings: [1, 2, 3].map((id) => ({
    id,
    safe_claim: "依据" + id,
    status: "支持",
    checked: "2026-12-26",
    boundary: "适用范围",
    sources: [
      {
        title: "原文",
        publisher: "机构",
        url: "https://example.com/" + id,
        date: "未标注",
        locator: "第一节",
        quote: "原文片段",
        verified: true,
      },
      { title: "不可引用", verified: false },
    ],
  })),
} as Episode;
it("keeps speech free of annotations and visuals", () => {
  expect(manuscript(example, "txt")).toBe("第一句。\n\n第二句。");
  expect(manuscript(example, "board")).toContain("第一句。\n画面 · 画面一");
});
it("exports multiple verified references, their locations, and uncertainty", () => {
  const md = manuscript(example, "md");
  expect(md).toContain("第一句。【源1】【源2】");
  expect(md).toContain("第二句。【待复核】");
  expect(md).toContain("第一节");
  expect(md).toContain("适用范围");
  expect(md).not.toContain("不可引用");
  expect(md).not.toContain("依据3");
});
