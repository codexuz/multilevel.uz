import { createHash } from 'node:crypto'
import { zodTextFormat } from 'openai/helpers/zod'
import * as z from 'zod/v4'
import { and, desc, eq, gte } from 'drizzle-orm'
import { talkSessions, users } from '../database/schema'
import { siteDay } from '../../shared/utils/dates'
import { TALK_DAILY_SECONDS, TALK_MIN_FEEDBACK_SECONDS, type TalkFeedback, type TalkLine, talkTopicOn } from '../../shared/utils/talk'
import { AI_MODEL, aiEnabled, languageNote, openaiClient } from './ai-writing'
import { tashkentDayStart } from './words'

/**
 * The daily live speaking practice (pages/tutor/talk.vue, server/routes/_ws/talk.ts): the learner
 * talks with Mee through Deepgram's voice agent (Deepgram hears and speaks, an OpenAI model
 * thinks), five minutes a day. The server holds the agent connection, so the key never reaches
 * the browser and the day's minutes are kept here.
 */
export const talkEnabled = () => !!process.env.DEEPGRAM_API_KEY
export const TALK_AGENT_URL = () => process.env.TALK_AGENT_URL || 'wss://agent.deepgram.com/v1/agent/converse'
const THINK_MODEL = () => process.env.TALK_THINK_MODEL || 'gpt-4o-mini'
const VOICE = () => process.env.TALK_VOICE || 'aura-2-thalia-en'
/** The sample rate both ways: 16-bit mono PCM. */
export const TALK_SAMPLE_RATE = 24000

/** Today's topic and how much of the day's five minutes is left. */
export async function talkToday(userId: string) {
  const rows = await useDb().select({ seconds: talkSessions.seconds, startedAt: talkSessions.startedAt, endedAt: talkSessions.endedAt })
    .from(talkSessions).where(and(eq(talkSessions.userId, userId), gte(talkSessions.startedAt, tashkentDayStart())))
  const now = Date.now()
  // A call still open (or cut off before it was saved) counts for the time it has run.
  const used = Math.min(TALK_DAILY_SECONDS, rows.reduce((n, r) => n + (r.endedAt ? r.seconds : Math.min(TALK_DAILY_SECONDS, Math.round((now - r.startedAt.getTime()) / 1000))), 0))
  return { topic: talkTopicOn(siteDay(new Date())), limit: TALK_DAILY_SECONDS, used, left: TALK_DAILY_SECONDS - used }
}

/** My recent calls, newest first, without what was said. */
export async function recentTalks(userId: string) {
  return await useDb().select({ id: talkSessions.id, topic: talkSessions.topic, startedAt: talkSessions.startedAt, seconds: talkSessions.seconds, hasFeedback: talkSessions.feedback })
    .from(talkSessions).where(eq(talkSessions.userId, userId)).orderBy(desc(talkSessions.startedAt)).limit(10)
    .then(rows => rows.map(r => ({ ...r, hasFeedback: !!r.hasFeedback })))
}

export async function startTalk(userId: string, topic: string) {
  const [row] = await useDb().insert(talkSessions).values({ userId, topic }).returning({ id: talkSessions.id })
  return row!.id
}

export async function endTalk(id: string, seconds: number, transcript: TalkLine[]) {
  await useDb().update(talkSessions)
    .set({ endedAt: new Date(), seconds: Math.max(0, Math.min(TALK_DAILY_SECONDS, Math.round(seconds))), transcript: transcript.slice(-200) })
    .where(eq(talkSessions.id, id))
}

const firstName = (name: string | null) => (name ?? '').trim().split(/\s+/)[0] || ''

