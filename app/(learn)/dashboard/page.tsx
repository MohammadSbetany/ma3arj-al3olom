import { GuestDashboard } from "@/components/guest-dashboard";
import { DashboardList } from "@/components/dashboard-list";
import { getUser } from "@/lib/auth";
import { enrolledSciences } from "@/lib/dashboard";
import { asVisitor } from "@/lib/db";
import { m } from "@/lib/i18n";
import { listNotes } from "@/lib/notes";

export const metadata = { title: m.dashboard.title };

export default async function Dashboard() {
  const user = await getUser();
  if (!user) return <GuestDashboard />;
  const [{ sciences, progress }, notes, week] = await Promise.all([
    enrolledSciences(user.id), listNotes(user.id, { limit: 5 }),
    // minutes watched in lessons touched this week: an upper bound for long series, honest enough for a personal goal
    asVisitor(user.id, (q) => q<{ science_id: number; minutes: number }>(
      `select s.science_id, round(sum(x.secs) / 60)::int minutes from (
         select distinct st.science_id, lp.lesson_id, (select coalesce(sum(upper(r) - lower(r)), 0) from unnest(lp.watched) r) secs
         from lesson_progress lp join lessons l on l.id = lp.lesson_id join items i on i.resource_id = l.resource_id
         join step_groups g on g.id = i.group_id join stages st on st.id = g.stage_id
         where lp.updated_at > now() - interval '7 days') x
       join (select science_id from enrollments where user_id = $1) s on s.science_id = x.science_id group by 1`, [user.id])),
  ]);
  return <DashboardList sciences={sciences} progress={progress} notes={notes} week={Object.fromEntries(week.map((w) => [w.science_id, w.minutes]))} />;
}
