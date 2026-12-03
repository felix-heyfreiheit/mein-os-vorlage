"use client";

import { useEffect, useState } from "react";
import { useUnlocked } from "@/components/notizen/Lock";
import { currentKey, openJson } from "@/lib/notiz-schloss";

// Geheimtexte aus dem Tresor im Browser öffnen. Gibt null zurück, solange gesperrt oder noch am Entschlüsseln.
// Ein Geheimtext, der sich nicht öffnen lässt (anderer Schlüssel, beschädigt), fehlt in der Map.
export type Sealed = { id: string; aad: string; cipher: string };

export function useOpened<T>(items: Sealed[], clean: (v: unknown) => T): Map<string, T> | null {
  const unlocked = useUnlocked();
  const [out, setOut] = useState<{ sig: string; map: Map<string, T> } | null>(null);
  const sig = items.map((i) => `${i.id}:${i.cipher.slice(-24)}`).join("|");

  useEffect(() => {
    if (!unlocked) return;
    const key = currentKey();
    let stop = false;
    void Promise.all(
      items.map(async (i) => {
        try {
          return [i.id, clean(await openJson(i.aad, i.cipher, key))] as const;
        } catch {
          return null;
        }
      }),
    ).then((list) => {
      if (!stop) setOut({ sig, map: new Map(list.filter((x): x is readonly [string, T] => !!x)) });
    });
    return () => {
      stop = true;
    };
    // sig fasst items zusammen, clean ist eine feste Funktion
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unlocked, sig]);

  if (!unlocked) return null;
  return out && out.sig === sig ? out.map : out?.map ?? null;
}
