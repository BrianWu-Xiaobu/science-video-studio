import { studioPath } from "./path";
import { useState, useEffect, type ReactNode } from "react";
import {
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  ArrowRight,
  ShieldCheck,
} from "lucide-react";
import { Icon } from "./ui";
import { type Account, session } from "./session";

export default function Connection({
  children,
}: {
  children: (account: Account, leave: () => Promise<void>) => ReactNode;
}) {
  const [account, set] = useState<Account | null>(null),
    [loading, load] = useState(true),
    [busy, wait] = useState(false),
    [error, notify] = useState(""),
    [legacy, showLegacy] = useState(false),
    [provider, choose] = useState<Account["provider"]>("deepseek"),
    [inviteRequired, askInvite] = useState(false),
    [visible, show] = useState(false);
  useEffect(() => {
    let alive = true;
    function expire() {
      if (alive) {
        set(null);
        notify("连接已过期，请重新连接原来的 API Key。");
      }
    }
    window.addEventListener("studio:expired", expire);
    session("GET")
      .then((d) => {
        if (alive) {
          if (d.connected) {
            set(d);
            choose(d.provider);
          }
          askInvite(!!d.inviteRequired);
          showLegacy(!!d.legacy);
        }
      })
      .catch(() => {
        if (alive) notify("工作台连接中断，请检查服务后刷新。");
      })
      .finally(() => {
        if (alive) load(false);
      });
    return () => {
      alive = false;
      window.removeEventListener("studio:expired", expire);
    };
  }, []);
  useEffect(() => {
    if (!account) return;
    let alive = true;
    const check = () => {
      if (document.visibilityState === "visible")
        session("GET")
          .then((d) => {
            if (alive && !d.connected) {
              set(null);
              notify("连接已过期，请重新连接原来的 API Key。");
            }
          })
          .catch(() => {});
    };
    const timer = setInterval(check, 60000);
    document.addEventListener("visibilitychange", check);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [account]);
  async function leave() {
    const out = await session("DELETE");
    showLegacy(!!out.legacy);
    window.history.replaceState(null, "", studioPath + "/");
    set(null);
    notify("");
    show(false);
  }
  const ds = provider === "deepseek",
    service = ds ? "DeepSeek" : "OpenAI";
  if (account) return children(account, leave);
  return (
    <main className="keyGate">
      <div className="lights" aria-hidden>
        <i />
        <i />
        <i />
        <i />
        <i />
        <i />
        <i />
      </div>
      <div className="brand">
        <Icon name="Brand" size={33} />
        科普编导
      </div>
      <section className="keyPane">
        <div className="hello" aria-hidden>
          <i />
          <i />
          <i />
        </div>
        {loading ? (
          <p role="status">正在检查连接…</p>
        ) : (
          <>
            <h1>连接你的 API Key</h1>
            <p>用自己的模型账户完成策划、查证和写稿。</p>
            <form
              className="paper keyForm"
              autoComplete="off"
              method="post"
              onSubmit={async (e) => {
                e.preventDefault();
                if (busy) return;
                const form = e.currentTarget,
                  fields = new FormData(form);
                const key = String(fields.get("secret") || "").trim();
                if (!key) {
                  notify("请填写 API Key。");
                  return;
                }
                wait(true);
                notify("");
                show(false);
                try {
                  const result = await session("POST", {
                    key,
                    provider,
                    invite: String(fields.get("invite") || "").trim(),
                    migration: String(fields.get("migration") || "").trim(),
                  });
                  form.reset();
                  showLegacy(false);
                  set(result);
                } catch (err) {
                  notify(
                    err instanceof TypeError
                      ? "工作台连接中断，请稍后重试。"
                      : (err as Error).message,
                  );
                } finally {
                  wait(false);
                }
              }}
            >
              <div className="bar">
                <label htmlFor="provider">模型服务</label>
                <div className="spacer" />
                <select
                  id="provider"
                  value={provider}
                  disabled={busy}
                  onChange={(e) => {
                    choose(e.target.value as Account["provider"]);
                    show(false);
                    notify("");
                  }}
                >
                  <option value="deepseek">DeepSeek 官方</option>
                  <option value="openai">OpenAI</option>
                </select>
              </div>
              {inviteRequired && (
                <div className="keyInput">
                  <input
                    name="invite"
                    aria-label="邀请码"
                    autoComplete="off"
                    type="password"
                    placeholder="输入内测邀请码"
                    required
                    disabled={busy}
                  />
                </div>
              )}
              <div className="bar" style={{ marginTop: 18 }}>
                <label htmlFor="providerKey">{service} API Key</label>
                <div className="spacer" />
                <a
                  target="_blank"
                  rel="noreferrer"
                  href={
                    ds
                      ? "https://platform.deepseek.com/api_keys"
                      : "https://platform.openai.com/api-keys"
                  }
                >
                  获取密钥 <ExternalLink size={14} />
                </a>
              </div>
              <div className="keyInput">
                <KeyRound size={18} />
                <input
                  id="providerKey"
                  name="secret"
                  key={provider}
                  aria-label={service + " API Key"}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  disabled={busy}
                  type={visible ? "text" : "password"}
                  placeholder="sk-…"
                  maxLength={515}
                />
                <button
                  className="ghost"
                  disabled={busy}
                  type="button"
                  aria-label={visible ? "隐藏密钥" : "显示密钥"}
                  onClick={() => show(!visible)}
                >
                  {visible ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
              {error && <p role="alert">{error}</p>}
              <p className="cost">
                使用 {ds ? "DeepSeek V4 Pro" : "GPT-5.4 mini"}
                。工作台服务器将密钥发往{" "}
                {ds ? "api.deepseek.com" : "api.openai.com"}{" "}
                验证权限。生成与检索产生的用量由 {service} 向你的账户计费。
              </p>
              {legacy && (
                <details>
                  <summary>迁移旧版的本机项目（可选）</summary>
                  <p>
                    仅限这台电脑的所有者。填入项目目录下
                    data/legacy-workspace.code
                    文件中的一次性迁移码，连接成功后旧项目将归到此密钥。留空可直接开始新创作。
                  </p>
                  <input
                    name="migration"
                    type="password"
                    autoComplete="off"
                    aria-label="一次性迁移码"
                    placeholder="一次性迁移码"
                  />
                </details>
              )}
              <button className="primary" disabled={busy}>
                {busy ? "正在验证…" : "连接并进入工作台"}{" "}
                <ArrowRight size={18} />
              </button>
            </form>
            <div className="keyNote">
              <ShieldCheck size={16} />
              <span>
                密钥只在服务内存中临时使用，不写入项目或浏览器存储。
                <br />
                每把密钥对应独立工作区，请使用原密钥找回项目。
              </span>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
