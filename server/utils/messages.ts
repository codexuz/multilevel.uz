/**
 * What the bot says, in each interface language (English, Uzbek in Latin script, Russian). A user's
 * language is the one they chose on the site (users.locale); before that, the one their Telegram
 * app uses. Texts are Telegram HTML: only <b> is used, and anything a user typed is escaped.
 */

export type Locale = 'en' | 'uz' | 'ru'
export const asLocale = (l?: string | null): Locale => (l === 'uz' || l === 'ru' ? l : 'en')
/** Telegram's language_code (en, ru, uz, uz-UZ …) as one of ours, or null for anything else. */
export const fromTelegram = (code?: string | null): Locale | null => {
  const c = (code ?? '').slice(0, 2).toLowerCase()
  return c === 'uz' || c === 'ru' || c === 'en' ? c : null
}
export const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const INTL: Record<Locale, string> = { en: 'en-GB', uz: 'uz-Latn-UZ', ru: 'ru-RU' }
export const dayText = (l: Locale, d: Date, withTime = false) => localeDate(d, INTL[l], {
  weekday: 'long', day: 'numeric', month: 'long', ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}), timeZone: 'Asia/Tashkent'
})

/** Russian: 1 день, 2 дня, 5 дней. */
const ruPlural = (n: number, one: string, few: string, many: string) => {
  const m = Math.abs(n) % 100
  if (m >= 11 && m <= 14) return many
  return m % 10 === 1 ? one : m % 10 >= 2 && m % 10 <= 4 ? few : many
}

const SKILL: Record<Locale, Record<string, string>> = {
  en: { LISTENING: 'Listening', READING: 'Reading', WRITING: 'Writing', SPEAKING: 'Speaking' },
  uz: { LISTENING: 'Tinglash', READING: 'O‘qish', WRITING: 'Yozish', SPEAKING: 'Gapirish' },
  ru: { LISTENING: 'Аудирование', READING: 'Чтение', WRITING: 'Письмо', SPEAKING: 'Говорение' }
}
export const skillName = (l: Locale, skill: string) => SKILL[l][skill] ?? skill

/** "Part 2", "Task 1.2" (Writing), "Part 1.1" (Speaking). */
export function partName(l: Locale, skill: string, n: number) {
  const label = skill === 'WRITING'
    ? ({ 1: '1.1', 2: '1.2', 3: '2' } as Record<number, string>)[n]
    : skill === 'SPEAKING' ? ({ 1: '1.1', 2: '1.2', 3: '2', 4: '3' } as Record<number, string>)[n] : String(n)
  const task = skill === 'WRITING'
  if (l === 'uz') return `${label ?? n}-${task ? 'topshiriq' : 'qism'}`
  if (l === 'ru') return `${task ? 'Задание' : 'Часть'} ${label ?? n}`
  return `${task ? 'Task' : 'Part'} ${label ?? n}`
}

