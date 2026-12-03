// Startet beim Hochfahren des Servers den Zeitplan für Morgen-Push und Entscheidungsfenster (nur in Produktion).
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NODE_ENV === "production") {
    const { startScheduler } = await import("./lib/scheduler");
    startScheduler();
  }
}
