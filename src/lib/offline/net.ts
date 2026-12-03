// Gemeinsamer Online-Status: Browser meldet online UND der Server antwortet.
// (Der Browser sagt auch bei WLAN ohne Internet oder abgeschaltetem VPS „online“.)

let reachable = true;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((fn) => fn());
}

export function isOnline(): boolean {
  if (typeof navigator === "undefined") return true;
  return navigator.onLine && reachable;
}

export function markUnreachable() {
  if (!reachable) return;
  reachable = false;
  emit();
}

let inFlight: Promise<boolean> | null = null;
let lastProbe = 0;

// Fragt den Server, ob er antwortet. Mehrere Aufrufe kurz hintereinander teilen sich eine Anfrage.
export function probe(): Promise<boolean> {
  if (inFlight) return inFlight;
  if (Date.now() - lastProbe < 3000) return Promise.resolve(isOnline());
  lastProbe = Date.now();
  inFlight = check().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

async function check(): Promise<boolean> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    emit();
    return false;
  }
  let ok: boolean;
  try {
    await fetch("/api/health", { cache: "no-store" });
    ok = true;
  } catch {
    ok = false;
  }
  if (ok !== reachable) {
    reachable = ok;
    emit();
  }
  return ok;
}

export function subscribeNet(fn: () => void): () => void {
  listeners.add(fn);
  window.addEventListener("online", fn);
  window.addEventListener("offline", fn);
  return () => {
    listeners.delete(fn);
    window.removeEventListener("online", fn);
    window.removeEventListener("offline", fn);
  };
}

export const ONLINE_ONLY = "Ohne Netz geht das nicht. Sobald du wieder online bist, klappt es.";
export const CAL_OFFLINE = "Ohne Netz kannst du Termine nur ansehen. Ändern geht, sobald du wieder online bist.";
