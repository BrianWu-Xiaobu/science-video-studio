import { zipSync, strToU8 } from "fflate";
import { type Episode, manuscript, download } from "./episode";

export const formats = [
  ["横版 16:9", 1920, 1080],
  ["竖版 9:16", 1080, 1920],
  ["标准 4:3", 1440, 1080],
] as const;
const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const ns = "http://schemas.openxmlformats.org/";
const main = ns + "spreadsheetml/2006/main",
  rel = ns + "officeDocument/2006/relationships";
const link = (kind: string, path: string) =>
  strToU8(
    xml +
      '<Relationships xmlns="' +
      ns +
      'package/2006/relationships"><Relationship Id="rId1" Type="' +
      rel +
      "/" +
      kind +
      '" Target="' +
      path +
      '"/></Relationships>',
  );
const safe = (s: string) =>
  s
    .replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
export function sheet(s: Episode) {
  let seconds = 0;
  const clock = (v: number) =>
    [Math.floor(v / 60), Math.floor(v % 60)]
      .map((n) => String(n).padStart(2, "0"))
      .join(":");
  const rows = [
    ["序号", "预计时间", "章节", "口播", "画面建议", "转场", "来源编号"],
    ...s.lines.map((l, i) => {
      const start = seconds;
      seconds += (l.text.trim().length * 60) / s.brief.speed;
      const chapter = s.chapters[l.chapter - 1];
      return [
        String(i + 1),
        clock(start) + " – " + clock(seconds),
        chapter?.title || String(l.chapter),
        l.text,
        l.visual,
        s.lines[i + 1]?.chapter !== l.chapter ? chapter?.bridge || "" : "",
        l.refs.join(", "),
      ];
    }),
  ];
  const cells = rows
    .map(
      (r, i) =>
        '<row r="' +
        (i + 1) +
        '" ht="' +
        (i ? 64 : 24) +
        '" customHeight="1">' +
        r
          .map(
            (v, j) =>
              '<c r="' +
              String.fromCharCode(65 + j) +
              (i + 1) +
              '" s="1" t="inlineStr"><is><t xml:space="preserve">' +
              safe(v) +
              "</t></is></c>",
          )
          .join("") +
        "</row>",
    )
    .join("");
  const types = ["workbook", "worksheets/sheet1", "styles"]
    .map(
      (p, i) =>
        '<Override PartName="/xl/' +
        p +
        '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.' +
        ["sheet.main", "worksheet", "styles"][i] +
        '+xml"/>',
    )
    .join("");
  const cols = [8, 20, 24, 60, 50, 32, 14]
    .map(
      (w, n) =>
        '<col min="' +
        (n + 1) +
        '" max="' +
        (n + 1) +
        '" width="' +
        w +
        '" customWidth="1"/>',
    )
    .join("");
  return zipSync({
    "[Content_Types].xml": strToU8(
      xml +
        '<Types xmlns="' +
        ns +
        'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
        types +
        "</Types>",
    ),
    "_rels/.rels": link("officeDocument", "xl/workbook.xml"),
    "xl/workbook.xml": strToU8(
      xml +
        '<workbook xmlns="' +
        main +
        '" xmlns:r="' +
        rel +
        '"><sheets><sheet name="分镜脚本" sheetId="1" r:id="rId1"/></sheets></workbook>',
    ),
    "xl/_rels/workbook.xml.rels": strToU8(
      xml +
        '<Relationships xmlns="' +
        ns +
        'package/2006/relationships"><Relationship Id="rId1" Type="' +
        rel +
        '/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="' +
        rel +
        '/styles" Target="styles.xml"/></Relationships>',
    ),
    "xl/styles.xml": strToU8(
      xml +
        '<styleSheet xmlns="' +
        main +
        '"><fonts count="1"><font><sz val="11"/><name val="Arial"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf xfId="0"/><xf xfId="0" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
    ),
    "xl/worksheets/sheet1.xml": strToU8(
      xml +
        '<worksheet xmlns="' +
        main +
        '"><cols>' +
        cols +
        "</cols><sheetData>" +
        cells +
        "</sheetData></worksheet>",
    ),
  });
}
export async function deliver(
  s: Episode,
  title: string,
  images: string[],
  ids: number[],
  bundle: boolean,
) {
  const all: Record<string, Uint8Array> = {};
  const names = [
    "纯口播逐字稿.txt",
    "带引用稿与来源清单.md",
    "分镜脚本.xlsx",
    "横版-16x9.png",
    "竖版-9x16.png",
    "标准-4x3.png",
  ];
  for (const i of ids) {
    if (i < 2)
      all[names[i]] = strToU8(
        manuscript(
          { ...s, brief: { ...s.brief, title } },
          i === 0 ? "txt" : "md",
        ),
      );
    else if (i === 2) all[names[i]] = sheet(s);
    else
      all[names[i]] = Uint8Array.from(atob(images[i - 3].split(",")[1]), (c) =>
        c.charCodeAt(0),
      );
  }
  const data = bundle ? zipSync(all, { level: 1 }) : all[names[ids[0]]];
  const url = URL.createObjectURL(new Blob([new Uint8Array(data)]));
  download(title.slice(0, 48) + (bundle ? ".zip" : "-" + names[ids[0]]), url);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
