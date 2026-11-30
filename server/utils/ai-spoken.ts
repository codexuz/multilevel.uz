import type { LmsQuestionConfig, LmsQuestionGrade, SpokenAnswer } from '../../shared/utils/lms'
import { s3KeyFromUrl } from './s3'
import { assessSingleSpeakingClip, clipAiEnabled, clipTranscriptionEnabled, transcribeClip } from './ai-speaking'

/**
 * Marks the SPEAKING questions of an exercise attempt once it is handed in.
 * READ_ALOUD: the recording is transcribed and compared with the text word by word (the share of
 * its words heard is the mark). RESPOND: the AI examiner marks it in bands (0–9), turned into 0–100.
 * When the recording cannot be heard or marked, it waits for the teacher (PENDING).
 * Returns the attempt's review state for these answers: AI, PENDING, or null when it has none.
 */
export async function markSpokenResponses(
  questions: { id: string, type: string, prompt: string, context: string | null, config: unknown, points: number }[],
  answers: Record<string, unknown>,
  results: Record<string, LmsQuestionGrade>,
  userId: string
): Promise<'AI' | 'PENDING' | null> {
  const spoken = questions.filter(q => q.type === 'SPEAKING')
  if (!spoken.length) return null
  let pending = false
  await Promise.all(spoken.map(async (q) => {
    const grade = results[q.id]!
    const cfg = (q.config ?? {}) as LmsQuestionConfig
    const a = (answers[q.id] ?? {}) as Partial<SpokenAnswer>
    const audioUrl = typeof a.audioUrl === 'string' ? a.audioUrl : ''
    // Only the student's own recordings on our storage are heard.
    const key = audioUrl ? s3KeyFromUrl(audioUrl) : null
    if (!audioUrl || !key?.startsWith(`recordings/${userId}/`)) {
      grade.spoken = { audioUrl: '', durationSeconds: null }
      grade.review = { status: 'AI', score: 0, aiScore: 0, words: 0, feedback: 'Nothing was recorded.' }
      return
    }
    const durationSeconds = grade.spoken?.durationSeconds ?? null
    try {
      if (cfg.speakingMode === 'READ_ALOUD') {
        if (!clipTranscriptionEnabled()) throw new Error('no transcription service')
        const target = String(cfg.targetText ?? '').trim()
        const { transcript, metrics } = await transcribeClip(audioUrl, durationSeconds)
        const diff = diffDictationWords(target, transcript)
        const total = diff.filter(d => d.status !== 'extra').length
        const heard = diff.filter(d => d.status === 'match').length
        const accuracy = total ? heard / total : 0
        const score = Math.round(accuracy * 100)
        const missed = diff.filter(d => d.status === 'missing').map(d => d.word)
        grade.spoken = { audioUrl, durationSeconds, transcript, diff, accuracy }
        grade.review = {
          status: 'AI', score, aiScore: score, words: metrics.words,
          feedback: !transcript
            ? 'No speech was heard. Record again close to the microphone.'
            : missed.length ? `Practise these words: ${[...new Set(missed)].slice(0, 8).join(', ')}.` : 'Every word was clear. Well done!'
        }
      } else {
        if (!clipAiEnabled()) throw new Error('the AI is not set up')
        const ai = await assessSingleSpeakingClip({
          audioRef: audioUrl, questionTitle: q.prompt.slice(0, 160), questionPrompt: q.prompt,
          articleContext: q.context, durationSeconds, userId
        })
        const score = Math.round((ai.overall / 9) * 100)
        grade.spoken = {
          audioUrl, durationSeconds, transcript: ai.transcript,
          bands: { overall: ai.overall, fluency: ai.fluency, vocabulary: ai.vocabulary, grammar: ai.grammar, pronunciation: ai.pronunciation },
          strengths: ai.strengths, improvements: ai.improvements
        }
        grade.review = { status: 'AI', score, aiScore: score, words: ai.transcript.split(/\s+/).filter(Boolean).length, feedback: ai.summary }
      }
      grade.earned = Math.round(((grade.review.score ?? 0) / 100) * grade.max)
      grade.isCorrect = (grade.review.score ?? 0) >= 70
    } catch (e: any) {
      console.warn('[ai-spoken] not marked:', e?.message ?? e)
      grade.spoken = { audioUrl, durationSeconds }
      grade.review = { status: 'PENDING', words: 0 }
      pending = true
    }
  }))
  return pending ? 'PENDING' : 'AI'
}

/** The attempt's review state from its written and spoken answers: PENDING if any waits for the teacher. */
export function combineReview(...states: Array<'AI' | 'PENDING' | null>): 'AI' | 'PENDING' | null {
  if (states.includes('PENDING')) return 'PENDING'
  if (states.includes('AI')) return 'AI'
  return null
}
