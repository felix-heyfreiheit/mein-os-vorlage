import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Braindump } from "@/components/Braindump";
import { PullToRefresh } from "@/components/PullToRefresh";
import { TouchSelect } from "@/components/TouchSelect";
import { LiveSync } from "@/components/LiveSync";
import { JournalRouteLock } from "@/components/journal/Tresor";
import { Sidebar } from "@/components/Sidebar";
import { NAV_COOKIE } from "@/lib/nav";
import { hasSession } from "@/lib/auth";
import { runningCount } from "@/lib/claude-sessions";
import { claudeUsageView } from "@/lib/claude-nutzung";
import { runningTimer } from "@/lib/focus";
import { decisionCount } from "@/lib/inbox";
import { AppShell } from "@/components/AppShell";
import { OfflineStatus } from "@/components/OfflineStatus";
import { BackNav } from "@/components/BackNav";
import { TimerRoot } from "@/components/fokus/timer";
import "@/styles/app.css";
import "@/styles/notizen.css";
import "@/styles/youtube.css";
import "@/styles/journal.css";
import "@/styles/ziele.css";
import "@/styles/habits.css";
import "@/styles/home.css";

// Alle Seiten in dieser Gruppe brauchen eine gültige Sitzung.
export default async function AppLayout({ children }: LayoutProps<"/">) {
  if (!(await hasSession())) redirect("/anmelden");
  const [running, focus, decisions, usage] = await Promise.all([
    runningCount().catch(() => 0),
    runningTimer().catch(() => null),
    decisionCount().catch(() => 0),
    claudeUsageView().catch(() => null),
  ]);
  const jar = await cookies();
  const collapsed = jar.get(NAV_COOKIE)?.value === "zu";
  return (
    <div className="os-root">
      <div className="os-panel">
        <Sidebar running={running} decisions={decisions} collapsed={collapsed} focus={focus} usage={usage} />
        <main className="os-main">
          <BackNav decisions={decisions} />
          {children}
        </main>
      </div>
      <TimerRoot running={focus} />
      <Braindump />
      <PullToRefresh />
      <TouchSelect />
      <LiveSync />
      <JournalRouteLock />
      <AppShell decisions={decisions} />
      <OfflineStatus />
    </div>
  );
}
