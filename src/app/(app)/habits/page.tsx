import type { Metadata } from "next";
import { PageHeader } from "@/components/PageHeader";
import { HabitsView, NewHabitButton } from "@/components/habits/HabitsView";
import { todayISO } from "@/lib/format";
import { listHabits } from "@/lib/habits";

export const metadata: Metadata = { title: "Habits" };
export const dynamic = "force-dynamic";

export default async function HabitsPage() {
  const today = todayISO();
  const habits = await listHabits(today);
  const done = habits.filter((h) => h.checks.includes(today)).length;
  const kicker = habits.length === 0 ? "Deine täglichen Gewohnheiten" : `Heute ${done} von ${habits.length} erledigt`;

  return (
    <>
      <PageHeader kicker={kicker} title="Habits" tools={<NewHabitButton />} />
      <HabitsView habits={habits} today={today} />
    </>
  );
}
