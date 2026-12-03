import type { Metadata } from "next";
import { NotesView } from "@/components/notizen/NotesView";
import { claudeKeyHint } from "@/lib/claude";
import { getNote, listFolders, listNotes, listTags, parseFolderFilter } from "@/lib/notizen";
import { LOCK_SETTING, type LockConfig } from "@/lib/notiz-schloss-shared";
import { getSetting } from "@/lib/settings";

export const metadata: Metadata = { title: "Notizen" };
export const dynamic = "force-dynamic";

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

export default async function NotizenPage({ searchParams }: PageProps<"/notizen">) {
  const sp = await searchParams;
  const folder = parseFolderFilter(one(sp.ordner));
  const tag = one(sp.tag);
  const q = one(sp.q);
  const selected = Number(one(sp.n)) || null;
  const [folders, tags, notes, note, claudeHint, lockConfig] = await Promise.all([
    listFolders(),
    listTags(),
    listNotes({ folder, tag: tag || undefined, q }),
    selected ? getNote(selected) : Promise.resolve(null),
    claudeKeyHint(),
    getSetting<LockConfig | null>(LOCK_SETTING, null),
  ]);
  return (
    <NotesView
      folders={folders}
      tags={tags}
      notes={notes}
      note={note}
      filter={{ folder, tag, q }}
      claudeReady={!!claudeHint}
      lockConfig={lockConfig}
    />
  );
}
