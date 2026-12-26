import { studioPath } from "./path";
import { useState, useEffect, useRef } from "react";
import { getTitle, toggle } from "./episode";
import { type StepProps, Title, Footer, Icon, Modal, duration } from "./ui";
import { formats, deliver } from "./files";

type Art = {
  title: string;
  copy: string;
  style: string;
  align: string;
  scale: number;
  photo: string;
};
const styles = [
  "概念摄影 · 电影光影",
  "黑白摄影 · 高反差",
  "深蓝渐变 · 极简",
  "月相插画 · 蓝调",
];
function render(a: Art, img: HTMLImageElement, w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!,
    vert = h > w;
  ctx.fillStyle = "#09080a";
  ctx.fillRect(0, 0, w, h);
  if (a.style !== styles[2] && a.style !== styles[3]) {
    ctx.filter = a.style === styles[1] ? "grayscale(1) contrast(1.25)" : "none";
    const custom = !!a.photo;
    const z = custom
      ? Math.max(w / img.width, h / img.height)
      : vert
        ? w / img.width
        : (h * 1.09) / img.height;
    const iw = img.width * z,
      ih = img.height * z;
    if (a.align === "右对齐" && !vert && !custom) {
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(
      img,
      custom ? (w - iw) / 2 : w - iw,
      custom ? (h - ih) / 2 : 0,
      iw,
      ih,
    );
    ctx.resetTransform();
    ctx.filter = "none";
  } else {
    const bg = ctx.createRadialGradient(
      w * 0.8,
      h * 0.2,
      0,
      w * 0.8,
      h * 0.2,
      w,
    );
    bg.addColorStop(0, "#5689b6");
    bg.addColorStop(0.55, "#1c426d");
    bg.addColorStop(1, "#040922");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    const x = vert ? w * 0.5 : a.align === "右对齐" ? w * 0.23 : w * 0.77,
      y = h * (vert ? 0.32 : 0.46),
      r = Math.min(h * 0.33, w * (vert ? 0.32 : 0.19));
    ctx.save();
    ctx.translate(x, y);
    const light = ctx.createRadialGradient(0, 0, r * 0.45, 0, 0, r * 1.8);
    light.addColorStop(0, "#eaf6ff66");
    light.addColorStop(1, "#8acbff00");
    ctx.fillStyle = light;
    ctx.fillRect(-2 * r, -2 * r, r * 4, r * 4);
    ctx.strokeStyle = "#caeaff70";
    ctx.lineWidth = w * 0.001;
    for (const n of [1.22, 1.4, 1.68]) {
      ctx.beginPath();
      ctx.ellipse(
        0,
        0,
        r * n,
        r * n * (a.style === styles[2] ? 0.42 : 1),
        -0.52,
        0,
        Math.PI * 2,
      );
      ctx.stroke();
    }
    if (a.style === styles[3]) {
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = "#2f5781";
      ctx.fillRect(-r, -r, 2 * r, 2 * r);
      const sun = ctx.createLinearGradient(0, 0, r, 0);
      sun.addColorStop(0, "#baceea");
      sun.addColorStop(1, "#fffdf5");
      ctx.fillStyle = sun;
      ctx.fillRect(0, -r, r, 2 * r);
      for (let i = 0; i < 220; i++) {
        ctx.fillStyle = i % 2 ? "#2447690e" : "#faffff10";
        ctx.beginPath();
        ctx.arc(
          r * Math.sin(i * 47) * 0.94,
          r * Math.cos(i * 31) * 0.97,
          r * (0.004 + (0.11 * (i % 13)) / 13),
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
    }
    ctx.restore();
  }
  const right = a.align === "右对齐";
  const g = vert
    ? ctx.createLinearGradient(0, h, 0, 0)
    : ctx.createLinearGradient(right ? w : 0, 0, right ? 0 : w, 0);
  g.addColorStop(0, "rgba(6,5,8,.96)");
  g.addColorStop(vert ? 0.31 : 0.45, "rgba(6,5,8,.72)");
  g.addColorStop(0.76, "transparent");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  const t = Array.from(a.copy.trim()),
    limit = vert ? 7 : 8;
  const lines = Math.max(2, Math.ceil(t.length / limit));
  const columns = Math.ceil(t.length / lines) || 1;
  const size =
    (Math.min(
      vert ? w * 0.17 : h * 0.18,
      (vert ? 0.87 * w : 0.52 * w) / columns,
      (h * 0.54) / (lines * 1.22),
    ) *
      a.scale) /
    100;
  ctx.font = "1000 " + size + 'px "PingFang SC",sans-serif';
  ctx.lineWidth = size * 0.035;
  ctx.textBaseline = "middle";
  ctx.textAlign = right ? "right" : "left";
  const x = w * (right ? 0.935 : 0.052);
  for (let i = 0; i < lines; i++) {
    const str = t
      .slice(i * columns, (i + 1) * columns)
      .join("")
      .trim();
    ctx.fillStyle = ctx.strokeStyle = i === lines - 1 ? "#ffd535" : "white";
    const y =
      (vert ? h * 0.77 : h * (w / h < 1.5 ? 0.63 : 0.46)) +
      (i - (lines - 1) / 2) * size * 1.23;
    ctx.strokeText(str, x, y, w * (vert ? 0.89 : 0.56));
    ctx.fillText(str, x, y, w * (vert ? 0.89 : 0.56));
  }
  return c.toDataURL("image/png");
}

export default function Delivery({
  s,
  go,
  bundle,
}: StepProps & { bundle: boolean }) {
  const key =
    "cover:" + s.id + ":" + s.history.length + ":" + (s.pack?.cover || "");
  const topic = s.brief.title || getTitle(s);
  const defaultStyle = /人工智能|\bAI\b|机器人|大模型/i.test(topic)
    ? styles[0]
    : /月亮|月球|月相|上弦月/.test(topic)
      ? styles[3]
      : styles[2];
  const [a, set] = useState<Art>({
    title: s.pack?.titles[0] || getTitle(s),
    copy: s.pack?.cover || getTitle(s).slice(0, 22),
    align: "左对齐",
    style: defaultStyle,
    scale: 100,
    photo: "",
  });
  const [images, paint] = useState<string[]>([]),
    [ready, load] = useState(false),
    [busy, wait] = useState(false),
    [message, notify] = useState(""),
    [ids, pick] = useState([0, 1, 2, 3, 4, 5]),
    [modal, open] = useState("");
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const saved = localStorage.getItem(key);
        if (saved) set(JSON.parse(saved));
      } catch {
        notify("无法读取保存的排版。");
      }
      load(true);
    }, 0);
    return () => clearTimeout(timer);
  }, [key]);
  useEffect(() => {
    if (!ready) return;
    const img = new Image();
    let active = true;
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(key, JSON.stringify(a));
      } catch {
        notify("浏览器空间不足，排版只在本页生效。");
      }
      img.onload = () => {
        if (active) {
          paint(formats.map(([, w, h]) => render(a, img, w, h)));
          wait(false);
        }
      };
      img.onerror = () => {
        if (active) {
          notify("底图读取失败，请重新选择。");
          wait(false);
        }
      };
      img.src = a.photo || studioPath + "/v6/Ai.png";
    }, 90);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [a, key, ready]);
  function change(v: Partial<Art>) {
    wait(true);
    notify("");
    set({ ...a, ...v });
  }
  async function send(list: number[], zip = false) {
    try {
      wait(true);
      await deliver(s, a.title, images, list, zip);
      notify(zip ? "已生成压缩包" : "已生成下载文件");
    } catch {
      notify("打包失败，请重试或分别下载。");
    } finally {
      wait(false);
    }
  }
  const labels = [
    "纯口播逐字稿",
    "带引用稿与来源清单",
    "分镜脚本",
    ...formats.map((f) => f[0]),
  ];
  const hints = [
    "适合直接放入提词器，不含引用标记。",
    "含证据出处、原文定位和可打开的链接。",
    "按时间排列口播、画面建议和转场。",
    ...formats.map(([, w, h]) => w + " × " + h + "　·　PNG"),
  ];
  const disabled = busy || images.length !== 3;
  const preview = (i: number) => (
    <span
      className="preview"
      style={{
        backgroundImage: images[i] ? "url(" + images[i] + ")" : "none",
        aspectRatio: formats[i][1] + "/" + formats[i][2],
      }}
    />
  );
  return (
    <>
      {bundle ? (
        <>
          <Title name="打包下载">
            {a.title}　 ·　 {duration(s.brief.seconds)}　 ·　 {s.brief.platform}
          </Title>
          <div className="bundle">
            {[0, 1].map((group) => (
              <section className="paper" key={group}>
                <div className="bar">
                  <h2>{group ? "封面图片" : "稿件与脚本"}</h2>
                  <div className="spacer" />
                  <small>
                    已选 {ids.filter((i) => Math.floor(i / 3) === group).length}{" "}
                    项
                  </small>
                </div>
                {[0, 1, 2].map((j) => {
                  const i = group * 3 + j;
                  return (
                    <div key={j} className="downloadRow">
                      <label>
                        <input
                          type="checkbox"
                          checked={ids.includes(i)}
                          onChange={() => pick(toggle(ids, i))}
                        />
                        <span className="thumb">
                          {group ? (
                            preview(j)
                          ) : (
                            <Icon
                              name={
                                ["AudioLines", "BookOpen", "Clapperboard"][j]
                              }
                              size={24}
                            />
                          )}
                        </span>
                        <span>
                          {labels[i]}{" "}
                          {!group && (
                            <b className="badge">{["TXT", "MD", "XLSX"][j]}</b>
                          )}
                          <small>{hints[i]}</small>
                        </span>
                      </label>
                      <button
                        aria-label={"下载" + labels[i]}
                        disabled={disabled}
                        onClick={() => send([i])}
                      >
                        <Icon name="Download" />
                      </button>
                    </div>
                  );
                })}
                <button onClick={() => go(group ? 6 : 5)} className="ghost">
                  {group ? "返回调整封面" : "返回逐字稿"}
                </button>
              </section>
            ))}
          </div>
          <Footer
            back={() => go(6)}
            disabled={disabled || !ids.length}
            submit={() => send(ids, true)}
            next={"下载压缩包（" + ids.length + " 项）"}
          >
            {message || "下载到本机，不会自动发布。"}
          </Footer>
        </>
      ) : (
        <>
          <Title name="标题与封面">
            三种尺寸共用一份短文案，构图分别适配。
          </Title>
          <section className="paper coverFields">
            <label>
              发布标题
              <input
                list="titles"
                value={a.title}
                onChange={(e) => change({ title: e.target.value })}
              />
            </label>
            <datalist id="titles">
              {s.pack?.titles.map((t) => <option key={t} value={t} />)}
            </datalist>
            <label>
              封面文案
              <input
                maxLength={40}
                value={a.copy}
                onChange={(e) => change({ copy: e.target.value })}
              />
            </label>
            <label>
              风格
              <select
                value={a.style}
                onChange={(e) => change({ style: e.target.value })}
              >
                {styles.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
          </section>
          <section className="paper covers">
            <div className="bar">
              <h2>封面预览</h2>
              <div className="spacer" />
              <button onClick={() => open("换底图")}>换底图</button>
              <button onClick={() => open("调整排版")}>调整排版</button>
            </div>
            <div className="gallery">
              {formats.map(([label, w, h], i) => (
                <div key={label}>
                  {preview(i)}
                  <b>{label}</b>
                  <small>
                    {w} × {h}
                  </small>
                </div>
              ))}
            </div>
          </section>
          <Footer
            back={() => go(5)}
            disabled={disabled || !a.title.trim() || !a.copy.trim()}
            next="确认封面，查看下载"
            submit={() => go(7)}
          >
            {message || "下步可将三张封面与稿件一起打包。"}
          </Footer>
          {modal && (
            <Modal name={modal} close={() => open("")}>
              {modal === "换底图" ? (
                <>
                  <p>
                    可选用设计稿的概念摄影底图，或换成本机图片，图片只保存在当前浏览器。
                  </p>
                  {s.pack?.idea && <blockquote>{s.pack.idea}</blockquote>}
                  <input
                    ref={file}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const url = URL.createObjectURL(f),
                        im = new Image();
                      im.onload = () => {
                        URL.revokeObjectURL(url);
                        const canvas = document.createElement("canvas"),
                          k = Math.min(1, 2048 / Math.max(im.width, im.height));
                        canvas.width = im.width * k;
                        canvas.height = im.height * k;
                        canvas
                          .getContext("2d")!
                          .drawImage(im, 0, 0, canvas.width, canvas.height);
                        change({
                          photo: canvas.toDataURL("image/jpeg", 0.85),
                          style: styles[0],
                        });
                        open("");
                      };
                      im.onerror = () => {
                        URL.revokeObjectURL(url);
                        notify("无法打开该图片。");
                        open("");
                      };
                      im.src = url;
                    }}
                  />
                  <button
                    onClick={() => {
                      change({ photo: "", style: styles[0] });
                      open("");
                    }}
                  >
                    恢复设计稿底图
                  </button>
                </>
              ) : (
                <>
                  <label>
                    文字位置
                    <select
                      value={a.align}
                      onChange={(e) => change({ align: e.target.value })}
                    >
                      <option>左对齐</option>
                      <option>右对齐</option>
                    </select>
                  </label>
                  <label>
                    文字大小 · {a.scale}%
                    <input
                      type="range"
                      min={65}
                      max={110}
                      value={a.scale}
                      onChange={(e) => change({ scale: +e.target.value })}
                    />
                  </label>
                  {preview(0)}
                  <button className="primary" onClick={() => open("")}>
                    完成
                  </button>
                </>
              )}
            </Modal>
          )}
        </>
      )}
    </>
  );
}
