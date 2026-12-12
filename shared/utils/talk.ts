/**
 * The daily live speaking practice with Mee: five minutes of voice conversation a day, on a topic
 * that changes daily, with notes afterwards.
 */
export const TALK_DAILY_SECONDS = 300
/** A call shorter than this gets no notes: there is too little to say anything about. */
export const TALK_MIN_FEEDBACK_SECONDS = 30

export interface TalkLine { role: 'user' | 'assistant', text: string }

export interface TalkFeedback {
  /** Two or three sentences on how it went, to the learner. */
  summary: string
  /** What went well. */
  strengths: string[]
  /** Things the learner said, said better. */
  fixes: { said: string, better: string, why: string }[]
  /** Words and phrases worth using next time. */
  phrases: string[]
  /** A rough CEFR level of the speaking heard (A1–C2), or null when there was too little. */
  level: string | null
}

/** Everyday topics a learner can talk about without preparing; one a day, the same for everyone. */
export const TALK_TOPICS = [
  'Your hometown and what you like about it',
  'A typical weekend',
  'Food you love and food you avoid',
  'A trip you remember',
  'Your studies or your job',
  'Friends and what makes a good friend',
  'Technology you use every day',
  'Sport and keeping fit',
  'Films and series you enjoy',
  'Your plans for the next five years',
  'A person who inspires you',
  'Learning English: what is hard and what helps',
  'Shopping: online or in shops',
  'The weather and the seasons',
  'Music in your life',
  'Your family and its traditions',
  'Holidays and celebrations',
  'Books and reading',
  'City life or village life',
  'Your dream job',
  'Social media: good or bad',
  'The environment and small things we can do',
  'A skill you would like to learn',
  'Transport in your city',
  'Your favourite place to relax',
  'Health and sleep',
  'Childhood memories',
  'Pets and animals',
  'Money and saving',
  'The future of education'
] as const

/** Today's topic (Tashkent day), the same for everyone on a day. */
export function talkTopicOn(day: string) {
  let h = 0
  for (const ch of day) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return TALK_TOPICS[h % TALK_TOPICS.length]!
}