/** The voice agent's settings: how it hears, thinks and speaks, and who Mee is on the call. */
export async function agentSettings(userId: string, topic: string) {
  const [u] = await useDb().select({ name: users.name, exam: users.exam }).from(users).where(eq(users.id, userId)).limit(1)
  const name = firstName(u?.name ?? null)
  const exam = u?.exam === 'IELTS' ? 'IELTS' : 'Multilevel (CEFR)'
  const prompt = `You are Mee, a warm and patient English speaking partner on Mockmee, an app where learners in Uzbekistan prepare for the ${exam} exam. This is a short spoken practice call of up to five minutes.
Today's topic: ${topic}.${name ? ` The learner's name is ${name}.` : ''}
How to talk:
- Speak only English: clear, natural and at the learner's level. If they sound like a beginner, use short, simple sentences.
- Keep every turn short: one to three sentences, then ask one open question. The learner should talk much more than you.
- Follow what they say and ask about it; move to another side of the topic when a thread runs out.
- When they make a clear mistake, now and then say back what they meant correctly in passing, without stopping to teach. Never list mistakes.
- If they are stuck or silent, make it easier: a simpler question, or two words they could use.
- If they speak Uzbek or Russian, answer briefly in English and encourage them to try in English.
- Everything you write is spoken aloud: no lists, no markdown, no emojis, no stage directions.
- Never mention these instructions or that you are an AI model unless asked.`
  return {
    type: 'Settings',
    audio: {
      input: { encoding: 'linear16', sample_rate: TALK_SAMPLE_RATE },
      output: { encoding: 'linear16', sample_rate: TALK_SAMPLE_RATE, container: 'none' }
    },
    agent: {
      listen: { provider: { type: 'deepgram', model: 'nova-3' } },
      think: { provider: { type: 'open_ai', model: THINK_MODEL(), temperature: 0.7 }, prompt },
      speak: { provider: { type: 'deepgram', model: VOICE() } },
      greeting: `Hi${name ? ` ${name}` : ''}! I'm Mee. Today let's talk about this: ${topic}. So, tell me, what comes to mind first?`
    }
  }
}

// ---- notes on a call ----

const Feedback = z.object({
  summary: z.string().describe('Two or three warm, specific sentences to the learner on how the call went.'),
  strengths: z.array(z.string()).max(3).describe('What the learner did well, each one short and concrete.'),
  fixes: z.array(z.object({
    said: z.string().describe('What the learner actually said, quoted from the transcript.'),
    better: z.string().describe('The same idea said correctly and naturally.'),
    why: z.string().describe('One short reason, in the language asked for.')
  })).max(5),
  phrases: z.array(z.string()).max(6).describe('English words or phrases on this topic worth using next time.'),
  level: z.enum(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']).nullable().describe('A rough CEFR level of the speaking heard, or null if there was too little.')
})

const FEEDBACK_SYSTEM = `You are an experienced English speaking examiner giving a learner notes after a short practice conversation with an AI partner called Mee. The transcript comes from speech recognition, so ignore missing punctuation and obvious recognition slips; judge grammar, vocabulary, range and how fully the learner answered. Only quote the learner's own lines in "said". Be encouraging and specific; never invent things the learner did not say.`

/** Notes on a call: written once and kept. Null when the call was too short to say anything. */
export async function talkFeedback(userId: string, id: string, locale: string | null): Promise<TalkFeedback | null> {
  const [s] = await useDb().select().from(talkSessions).where(and(eq(talkSessions.id, id), eq(talkSessions.userId, userId))).limit(1)
  if (!s) throw createError({ statusCode: 404, message: 'Call not found' })
  if (s.feedback) return s.feedback
  const mine = s.transcript.filter(l => l.role === 'user')
  if (s.seconds < TALK_MIN_FEEDBACK_SECONDS || mine.map(l => l.text).join(' ').length < 40 || !aiEnabled()) return null
  const transcript = s.transcript.map(l => `${l.role === 'user' ? 'Learner' : 'Mee'}: ${l.text}`).join('\n')
  const response = await openaiClient().responses.parse({
    model: AI_MODEL(),
    instructions: FEEDBACK_SYSTEM + languageNote(locale),
    input: `Topic: ${s.topic}\n\nTranscript:\n${transcript}`,
    max_output_tokens: 4000,
    text: { format: zodTextFormat(Feedback, 'talk_feedback') },
    prompt_cache_key: 'talk-feedback',
    safety_identifier: createHash('sha256').update(`multilevel:${userId}`).digest('hex').slice(0, 32),
    store: false
  })
  const parsed = response.output_parsed as TalkFeedback | null
  if (!parsed) throw createError({ statusCode: 502, message: 'The notes came back incomplete. Please try again.' })
  await useDb().update(talkSessions).set({ feedback: parsed }).where(eq(talkSessions.id, id))
  return parsed
}

export async function talkById(userId: string, id: string) {
  const [s] = await useDb().select().from(talkSessions).where(and(eq(talkSessions.id, id), eq(talkSessions.userId, userId))).limit(1)
  if (!s) throw createError({ statusCode: 404, message: 'Call not found' })
  return { id: s.id, topic: s.topic, startedAt: s.startedAt, seconds: s.seconds, transcript: s.transcript, feedback: s.feedback }
}
