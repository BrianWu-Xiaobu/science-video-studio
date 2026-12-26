import { studioPath } from "./path";
export type Account = {
  provider: "openai" | "deepseek";
  workspace: string;
  suffix: string;
  model: string;
};
const slot = "studio:access";
let namespace = "";
export const scoped = (name: string) => "studio:" + namespace + ":" + name;
export function headers() {
  const token = sessionStorage.getItem(slot);
  return {
    "X-Studio": "local",
    "Content-Type": "application/json",
    ...(token ? { Authorization: "Bearer " + token } : {}),
  };
}
export function expired() {
  sessionStorage.removeItem(slot);
  window.dispatchEvent(new Event("studio:expired"));
}
export async function session(
  method: "GET" | "POST" | "DELETE",
  body?: object,
) {
  const before = sessionStorage.getItem(slot);
  const res = await fetch(studioPath + "/api/v1/session", {
    method,
    headers: headers(),
    cache: "no-store",
    redirect: "error",
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = await res.json().catch(() => null);
  if (!res.ok || !result)
    throw Error(result?.error?.message || "连接失败，请稍后再试。");
  if (method === "POST") sessionStorage.setItem(slot, result.token);
  else if (!result.connected && before === sessionStorage.getItem(slot))
    sessionStorage.removeItem(slot);
  if (result.workspace) namespace = result.workspace;
  return result as Account & {
    inviteRequired?: boolean;
    legacy?: boolean;
    connected?: boolean;
  };
}
