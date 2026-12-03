"use server";

import { revalidatePath } from "next/cache";
import { hasSession } from "@/lib/auth";
import { postfachAlsAufgabe } from "@/lib/mail";

// „Als Aufgabe“ im Postfach-Bereich der Startseite: Punkt aus „Wartet auf Antwort“ oder „Zur Kenntnis“ in die Inbox holen
export async function mailAlsAufgabe(form: FormData): Promise<void> {
  if (!(await hasSession())) return;
  const liste = form.get("liste") === "warten" ? "warten" : "kenntnis";
  const index = Number(form.get("index"));
  if (!Number.isInteger(index) || index < 0) return;
  await postfachAlsAufgabe(liste, index);
  revalidatePath("/");
  revalidatePath("/tasks");
}
