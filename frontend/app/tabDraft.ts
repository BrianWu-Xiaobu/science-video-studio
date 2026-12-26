import { useEffect, useState } from "react";

// Per tab and revision: never replay an edit over a newer server revision.
const prefix = "studio:editing:";
export function clearDraft(key: string) {
  try {
    const keys = Object.keys(sessionStorage).filter((k) =>
      k.startsWith(prefix + key + "/"),
    );
    keys.forEach((k) => sessionStorage.removeItem(k));
  } catch {
    /* Private browsing may not allow session storage. */
  }
}
export function useTabValue<T>(
  key: string,
  initial: T,
): [T, (next: T) => void] {
  const [value, setValue] = useState<T>(initial);
  useEffect(() => {
    const handle = setTimeout(() => {
      try {
        const stored = sessionStorage.getItem(prefix + key);
        if (stored !== null) setValue(JSON.parse(stored) as T);
      } catch {
        /* Continue from the saved episode. */
      }
    }, 0);
    return () => clearTimeout(handle);
  }, [key]);
  return [
    value,
    (next: T) => {
      setValue(next);
      try {
        sessionStorage.setItem(prefix + key, JSON.stringify(next));
      } catch {
        /* Local state still works. */
      }
    },
  ];
}
