/**
 * Teacher tasks: homework a teacher writes once (in their task bank) and sets for groups as a piece of
 * work, next to tests and course quizzes. A student hands in text, voice recordings and/or files; the
 * task's marking says who marks it (the AI, the AI then the teacher, or the teacher), against which
 * criteria, on which scale, and when the student sees the AI's feedback.
 */

export const MARKING_MODES = ['AI_ONLY', 'AI_THEN_TEACHER', 'TEACHER_ONLY'] as const
export type MarkingMode = (typeof MARKING_MODES)[number]

/** What the AI marks against: the exams' own writing criteria, speaking, key points, or the teacher's. */
export const RUBRICS = [
  'IELTS_WRITING_1', 'IELTS_WRITING_2',
  'MULTILEVEL_WRITING_1_1', 'MULTILEVEL_WRITING_1_2', 'MULTILEVEL_WRITING_2',
  'SPEAKING', 'KEY_POINTS', 'CUSTOM'
] as const
export type Rubric = (typeof RUBRICS)[number]

export const SCALES = ['BAND', 'OUT_OF_75', 'PERCENT', 'PASS_FAIL'] as const
export type MarkScale = (typeof SCALES)[number]

export const AI_VISIBILITY = ['IMMEDIATELY', 'AFTER_TEACHER', 'NEVER'] as const
export type AiVisibility = (typeof AI_VISIBILITY)[number]

export const FILE_KINDS = ['ANY', 'IMAGES', 'DOCUMENTS'] as const
export type FileKind = (typeof FILE_KINDS)[number]

export interface TaskCriterion { name: string, description: string, weight: number }

export interface TaskResponse {
  text: { on: boolean, minWords: number | null, maxWords: number | null }
  /** One recording per prompt (one with no prompt when the list is empty). */
  voice: { on: boolean, prompts: string[], maxSeconds: number, prepSeconds: number | null }
  files: { on: boolean, maxFiles: number, maxSizeMb: number, kinds: FileKind }
}

export interface TaskMarking {
  mode: MarkingMode
  rubric: Rubric
  /** CUSTOM: what the AI scores (each 0–10, weighted). */
  criteria: TaskCriterion[]
  /** KEY_POINTS (and a help for every rubric): ideas a good answer covers, and a model answer. */
  keyPoints: string[]
  modelAnswer: string
  scale: MarkScale
  /** The percentage that passes (PASS_FAIL, and "passed" on every scale). */
  passMark: number
  showAi: AiVisibility
  /** Read handwritten work in photos and mark it like typed text. */
  readPhotos: boolean
  /** Hand-ins after the first (null: as many as they like; 0: one only). */
  resubmissions: number | null
  allowLate: boolean
}

export interface TaskAttachment { name: string, url: string, size: number | null, type: string | null }

export interface TaskDto {
  id: string
  title: string
  exam: string | null
  instructions: string | null
  attachments: TaskAttachment[]
  response: TaskResponse
  marking: TaskMarking
  archived: boolean
  createdAt: string
  updatedAt: string
  /** In the teacher's bank: how many times it is set and handed in. */
  uses?: number
  handIns?: number
}

/** One recording handed in for a voice prompt. */
export interface TaskRecording { prompt: string, audioUrl: string, durationSeconds: number | null }

/** What the AI made of a hand-in, on one scale (percent) with the rubric's own numbers too. */
export interface TaskAiReview {
  rubric: Rubric
  percent: number
  band?: number | null
  score75?: number | null
  criteria: Array<{ name: string, score: number, max: number, comment?: string }>
  feedback: string
  strengths: string[]
  improvements: string[]
  corrections: Array<{ original: string, corrected: string, why: string }>
  keyPoints?: Array<{ point: string, covered: 'YES' | 'PARTLY' | 'NO' }>
  /** What was heard in each recording, and read from the photos. */
  transcripts?: Array<{ prompt: string, text: string }>
  photoText?: string
  words?: number
  at: string
}

export const SUBMISSION_STATUSES = ['SUBMITTED', 'MARKING', 'AI_MARKED', 'MARKED', 'RETURNED', 'AI_FAILED'] as const
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number]

export const DEFAULT_RESPONSE: TaskResponse = {
  text: { on: true, minWords: null, maxWords: null },
  voice: { on: false, prompts: [], maxSeconds: 120, prepSeconds: null },
  files: { on: false, maxFiles: 3, maxSizeMb: 10, kinds: 'ANY' }
}

export const DEFAULT_MARKING: TaskMarking = {
  mode: 'AI_THEN_TEACHER',
  rubric: 'KEY_POINTS',
  criteria: [],
  keyPoints: [],
  modelAnswer: '',
  scale: 'PERCENT',
  passMark: 60,
  showAi: 'AFTER_TEACHER',
  readPhotos: false,
  resubmissions: 1,
  allowLate: true
}

