import { and, count, eq, gte, lte } from 'drizzle-orm'
import { attempts, userWords } from '../database/schema'
import { type PlanItem, type PlanSkill, PLAN_SKILLS, dailyPlan } from '../../shared/utils/daily-plan'

const isPlanSkill = (s: string): s is PlanSkill => (PLAN_SKILLS as readonly string[]).includes(s)

/**
 * Today's study plan for a learner (shared/utils/daily-plan.ts): gathers the week's plan, what they
 * handed in today, words due, today's speaking and mistakes waiting. `talk` and `mistakes` come from
 * the caller, which has them already.
 */
export async function todayPlanOf(
  user: { id: string, role: string },
  plan: Awaited<ReturnType<typeof planOf>>,
  extra: { talk: { left: number, used: number, topic: string } | null, mistakes: number }
): Promise<{ items: PlanItem[], minutes: number }> {
  const db = useDb()
  const [handed, [due]] = await Promise.all([
    db.select({ skill: attempts.skill, partNumber: attempts.partNumber }).from(attempts)
      .where(and(eq(attempts.userId, user.id), eq(attempts.exam, plan.exam), gte(attempts.submittedAt, tashkentDayStart()))),
    db.select({ n: count() }).from(userWords).where(and(eq(userWords.userId, user.id), lte(userWords.dueAt, new Date())))
  ])
  const scores = Object.fromEntries(PLAN_SKILLS.map(s => [s, plan.level[s]?.score ?? null])) as Record<PlanSkill, number | null>
  const practise: Partial<Record<PlanSkill, string>> = {}
  for (const g of plan.goals) if (g.kind !== 'SECTION' && isPlanSkill(g.skill) && !practise[g.skill]) practise[g.skill] = g.to
  const whole = handed.find(a => a.partNumber == null && isPlanSkill(a.skill))
  const items = dailyPlan({
    exam: plan.exam,
    today: tashkentToday(),
    target: plan.targetScore,
    scores,
    offered: plan.offered.filter(isPlanSkill),
    sectionsLeft: plan.goals.filter(g => g.kind === 'SECTION' && !g.done && isPlanSkill(g.skill)).map(g => g.skill as PlanSkill),
    practise,
    doneToday: { skills: handed.map(a => a.skill).filter(isPlanSkill), section: whole ? (whole.skill as PlanSkill) : null },
    level: plan.currentLevel,
    wordsDue: due?.n ?? 0,
    mistakes: extra.mistakes,
    talk: extra.talk
  })
  return { items, minutes: items.reduce((n, i) => n + i.minutes, 0) }
}