const TYPES: Record<Locale, Record<string, string>> = {
  en: {
    TRUE_FALSE_NOT_GIVEN: 'True / False / Not Given', YES_NO_NOT_GIVEN: 'Yes / No / Not Given', MULTIPLE_CHOICE: 'Multiple choice', MULTIPLE_ANSWER: 'Multiple answer',
    NOTE_COMPLETION: 'Note completion', SENTENCE_COMPLETION: 'Sentence completion', SUMMARY_COMPLETION: 'Summary completion', SUMMARY_COMPLETION_DRAG_DROP: 'Summary completion (word list)',
    SHORT_ANSWER: 'Short answer', TABLE_COMPLETION: 'Table completion', FLOW_CHART_COMPLETION: 'Flow chart completion', DIAGRAM_LABELLING: 'Diagram labelling',
    MATCHING_HEADINGS: 'Matching headings', MATCHING_INFORMATION: 'Matching information', MATCHING_FEATURES: 'Matching features', MATCHING_SENTENCE_ENDINGS: 'Matching sentence endings', PLAN_MAP_LABELLING: 'Plan / map labelling'
  },
  uz: {
    TRUE_FALSE_NOT_GIVEN: 'True / False / Not Given', YES_NO_NOT_GIVEN: 'Yes / No / Not Given', MULTIPLE_CHOICE: 'Bir javobli test', MULTIPLE_ANSWER: 'Bir nechta javobli test',
    NOTE_COMPLETION: 'Qaydlarni to‘ldirish', SENTENCE_COMPLETION: 'Gapni to‘ldirish', SUMMARY_COMPLETION: 'Xulosani to‘ldirish', SUMMARY_COMPLETION_DRAG_DROP: 'Xulosani to‘ldirish (so‘zlar ro‘yxati)',
    SHORT_ANSWER: 'Qisqa javob', TABLE_COMPLETION: 'Jadvalni to‘ldirish', FLOW_CHART_COMPLETION: 'Sxemani to‘ldirish', DIAGRAM_LABELLING: 'Diagrammani belgilash',
    MATCHING_HEADINGS: 'Sarlavhalarni moslash', MATCHING_INFORMATION: 'Ma’lumotni moslash', MATCHING_FEATURES: 'Belgilarni moslash', MATCHING_SENTENCE_ENDINGS: 'Gap oxirlarini moslash', PLAN_MAP_LABELLING: 'Reja / xaritani belgilash'
  },
  ru: {
    TRUE_FALSE_NOT_GIVEN: 'True / False / Not Given', YES_NO_NOT_GIVEN: 'Yes / No / Not Given', MULTIPLE_CHOICE: 'Выбор ответа', MULTIPLE_ANSWER: 'Несколько ответов',
    NOTE_COMPLETION: 'Заполнение заметок', SENTENCE_COMPLETION: 'Завершение предложений', SUMMARY_COMPLETION: 'Заполнение резюме', SUMMARY_COMPLETION_DRAG_DROP: 'Заполнение резюме (список слов)',
    SHORT_ANSWER: 'Краткий ответ', TABLE_COMPLETION: 'Заполнение таблицы', FLOW_CHART_COMPLETION: 'Заполнение схемы', DIAGRAM_LABELLING: 'Подписи к диаграмме',
    MATCHING_HEADINGS: 'Подбор заголовков', MATCHING_INFORMATION: 'Сопоставление информации', MATCHING_FEATURES: 'Сопоставление признаков', MATCHING_SENTENCE_ENDINGS: 'Окончания предложений', PLAN_MAP_LABELLING: 'Подписи к плану / карте'
  }
}
export const typeLabel = (l: Locale, t: string) => TYPES[l][t] ?? TYPES.en[t] ?? t
const CRITERIA: Record<Locale, Record<string, string>> = {
  en: { taskAchievement: 'Task achievement', organisation: 'Organisation', vocabulary: 'Vocabulary', grammar: 'Grammar', fluency: 'Fluency', pronunciation: 'Pronunciation' },
  uz: { taskAchievement: 'Topshiriqni bajarish', organisation: 'Tuzilish', vocabulary: 'Lug‘at', grammar: 'Grammatika', fluency: 'Ravonlik', pronunciation: 'Talaffuz' },
  ru: { taskAchievement: 'Выполнение задачи', organisation: 'Структура', vocabulary: 'Лексика', grammar: 'Грамматика', fluency: 'Беглость', pronunciation: 'Произношение' }
}
export const criterionLabel = (l: Locale, k: string) => CRITERIA[l][k] ?? CRITERIA.en[k] ?? k

export const levelText = (l: Locale, cefr: string) => (cefr === 'A2' || cefr === 'A1' ? ({ en: 'below B1', uz: 'B1 dan past', ru: 'ниже B1' })[l] : cefr)

const days = (l: Locale, n: number) => (l === 'ru' ? `${n} ${ruPlural(n, 'день', 'дня', 'дней')}` : l === 'uz' ? `${n} kun` : `${n} ${n === 1 ? 'day' : 'days'}`)
const credits = (l: Locale, n: number) => (l === 'ru' ? `${n} ${ruPlural(n, 'кредит', 'кредита', 'кредитов')}` : l === 'uz' ? `${n} kredit` : `${n} ${n === 1 ? 'credit' : 'credits'}`)
const markingCredits = (l: Locale, n: number) => (l === 'ru' ? `${n} ${ruPlural(n, 'кредит', 'кредита', 'кредитов')} на проверку` : l === 'uz' ? `${n} ta baholash krediti` : `${n} marking ${n === 1 ? 'credit' : 'credits'}`)
const aiReviews = (l: Locale, n: number) => (l === 'ru' ? `${n} ${ruPlural(n, 'AI-разбор', 'AI-разбора', 'AI-разборов')}` : l === 'uz' ? `${n} ta AI tahlil` : `${n} AI ${n === 1 ? 'review' : 'reviews'}`)

export interface Offer { code: string, text: string }

/** A result as the exam writes it: an IELTS band ("6.5") or a Multilevel score ("51/75"). */
const resultText = (value: number, band: boolean) => (band ? Number(value).toFixed(1) : `${value}/75`)