/** Ready-made tasks: a teacher picks one and changes what they like. */
export const TASK_PRESETS: Array<{ id: string, icon: string, exam: string | null, title: string, response: Partial<TaskResponse>, marking: Partial<TaskMarking> }> = [
  { id: 'ielts-essay', icon: 'i-lucide-pen-line', exam: 'IELTS', title: 'IELTS Writing Task 2 essay',
    response: { text: { on: true, minWords: 250, maxWords: 400 } }, marking: { rubric: 'IELTS_WRITING_2', scale: 'BAND', readPhotos: true } },
  { id: 'ielts-task1', icon: 'i-lucide-chart-column', exam: 'IELTS', title: 'IELTS Writing Task 1',
    response: { text: { on: true, minWords: 150, maxWords: 250 } }, marking: { rubric: 'IELTS_WRITING_1', scale: 'BAND', readPhotos: true } },
  { id: 'ml-essay', icon: 'i-lucide-pen-line', exam: 'MULTILEVEL', title: 'Multilevel Writing Task 2',
    response: { text: { on: true, minWords: 180, maxWords: 300 } }, marking: { rubric: 'MULTILEVEL_WRITING_2', scale: 'OUT_OF_75', readPhotos: true } },
  { id: 'ml-letter', icon: 'i-lucide-mail', exam: 'MULTILEVEL', title: 'Multilevel letter (Task 1.2)',
    response: { text: { on: true, minWords: 120, maxWords: 200 } }, marking: { rubric: 'MULTILEVEL_WRITING_1_2', scale: 'OUT_OF_75', readPhotos: true } },
  { id: 'cue-card', icon: 'i-lucide-mic', exam: null, title: 'Speaking cue card',
    response: { text: { on: false, minWords: null, maxWords: null }, voice: { on: true, prompts: [], maxSeconds: 120, prepSeconds: 60 } }, marking: { rubric: 'SPEAKING', scale: 'BAND' } },
  { id: 'speaking-questions', icon: 'i-lucide-messages-square', exam: null, title: 'Speaking: answer questions',
    response: { text: { on: false, minWords: null, maxWords: null }, voice: { on: true, prompts: ['', '', ''], maxSeconds: 45, prepSeconds: null } }, marking: { rubric: 'SPEAKING', scale: 'BAND' } },
  { id: 'notebook', icon: 'i-lucide-camera', exam: null, title: 'Notebook homework (photo)',
    response: { text: { on: false, minWords: null, maxWords: null }, files: { on: true, maxFiles: 4, maxSizeMb: 10, kinds: 'IMAGES' } }, marking: { mode: 'AI_THEN_TEACHER', rubric: 'KEY_POINTS', scale: 'PERCENT', readPhotos: true } },
  { id: 'project', icon: 'i-lucide-paperclip', exam: null, title: 'Project or file upload',
    response: { text: { on: true, minWords: null, maxWords: null }, files: { on: true, maxFiles: 5, maxSizeMb: 20, kinds: 'ANY' } }, marking: { mode: 'TEACHER_ONLY', rubric: 'CUSTOM', scale: 'PERCENT' } }
]

/** The writing exam and task a rubric marks as (null for the others). */
export function rubricWritingTask(rubric: Rubric): { exam: 'IELTS' | 'MULTILEVEL', taskNumber: number } | null {
  switch (rubric) {
    case 'IELTS_WRITING_1': return { exam: 'IELTS', taskNumber: 1 }
    case 'IELTS_WRITING_2': return { exam: 'IELTS', taskNumber: 2 }
    case 'MULTILEVEL_WRITING_1_1': return { exam: 'MULTILEVEL', taskNumber: 1 }
    case 'MULTILEVEL_WRITING_1_2': return { exam: 'MULTILEVEL', taskNumber: 2 }
    case 'MULTILEVEL_WRITING_2': return { exam: 'MULTILEVEL', taskNumber: 3 }
    default: return null
  }
}

const clampPct = (p: number) => Math.max(0, Math.min(100, Math.round(p)))
/** A percentage as an IELTS band (to the nearest half) and as a score of 75. */
export const percentToBand = (p: number) => Math.round((clampPct(p) / 100) * 9 * 2) / 2
export const percentTo75 = (p: number) => Math.round((clampPct(p) / 100) * 75)

/** A mark (a percentage) as the task's scale shows it: "Band 6.5", "52/75", "80%", "Passed". */
export function formatMark(percent: number | null | undefined, scale: MarkScale, passMark = 60) {
  if (percent == null) return ''
  switch (scale) {
    case 'BAND': return `Band ${percentToBand(percent)}`
    case 'OUT_OF_75': return `${percentTo75(percent)}/75`
    case 'PASS_FAIL': return clampPct(percent) >= passMark ? 'Passed' : 'Not passed'
    default: return `${clampPct(percent)}%`
  }
}

/** A mark given on the task's scale, back to a percentage (band 6.5 → 72; 52/75 → 69). */
export function markToPercent(value: number, scale: MarkScale) {
  switch (scale) {
    case 'BAND': return clampPct((value / 9) * 100)
    case 'OUT_OF_75': return clampPct((value / 75) * 100)
    case 'PASS_FAIL': return value ? 100 : 0
    default: return clampPct(value)
  }
}

/** Whether the student may see the AI's review of a hand-in now. */
export function aiVisibleToStudent(marking: Pick<TaskMarking, 'mode' | 'showAi'>, status: string) {
  if (marking.mode === 'TEACHER_ONLY' || marking.showAi === 'NEVER') return false
  if (marking.mode === 'AI_ONLY' || marking.showAi === 'IMMEDIATELY') return status === 'AI_MARKED' || status === 'MARKED' || status === 'RETURNED'
  return status === 'MARKED' || status === 'RETURNED'
}
