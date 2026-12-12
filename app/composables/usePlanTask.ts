import type { PlanItem } from '#shared/utils/daily-plan'

/** One row of the daily plan, as the dashboard and onboarding show it. */
export interface PlanTask { key: string, icon: string, tone: string, title: string, detail: string, to: string, done: boolean, minutes?: number, progress?: number }

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, s) % 60).padStart(2, '0')}`

/** Words a plan item (shared/utils/daily-plan.ts) in the page's language. */
export function usePlanTask() {
  const { t } = useI18n()
  const scoreText = (v: number, exam: string) => (exam === 'IELTS' ? t('tp.band', { band: fmtBand(v) }) : `${v}/75`)
  return (i: PlanItem, ctx: { exam: string | null, week?: { done: number, of: number } | null }): PlanTask => {
    const base = { key: i.key, to: i.to, done: i.done, minutes: i.minutes }
    switch (i.key) {
      case 'section':
      case 'practice': {
        const now = i.score != null && ctx.exam ? scoreText(i.score, ctx.exam) : null
        const where = now && ctx.exam ? t('sdash.task.sectionNow', { score: now, target: scoreText(i.target, ctx.exam) }) : t('sdash.task.sectionNew')
        return {
          ...base, icon: 'i-lucide-clipboard-list', tone: 'text-primary bg-primary/12',
          title: i.key === 'section' ? t('sdash.task.section', { skill: skillLabel(i.skill) }) : t('sdash.task.practice', { skill: skillLabel(i.skill) }),
          detail: i.key === 'section' && ctx.week?.of ? `${where} · ${t('sdash.task.sectionText', { done: ctx.week.done, of: ctx.week.of })}` : where
        }
      }
      case 'words':
        return { ...base, icon: 'i-lucide-book-open-text', tone: 'text-primary bg-primary/12', title: t('sdash.task.words', { n: i.n }, i.n), detail: t('sdash.task.wordsText') }
      case 'talk':
        return {
          ...base, icon: 'i-lucide-audio-lines', tone: 'text-info bg-info/12', title: t('sdash.task.talk'),
          detail: i.done ? t('sdash.task.talkDone', { time: clock(i.used) }) : t('sdash.task.talkText', { time: clock(i.left), topic: i.topic })
        }
      case 'mistakes':
        return { ...base, icon: 'i-lucide-notebook-pen', tone: 'text-error bg-error/12', title: t('sdash.task.mistakes', { n: i.n }, i.n), detail: t('sdash.task.mistakesText') }
    }
  }
}
