import type { ComputedRef, InjectionKey } from 'vue'

export interface ExamReportContext {
  slug: string
  title?: string
  skill: string
}

/** Shared context provided by exam pages so Header / IxHeader / SpeakingExam can report test errors. */
export const EXAM_REPORT_CONTEXT: InjectionKey<ComputedRef<ExamReportContext | null>> = Symbol('exam-report-context')
