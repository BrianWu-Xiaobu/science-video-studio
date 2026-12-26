import { studioPath } from "./path";
import { useRef, useEffect, type ReactNode } from "react";
import { X } from "lucide-react";
import { type Props } from "./episode";
export type StepProps = Props & { go: (step: number) => void };
export const time = (seconds: number) =>
  [Math.floor(seconds / 60), seconds % 60].map(num).join(":");
export const num = (v: number) => String(v).padStart(2, "0");
export const duration = (seconds: number) =>
  (seconds >= 60 ? Math.floor(seconds / 60) + " 分钟" : "") +
  (seconds % 60 ? " " + (seconds % 60) + " 秒" : "");
export const kinds: Record<string, string> = {
  intent: "自动选择",
  create: "自定选题",
  outline: "沿用大纲",
  review: "审旧稿或选段",
  reference: "拆讲法",
};
export function Icon({ name, size = 16 }: { name: string; size?: number }) {
  return (
    <span
      aria-hidden
      className="ico"
      style={{
        width: size,
        height: size,
        backgroundImage: "url(" + studioPath + "/v6/" + name + ".svg)",
      }}
    />
  );
}
export function Title({
  name,
  children,
  actions,
}: {
  name: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="pageTitle">
      <div>
        <h1>{name}</h1>
        <p>{children}</p>
      </div>
      {actions && <div className="bar">{actions}</div>}
    </div>
  );
}
export function Footer({
  back,
  label = "上一步",
  next,
  disabled,
  submit,
  children,
}: {
  back: () => void;
  label?: string;
  next: string;
  disabled?: boolean;
  submit: () => void;
  children?: ReactNode;
}) {
  return (
    <footer className="actions">
      <button onClick={back}>{label}</button>
      <div className="hint">{children}</div>
      <button className="primary" disabled={disabled} onClick={submit}>
        {next}
        {!next.includes("压缩包") && <span aria-hidden>→</span>}
      </button>
    </footer>
  );
}
export function Modal({
  name,
  close,
  children,
  wide = false,
}: {
  name: string;
  close: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={wide ? "wide" : ""}
      aria-label={name}
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="dialogBody">
        <div className="bar">
          <h2>{name}</h2>
          <div className="spacer" />
          <button className="ghost" aria-label="关闭" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
export function Voice({
  value,
  set,
}: {
  value: { speed: number; style: string };
  set: (v: { speed: number; style: string }) => void;
}) {
  return (
    <div className="voice">
      <label>
        语速（字 / 分）
        <input
          type="number"
          min="80"
          max="450"
          value={value.speed || ""}
          onChange={(e) => set({ ...value, speed: +e.target.value })}
        />
      </label>
      <label>
        称呼、术语、禁用词等
        <textarea
          rows={3}
          value={value.style}
          onChange={(e) => set({ ...value, style: e.target.value })}
        />
      </label>
    </div>
  );
}
