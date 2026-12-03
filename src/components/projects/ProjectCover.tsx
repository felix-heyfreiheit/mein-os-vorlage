"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { removeProjectCover, setProjectCover } from "@/app/(app)/projekt-bild-actions";
import { colorKey, colorStyle } from "@/lib/farben";

// Titelbild eines Projekts (20.11.2026): wird auf der Startseite als Bildkachel gezeigt.
// Verkleinert im Browser auf höchstens 1600 px Kante als JPEG, damit es schnell lädt.
async function shrink(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  for (const q of [0.82, 0.7, 0.55]) {
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", q));
    if (blob && blob.size < 880_000) return blob;
  }
  throw new Error("Bild zu groß");
}

export function ProjectCover({ projectId, cover, color }: { projectId: number; cover: string | null; color: string | null }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const shown = preview ?? cover;

  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const blob = await shrink(file);
      setPreview(URL.createObjectURL(blob));
      const form = new FormData();
      form.set("bild", new File([blob], "bild.jpg", { type: "image/jpeg" }));
      const r = await setProjectCover(projectId, form);
      if (!r.ok) throw new Error(r.error);
      router.refresh();
    } catch (err) {
      setPreview(null);
      setError(err instanceof Error ? err.message : "Nicht gespeichert");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="pr-cover">
      <button
        type="button"
        className={`pr-cover-frame${shown ? " has-image" : ""}`}
        data-color={colorKey(color) ?? "meer"}
        style={{ ...colorStyle(color), ...(shown ? { backgroundImage: `url(${shown})` } : {}) }}
        onClick={() => input.current?.click()}
        disabled={busy}
        aria-label={shown ? "Titelbild ändern" : "Titelbild wählen"}
      >
        <span className="pr-cover-hint">{busy ? "Lädt hoch …" : shown ? "Bild ändern" : "Titelbild wählen"}</span>
      </button>
      <input ref={input} type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files?.[0])} />
      {shown && !busy && (
        <button
          type="button"
          className="os-next-btn"
          onClick={async () => {
            setBusy(true);
            const r = await removeProjectCover(projectId).catch(() => ({ ok: false as const, error: "Nicht gespeichert" }));
            setBusy(false);
            if (!r.ok) return setError(r.error);
            setPreview(null);
            router.refresh();
          }}
        >
          Bild entfernen
        </button>
      )}
      {error && <span className="os-card-meta" role="alert">{error}</span>}
    </div>
  );
}
