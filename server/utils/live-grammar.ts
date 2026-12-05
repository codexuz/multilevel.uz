import { asc, eq, inArray } from 'drizzle-orm'
import { grammarGames, grammarQuestions, grammarTopics } from '../database/schema'
import { GRAMMAR_QUESTION_TYPES } from '../../shared/utils/grammar'
import { parseGapNumbers, tokenizeErrorSentence, type LmsQuestionConfig, type LmsQuestionType } from '../../shared/utils/lms'

/**
 * A grammar topic as a live game's source (server/utils/vocab-live.ts, shared/utils/live-grammar.ts):
 * its questions with their answer keys, kept on the server, and the right answer in words for the
 * host's screen after each question.
 */

/** A question with its key, and the game it is from. */
export interface GrammarLiveSource {
  id: string
  type: string
  prompt: string
  context: string | null
  audioRef: string | null
  imageRef: string | null
  config: unknown
  acceptedAnswers: unknown
  explanation: string | null
  points: number
  gameId: string
  gameTitle: string
  position: number
}

/** A topic a teacher may host: their own, a public one, or any for an admin. */
export async function grammarLiveTopic(host: { id: string, role: string }, topicId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(topicId)) throw createError({ statusCode: 400, message: 'Select a grammar topic' })
  const db = useDb()
  const [topic] = await db.select().from(grammarTopics).where(eq(grammarTopics.id, topicId)).limit(1)
  if (!topic) throw createError({ statusCode: 404, message: 'Topic not found' })
  if (topic.visibility !== 'PUBLIC' && topic.authorId !== host.id && host.role !== 'admin') {
    throw createError({ statusCode: 403, message: 'You can only host live games for your own or public topics' })
  }
  const games = await db.select().from(grammarGames).where(eq(grammarGames.topicId, topic.id)).orderBy(asc(grammarGames.position), asc(grammarGames.createdAt))
  const rows = games.length
    ? await db.select().from(grammarQuestions).where(inArray(grammarQuestions.gameId, games.map(g => g.id))).orderBy(asc(grammarQuestions.position), asc(grammarQuestions.createdAt))
    : []
  const allowed = new Set<string>(GRAMMAR_QUESTION_TYPES)
  // Game by game, in the order the topic teaches them.
  const questions: GrammarLiveSource[] = games.flatMap(g => rows
    .filter(q => q.gameId === g.id && allowed.has(q.type))
    .map(q => ({
      id: q.id, type: q.type, prompt: q.prompt, context: q.context, audioRef: q.audioRef, imageRef: q.imageRef, config: q.config,
      acceptedAnswers: q.acceptedAnswers, explanation: q.explanation, points: q.points, gameId: g.id, gameTitle: g.title, position: q.position
    })))
  if (!questions.length) throw createError({ statusCode: 400, message: 'Add a game with questions to this topic first' })
  return { topic, questions }
}

const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(x => String(x ?? '').trim()).filter(Boolean) : typeof v === 'string' && v.trim() ? [v.trim()] : [])
const map = (v: unknown): Record<string, string[]> => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {}
  return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, list(x)]))
}
const media = (m: { text?: string | null, imageRef?: string | null } | undefined) => m?.text?.trim() || (m?.imageRef ? '🖼' : '')

/** The right answer in words, one line each (a choice, a sentence, each gap, each pair, each group). */
export function grammarAnswerLines(q: Pick<GrammarLiveSource, 'type' | 'context' | 'config' | 'acceptedAnswers'>): string[] {
  const cfg = (q.config ?? {}) as LmsQuestionConfig
  const accepted = q.acceptedAnswers
  switch (q.type as LmsQuestionType) {
    case 'SINGLE_CHOICE':
    case 'MCQ': {
      const keys = new Set(list(accepted).map(k => k.toUpperCase()))
      return (cfg.options ?? []).filter(o => keys.has(o.key.toUpperCase())).map(o => `${o.key.toUpperCase()}. ${media(o)}`)
    }
    case 'TRUE_FALSE':
      return list(accepted).slice(0, 1).map(v => v.toUpperCase())
    case 'SHORT_ANSWER':
    case 'TRANSLATION':
      return list(accepted).slice(0, 3)
    case 'SENTENCE_BUILD': {
      const a = list(accepted)
      return a.length ? a.slice(0, 1) : cfg.words?.length ? [cfg.words.join(' ')] : []
    }
    case 'ERROR_SPOT': {
      const tokens = tokenizeErrorSentence(q.context)
      const wrong = tokens[Number.isInteger(cfg.errorIndex) ? Number(cfg.errorIndex) : 0] ?? ''
      const fix = list(accepted)[0]
      return [fix ? `${wrong} → ${fix}` : wrong]
    }
    case 'NOTE_COMPLETION':
    case 'SUMMARY_COMPLETION': {
      const keys = map(accepted)
      const gaps = parseGapNumbers(q.context)
      return (gaps.length ? gaps : Object.keys(keys)).map(n => `${n}. ${(keys[n] ?? [])[0] ?? ''}`)
    }
    case 'SUMMARY_DRAG_DROP': {
      const keys = map(accepted)
      const bank = new Map((cfg.wordBank ?? []).map(w => [w.key.toUpperCase(), media(w)]))
      const gaps = parseGapNumbers(q.context)
      return (gaps.length ? gaps : Object.keys(keys)).map((n) => {
        const k = (keys[n] ?? [])[0] ?? ''
        return `${n}. ${bank.get(k.toUpperCase()) ?? k}`
      })
    }
    case 'ORDER': {
      const items = new Map((cfg.items ?? []).map(i => [i.id, i.text]))
      const order = list(accepted).length ? list(accepted) : [...items.keys()]
      return order.map((id, i) => `${i + 1}. ${items.get(id) ?? id}`)
    }
    case 'MATCHING':
      return (cfg.pairs ?? []).map(p => `${media(p.left)} — ${media(p.right)}`)
    case 'CATEGORIZE': {
      const items = cfg.sortItems ?? []
      return (cfg.categories ?? []).map(c => `${c.label}: ${items.filter(i => i.category === c.id).map(i => media(i)).join(', ')}`)
    }
    default:
      return []
  }
}