export const MSG = {
  open: { en: 'Open Mockmee', uz: 'Mockmee’ni ochish', ru: 'Открыть Mockmee' },

  marked: (l: Locale, skill: string, score: number, cefr: string, band = false) => ({
    en: `✅ <b>Your ${skillName(l, skill)} is marked</b>\n${band ? 'Band' : 'Score'}: <b>${resultText(score, band)}</b> (${levelText(l, cefr)}). The examiner's feedback is waiting for you.`,
    uz: `✅ <b>${skillName(l, skill)} bo‘limingiz baholandi</b>\n${band ? 'Band' : 'Ball'}: <b>${resultText(score, band)}</b> (${levelText(l, cefr)}). Imtihon oluvchining izohi sizni kutmoqda.`,
    ru: `✅ <b>${skillName(l, skill)}: работа проверена</b>\n${band ? 'Band' : 'Балл'}: <b>${resultText(score, band)}</b> (${levelText(l, cefr)}). Комментарий экзаменатора уже ждёт вас.`
  })[l],
  markedButton: { en: 'See the feedback', uz: 'Izohni ko‘rish', ru: 'Смотреть отзыв' },

  aiReview: (l: Locale, skill: string, score: number, cefr: string, band = false) => ({
    en: `✨ <b>Your AI feedback is ready</b>\nEstimated ${skillName(l, skill)} ${band ? 'band' : 'score'}: <b>${resultText(score, band)}</b> (${levelText(l, cefr)}), with corrections for each ${skill === 'SPEAKING' ? 'part' : 'task'}.`,
    uz: `✨ <b>AI tahlilingiz tayyor</b>\nTaxminiy ${skillName(l, skill)} ${band ? 'bandi' : 'bali'}: <b>${resultText(score, band)}</b> (${levelText(l, cefr)}), har bir ${skill === 'SPEAKING' ? 'qism' : 'topshiriq'} bo‘yicha tuzatishlar bilan.`,
    ru: `✨ <b>AI-разбор готов</b>\nПримерный ${band ? 'band' : 'балл'} (${skillName(l, skill)}): <b>${resultText(score, band)}</b> (${levelText(l, cefr)}), с исправлениями по каждой ${skill === 'SPEAKING' ? 'части' : 'задаче'}.`
  })[l],
  aiReviewButton: { en: 'Read it', uz: 'O‘qish', ru: 'Читать' },

  toMark: (l: Locale, name: string, skill: string) => ({
    en: `📝 <b>${name}</b> handed in ${skillName(l, skill)} for you to mark.`,
    uz: `📝 <b>${name}</b> ${skillName(l, skill)} bo‘limini baholashingiz uchun topshirdi.`,
    ru: `📝 <b>${name}</b> сдал(а) ${skillName(l, skill)} вам на проверку.`
  })[l],
  toMarkWaiting: (l: Locale, n: number) => ({
    en: `⏰ <b>${n} ${n === 1 ? 'script has' : 'scripts have'} waited over two days</b> for your mark. Your students are waiting for their feedback.`,
    uz: `⏰ <b>${n} ta ish ikki kundan beri</b> bahoingizni kutmoqda. O‘quvchilaringiz izohingizni kutishyapti.`,
    ru: `⏰ <b>Работ, ждущих проверки больше двух дней: ${n}</b>. Ученики ждут вашего отзыва.`
  })[l],
  toMarkButton: { en: 'Mark it', uz: 'Baholash', ru: 'Проверить' },

  inviteReward: (l: Locale, n: number) => ({
    en: `🎁 <b>+${credits(l, n)}</b>\nA friend you invited finished their first test. Use credits to open Premium tests.`,
    uz: `🎁 <b>+${credits(l, n)}</b>\nSiz taklif qilgan do‘stingiz birinchi testini tugatdi. Kreditlar bilan Premium testlarni oching.`,
    ru: `🎁 <b>+${credits(l, n)}</b>\nПриглашённый вами друг прошёл первый тест. Открывайте Premium-тесты за кредиты.`
  })[l],
  inviteRewardButton: { en: 'See my credits', uz: 'Kreditlarim', ru: 'Мои кредиты' },

  offerLine: (l: Locale, o: Offer | null) => (o
    ? ({ en: `\nUse code <b>${o.code}</b> for ${o.text}.`, uz: `\n<b>${o.code}</b> kodi bilan: ${o.text}.`, ru: `\nКод <b>${o.code}</b>: ${o.text}.` })[l]
    : ''),
  premiumEnding: (l: Locale, endsAt: Date, offer: Offer | null) => ({
    en: `⏳ <b>Your Premium ends on ${dayText(l, endsAt)}</b>\nExtend it to keep every test and every explanation.`,
    uz: `⏳ <b>Premium obunangiz ${dayText(l, endsAt)} kuni tugaydi</b>\nBarcha testlar va izohlar qolishi uchun uni uzaytiring.`,
    ru: `⏳ <b>Premium заканчивается: ${dayText(l, endsAt)}</b>\nПродлите его, чтобы сохранить доступ ко всем тестам и объяснениям.`
  })[l] + MSG.offerLine(l, offer),
  premiumEndingButton: { en: 'Extend Premium', uz: 'Premiumni uzaytirish', ru: 'Продлить Premium' },
  premiumEnded: (l: Locale, offer: Offer | null) => ({
    en: 'Your Premium has ended. Your results are kept, and the free tests are still yours.',
    uz: 'Premium obunangiz tugadi. Natijalaringiz saqlanadi, bepul testlar esa doim siz uchun ochiq.',
    ru: 'Premium закончился. Ваши результаты сохранены, а бесплатные тесты по-прежнему доступны.'
  })[l] + MSG.offerLine(l, offer),
  premiumEndedButton: { en: 'Get Premium again', uz: 'Premiumni qayta olish', ru: 'Снова оформить Premium' },

  planToday: {
    en: '🍀 <b>Good luck in your exam today!</b>\nRead each task carefully, keep an eye on the time, and say a little more than you think you need to. You have prepared for this.',
    uz: '🍀 <b>Bugungi imtihoningizda omad!</b>\nHar bir topshiriqni diqqat bilan o‘qing, vaqtni kuzatib boring va kerak deb o‘ylaganingizdan biroz ko‘proq gapiring. Siz bunga tayyorlandingiz.',
    ru: '🍀 <b>Удачи на экзамене сегодня!</b>\nВнимательно читайте каждое задание, следите за временем и говорите чуть больше, чем кажется нужным. Вы к этому готовились.'
  },
  planMilestone: (l: Locale, n: number) => ({
    en: `📅 <b>${days(l, n)} to your exam</b>`,
    uz: `📅 <b>Imtihoningizgacha ${days(l, n)} qoldi</b>`,
    ru: `📅 <b>До экзамена ${ruPlural(n, 'остался', 'осталось', 'осталось')} ${days(l, n)}</b>`
  })[l],
  planNudge: (l: Locale, n: number) => ({
    en: `👋 <b>Time for a little practice?</b>\n${days(l, n)} to your exam, and a short session today keeps you on track.`,
    uz: `👋 <b>Biroz mashq qilamizmi?</b>\nImtihoningizgacha ${days(l, n)} qoldi, bugungi qisqa mashg‘ulot sizni yo‘lda ushlab turadi.`,
    ru: `👋 <b>Немного практики?</b>\nДо экзамена ${days(l, n)}, и короткое занятие сегодня поможет не сбиться с курса.`
  })[l],
  planWeek: (l: Locale, done: number, aim: number) => ({
    en: `\nThis week: ${done} of ${aim} practice days.`,
    uz: `\nShu hafta: ${aim} mashq kunidan ${done} tasi.`,
    ru: `\nНа этой неделе: ${done} из ${aim} дней практики.`
  })[l],
  planNext: (l: Locale, label: string) => ({ en: `\nNext: <b>${label}</b>`, uz: `\nKeyingisi: <b>${label}</b>`, ru: `\nДальше: <b>${label}</b>` })[l],
  planStart: { en: 'Start now', uz: 'Hozir boshlash', ru: 'Начать' },
  planSee: { en: 'See my plan', uz: 'Rejamni ko‘rish', ru: 'Мой план' },
  /** A goal of the weekly plan, as the bot names it. */
  goalSection: (l: Locale, skill: string) => ({ en: `A whole ${skillName(l, skill)} section`, uz: `To‘liq ${skillName(l, skill)} bo‘limi`, ru: `Целый раздел: ${skillName(l, skill)}` })[l],
  goalPractise: (l: Locale, skill: string, what: string) => ({ en: `Practise ${skillName(l, skill)}: ${what}`, uz: `${skillName(l, skill)} mashqi: ${what}`, ru: `Практика (${skillName(l, skill)}): ${what}` })[l],

  liveOpen: (l: Locale, title: string, endsAt: Date) => ({
    en: `🏆 <b>${escapeHtml(title)} is live</b>\nSit it by ${dayText(l, endsAt, true)}: Listening and Reading are ranked on one leaderboard. Your first try of each counts.`,
    uz: `🏆 <b>${escapeHtml(title)} boshlandi</b>\n${dayText(l, endsAt, true)} gacha topshiring: Tinglash va O‘qish bitta reytingda baholanadi. Har biridan birinchi urinishingiz hisoblanadi.`,
    ru: `🏆 <b>${escapeHtml(title)} уже идёт</b>\nПройдите до ${dayText(l, endsAt, true)}: Аудирование и Чтение идут в общий рейтинг. Засчитывается первая попытка в каждом разделе.`
  })[l],
  liveOpenButton: { en: 'Take part', uz: 'Qatnashish', ru: 'Участвовать' },
  liveSoon: (l: Locale, title: string, startsAt: Date, endsAt: Date) => ({
    en: `📣 <b>${escapeHtml(title)}</b>\nA live mock opens ${dayText(l, startsAt, true)} and runs until ${dayText(l, endsAt, true)}. Everyone sits the same test; Listening and Reading are ranked on one leaderboard. Your first try of each counts.`,
    uz: `📣 <b>${escapeHtml(title)}</b>\nJonli mock ${dayText(l, startsAt, true)} ochiladi va ${dayText(l, endsAt, true)} gacha davom etadi. Hamma bir xil testni topshiradi; Tinglash va O‘qish bitta reytingda baholanadi. Har biridan birinchi urinishingiz hisoblanadi.`,
    ru: `📣 <b>${escapeHtml(title)}</b>\nЖивой мок откроется ${dayText(l, startsAt, true)} и продлится до ${dayText(l, endsAt, true)}. Все проходят один и тот же тест; Аудирование и Чтение идут в общий рейтинг. Засчитывается первая попытка в каждом разделе.`
  })[l],
  liveSoonButton: { en: 'See the details', uz: 'Batafsil', ru: 'Подробнее' },
  /** The channel's results post: the top of the board. */
  liveBoard: (l: Locale, title: string, top: { rank: number, name: string, total: number }[], participants: number) => {
    const medal = (r: number) => (['🥇', '🥈', '🥉'][r - 1] ?? `${r}.`)
    const lines = top.map(r => `${medal(r.rank)} ${escapeHtml(r.name)} — <b>${r.total}</b>`).join('\n')
    return ({
      en: `🏁 <b>${escapeHtml(title)}: the results</b>\n${participants} took part. The top ${top.length}, Listening and Reading out of 150:\n\n${lines}\n\nWell done, everyone!`,
      uz: `🏁 <b>${escapeHtml(title)}: natijalar</b>\n${participants} kishi qatnashdi. Eng yaxshi ${top.length} natija, Tinglash va O‘qish, 150 balldan:\n\n${lines}\n\nBarchaga rahmat!`,
      ru: `🏁 <b>${escapeHtml(title)}: итоги</b>\nУчастников: ${participants}. Лучшие ${top.length}, Аудирование и Чтение из 150:\n\n${lines}\n\nСпасибо всем!`
    })[l]
  },
  liveOver: (l: Locale, title: string, rank: number, of: number, total: number) => ({
    en: `🏁 <b>${escapeHtml(title)} is over</b>\nYou placed <b>${rank}${rank % 100 >= 11 && rank % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[rank % 10] ?? 'th'}</b> of ${of}, with ${total} points. Thanks for taking part!`,
    uz: `🏁 <b>${escapeHtml(title)} yakunlandi</b>\n${of} kishi orasida <b>${rank}-o‘rin</b>, ${total} ball. Qatnashganingiz uchun rahmat!`,
    ru: `🏁 <b>${escapeHtml(title)} завершён</b>\nВы заняли <b>${rank}-е место</b> из ${of}, набрав ${total} ${ruPlural(total, 'балл', 'балла', 'баллов')}. Спасибо за участие!`
  })[l],
  liveOverButton: { en: 'See the leaderboard', uz: 'Reytingni ko‘rish', ru: 'Смотреть рейтинг' },

  newWork: (l: Locale, group: string, what: string, due: Date | null, note: string | null) => ({
    en: `📚 <b>New work from ${escapeHtml(group)}</b>\n${what}.${due ? `\nDue ${dayText(l, due, true)}.` : ''}`,
    uz: `📚 <b>${escapeHtml(group)} guruhidan yangi vazifa</b>\n${what}.${due ? `\nMuddat: ${dayText(l, due, true)}.` : ''}`,
    ru: `📚 <b>Новое задание от группы ${escapeHtml(group)}</b>\n${what}.${due ? `\nСрок: ${dayText(l, due, true)}.` : ''}`
  })[l] + (note ? `\n\n${escapeHtml(note)}` : ''),
  /** "Reading Part 2 of <test>" */
  workWhat: (l: Locale, skill: string, part: number | null, test: string) => {
    const s = `${skillName(l, skill)}${part ? ` (${partName(l, skill, part)})` : ''}`
    return ({ en: `${s} of ${escapeHtml(test)}`, uz: `${escapeHtml(test)}: ${s}`, ru: `${escapeHtml(test)}: ${s}` })[l]
  },
  /** Several pieces of work: up to three named, then how many more. */
  workList: (l: Locale, pieces: { kind?: string, skill: string | null, partNumber: number | null, test: { title: string } | null, title?: string | null }[]) => {
    const named = pieces.slice(0, 3).map(p => ((p.kind && p.kind !== 'TEST') || !p.skill
      ? `${({ TASK: { en: 'Task', uz: 'Topshiriq', ru: 'Задание' }, EXERCISE: { en: 'Quiz', uz: 'Test-mashq', ru: 'Тест' }, DECK: { en: 'Vocabulary', uz: 'Lug‘at', ru: 'Словарь' }, GRAMMAR: { en: 'Grammar', uz: 'Grammatika', ru: 'Грамматика' }, DICTATION: { en: 'Dictation', uz: 'Diktant', ru: 'Диктант' } } as Record<string, Record<Locale, string>>)[p.kind ?? 'TASK']?.[l] ?? ''}: ${escapeHtml(p.title ?? '')}`
      : MSG.workWhat(l, p.skill, p.partNumber, p.test?.title ?? '')))
    const more = pieces.length - named.length
    return named.join('; ') + (more > 0 ? ({ en: ` and ${more} more`, uz: ` va yana ${more} ta`, ru: ` и ещё ${more}` })[l] : '')
  },
  start: { en: 'Start', uz: 'Boshlash', ru: 'Начать' },
  /**
   * To the teacher once homework is due: who has not handed it in (all of it), numbered, the ones who
   * did some of it marked. At most 40 names, then how many more.
   */
  missedWork: (l: Locale, group: string, what: string, due: Date, total: number, missing: { name: string, done: number, of: number }[]) => {
    const head = ({
      en: `📋 <b>Homework not done: ${missing.length} of ${total}</b>\n${escapeHtml(group)} · ${what}\nIt was due ${dayText(l, due, true)}.`,
      uz: `📋 <b>Vazifa bajarilmadi: ${total} tadan ${missing.length} tasi</b>\n${escapeHtml(group)} · ${what}\nMuddat ${dayText(l, due, true)} edi.`,
      ru: `📋 <b>Домашнее задание не сдали: ${missing.length} из ${total}</b>\n${escapeHtml(group)} · ${what}\nСрок был ${dayText(l, due, true)}.`
    })[l]
    const part = (m: { done: number, of: number }) => (m.done > 0
      ? ({ en: ` — did ${m.done} of ${m.of}`, uz: ` — ${m.of} tadan ${m.done} tasini bajardi`, ru: ` — сделал(а) ${m.done} из ${m.of}` })[l]
      : '')
    const shown = missing.slice(0, 40).map((m, i) => `${i + 1}. ${escapeHtml(m.name)}${part(m)}`)
    const more = missing.length - shown.length
    return `${head}\n\n${shown.join('\n')}${more > 0 ? ({ en: `\n…and ${more} more`, uz: `\n…va yana ${more} kishi`, ru: `\n…и ещё ${more}` })[l] : ''}`
  },
  openClass: { en: 'Open the class', uz: 'Guruhni ochish', ru: 'Открыть группу' },
  /** Class work due within a day that the student has not handed in. */
  workDue: (l: Locale, group: string, what: string, due: Date) => ({
    en: `⏰ <b>Due soon: ${what}</b>
From ${escapeHtml(group)}. Hand it in by ${dayText(l, due, true)}.`,
    uz: `⏰ <b>Muddat yaqin: ${what}</b>
${escapeHtml(group)} guruhidan. ${dayText(l, due, true)} gacha topshiring.`,
    ru: `⏰ <b>Скоро срок: ${what}</b>
От группы ${escapeHtml(group)}. Сдайте до ${dayText(l, due, true)}.`
  })[l],
  /** A task handed in for a group was marked (by the teacher, or by the AI alone). */
  taskMarked: (l: Locale, task: string, mark: string, group: string) => ({
    en: `✅ <b>Your work was marked: ${escapeHtml(task)}</b>\n${escapeHtml(group)} · <b>${escapeHtml(mark)}</b>. See the feedback.`,
    uz: `✅ <b>Ishingiz baholandi: ${escapeHtml(task)}</b>\n${escapeHtml(group)} · <b>${escapeHtml(mark)}</b>. Izohlarni ko‘ring.`,
    ru: `✅ <b>Ваша работа оценена: ${escapeHtml(task)}</b>\n${escapeHtml(group)} · <b>${escapeHtml(mark)}</b>. Посмотрите отзыв.`
  })[l],
  /** The teacher returned a hand-in to be done again. */
  taskReturned: (l: Locale, task: string, group: string, comment: string | null) => ({
    en: `↩️ <b>Please redo: ${escapeHtml(task)}</b>\n${escapeHtml(group)}. Your teacher returned your work.`,
    uz: `↩️ <b>Qayta bajaring: ${escapeHtml(task)}</b>\n${escapeHtml(group)}. Ustozingiz ishingizni qaytardi.`,
    ru: `↩️ <b>Переделайте: ${escapeHtml(task)}</b>\n${escapeHtml(group)}. Учитель вернул вашу работу.`
  })[l] + (comment ? `\n\n${escapeHtml(comment)}` : ''),
  /** A teacher marked a written response in a course quiz. */
  writtenMarked: (l: Locale, quiz: string, score: number, spoken = false) => ({
    en: `✅ <b>Your teacher marked your ${spoken ? 'spoken' : 'written'} answer</b>
${escapeHtml(quiz)}: <b>${score}/100</b>. See the comments.`,
    uz: `✅ <b>O‘qituvchingiz ${spoken ? 'ovozli' : 'yozma'} javobingizni baholadi</b>
${escapeHtml(quiz)}: <b>${score}/100</b>. Izohlarni ko‘ring.`,
    ru: `✅ <b>Учитель оценил ваш ${spoken ? 'устный' : 'письменный'} ответ</b>
${escapeHtml(quiz)}: <b>${score}/100</b>. Посмотрите комментарии.`
  })[l],
  /** An online class (Google Meet) was set for a class or a course the student is in. */
  lessonScheduled: (l: Locale, title: string, where: string, at: Date) => ({
    en: `📹 <b>Online class: ${escapeHtml(title)}</b>\n${escapeHtml(where)} · ${dayText(l, at, true)} (Tashkent time), on Google Meet.`,
    uz: `📹 <b>Onlayn dars: ${escapeHtml(title)}</b>\n${escapeHtml(where)} · ${dayText(l, at, true)} (Toshkent vaqti), Google Meet’da.`,
    ru: `📹 <b>Онлайн-урок: ${escapeHtml(title)}</b>\n${escapeHtml(where)} · ${dayText(l, at, true)} (по Ташкенту), в Google Meet.`
  })[l],
  lessonMoved: (l: Locale, title: string, at: Date) => ({
    en: `🕒 <b>${escapeHtml(title)}</b> has moved: now ${dayText(l, at, true)} (Tashkent time).`,
    uz: `🕒 <b>${escapeHtml(title)}</b> ko‘chirildi: endi ${dayText(l, at, true)} (Toshkent vaqti).`,
    ru: `🕒 <b>${escapeHtml(title)}</b> перенесён: теперь ${dayText(l, at, true)} (по Ташкенту).`
  })[l],
  lessonCancelled: (l: Locale, title: string, at: Date) => ({
    en: `❌ <b>${escapeHtml(title)}</b> on ${dayText(l, at, true)} is cancelled.`,
    uz: `❌ ${dayText(l, at, true)}dagi <b>${escapeHtml(title)}</b> bekor qilindi.`,
    ru: `❌ <b>${escapeHtml(title)}</b> (${dayText(l, at, true)}) отменён.`
  })[l],
  lessonSoon: (l: Locale, title: string, minutes: number) => ({
    en: `⏰ <b>${escapeHtml(title)}</b> starts in ${minutes} minutes on Google Meet.`,
    uz: `⏰ <b>${escapeHtml(title)}</b> ${minutes} daqiqadan keyin Google Meet’da boshlanadi.`,
    ru: `⏰ <b>${escapeHtml(title)}</b> начнётся через ${minutes} мин. в Google Meet.`
  })[l],
  lessonJoin: { en: 'Open the class', uz: 'Darsni ochish', ru: 'Открыть урок' },

  centreRequest: (l: Locale, name: string, city: string | null, students: number | null) => ({
    en: `🏫 <b>A learning centre wants to join</b>\n${escapeHtml(name)}${city ? `, ${escapeHtml(city)}` : ''}${students ? ` · about ${students} students` : ''}`,
    uz: `🏫 <b>O‘quv markazi qo‘shilmoqchi</b>\n${escapeHtml(name)}${city ? `, ${escapeHtml(city)}` : ''}${students ? ` · taxminan ${students} o‘quvchi` : ''}`,
    ru: `🏫 <b>Учебный центр хочет подключиться</b>\n${escapeHtml(name)}${city ? `, ${escapeHtml(city)}` : ''}${students ? ` · около ${students} учеников` : ''}`
  })[l],
  centreRequestButton: { en: 'Review it', uz: 'Ko‘rib chiqish', ru: 'Рассмотреть' },
  centreApproved: (l: Locale, name: string) => ({
    en: `🎉 <b>${escapeHtml(name)} is on Mockmee</b>\nYour centre is open: make groups, share their join links and set work.`,
    uz: `🎉 <b>${escapeHtml(name)} Mockmee’ga qo‘shildi</b>\nMarkazingiz ochildi: guruhlar yarating, qo‘shilish havolalarini ulashing va vazifalar bering.`,
    ru: `🎉 <b>${escapeHtml(name)} теперь на Mockmee</b>\nВаш центр открыт: создавайте группы, делитесь ссылками для вступления и давайте задания.`
  })[l],
  centreApprovedButton: { en: 'Open my centre', uz: 'Markazimni ochish', ru: 'Открыть мой центр' },
  centreRejected: (l: Locale, name: string) => ({
    en: `<b>About ${escapeHtml(name)}</b>\nWe could not open your centre this time. Write to us on Telegram and we will help.`,
    uz: `<b>${escapeHtml(name)} haqida</b>\nBu safar markazingizni ocha olmadik. Telegramda bizga yozing, yordam beramiz.`,
    ru: `<b>О центре ${escapeHtml(name)}</b>\nВ этот раз мы не смогли открыть ваш центр. Напишите нам в Telegram, и мы поможем.`
  })[l],

  gift: (l: Locale, credit: number, ai: number, marking = 0) => {
    const parts = [credit > 0 ? credits(l, credit) : null, ai > 0 ? aiReviews(l, ai) : null, marking > 0 ? markingCredits(l, marking) : null].filter(Boolean).join(({ en: ' and ', uz: ' va ', ru: ' и ' })[l])
    return ({ en: `🎁 <b>A gift from Mockmee</b>\nYou received ${parts}.`, uz: `🎁 <b>Mockmee’dan sovg‘a</b>\nSizga ${parts} berildi.`, ru: `🎁 <b>Подарок от Mockmee</b>\nВы получили: ${parts}.` })[l]
  },

  botConnectedFromSite: {
    en: '✅ <b>You are connected</b>\nThis is where you will hear the moment your Writing or Speaking is marked, when your AI feedback is ready, and when an invite earns you credits.',
    uz: '✅ <b>Ulandingiz</b>\nYozish yoki Gapirish bo‘limingiz baholanganda, AI tahlil tayyor bo‘lganda va taklif sizga kredit keltirganda shu yerda xabar olasiz.',
    ru: '✅ <b>Вы подключены</b>\nЗдесь вы узнаете, когда проверят ваше Письмо или Говорение, когда будет готов AI-разбор и когда приглашение принесёт вам кредиты.'
  },
  botConnected: {
    en: '✅ <b>You are connected</b>\nYou will hear here when your work is marked, your AI feedback is ready, or an invite earns you credits.',
    uz: '✅ <b>Ulandingiz</b>\nIshingiz baholanganda, AI tahlil tayyor bo‘lganda yoki taklif kredit keltirganda shu yerda xabar olasiz.',
    ru: '✅ <b>Вы подключены</b>\nЗдесь вы узнаете, когда работа проверена, готов AI-разбор или приглашение принесло кредиты.'
  },
  botWelcome: {
    en: '👋 <b>Welcome to Mockmee</b>\nFree CEFR Multilevel mock tests, checked instantly. Sign in with Telegram on the site and your results will come here.',
    uz: '👋 <b>Mockmee’ga xush kelibsiz</b>\nBepul CEFR Multilevel mock testlari, darhol tekshiriladi. Saytga Telegram orqali kiring, natijalaringiz shu yerga keladi.',
    ru: '👋 <b>Добро пожаловать в Mockmee</b>\nБесплатные пробные тесты CEFR Multilevel с мгновенной проверкой. Войдите на сайт через Telegram, и результаты будут приходить сюда.'
  },
  botSignIn: { en: 'Sign in with Telegram', uz: 'Telegram orqali kirish', ru: 'Войти через Telegram' },
  botMergeOffer: {
    en: 'This Telegram already has its own Mockmee account. Combine it with the account you came from, so everything is in one place?',
    uz: 'Bu Telegramning o‘z Mockmee hisobi bor. Hammasi bir joyda bo‘lishi uchun uni siz kelgan hisob bilan birlashtiramizmi?',
    ru: 'У этого Telegram уже есть свой аккаунт Mockmee. Объединить его с аккаунтом, из которого вы пришли, чтобы всё было в одном месте?'
  },
  botMergeButton: { en: 'Combine my accounts', uz: 'Hisoblarni birlashtirish', ru: 'Объединить аккаунты' },
  botOther: {
    en: 'I send you news about your tests: marking, AI feedback and credits. Everything else is on the site.',
    uz: 'Men sizga testlaringiz haqida xabar beraman: baholash, AI tahlil va kreditlar. Qolgan hammasi saytda.',
    ru: 'Я присылаю новости о ваших тестах: проверка, AI-разборы и кредиты. Всё остальное — на сайте.'
  },

  shareText: (l: Locale, skill: string, score: number, cefr: string, band = false) => ({
    en: `I scored ${band ? `band ${resultText(score, true)}` : `${score}/75`} (${levelText(l, cefr)}) in ${band ? 'IELTS' : 'Multilevel'} ${skillName(l, skill)}. Can you beat it? Practise free:`,
    uz: `${band ? 'IELTS' : 'Multilevel'} ${skillName(l, skill)} bo‘limida ${band ? `${resultText(score, true)} band` : `${score}/75 ball`} (${levelText(l, cefr)}) oldim. Undan yuqori ola olasizmi? Bepul mashq qiling:`,
    ru: `Я набрал(а) ${band ? `band ${resultText(score, true)}` : `${score}/75`} (${levelText(l, cefr)}) в ${band ? 'IELTS' : 'Multilevel'}, раздел «${skillName(l, skill)}». Сможете лучше? Тренируйтесь бесплатно:`
  })[l],

  inactivityWarning: (l: Locale, daysLeft: number) => ({
    en: `⚠️ <b>Your Mockmee account will be deleted in ${days(l, daysLeft)}</b>\nYou have not been active for over 3 weeks. Open Mockmee and sign in within ${days(l, daysLeft)} — otherwise your account, test attempts, and all saved data will be permanently removed.`,
    uz: `⚠️ <b>Mockmee hisobingiz ${days(l, daysLeft)}dan keyin o‘chiriladi</b>\n3 haftadan ortiq vaqt davomida faol bo‘lmadingiz. ${days(l, daysLeft)} ichida Mockmee’ga kiring — aks holda hisobingiz, test urinishlaringiz va barcha saqlangan ma’lumotlaringiz butunlay o‘chiriladi.`,
    ru: `⚠️ <b>Ваш аккаунт Mockmee будет удалён через ${days(l, daysLeft)}</b>\nВы не заходили больше 3 недель. Войдите в Mockmee в течение ${days(l, daysLeft)} — иначе ваш аккаунт, все попытки и сохранённые данные будут безвозвратно удалены.`
  })[l],
  inactivityWarningButton: { en: 'Keep my account', uz: 'Hisobimni saqlab qolish', ru: 'Сохранить аккаунт' },

  inactivityPurged: (l: Locale) => ({
    en: '🗑️ <b>Your Mockmee account has been removed</b>\nBecause your account was inactive for more than a month, your account, test attempts, and saved data have been deleted. You can always sign in again to start fresh.',
    uz: '🗑️ <b>Mockmee hisobingiz o‘chirildi</b>\nBir oydan ortiq faol bo‘lmaganingiz sababli hisobingiz, test urinishlaringiz va saqlangan ma’lumotlaringiz o‘chirildi. Istalgan vaqtda qaytadan kirib boshlashingiz mumkin.',
    ru: '🗑️ <b>Ваш аккаунт Mockmee удалён</b>\nИз-за неактивности более месяца ваш аккаунт, попытки и сохранённые данные были удалены. Вы всегда можете зарегистрироваться снова и начать заново.'
  })[l],
  inactivityPurgedButton: { en: 'Open Mockmee', uz: 'Mockmee’ni ochish', ru: 'Открыть Mockmee' }
}
