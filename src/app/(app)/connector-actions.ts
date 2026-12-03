"use server";

import { revalidatePath } from "next/cache";
import { hasSession } from "@/lib/auth";
import { revokeGrant } from "@/lib/oauth";

// Connector trennen: Freigabe widerrufen, alle Tokens dieses Clients gelten sofort nicht mehr.
export async function revokeConnector(formData: FormData): Promise<void> {
  if (!(await hasSession())) return;
  const id = Number(formData.get("grant"));
  if (!Number.isInteger(id) || id <= 0) return;
  await revokeGrant(id);
  revalidatePath("/einstellungen/connector");
}
