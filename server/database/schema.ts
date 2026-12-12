import { relations, sql } from 'drizzle-orm'
import type { TalkFeedback } from '../../shared/utils/talk'
import {
  pgTable, pgEnum, uuid, text, integer, boolean, serial,
  timestamp, date, jsonb, real, index, uniqueIndex, primaryKey, type AnyPgColumn
} from 'drizzle-orm/pg-core'

// ---------- Enums ----------
/** student; teacher (has classes, runs mock sessions); admin. center_owner is no longer given (learning centres were removed). */
export const userRole = pgEnum('user_role', ['student', 'teacher', 'center_owner', 'admin'])

// ---------- users ----------
export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  // Google accounts have an email; Telegram accounts may have only a Telegram id.
  email: text('email').unique(),
  telegramId: text('telegram_id').unique(),
  telegramUsername: text('telegram_username'),
  /** Telegram messages from the bot: marking done, AI feedback ready, an invite paid off. */
  telegramNotify: boolean('telegram_notify').notNull().default(true),
  /** Emails with the same messages when Telegram cannot reach them (Google accounts have an email). */
  emailNotify: boolean('email_notify').notNull().default(true),
  /** Pressed Start in the bot (and has not blocked it since): the bot can always write to them. */
  telegramBotJoined: boolean('telegram_bot_joined').notNull().default(false),
  /** The interface language they chose (en, uz, ru): the bot writes to them in it. */
  locale: text('locale'),
  /** Extra AI reviews an admin gave, used after the regular allowance runs out. */
  aiBonusReviews: integer('ai_bonus_reviews').notNull().default(0),
  // referrals: the code in this user's invite link, and who invited them
  referralCode: text('referral_code').unique(),
  referredById: uuid('referred_by_id').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  name: text('name'),
  avatarUrl: text('avatar_url'),
  role: userRole('role').notNull().default('student'),
  banned: boolean('banned').notNull().default(false),
  // onboarding
  currentLevel: text('current_level'), // A1..C1
  learningDuration: text('learning_duration'), // '<6m' | '6-12m' | '1-2y' | '2y+'
  targetLevel: text('target_level'), // A1..C1
  targetScore: integer('target_score'), // 0..75
  /** The exam they prepare for (IELTS | MULTILEVEL): the catalogue opens on it. */
  exam: text('exam'),
  /** IELTS: the overall band they aim for. */
  targetBand: real('target_band'),
  /** The day of the user's real exam (Tashkent date): a countdown, a weekly plan and reminders. */
  examDate: date('exam_date', { mode: 'string' }),
  /** The last day the bot sent a study plan reminder, so it writes at most once a day. */
  planRemindedOn: date('plan_reminded_on', { mode: 'string' }),
  onboarded: boolean('onboarded').notNull().default(false),
  /** XP a day the student aims for (10 casual, 30 regular, 50 serious, 100 intense). */
  dailyGoal: integer('daily_goal').notNull().default(30),
  /** Made for a walk-in candidate of a mock session: it signs in only at their seat (mock-sessions.ts). */
  mockOnly: boolean('mock_only').notNull().default(false),
  /** Last authenticated activity on the site (throttled updates); used to detect 30+ day inactivity. */
  lastActiveAt: timestamp('last_active_at', { withTimezone: true }),
  /** When the pre-purge Telegram warning was sent for inactivity; cleared on return. */
  inactivityWarnedAt: timestamp('inactivity_warned_at', { withTimezone: true }),
  /** Live Speaking: when they agreed to the community guidelines (asked once, before the first room). */
  speakingGuidelinesAt: timestamp('speaking_guidelines_at', { withTimezone: true }),
  /** Live Speaking: kept out of rooms, matches and the daily wall until then (a moderator's decision). */
  speakingBannedUntil: timestamp('speaking_banned_until', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
})

// ---------- auth: device sessions (refresh tokens) ----------
export const sessions = pgTable('sessions', {
  id: uuid('id').primaryKey().defaultRandom(), // = refresh-token sid
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  userAgent: text('user_agent'),
  deviceLabel: text('device_label'),
  ipAddress: text('ip_address'),
  fcmToken: text('fcm_token'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull()
}, t => [index('sessions_user_idx').on(t.userId)])

// ---------- auth: access-token blacklist ----------
export const revokedTokens = pgTable('revoked_tokens', {
  jti: text('jti').primaryKey(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull()
})

// ---------- tests ----------
// The same structure as the erp-lms IELTS addon (IeltsTest … IeltsQuestionItem), without the
// centre, so a test file moves between the two unchanged. Values are upper case, as there:
// status DRAFT | PUBLISHED, skill LISTENING | READING | WRITING | SPEAKING.

const created = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
const updated = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date())

export const tests = pgTable('tests', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** The address of the test's public page, /tests/<slug>. */
  slug: text('slug').notNull().unique(),
  title: text('title').notNull(),
  description: text('description'),
  mode: text('mode').notNull().default('PRACTICE'), // PRACTICE | MOCK
  status: text('status').notNull().default('DRAFT'),
  category: text('category'), // AUTHENTIC | CAMBRIDGE | PRE_TEST | CUSTOM
  /** The exam and its kind: MULTILEVEL, or ACADEMIC | GENERAL_TRAINING for IELTS (examOfModule). */
  module: text('module').notNull().default('MULTILEVEL'),
  source: text('source'),
  /** FREE: anyone can sit it. PREMIUM: its page is public, sitting it needs an active plan. */
  access: text('access').notNull().default('FREE'),
  /** PUBLIC: platform catalogue & SEO. PRIVATE: isolated to teacherId, selected classes/students, and admins. */
  visibility: text('visibility').notNull().default('PUBLIC'),
  /** Owning teacher for private teacher-created tests (null = platform test). */
  teacherId: uuid('teacher_id').references(() => users.id, { onDelete: 'cascade' }),
  createdById: uuid('created_by_id').references(() => users.id, { onDelete: 'set null' }),
  publishedAt: timestamp('published_at', { withTimezone: true }),
  /** Non-null when pinned; pinned tests are shown first (most recently pinned at the top). */
  pinnedAt: timestamp('pinned_at', { withTimezone: true }),
  /**
   * Its place in the catalogue, as an admin arranged it (1 first). Null until it is arranged: those
   * come first (pinned, then by the numbers in the title), so a new test shows at the top.
   */
  sortOrder: integer('sort_order'),
  /** A PREDICTION test: the month of the real exam it predicts (YYYY-MM). Always premium. */
  predictionMonth: text('prediction_month'),
  createdAt: created(),
  updatedAt: updated()
}, t => [
  index('tests_status_idx').on(t.status),
  index('tests_teacher_idx').on(t.teacherId),
  index('tests_visibility_status_idx').on(t.visibility, t.status),
  index('tests_pinned_idx').on(t.pinnedAt)
])

export const sections = pgTable('sections', {
  id: uuid('id').primaryKey().defaultRandom(),
  testId: uuid('test_id').notNull().references(() => tests.id, { onDelete: 'cascade' }),
  skill: text('skill').notNull(),
  position: integer('position').notNull().default(1),
  title: text('title'),
  instructions: text('instructions'),
  durationSeconds: integer('duration_seconds'),
  /** Listening: the full recording, played through the whole section. */
  audioRef: text('audio_ref'),
  /** Listening: the full recording's timed transcript (WebVTT), when the parts have no recording of their own. */
  transcriptRef: text('transcript_ref'),
  /** Listening: the last whole-recording job (transcribe, find the parts, explain) and how far it got. */
  transcriptJob: jsonb('transcript_job'),
  settings: jsonb('settings').notNull().default({}),
  createdAt: created(),
  updatedAt: updated()
}, t => [uniqueIndex('sections_test_skill_uq').on(t.testId, t.skill)])

export const parts = pgTable('parts', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** IELTS | MULTILEVEL: the exam whose tests it goes into (its numbering follows that exam). */
  exam: text('exam').notNull().default('MULTILEVEL'),
  skill: text('skill').notNull(), // LISTENING | READING
  partNumber: integer('part_number').notNull(),
  title: text('title'),
  passage: text('passage'),
  audioRef: text('audio_ref'),
  transcriptRef: text('transcript_ref'),
  difficulty: text('difficulty'),
  timeLimitMinutes: integer('time_limit_minutes'),
  isActive: boolean('is_active').notNull().default(true),
  /** Owning teacher for private teacher-created parts (null = platform library). */
  teacherId: uuid('teacher_id').references(() => users.id, { onDelete: 'cascade' }),
  createdById: uuid('created_by_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: created(),
  updatedAt: updated()
}, t => [index('parts_teacher_idx').on(t.teacherId)])

export const questionGroups = pgTable('question_groups', {
  id: uuid('id').primaryKey().defaultRandom(),
  partId: uuid('part_id').notNull().references(() => parts.id, { onDelete: 'cascade' }),
  position: integer('position').notNull().default(1),
  /** One of the task types in server/utils/answers.ts (NOTE_COMPLETION, MATCHING_HEADINGS …). */
  type: text('type').notNull(),
  instruction: text('instruction'),
  /** Shared text with the gaps in it (notes, drag-and-drop summary), as HTML. */
  context: text('context'),
  /** { options: [{key, text}], headings: [{key, text}], table: {headers, rows}, image, lead }. */
  content: jsonb('content').notNull().default({}),
  explanation: text('explanation'),
  createdAt: created(),
  updatedAt: updated()
}, t => [index('question_groups_part_idx').on(t.partId, t.position)])

export const questionItems = pgTable('question_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  groupId: uuid('group_id').notNull().references(() => questionGroups.id, { onDelete: 'cascade' }),
  number: integer('number').notNull(),
  position: integer('position').notNull().default(1),
  prompt: text('prompt'),
  /** Never sent before the answers are in. */
  acceptedAnswers: text('accepted_answers').array().notNull().default([]),
  explanation: text('explanation'),
  evidence: text('evidence'),
  points: integer('points').notNull().default(1),
  createdAt: created(),
  updatedAt: updated()
}, t => [index('question_items_group_idx').on(t.groupId)])

export const writingTasks = pgTable('writing_tasks', {
  id: uuid('id').primaryKey().defaultRandom(),
  exam: text('exam').notNull().default('MULTILEVEL'),
  /** Multilevel: 1 = Task 1.1, 2 = Task 1.2, 3 = Task 2. IELTS: 1 = Task 1, 2 = Task 2. */
  taskNumber: integer('task_number').notNull(),
  module: text('module'),
  title: text('title'),
  prompt: text('prompt').notNull(),
  imageRef: text('image_ref'),
  minWords: integer('min_words'),
  suggestedMinutes: integer('suggested_minutes'),
  /** Owning teacher for private teacher-created tasks (null = platform library). */
  teacherId: uuid('teacher_id').references(() => users.id, { onDelete: 'cascade' }),
  createdById: uuid('created_by_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: created(),
  updatedAt: updated()
}, t => [index('writing_tasks_teacher_idx').on(t.teacherId)])

export const speakingParts = pgTable('speaking_parts', {
  id: uuid('id').primaryKey().defaultRandom(),
  exam: text('exam').notNull().default('MULTILEVEL'),
  /** Multilevel: 1 = Part 1.1, 2 = Part 1.2, 3 = Part 2, 4 = Part 3. IELTS: Part 1, 2 and 3. */
  partNumber: integer('part_number').notNull(),
  title: text('title'),
  cueCard: text('cue_card'),
  /** Multilevel picture tasks (Part 1.2, Part 2). */
  imageRef: text('image_ref'),
  /** The examiner reading the card or statement (a long turn), recorded or imported; none: generated once. */
  audioRef: text('audio_ref'),
  /** A model answer to the long turn, shown after the attempt; the AI review uses it instead of writing one. */
  sampleAnswer: text('sample_answer'),
  prepSeconds: integer('prep_seconds'),
  speakSeconds: integer('speak_seconds'),
  /** Owning teacher for private teacher-created speaking parts (null = platform library). */
  teacherId: uuid('teacher_id').references(() => users.id, { onDelete: 'cascade' }),
  createdById: uuid('created_by_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: created(),
  updatedAt: updated()
}, t => [index('speaking_parts_teacher_idx').on(t.teacherId)])

export const speakingQuestions = pgTable('speaking_questions', {
  id: uuid('id').primaryKey().defaultRandom(),
  partId: uuid('part_id').notNull().references(() => speakingParts.id, { onDelete: 'cascade' }),
  text: text('text').notNull(),
  position: integer('position').notNull().default(1),
  /** The examiner asking it, recorded or imported; none: generated once (examiner-voice.ts). */
  audioRef: text('audio_ref'),
  /** A model answer, shown after the attempt; the AI review uses it instead of writing one. */
  sampleAnswer: text('sample_answer'),
  createdAt: created(),
  updatedAt: updated()
}, t => [index('speaking_questions_part_idx').on(t.partId)])

export const sectionItems = pgTable('section_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  sectionId: uuid('section_id').notNull().references(() => sections.id, { onDelete: 'cascade' }),
  position: integer('position').notNull().default(1),
  partId: uuid('part_id').references(() => parts.id, { onDelete: 'cascade' }),
  writingTaskId: uuid('writing_task_id').references(() => writingTasks.id, { onDelete: 'cascade' }),
  speakingPartId: uuid('speaking_part_id').references(() => speakingParts.id, { onDelete: 'cascade' }),
  /**
   * Listening: where this part is in the section's full recording, in seconds. Kept here, not on the
   * part, since a part can be in several tests. SUGGESTED (found by the AI) until a teacher CONFIRMS it;
   * only a confirmed part can be played on its own.
   */
  audioStart: real('audio_start'),
  audioEnd: real('audio_end'),
  cutStatus: text('cut_status'),
  createdAt: created()
}, t => [index('section_items_section_idx').on(t.sectionId, t.position)])

// ---------- live mocks ----------
// A test everyone sits in the same window (a weekend, say), ranked on one leaderboard. A draft test
// stays hidden until the window opens and joins the library when it closes.
export const liveMocks = pgTable('live_mocks', {
  id: uuid('id').primaryKey().defaultRandom(),
  testId: uuid('test_id').notNull().references(() => tests.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
  endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
  /** When the bot told everyone it started, and when it told each participant their place. */
  announcedAt: timestamp('announced_at', { withTimezone: true }),
  resultsSentAt: timestamp('results_sent_at', { withTimezone: true }),
  /** The Telegram channels it is posted to (telegram_channels ids, or 'default' for TELEGRAM_CHANNEL); null: those of its exam. */
  channelIds: text('channel_ids').array(),
  /** IELTS | MULTILEVEL: its test's exam. Mocks of one exam never overlap; the two exams run side by side. */
  exam: text('exam').notNull().default('MULTILEVEL'),
  createdById: uuid('created_by_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: created()
}, t => [index('live_mocks_window_idx').on(t.startsAt, t.endsAt)])

// The Telegram channels the bot posts live mocks to, besides TELEGRAM_CHANNEL: one an exam (or both),
// each in its own language. The bot must be an admin of each that can post messages.
export const telegramChannels = pgTable('telegram_channels', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** @username or the numeric id (-100…). */
  chat: text('chat').notNull().unique(),
  title: text('title').notNull(),
  url: text('url'),
  /** IELTS | MULTILEVEL; null: both. */
  exam: text('exam'),
  locale: text('locale').notNull().default('uz'),
  createdAt: created()
})

// ---------- broadcasts: news and updates sent to users by Telegram and/or email (admins) ----------
export const broadcasts = pgTable('broadcasts', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** The message in each language written ({ uz, ru, en }); each user gets theirs, else the first written. */
  texts: jsonb('texts').notNull().default({}),
  imageUrl: text('image_url'),
  buttonText: text('button_text'),
  buttonUrl: text('button_url'),
  /** Who it goes to: { role: ALL | STUDENTS | TEACHERS, exam: ANY | IELTS | MULTILEVEL, locale: ANY | uz | ru | en }. */
  audience: jsonb('audience').notNull().default({}),
  /** Telegram channels it was also posted to (telegram_channels ids, or 'default'). */
  channelIds: text('channel_ids').array(),
  /** How it goes: TELEGRAM, EMAIL, or BOTH (Telegram, and email to those the bot cannot reach). */
  via: text('via').notNull().default('TELEGRAM'),
  /** SENDING | DONE */
  status: text('status').notNull().default('SENDING'),
  /** Telegram: readers, delivered, refused. */
  total: integer('total').notNull().default(0),
  sent: integer('sent').notNull().default(0),
  failed: integer('failed').notNull().default(0),
  /** Email: recipients, sent, refused. */
  emailTotal: integer('email_total').notNull().default(0),
  emailSent: integer('email_sent').notNull().default(0),
  emailFailed: integer('email_failed').notNull().default(0),
  createdById: uuid('created_by_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: created(),
  finishedAt: timestamp('finished_at', { withTimezone: true })
}, t => [index('broadcasts_created_idx').on(t.createdAt)])

// ---------- attempts (signed-in users only; a guest's answers are checked and never stored) ----------
export const attempts = pgTable('attempts', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  testId: uuid('test_id').references(() => tests.id, { onDelete: 'set null' }),
  sectionId: uuid('section_id').references(() => sections.id, { onDelete: 'set null' }),
  /** The skill this attempt was (one section at a time). */
  skill: text('skill').notNull(),
  /** Set when one part was practised on its own (Listening/Reading part, Writing task, Speaking part). */
  partNumber: integer('part_number'),
  mode: text('mode').notNull().default('PRACTICE'),
  status: text('status').notNull().default('SUBMITTED'), // SUBMITTED (waiting for the student's teacher) | SAVED (Writing or Speaking with nobody to mark it: the AI check only, until sent to a teacher) | GRADED
  startedAt: timestamp('started_at', { withTimezone: true }),
  submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().defaultNow(),
  gradedAt: timestamp('graded_at', { withTimezone: true }),
  /** Listening and Reading: right answers out of the questions. */
  correct: integer('correct'),
  total: integer('total'),
  /** The exam it was (IELTS | MULTILEVEL), so results read on the right scale. */
  exam: text('exam').notNull().default('MULTILEVEL'),
  /** Multilevel: the scaled score, 0–75. IELTS: the band, 0–9 in halves. And the CEFR level. */
  score: integer('score'),
  band: real('band'),
  cefrLevel: text('cefr_level'),
  examinerId: uuid('examiner_id').references(() => users.id, { onDelete: 'set null' }),
  feedback: text('feedback'),
  /** Set on a user's first whole section of each skill sat during a live mock: it counts there. */
  liveMockId: uuid('live_mock_id').references(() => liveMocks.id, { onDelete: 'set null' }),
  /** What the exam page saw while it was sat (away from the page, full screen left, pasting): see integrity.ts. */
  integrity: jsonb('integrity'),
  /** Why it looks wrong (AWAY, PASTE, FAST, PARALLEL, DEVICES); null when nothing did. */
  integrityFlags: text('integrity_flags').array(),
  /** FLAGGED (to look at) | CLEARED | WARNED | DISQUALIFIED (off a live mock's board); null: nothing to look at. */
  integrityStatus: text('integrity_status'),
  integrityNote: text('integrity_note'),
  integrityReviewedAt: timestamp('integrity_reviewed_at', { withTimezone: true }),
  integrityReviewedById: uuid('integrity_reviewed_by_id').references(() => users.id, { onDelete: 'set null' }),
  /** Sat at a mock session's seat: whose seat it was. */
  mockCandidateId: uuid('mock_candidate_id').references((): AnyPgColumn => mockCandidates.id, { onDelete: 'set null' }),
  /** When the candidate's teachers were reminded that this script still waits for a mark. */
  markRemindedAt: timestamp('mark_reminded_at', { withTimezone: true }),
  createdAt: created(),
  updatedAt: updated()
}, t => [index('attempts_integrity_idx').on(t.integrityStatus, t.submittedAt),
  index('attempts_user_idx').on(t.userId, t.submittedAt), index('attempts_status_idx').on(t.status), index('attempts_submitted_idx').on(t.submittedAt),
  uniqueIndex('attempts_live_mock_uq').on(t.liveMockId, t.userId, t.skill).where(sql`${t.liveMockId} is not null`)
])

export const answers = pgTable('answers', {
  id: uuid('id').primaryKey().defaultRandom(),
  attemptId: uuid('attempt_id').notNull().references(() => attempts.id, { onDelete: 'cascade' }),
  itemId: uuid('item_id').notNull().references(() => questionItems.id, { onDelete: 'cascade' }),
  response: text('response'),
  isCorrect: boolean('is_correct'),
  createdAt: created()
}, t => [uniqueIndex('answers_attempt_item_uq').on(t.attemptId, t.itemId)])

export const essays = pgTable('essays', {
  id: uuid('id').primaryKey().defaultRandom(),
  attemptId: uuid('attempt_id').notNull().references(() => attempts.id, { onDelete: 'cascade' }),
  taskId: uuid('task_id').notNull().references(() => writingTasks.id, { onDelete: 'cascade' }),
  text: text('text').notNull().default(''),
  wordCount: integer('word_count').notNull().default(0),
  feedback: text('feedback'),
  /** When the writer chose to show it, unnamed, as a sample on the task's public page; null: not shown. */
  sharedAt: timestamp('shared_at', { withTimezone: true }),
  /** When an admin took it off the public page (it stays the writer's). */
  hiddenAt: timestamp('hidden_at', { withTimezone: true }),
  createdAt: created(),
  updatedAt: updated()
}, t => [uniqueIndex('essays_attempt_task_uq').on(t.attemptId, t.taskId), index('essays_shared_idx').on(t.taskId, t.sharedAt)])

/**
 * One recorded answer: Part 1.1 and 1.2 are answered question by question (`position` is the
 * question's place in the part, from 0), Part 2 and Part 3 in one turn (position 0).
 */
export const speakingResponses = pgTable('speaking_responses', {
  id: uuid('id').primaryKey().defaultRandom(),
  attemptId: uuid('attempt_id').notNull().references(() => attempts.id, { onDelete: 'cascade' }),
  partId: uuid('part_id').notNull().references(() => speakingParts.id, { onDelete: 'cascade' }),
  position: integer('position').notNull().default(0),
  audioRef: text('audio_ref').notNull(),
  durationSeconds: integer('duration_seconds'),
  createdAt: created()
}, t => [uniqueIndex('speaking_responses_attempt_part_position_uq').on(t.attemptId, t.partId, t.position)])

// ---------- teachers' classes ----------
/**
 * A teacher's class: students join it with its code (/join/<code>); the teacher sets it work
 * (assignments), sees each student's results and marks their Writing and Speaking. Classes are free,
 * with no limit on students.
 */
export const classGroups = pgTable('class_groups', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  /** Group exam track: IELTS | MULTILEVEL (CEFR). Assignments filter tests by this exam. */
  exam: text('exam').notNull().default('MULTILEVEL'),
  /** Optional level/exam label shown on Teacher Panel cards (e.g. A2, B1, B2, C1, IELTS). */
  level: text('level'),
  description: text('description'),
  /** The teacher it belongs to: they made it, and their classes go with their account. */
  teacherId: uuid('teacher_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  /** Students join with /join/<code>. */
  joinCode: text('join_code').notNull().unique(),
  archived: boolean('archived').notNull().default(false),
  createdAt: created()
}, t => [index('class_groups_teacher_idx').on(t.teacherId)])

export const classMembers = pgTable('class_members', {
  groupId: uuid('group_id').notNull().references(() => classGroups.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow()
}, t => [primaryKey({ columns: [t.groupId, t.userId] }), index('class_members_user_idx').on(t.userId)])

/** Private teacher tests shared with specific class groups. */
export const testGroups = pgTable('test_groups', {
  testId: uuid('test_id').notNull().references(() => tests.id, { onDelete: 'cascade' }),
  groupId: uuid('group_id').notNull().references(() => classGroups.id, { onDelete: 'cascade' }),
  assignedAt: timestamp('assigned_at', { withTimezone: true }).defaultNow().notNull()
}, t => [primaryKey({ columns: [t.testId, t.groupId] }), index('test_groups_group_idx').on(t.groupId)])

/** Private teacher tests shared directly with individual students. */
export const testStudents = pgTable('test_students', {
  testId: uuid('test_id').notNull().references(() => tests.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  assignedAt: timestamp('assigned_at', { withTimezone: true }).defaultNow().notNull()
}, t => [primaryKey({ columns: [t.testId, t.userId] }), index('test_students_user_idx').on(t.userId)])

/** A section of a test (or one part of it) a group is asked to sit; done once a member hands it in after it was set. */
export const assignments = pgTable('assignments', {
  id: uuid('id').primaryKey().defaultRandom(),
  groupId: uuid('group_id').notNull().references(() => classGroups.id, { onDelete: 'cascade' }),
  /** The first test piece's test, skill and part (kept for older readers); null when it has no test piece. */
  testId: uuid('test_id').references(() => tests.id, { onDelete: 'cascade' }),
  skill: text('skill'),
  partNumber: integer('part_number'),
  note: text('note'),
  dueAt: timestamp('due_at', { withTimezone: true }),
  /** When the students who had not handed it in were reminded that it is due soon (once). */
  dueRemindedAt: timestamp('due_reminded_at', { withTimezone: true }),
  /** When the teacher was sent who had not handed it in after it was due (once). */
  missedReportedAt: timestamp('missed_reported_at', { withTimezone: true }),
  createdById: uuid('created_by_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: created()
}, t => [index('assignments_group_idx').on(t.groupId, t.createdAt)])

/**
 * What an assignment asks for, piece by piece: a whole skill of a test, or one of its parts, from any
 * of the tests the teacher may set (e.g. Listening Part 2 of one test and Reading of another). A
 * student has handed the assignment in once every piece is done. The assignment's own test, skill
 * and part are its first piece, kept for older readers.
 */
export const assignmentPieces = pgTable('assignment_pieces', {
  id: uuid('id').primaryKey().defaultRandom(),
  assignmentId: uuid('assignment_id').notNull().references(() => assignments.id, { onDelete: 'cascade' }),
  position: integer('position').notNull().default(1),
  /** TEST (a skill or part of a test) | TASK (one of the teacher's tasks) | EXERCISE (a course quiz) | DECK | GRAMMAR | DICTATION. */
  kind: text('kind').notNull().default('TEST'),
  testId: uuid('test_id').references(() => tests.id, { onDelete: 'cascade' }),
  skill: text('skill'),
  partNumber: integer('part_number'),
  taskId: uuid('task_id').references(() => teacherTasks.id, { onDelete: 'cascade' }),
  exerciseId: uuid('exercise_id').references(() => lessonExercises.id, { onDelete: 'cascade' }),
  /** DECK: a vocabulary deck (shared/utils/authoring.ts). */
  deckId: uuid('deck_id').references((): AnyPgColumn => vocabDecks.id, { onDelete: 'cascade' }),
  /** GRAMMAR: a grammar topic. */
  grammarTopicId: uuid('grammar_topic_id').references((): AnyPgColumn => grammarTopics.id, { onDelete: 'cascade' }),
  /** DICTATION: a dictation (shared/utils/dictation.ts). */
  dictationId: uuid('dictation_id').references((): AnyPgColumn => dictations.id, { onDelete: 'cascade' })
}, t => [
  index('assignment_pieces_assignment_idx').on(t.assignmentId, t.position),
  index('assignment_pieces_test_idx').on(t.testId),
  index('assignment_pieces_task_idx').on(t.taskId),
  index('assignment_pieces_exercise_idx').on(t.exerciseId),
  index('assignment_pieces_deck_idx').on(t.deckId),
  index('assignment_pieces_grammar_idx').on(t.grammarTopicId),
  index('assignment_pieces_dictation_idx').on(t.dictationId)
])

/**
 * A task in a teacher's bank (shared/utils/tasks.ts): instructions and attachments, what students hand
 * in (text, voice, files) and how it is marked (who, against what, on which scale, what they see).
 */
export const teacherTasks = pgTable('teacher_tasks', {
  id: uuid('id').primaryKey().defaultRandom(),
  teacherId: uuid('teacher_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  /** IELTS | MULTILEVEL, or null for any group. */
  exam: text('exam'),
  title: text('title').notNull(),
  /** Sanitized rich text. */
  instructions: text('instructions'),
  attachments: jsonb('attachments').notNull().default([]),
  response: jsonb('response').notNull(),
  marking: jsonb('marking').notNull(),
  archived: boolean('archived').notNull().default(false),
  createdAt: created(),
  updatedAt: updated()
}, t => [index('teacher_tasks_teacher_idx').on(t.teacherId, t.updatedAt)])

/**
 * A student's hand-in of a task set as a piece of work: what they wrote, recorded and uploaded, the
 * AI's review, and the teacher's mark. Each new hand-in (after a return, or a resubmission) is a new row.
 */
export const taskSubmissions = pgTable('task_submissions', {
  id: uuid('id').primaryKey().defaultRandom(),
  pieceId: uuid('piece_id').notNull().references(() => assignmentPieces.id, { onDelete: 'cascade' }),
  taskId: uuid('task_id').notNull().references(() => teacherTasks.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  attemptNumber: integer('attempt_number').notNull().default(1),
  text: text('text'),
  recordings: jsonb('recordings').notNull().default([]),
  files: jsonb('files').notNull().default([]),
  /** SUBMITTED | MARKING | AI_MARKED | MARKED | RETURNED | AI_FAILED */
  status: text('status').notNull().default('SUBMITTED'),
  ai: jsonb('ai'),
  aiPercent: integer('ai_percent'),
  teacherPercent: integer('teacher_percent'),
  teacherComment: text('teacher_comment'),
  markedById: uuid('marked_by_id').references(() => users.id, { onDelete: 'set null' }),
  markedAt: timestamp('marked_at', { withTimezone: true }),
  /** The mark that counts (0..100): the teacher's, or the AI's when the AI alone marks. */
  finalPercent: integer('final_percent'),
  late: boolean('late').notNull().default(false),
  submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().defaultNow(),
  createdAt: created(),
  updatedAt: updated()
}, t => [
  index('task_submissions_piece_user_idx').on(t.pieceId, t.userId, t.submittedAt),
  index('task_submissions_task_idx').on(t.taskId),
  index('task_submissions_status_idx').on(t.status, t.submittedAt)
])

// ---------- relations ----------
// ---------- Billing ----------
// What is sold: time with Premium (the whole library and every explanation) and marking credits
// (one Writing or Speaking section marked by an examiner). A plan can carry both.

export const plans = pgTable('plans', {
  id: uuid('id').primaryKey().defaultRandom(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  description: text('description'),
  /** In so'm. */
  priceUzs: integer('price_uzs').notNull(),
  /** Days of Premium it gives (0 for a pack of credits only). */
  durationDays: integer('duration_days').notNull().default(0),
  /** Marking credits it gives. */
  credits: integer('credits').notNull().default(0),
  /** Shown as the one to choose. */
  featured: boolean('featured').notNull().default(false),
  active: boolean('active').notNull().default(true),
  position: integer('position').notNull().default(1),
  createdAt: created(),
  updatedAt: updated()
})

export const orders = pgTable('orders', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** The order's number: Click's merchant_trans_id and merchant_prepare_id. */
  number: serial('number').notNull().unique(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  planId: uuid('plan_id').references(() => plans.id, { onDelete: 'set null' }),
  /** The plan as it was sold, so later price changes do not rewrite history. */
  planName: text('plan_name').notNull(),
  amountUzs: integer('amount_uzs').notNull(),
  durationDays: integer('duration_days').notNull().default(0),
  credits: integer('credits').notNull().default(0),
  /** click | manual (sold privately, granted by an admin) */
  provider: text('provider').notNull(),
  status: text('status').notNull().default('PENDING'), // PENDING | PAID | CANCELLED
  clickTransId: text('click_trans_id'),
  clickPaydocId: text('click_paydoc_id'),
  note: text('note'),
  grantedById: uuid('granted_by_id').references(() => users.id, { onDelete: 'set null' }),
  /** A test pack bought: its tests open for good when the order is paid. */
  packId: uuid('pack_id').references((): AnyPgColumn => packs.id, { onDelete: 'set null' }),
  /** A promo code taken off the price (amountUzs is what is paid, after it). */
  promoCodeId: uuid('promo_code_id').references((): AnyPgColumn => promoCodes.id, { onDelete: 'set null' }),
  discountUzs: integer('discount_uzs').notNull().default(0),
  paidAt: timestamp('paid_at', { withTimezone: true }),
  createdAt: created(),
  updatedAt: updated()
}, t => [index('orders_user_idx').on(t.userId, t.createdAt), index('orders_status_idx').on(t.status)])

/** A stretch of Premium. Buying while one runs starts the next where it ends. */
export const subscriptions = pgTable('subscriptions', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  orderId: uuid('order_id').references(() => orders.id, { onDelete: 'set null' }),
  startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
  endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
  /** Told in Telegram that it is about to end, and that it has ended (once each). */
  remindedBeforeAt: timestamp('reminded_before_at', { withTimezone: true }),
  remindedAfterAt: timestamp('reminded_after_at', { withTimezone: true }),
  createdAt: created()
}, t => [index('subscriptions_user_idx').on(t.userId, t.endsAt)])

// ---------- promo codes ----------
/**
 * A code that takes a percentage or an amount off a plan, or gives days of Premium by itself.
 * Each user can use a code once; a code can be limited to some plans, a number of uses and a date.
 */
export const promoCodes = pgTable('promo_codes', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** Stored in capitals; typed in any case. */
  code: text('code').notNull().unique(),
  kind: text('kind').notNull(), // PERCENT | AMOUNT | DAYS
  /** Percent off (1–100), so'm off, or days of Premium. */
  value: integer('value').notNull(),
  /** Plan codes it applies to; empty for every plan (PERCENT and AMOUNT). */
  planCodes: jsonb('plan_codes').$type<string[]>().notNull().default([]),
  maxUses: integer('max_uses'),
  uses: integer('uses').notNull().default(0),
  endsAt: timestamp('ends_at', { withTimezone: true }),
  active: boolean('active').notNull().default(true),
  note: text('note'),
  createdById: uuid('created_by_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: created()
})

export const promoRedemptions = pgTable('promo_redemptions', {
  id: uuid('id').primaryKey().defaultRandom(),
  promoCodeId: uuid('promo_code_id').notNull().references(() => promoCodes.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  orderId: uuid('order_id').references(() => orders.id, { onDelete: 'set null' }),
  createdAt: created()
}, t => [uniqueIndex('promo_redemptions_once_uq').on(t.promoCodeId, t.userId)])

/** Marking credits in and out; the balance is their sum. */
export const creditTransactions = pgTable('credit_transactions', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  delta: integer('delta').notNull(),
  reason: text('reason').notNull(), // PURCHASE | GRANT | MARKING | REFUND
  orderId: uuid('order_id').references(() => orders.id, { onDelete: 'set null' }),
  attemptId: uuid('attempt_id').references(() => attempts.id, { onDelete: 'set null' }),
  createdAt: created()
}, t => [index('credit_transactions_user_idx').on(t.userId)])

// ---------- rewards: credits that open premium tests ----------
// Earned by inviting friends and joining the Telegram channel, spent to open a premium test for
// good. Separate from the marking credits above, which buy an examiner's time.
export const rewardTransactions = pgTable('reward_transactions', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  delta: integer('delta').notNull(),
  reason: text('reason').notNull(), // REFERRAL | WELCOME | TELEGRAM_CHANNEL | TELEGRAM_CHANNEL_IELTS | UNLOCK | GRANT
  /** REFERRAL: the friend whose first test earned it. */
  referredUserId: uuid('referred_user_id').references(() => users.id, { onDelete: 'set null' }),
  /** UNLOCK: the test it opened. */
  testId: uuid('test_id').references(() => tests.id, { onDelete: 'set null' }),
  createdAt: created()
}, t => [
  index('reward_transactions_user_idx').on(t.userId),
  // Each friend earns their inviter once; the welcome and each Telegram channel are once per user.
  uniqueIndex('reward_transactions_referral_uq').on(t.referredUserId).where(sql`reason = 'REFERRAL'`),
  uniqueIndex('reward_transactions_once_uq').on(t.userId, t.reason).where(sql`reason in ('WELCOME', 'TELEGRAM_CHANNEL', 'TELEGRAM_CHANNEL_IELTS')`)
])

// ---------- AI feedback on Writing ----------
// An instant estimate while (or instead of) waiting for an examiner: a score out of 75, each
// task's criteria, and corrections. Made from a saved attempt or from essays written in practice.
export const aiReviews = pgTable('ai_reviews', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** The language the comments are written in (en, uz, ru); corrections stay in English. */
  locale: text('locale'),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  /** The saved attempt it is for; null for practice that was not handed in. */
  attemptId: uuid('attempt_id').references(() => attempts.id, { onDelete: 'cascade' }).unique(),
  testId: uuid('test_id').references(() => tests.id, { onDelete: 'set null' }),
  skill: text('skill').notNull().default('WRITING'),
  status: text('status').notNull().default('PENDING'), // PENDING | DONE | FAILED
  /** Came with a paid marking or was asked for by an examiner: not counted in the user's allowance. */
  free: boolean('free').notNull().default(false),
  /** What was assessed: each task's prompt and the candidate's text. */
  input: jsonb('input').notNull(),
  result: jsonb('result'),
  score: integer('score'),
  /** IELTS: the band the AI gave. */
  band: real('band'),
  cefrLevel: text('cefr_level'),
  model: text('model'),
  inputTokens: integer('input_tokens'),
  outputTokens: integer('output_tokens'),
  error: text('error'),
  createdAt: created(),
  completedAt: timestamp('completed_at', { withTimezone: true })
}, t => [index('ai_reviews_user_idx').on(t.userId, t.createdAt)])

// ---------- test packs ----------
/**
 * A bundle of tests sold once (say, ten authentic IELTS Academic tests): paying opens each of them
 * for good, as an unlocked test, whatever happens to Premium.
 */
export const packs = pgTable('packs', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: text('slug').notNull().unique(),
  title: text('title').notNull(),
  description: text('description'),
  exam: text('exam').notNull().default('IELTS'),
  /** In so'm; `oldPriceUzs` is shown struck through beside it. */
  priceUzs: integer('price_uzs').notNull(),
  oldPriceUzs: integer('old_price_uzs'),
  coverUrl: text('cover_url'),
  featured: boolean('featured').notNull().default(false),
  active: boolean('active').notNull().default(true),
  position: integer('position').notNull().default(1),
  createdAt: created(),
  updatedAt: updated()
})

export const packTests = pgTable('pack_tests', {
  packId: uuid('pack_id').notNull().references(() => packs.id, { onDelete: 'cascade' }),
  testId: uuid('test_id').notNull().references(() => tests.id, { onDelete: 'cascade' }),
  position: integer('position').notNull().default(1)
}, t => [primaryKey({ columns: [t.packId, t.testId] }), index('pack_tests_test_idx').on(t.testId)])

// Single parts in a pack (a Reading passage, a Writing task), beside its whole tests.
export const packParts = pgTable('pack_parts', {
  packId: uuid('pack_id').notNull().references(() => packs.id, { onDelete: 'cascade' }),
  sectionItemId: uuid('section_item_id').notNull().references(() => sectionItems.id, { onDelete: 'cascade' }),
  position: integer('position').notNull().default(1)
}, t => [primaryKey({ columns: [t.packId, t.sectionItemId] }), index('pack_parts_item_idx').on(t.sectionItemId)])

/** Single parts of premium tests a user bought in a pack: theirs for good, the rest of the test not. */
export const partUnlocks = pgTable('part_unlocks', {
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  sectionItemId: uuid('section_item_id').notNull().references(() => sectionItems.id, { onDelete: 'cascade' }),
  createdAt: created()
}, t => [primaryKey({ columns: [t.userId, t.sectionItemId] })])

// ---------- Mock sessions: a teacher runs a mock on their own computers ----------
// Candidates (its students, or walk-ins registered at the desk) are checked in by the invigilator,
// who gives each a seat code; the code signs them in at a room computer for that session only.
// The invigilator opens sections for the room, watches the board, marks Writing and Speaking, and
// announces the results as a report page. See server/utils/mock-sessions.ts.

export const mockSessions = pgTable('mock_sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** The teacher who runs it. */
  ownerId: uuid('owner_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  testId: uuid('test_id').notNull().references(() => tests.id, { onDelete: 'restrict' }),
  opensAt: timestamp('opens_at', { withTimezone: true }).notNull(),
  closesAt: timestamp('closes_at', { withTimezone: true }).notNull(),
  room: text('room'),
  capacity: integer('capacity'),
  /** The fee a walk-in pays at the desk, in so'm (shown on the board; collected by the teacher). */
  priceUzs: integer('price_uzs'),
  /** Bands are kept from candidates until announced. */
  holdResults: boolean('hold_results').notNull().default(true),
  /** ACTIVE | ARCHIVED */
  status: text('status').notNull().default('ACTIVE'),
  createdAt: created(),
  updatedAt: updated()
}, t => [index('mock_sessions_owner_idx').on(t.ownerId, t.opensAt)])

export const mockCandidates = pgTable('mock_candidates', {
  id: uuid('id').primaryKey().defaultRandom(),
  sessionId: uuid('session_id').notNull().references(() => mockSessions.id, { onDelete: 'cascade' }),
  /** The account they sit as: their own (a student of the teacher's classes) or one made for a walk-in (users.mock_only). */
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  external: boolean('external').notNull().default(false),
  fullName: text('full_name').notNull(),
  phone: text('phone'),
  documentNo: text('document_no'),
  /** Paid at the desk: so'm, CASH or CARD, when. */
  paidUzs: integer('paid_uzs'),
  paymentMethod: text('payment_method'),
  paidAt: timestamp('paid_at', { withTimezone: true }),
  /** Identity seen; the seat code then lets them in, once, while the session runs. */
  checkedInAt: timestamp('checked_in_at', { withTimezone: true }),
  seatCode: text('seat_code'),
  seatedAt: timestamp('seated_at', { withTimezone: true }),
  /** The sign-in the seat code made, ended when they leave the seat or are checked in again. */
  seatSessionId: uuid('seat_session_id'),
  /** Sections the invigilator opened for them (LISTENING, READING, WRITING). */
  unlockedSkills: text('unlocked_skills').array().notNull().default([]),
  /** What their exam page reports as it goes: the section open on screen, and what it saw (integrity.ts). */
  live: jsonb('live'),
  /** Marks given on the board: Writing (over the AI's estimate) and Speaking (held face to face). */
  marks: jsonb('marks').notNull().default({}),
  releasedAt: timestamp('released_at', { withTimezone: true }),
  reportToken: text('report_token').unique(),
  createdAt: created()
}, t => [uniqueIndex('mock_candidates_session_user_uq').on(t.sessionId, t.userId), index('mock_candidates_code_idx').on(t.seatCode)])

/** Mock credits: one is spent when a candidate is first checked in. A teacher's. */
export const mockCreditTransactions = pgTable('mock_credit_transactions', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  delta: integer('delta').notNull(),
  /** GRANT (bought) | CHECK_IN | REFUND (a candidate removed before sitting) */
  reason: text('reason').notNull(),
  candidateId: uuid('candidate_id').references(() => mockCandidates.id, { onDelete: 'set null' }),
  note: text('note'),
  createdById: uuid('created_by_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: created()
}, t => [index('mock_credit_user_idx').on(t.userId)])

// ---------- Google: a teacher's Calendar, for Meet links ----------
/**
 * A teacher's Google account connected for Calendar (google-calendar.ts): Mockmee makes a Calendar
 * event with a Google Meet link for each online class. The tokens are kept encrypted.
 */
export const googleConnections = pgTable('google_connections', {
  userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  googleEmail: text('google_email'),
  /** Encrypted (AES-GCM): lets Mockmee act for them until they take the access back. */
  refreshToken: text('refresh_token').notNull(),
  /** Encrypted; short-lived, renewed from the refresh token. */
  accessToken: text('access_token'),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  scope: text('scope'),
  createdAt: created(),
  updatedAt: updated()
})

// ---------- online classes (Google Meet) ----------
/**
 * An online class at a set time, held on Google Meet: for one of the teacher's classes, or as a
 * lesson of one of their courses. Its Meet link is made with the teacher's Google Calendar.
 */
export const liveLessons = pgTable('live_lessons', {
  id: uuid('id').primaryKey().defaultRandom(),
  teacherId: uuid('teacher_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  groupId: uuid('group_id').references(() => classGroups.id, { onDelete: 'cascade' }),
  courseId: uuid('course_id').references((): AnyPgColumn => courses.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  description: text('description'),
  startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
  durationMinutes: integer('duration_minutes').notNull().default(60),
  meetUrl: text('meet_url'),
  calendarEventId: text('calendar_event_id'),
  calendarLink: text('calendar_link'),
  /** SCHEDULED | CANCELLED */
  status: text('status').notNull().default('SCHEDULED'),
  /** When its students were reminded it starts soon. */
  remindedAt: timestamp('reminded_at', { withTimezone: true }),
  createdAt: created(),
  updatedAt: updated()
}, t => [
  index('live_lessons_teacher_idx').on(t.teacherId, t.startsAt),
  index('live_lessons_group_idx').on(t.groupId, t.startsAt),
  index('live_lessons_course_idx').on(t.courseId, t.startsAt)
])

// ---------- courses (LMS: Course => Units/Modules => Lessons => Exercises => Questions) ----------
/**
 * A teacher's course: units/modules containing ordered lessons, interactive exercises, videos,
 * handouts, exam tasks, and Google Meet classes. Supports content drip:
 * - ALWAYS_OPEN: all modules and lessons open immediately
 * - DATE_RANGE: controlled by availableFrom / availableTo timestamps at course, module, or lesson level
 * - SEQUENTIAL: learners unlock each lesson automatically after completing the previous one
 */
export const courses = pgTable('courses', {
  id: uuid('id').primaryKey().defaultRandom(),
  teacherId: uuid('teacher_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  slug: text('slug').notNull().unique(),
  /** A line or two for the catalogue. */
  summary: text('summary'),
  coverUrl: text('cover_url'),
  /** The course's page: a longer description (sanitized rich text) and an intro video (YouTube/Vimeo). */
  description: text('description'),
  introVideoUrl: text('intro_video_url'),
  /** Lists on the course's page: what learners will learn, what they need first, and who it is for. */
  outcomes: jsonb('outcomes').$type<string[]>().notNull().default([]),
  requirements: jsonb('requirements').$type<string[]>().notNull().default([]),
  audience: jsonb('audience').$type<string[]>().notNull().default([]),
  /** IELTS | MULTILEVEL, or null for general English. */
  exam: text('exam'),
  /** A1..C2, the level it is for (optional). */
  level: text('level'),
  /** PRIVATE | PUBLIC */
  visibility: text('visibility').notNull().default('PRIVATE'),
  published: boolean('published').notNull().default(false),
  /** Content drip mode: ALWAYS_OPEN | DATE_RANGE | SEQUENTIAL. */
  dripMode: text('drip_mode').notNull().default('ALWAYS_OPEN'),
  dripStartAt: timestamp('drip_start_at', { withTimezone: true }),
  dripEndAt: timestamp('drip_end_at', { withTimezone: true }),
  /** Default passing percentage for exercises in this course. */
  passingScore: integer('passing_score').notNull().default(70),
  createdAt: created(),
  updatedAt: updated()
}, t => [index('courses_teacher_idx').on(t.teacherId), index('courses_public_idx').on(t.visibility, t.published)])

/** A unit/module inside a course grouping ordered lessons, with optional content-drip overrides. */
export const courseModules = pgTable('course_modules', {
  id: uuid('id').primaryKey().defaultRandom(),
  courseId: uuid('course_id').notNull().references(() => courses.id, { onDelete: 'cascade' }),
  position: integer('position').notNull().default(1),
  title: text('title').notNull(),
  description: text('description'),
  /** Optional drip override: null inherits course dripMode, or ALWAYS_OPEN | DATE_RANGE | SEQUENTIAL. */
  dripMode: text('drip_mode'),
  availableFrom: timestamp('available_from', { withTimezone: true }),
  availableTo: timestamp('available_to', { withTimezone: true }),
  createdAt: created(),
  updatedAt: updated()
}, t => [index('course_modules_course_idx').on(t.courseId, t.position)])

/** A curriculum item of a course/unit (Tutor LMS model): LESSON | QUIZ | ASSIGNMENT. */
export const courseLessons = pgTable('course_lessons', {
  id: uuid('id').primaryKey().defaultRandom(),
  courseId: uuid('course_id').notNull().references(() => courses.id, { onDelete: 'cascade' }),
  moduleId: uuid('module_id').references(() => courseModules.id, { onDelete: 'set null' }),
  position: integer('position').notNull().default(1),
  /** LESSON | QUIZ | ASSIGNMENT */
  itemType: text('item_type').notNull().default('LESSON'),
  title: text('title').notNull(),
  summary: text('summary'),
  durationMinutes: integer('duration_minutes'),
  /** Sanitized rich text (lesson content or assignment instructions). */
  body: text('body'),
  videoUrl: text('video_url'),
  /** A listening: an uploaded file (courses/ key) or an http(s) address, played with the waveform player. */
  audioUrl: text('audio_url'),
  /** The practice: a section of a test (or one part), done when a student hands it in. */
  taskTestId: uuid('task_test_id').references(() => tests.id, { onDelete: 'set null' }),
  taskSkill: text('task_skill'),
  taskPartNumber: integer('task_part_number'),
  /** Lesson handouts or assignment attachments: [{ name, url, size }]. */
  files: jsonb('files').notNull().default([]),
  /** Assignment settings (deadline, totalPoints, passPoints, maxFileSizeMb, maxFiles, maxResubmissions, allowLate, requiredForCompletion). */
  assignmentConfig: jsonb('assignment_config').$type<{
    deadline: string | null
    totalPoints: number
    passPoints: number
    maxFileSizeMb: number
    maxFiles: number
    maxResubmissions: number | null
    allowLate: boolean
    requiredForCompletion: boolean
  } | null>(),
  liveLessonId: uuid('live_lesson_id').references(() => liveLessons.id, { onDelete: 'set null' }),
  /** Optional content drip date window for this item. */
  availableFrom: timestamp('available_from', { withTimezone: true }),
  availableTo: timestamp('available_to', { withTimezone: true }),
  createdAt: created(),
  updatedAt: updated()
}, t => [
  index('course_lessons_course_idx').on(t.courseId, t.position),
  index('course_lessons_module_idx').on(t.moduleId, t.position)
])

/** A quiz or embedded speaking/practice exercise attached to a curriculum item. */
export const lessonExercises = pgTable('lesson_exercises', {
  id: uuid('id').primaryKey().defaultRandom(),
  lessonId: uuid('lesson_id').notNull().references(() => courseLessons.id, { onDelete: 'cascade' }),
  position: integer('position').notNull().default(1),
  title: text('title').notNull(),
  instructions: text('instructions'),
  /** PRACTICE | QUIZ | HOMEWORK | SPEAKING */
  exerciseType: text('exercise_type').notNull().default('PRACTICE'),
  passingScore: integer('passing_score').notNull().default(70),
  timeLimitSeconds: integer('time_limit_seconds'),
  maxAttempts: integer('max_attempts'),
  shuffleQuestions: boolean('shuffle_questions').notNull().default(false),
  /** FIXED | RANDOM | ASCENDING | DESCENDING */
  questionOrder: text('question_order').notNull().default('FIXED'),
  /** Max questions presented per quiz attempt (null = all questions). */
  maxQuestions: integer('max_questions'),
  /** FULL_PAGE | SINGLE_QUESTION */
  questionLayout: text('question_layout').notNull().default('FULL_PAGE'),
  /** Whether to show a per-question Check button during the quiz. */
  allowCheckButton: boolean('allow_check_button').notNull().default(false),
  /** AFTER_SUBMIT | IMMEDIATE | AFTER_PASS | AFTER_MAX_ATTEMPTS | NEVER */
  answerShowing: text('answer_showing').notNull().default('AFTER_SUBMIT'),
  /** IMMEDIATE | AFTER_SUBMIT */
  showFeedback: text('show_feedback').notNull().default('AFTER_SUBMIT'),
  requiredForCompletion: boolean('required_for_completion').notNull().default(false),
  createdAt: created(),
  updatedAt: updated()
}, t => [index('lesson_exercises_lesson_idx').on(t.lessonId, t.position)])

/**
 * A question inside an LMS exercise. Supported types:
 * SENTENCE_BUILD | ERROR_SPOT | MCQ | SINGLE_CHOICE | SHORT_ANSWER | NOTE_COMPLETION |
 * SUMMARY_COMPLETION | SUMMARY_DRAG_DROP | TRUE_FALSE | ORDER | TRANSLATION | DICTATION | WRITTEN_RESPONSE |
 * MATCHING | CATEGORIZE | SPEAKING
 */
export const exerciseQuestions = pgTable('exercise_questions', {
  id: uuid('id').primaryKey().defaultRandom(),
  exerciseId: uuid('exercise_id').notNull().references(() => lessonExercises.id, { onDelete: 'cascade' }),
  position: integer('position').notNull().default(1),
  type: text('type').notNull(),
  prompt: text('prompt').notNull().default(''),
  /** Context passage/notes/summary with {{1}} gaps, or target sentence for ERROR_SPOT. */
  context: text('context'),
  audioRef: text('audio_ref'),
  imageRef: text('image_ref'),
  /** Type-specific structured config (options, words, distractors, segments, items, wordBank, ttsText, etc.). */
  config: jsonb('config').notNull().default({}),
  /** Accepted answer key(s): string[] or Record<string, string[]> for multi-blank questions. */
  acceptedAnswers: jsonb('accepted_answers').notNull().default([]),
  explanation: text('explanation'),
  points: integer('points').notNull().default(1),
  createdAt: created(),
  updatedAt: updated()
}, t => [index('exercise_questions_exercise_idx').on(t.exerciseId, t.position)])

/** A student's graded attempt at a lesson exercise / quiz. */
export const exerciseAttempts = pgTable('exercise_attempts', {
  id: uuid('id').primaryKey().defaultRandom(),
  exerciseId: uuid('exercise_id').notNull().references(() => lessonExercises.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  /** Exact ordered subset of question IDs presented in this attempt (null = all questions). */
  questionIds: jsonb('question_ids').$type<string[] | null>(),
  answers: jsonb('answers').notNull().default({}),
  results: jsonb('results').notNull().default({}),
  /** Percentage 0..100 */
  score: integer('score').notNull().default(0),
  /**
   * Written responses in it: AI (marked by the AI, the teacher may look again), PENDING (waiting for
   * the teacher: the AI could not mark), TEACHER (the teacher marked them); null when it has none.
   */
  reviewStatus: text('review_status'),
  earnedPoints: integer('earned_points').notNull().default(0),
  totalPoints: integer('total_points').notNull().default(0),
  passed: boolean('passed').notNull().default(false),
  durationSeconds: integer('duration_seconds'),
  submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().defaultNow(),
  createdAt: created()
}, t => [
  index('exercise_attempts_user_idx').on(t.userId, t.submittedAt),
  index('exercise_attempts_exercise_idx').on(t.exerciseId, t.userId)
])

/** A student's submission (or resubmission) to a course ASSIGNMENT item. */
export const courseAssignmentSubmissions = pgTable('course_assignment_submissions', {
  id: uuid('id').primaryKey().defaultRandom(),
  lessonId: uuid('lesson_id').notNull().references(() => courseLessons.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  attemptNumber: integer('attempt_number').notNull().default(1),
  content: text('content'),
  attachments: jsonb('attachments').$type<{ name: string, url: string, size: number | null }[]>().notNull().default([]),
  /** SUBMITTED | GRADED | REVISION_REQUESTED */
  status: text('status').notNull().default('SUBMITTED'),
  score: integer('score'),
  passed: boolean('passed').notNull().default(false),
  feedback: text('feedback'),
  isLate: boolean('is_late').notNull().default(false),
  gradedById: uuid('graded_by_id').references(() => users.id, { onDelete: 'set null' }),
  gradedAt: timestamp('graded_at', { withTimezone: true }),
  submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().defaultNow(),
  createdAt: created(),
  updatedAt: updated()
}, t => [
  index('course_assignment_sub_lesson_user_idx').on(t.lessonId, t.userId, t.attemptNumber),
  index('course_assignment_sub_lesson_status_idx').on(t.lessonId, t.status)
])

/** Who took a public course (a private one's students are the teacher's class students). */
export const courseEnrollments = pgTable('course_enrollments', {
  courseId: uuid('course_id').notNull().references(() => courses.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  enrolledAt: created()
}, t => [primaryKey({ columns: [t.courseId, t.userId] }), index('course_enrollments_user_idx').on(t.userId)])

/** A lesson a student marked done. */
export const lessonProgress = pgTable('lesson_progress', {
  lessonId: uuid('lesson_id').notNull().references(() => courseLessons.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  completedAt: created()
}, t => [primaryKey({ columns: [t.lessonId, t.userId] }), index('lesson_progress_user_idx').on(t.userId)])

// ---------- answer explanations: 10 results a day ----------
/**
 * The marked Listening and Reading results whose explanations a user has opened: up to 10 new ones a
 * day (Tashkent time), and once opened, a result's explanations stay open (explanations.ts).
 */
export const explanationOpens = pgTable('explanation_opens', {
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  attemptId: uuid('attempt_id').notNull().references(() => attempts.id, { onDelete: 'cascade' }),
  /** The Tashkent day it was opened, which it counts toward. */
  openedOn: date('opened_on', { mode: 'string' }).notNull(),
  createdAt: created()
}, t => [primaryKey({ columns: [t.userId, t.attemptId] }), index('explanation_opens_day_idx').on(t.userId, t.openedOn)])

// ---------- vocabulary: My Words ----------
/**
 * What a word or phrase means, written once by the AI for each interface language and shared by
 * everyone who saves it (words.ts): the second student to save "mitigate" costs nothing.
 */
export const wordCache = pgTable('word_cache', {
  /** The words as saved, normalised (lower case, single spaces, no punctuation around them). */
  term: text('term').notNull(),
  /** The language the translation is in (en, uz, ru); en has none. */
  locale: text('locale').notNull(),
  /** The dictionary form ("mitigated" → "mitigate"). */
  lemma: text('lemma').notNull(),
  partOfSpeech: text('part_of_speech'),
  /** A plain English definition, for a learner. */
  definition: text('definition').notNull(),
  translation: text('translation'),
  /** A1..C2. */
  cefr: text('cefr'),
  createdAt: created()
}, t => [primaryKey({ columns: [t.term, t.locale] })])

/**
 * A word or phrase a student picked out of a text to learn, with the sentence it came from and its
 * place in their review schedule (a Leitner box: the higher the box, the longer until it comes back).
 */
export const userWords = pgTable('user_words', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  /** As the student selected it. */
  word: text('word').notNull(),
  /** Normalised, as in word_cache: one entry per word for each student. */
  term: text('term').notNull(),
  lemma: text('lemma'),
  /** The sentence of the text it was picked from. */
  sentence: text('sentence'),
  /** The Reading or Listening part it came from. */
  partId: uuid('part_id').references(() => parts.id, { onDelete: 'set null' }),
  // Copied from word_cache when it is defined, so the student's own copy can be changed later.
  partOfSpeech: text('part_of_speech'),
  definition: text('definition'),
  translation: text('translation'),
  cefr: text('cefr'),
  /** Review schedule: box 0 (new) to 5, when it is next due, and how it has gone. */
  box: integer('box').notNull().default(0),
  dueAt: timestamp('due_at', { withTimezone: true }).notNull().defaultNow(),
  reviews: integer('reviews').notNull().default(0),
  lapses: integer('lapses').notNull().default(0),
  lastReviewedAt: timestamp('last_reviewed_at', { withTimezone: true }),
  createdAt: created(),
  updatedAt: updated()
}, t => [
  uniqueIndex('user_words_user_term_uq').on(t.userId, t.term),
  index('user_words_due_idx').on(t.userId, t.dueAt),
  index('user_words_created_idx').on(t.userId, t.createdAt)
])

/** Premium tests a user opened with credits or bought in a pack: theirs for good. */
export const testUnlocks = pgTable('test_unlocks', {
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  testId: uuid('test_id').notNull().references(() => tests.id, { onDelete: 'cascade' }),
  createdAt: created()
}, t => [primaryKey({ columns: [t.userId, t.testId] })])

export const usersRelations = relations(users, ({ many }) => ({
  sessions: many(sessions),
  attempts: many(attempts)
}))
export const testsRelations = relations(tests, ({ many }) => ({ sections: many(sections) }))
export const sectionsRelations = relations(sections, ({ one, many }) => ({
  test: one(tests, { fields: [sections.testId], references: [tests.id] }),
  items: many(sectionItems)
}))
export const sectionItemsRelations = relations(sectionItems, ({ one }) => ({
  section: one(sections, { fields: [sectionItems.sectionId], references: [sections.id] }),
  part: one(parts, { fields: [sectionItems.partId], references: [parts.id] }),
  writingTask: one(writingTasks, { fields: [sectionItems.writingTaskId], references: [writingTasks.id] }),
  speakingPart: one(speakingParts, { fields: [sectionItems.speakingPartId], references: [speakingParts.id] })
}))
export const partsRelations = relations(parts, ({ many }) => ({ groups: many(questionGroups) }))
export const questionGroupsRelations = relations(questionGroups, ({ one, many }) => ({
  part: one(parts, { fields: [questionGroups.partId], references: [parts.id] }),
  items: many(questionItems)
}))
export const questionItemsRelations = relations(questionItems, ({ one }) => ({
  group: one(questionGroups, { fields: [questionItems.groupId], references: [questionGroups.id] })
}))
export const speakingPartsRelations = relations(speakingParts, ({ many }) => ({ questions: many(speakingQuestions) }))
export const speakingQuestionsRelations = relations(speakingQuestions, ({ one }) => ({
  part: one(speakingParts, { fields: [speakingQuestions.partId], references: [speakingParts.id] })
}))
export const attemptsRelations = relations(attempts, ({ one, many }) => ({
  user: one(users, { fields: [attempts.userId], references: [users.id] }),
  test: one(tests, { fields: [attempts.testId], references: [tests.id] }),
  section: one(sections, { fields: [attempts.sectionId], references: [sections.id] }),
  answers: many(answers),
  essays: many(essays),
  speaking: many(speakingResponses)
}))
export const answersRelations = relations(answers, ({ one }) => ({
  attempt: one(attempts, { fields: [answers.attemptId], references: [attempts.id] }),
  item: one(questionItems, { fields: [answers.itemId], references: [questionItems.id] })
}))
export const essaysRelations = relations(essays, ({ one }) => ({
  attempt: one(attempts, { fields: [essays.attemptId], references: [attempts.id] }),
  task: one(writingTasks, { fields: [essays.taskId], references: [writingTasks.id] })
}))
export const speakingResponsesRelations = relations(speakingResponses, ({ one }) => ({
  attempt: one(attempts, { fields: [speakingResponses.attemptId], references: [attempts.id] }),
  part: one(speakingParts, { fields: [speakingResponses.partId], references: [speakingParts.id] })
}))

export const ordersRelations = relations(orders, ({ one }) => ({
  user: one(users, { fields: [orders.userId], references: [users.id] }),
  plan: one(plans, { fields: [orders.planId], references: [plans.id] })
}))

// ---------- XP: what a learner earns (tests, lessons, quizzes, words), for streaks and goals ----------
/**
 * One award of XP. `refKey` names what it was for when it may be earned once only ("lesson:{id}",
 * "attempt:{id}", "quiz:{id}"); practice that may be repeated has none. A day of a streak is a day
 * (in Tashkent) with any XP.
 */
export const xpEvents = pgTable('xp_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  /** test | lesson | quiz | words | deck */
  source: text('source').notNull(),
  amount: integer('amount').notNull(),
  refKey: text('ref_key'),
  createdAt: created()
}, t => [
  uniqueIndex('xp_events_user_ref_uq').on(t.userId, t.refKey).where(sql`ref_key is not null`),
  index('xp_events_user_time_idx').on(t.userId, t.createdAt)
])

// ---------- vocabulary decks: a teacher's word sets, by category and topic, studied by classes ----------
/** A teacher's deck of words (e.g. category "IELTS", topic "Environment", level B2). */
export const vocabDecks = pgTable('vocab_decks', {
  id: uuid('id').primaryKey().defaultRandom(),
  teacherId: uuid('teacher_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  description: text('description'),
  category: text('category'),
  topic: text('topic'),
  /** A1..C2 */
  level: text('level'),
  /** PRIVATE (its teacher and the groups it is set to) | PUBLIC (every signed-in user, on Discover) */
  visibility: text('visibility').notNull().default('PRIVATE'),
  /** Visual canvas theme id (standard | spring | summer | autumn | winter | midnight) */
  theme: text('theme').notNull().default('standard'),
  coverUrl: text('cover_url'),
  /** A picture behind the play canvas instead of the theme's colours (Unsplash or an upload). */
  backgroundUrl: text('background_url'),
  playsCount: integer('plays_count').notNull().default(0),
  createdAt: created(),
  updatedAt: updated()
}, t => [
  index('vocab_decks_teacher_idx').on(t.teacherId),
  index('vocab_decks_visibility_idx').on(t.visibility, t.updatedAt)
])

/** A card of a deck: the word, what it means, an example, and its Uzbek and Russian. */
export const vocabCards = pgTable('vocab_cards', {
  id: uuid('id').primaryKey().defaultRandom(),
  deckId: uuid('deck_id').notNull().references(() => vocabDecks.id, { onDelete: 'cascade' }),
  position: integer('position').notNull().default(1),
  term: text('term').notNull(),
  partOfSpeech: text('part_of_speech'),
  ipa: text('ipa'),
  definition: text('definition').notNull(),
  example: text('example'),
  translationUz: text('translation_uz'),
  translationRu: text('translation_ru'),
  /** A picture for the word (Unsplash, an upload or the AI). */
  imageUrl: text('image_url'),
  createdAt: created(),
  updatedAt: updated()
}, t => [index('vocab_cards_deck_idx').on(t.deckId, t.position)])

/**
 * REMOVED: a deck set to a class. Migration 0052 turned each row into a DECK homework piece
 * (assignment_pieces), which is how decks reach groups now; nothing reads or writes this table.
 */
export const vocabDeckGroups = pgTable('vocab_deck_groups', {
  deckId: uuid('deck_id').notNull().references(() => vocabDecks.id, { onDelete: 'cascade' }),
  groupId: uuid('group_id').notNull().references(() => classGroups.id, { onDelete: 'cascade' }),
  assignedAt: created()
}, t => [primaryKey({ columns: [t.deckId, t.groupId] }), index('vocab_deck_groups_group_idx').on(t.groupId)])

/** How a student is doing with a card: its box (0 new … 5 known), when it is due, and the tally. */
export const vocabProgress = pgTable('vocab_progress', {
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  cardId: uuid('card_id').notNull().references(() => vocabCards.id, { onDelete: 'cascade' }),
  box: integer('box').notNull().default(0),
  dueAt: timestamp('due_at', { withTimezone: true }).notNull().defaultNow(),
  correct: integer('correct').notNull().default(0),
  wrong: integer('wrong').notNull().default(0),
  lastAt: timestamp('last_at', { withTimezone: true }).notNull().defaultNow()
}, t => [primaryKey({ columns: [t.userId, t.cardId] }), index('vocab_progress_user_idx').on(t.userId, t.dueAt)])

/** A completed study/game round on a vocabulary deck, for per-student attempt history and analytics. */
export const vocabAttempts = pgTable('vocab_attempts', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  deckId: uuid('deck_id').notNull().references(() => vocabDecks.id, { onDelete: 'cascade' }),
  total: integer('total').notNull().default(0),
  correct: integer('correct').notNull().default(0),
  wrong: integer('wrong').notNull().default(0),
  xpGained: integer('xp_gained').notNull().default(0),
  durationSeconds: integer('duration_seconds'),
  items: jsonb('items').$type<{ cardId: string, term: string, correct: boolean }[]>().notNull().default([]),
  createdAt: created()
}, t => [
  index('vocab_attempts_deck_user_idx').on(t.deckId, t.userId, t.createdAt),
  index('vocab_attempts_user_idx').on(t.userId, t.createdAt)
])

/**
 * A live classroom game session (Kahoot Classic, Team Battle, or Quizlet Live Relay), played from a
 * vocabulary deck or (Classic and Team Battle) a grammar topic: exactly one of the two is set.
 */
export const vocabLiveGames = pgTable('vocab_live_games', {
  id: uuid('id').primaryKey().defaultRandom(),
  pin: text('pin').notNull(),
  deckId: uuid('deck_id').references(() => vocabDecks.id, { onDelete: 'cascade' }),
  grammarTopicId: uuid('grammar_topic_id').references((): AnyPgColumn => grammarTopics.id, { onDelete: 'cascade' }),
  hostId: uuid('host_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  /** CLASSIC | TEAM_BATTLE | RELAY */
  mode: text('mode').notNull().default('CLASSIC'),
  promptType: text('prompt_type').notNull().default('EN_TO_LOCAL'),
  /** LOBBY | PLAYING | FINISHED */
  status: text('status').notNull().default('LOBBY'),
  config: jsonb('config').notNull().default({}),
  playerCount: integer('player_count').notNull().default(0),
  summary: jsonb('summary'),
  /** Class mode: the group whose students play, and where the results are saved. */
  groupId: uuid('group_id').references(() => classGroups.id, { onDelete: 'set null' }),
  /** The running game, saved as it goes, so a server restart picks it up where it was. */
  state: jsonb('state'),
  startedAt: timestamp('started_at', { withTimezone: true }),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
  createdAt: created()
}, t => [
  index('vocab_live_games_deck_idx').on(t.deckId, t.createdAt),
  index('vocab_live_games_grammar_idx').on(t.grammarTopicId, t.createdAt),
  index('vocab_live_games_host_idx').on(t.hostId, t.createdAt),
  index('vocab_live_games_group_idx').on(t.groupId, t.createdAt),
  index('vocab_live_games_pin_idx').on(t.pin, t.status)
])

// ---------- course speaking studio (REMOVED from the app) ----------
// Its tables stay so the prompts, recordings, ratings and comments already made are not lost; nothing
// reads or writes them now. Drop them in a migration once that data is no longer wanted.
/** A speaking prompt added inside a lesson's SPEAKING exercise (or legacy course-wide) for enrolled students to record voice answers. */
export const courseSpeakingQuestions = pgTable('course_speaking_questions', {
  id: uuid('id').primaryKey().defaultRandom(),
  courseId: uuid('course_id').notNull().references(() => courses.id, { onDelete: 'cascade' }),
  /** Lesson exercise this speaking prompt belongs to (null for legacy course-wide prompts). */
  exerciseId: uuid('exercise_id').references(() => lessonExercises.id, { onDelete: 'cascade' }),
  /** Lesson this speaking prompt is attached to (mirrors exercise.lessonId for fast lesson loading). */
  lessonId: uuid('lesson_id').references(() => courseLessons.id, { onDelete: 'cascade' }),
  position: integer('position').notNull().default(1),
  title: text('title').notNull(),
  prompt: text('prompt').notNull(),
  tips: text('tips'),
  /** Optional part / category label (e.g. Part 1, Part 2, Part 3, Discussion). */
  partLabel: text('part_label'),
  /** Suggested speaking duration in seconds (optional). */
  suggestedSeconds: integer('suggested_seconds'),
  createdById: uuid('created_by_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: created(),
  updatedAt: updated()
}, t => [
  index('course_speaking_questions_course_idx').on(t.courseId, t.position),
  index('course_speaking_questions_exercise_idx').on(t.exerciseId, t.position),
  index('course_speaking_questions_lesson_idx').on(t.lessonId, t.position)
])

/** A voice recording submitted by an enrolled student (or teacher) answering a speaking studio question. */
export const courseSpeakingRecordings = pgTable('course_speaking_recordings', {
  id: uuid('id').primaryKey().defaultRandom(),
  questionId: uuid('question_id').notNull().references(() => courseSpeakingQuestions.id, { onDelete: 'cascade' }),
  courseId: uuid('course_id').notNull().references(() => courses.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  audioUrl: text('audio_url').notNull(),
  durationSeconds: integer('duration_seconds'),
  note: text('note'),
  /** Optional AI speaking assessment (0-9 band scale, transcript, strengths & improvements). */
  aiReview: jsonb('ai_review'),
  createdAt: created(),
  updatedAt: updated()
}, t => [
  index('course_speaking_rec_question_idx').on(t.questionId, t.createdAt),
  index('course_speaking_rec_course_idx').on(t.courseId, t.createdAt),
  index('course_speaking_rec_user_idx').on(t.userId, t.createdAt)
])

/** Peer (overall 0-9 only) and teacher (0-9 + criteria) assessment on a speaking recording; one per reviewer per recording. */
export const courseSpeakingAssessments = pgTable('course_speaking_assessments', {
  id: uuid('id').primaryKey().defaultRandom(),
  recordingId: uuid('recording_id').notNull().references(() => courseSpeakingRecordings.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  /** Overall rating 0..9 */
  overall: integer('overall').notNull(),
  /** Optional teacher speaking criteria 0..9 */
  fluency: integer('fluency'),
  vocabulary: integer('vocabulary'),
  grammar: integer('grammar'),
  pronunciation: integer('pronunciation'),
  createdAt: created(),
  updatedAt: updated()
}, t => [
  uniqueIndex('course_speaking_assess_rec_user_uq').on(t.recordingId, t.userId),
  index('course_speaking_assess_rec_idx').on(t.recordingId)
])

/** Likes on a speaking recording (Facebook/Instagram-style reactions). */
export const courseSpeakingLikes = pgTable('course_speaking_likes', {
  recordingId: uuid('recording_id').notNull().references(() => courseSpeakingRecordings.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  createdAt: created()
}, t => [
  primaryKey({ columns: [t.recordingId, t.userId] }),
  index('course_speaking_likes_rec_idx').on(t.recordingId)
])

/** Comments / peer feedback left on a speaking studio recording. */
export const courseSpeakingComments = pgTable('course_speaking_comments', {
  id: uuid('id').primaryKey().defaultRandom(),
  recordingId: uuid('recording_id').notNull().references(() => courseSpeakingRecordings.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  body: text('body').notNull(),
  createdAt: created(),
  updatedAt: updated()
}, t => [index('course_speaking_comments_rec_idx').on(t.recordingId, t.createdAt)])

// ---------- Support: user bug reports, feature requests, and general feedback ----------
export const supportFeedback = pgTable('support_feedback', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
  /** bug | feedback | feature | question */
  kind: text('kind').notNull().default('feedback'),
  subject: text('subject').notNull(),
  message: text('message').notNull(),
  pageUrl: text('page_url'),
  contact: text('contact'),
  /** open | in_progress | resolved | closed */
  status: text('status').notNull().default('open'),
  adminNote: text('admin_note'),
  resolvedById: uuid('resolved_by_id').references(() => users.id, { onDelete: 'set null' }),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  createdAt: created(),
  updatedAt: updated()
}, t => [
  index('support_feedback_user_idx').on(t.userId, t.createdAt),
  index('support_feedback_status_idx').on(t.status, t.createdAt)
])

// ---------- Grammar Island: public CEFR grammar topics, interactive games, progress, and worksheets ----------
export const grammarTopics = pgTable('grammar_topics', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: text('slug').notNull().unique(),
  /** A1 | A2 | B1 | B2 | C1 | C2 */
  level: text('level').notNull().default('A1'),
  title: text('title').notNull(),
  summary: text('summary'),
  /** Sanitized HTML rule explanation (tables, lists, highlighted examples). */
  explanation: text('explanation'),
  /** Sanitized HTML common mistakes list. */
  mistakes: text('mistakes'),
  position: integer('position').notNull().default(100),
  /**
   * Grammar Island curation: DRAFT (not suggested) | PENDING (suggested) | PUBLISHED (featured on the
   * island by an admin) | REJECTED. Who may see the topic is `visibility`, as for decks.
   */
  status: text('status').notNull().default('DRAFT'),
  /** PRIVATE (its author and the groups it is set to) | PUBLIC (every signed-in user, on Discover) */
  visibility: text('visibility').notNull().default('PRIVATE'),
  theme: text('theme').notNull().default('standard'),
  coverUrl: text('cover_url'),
  backgroundUrl: text('background_url'),
  authorId: uuid('author_id').references(() => users.id, { onDelete: 'set null' }),
  reviewedById: uuid('reviewed_by_id').references(() => users.id, { onDelete: 'set null' }),
  reviewNote: text('review_note'),
  submittedAt: timestamp('submitted_at', { withTimezone: true }),
  publishedAt: timestamp('published_at', { withTimezone: true }),
  createdAt: created(),
  updatedAt: updated()
}, t => [
  index('grammar_topics_level_status_idx').on(t.level, t.status, t.position),
  index('grammar_topics_author_idx').on(t.authorId, t.updatedAt),
  index('grammar_topics_visibility_idx').on(t.visibility, t.updatedAt)
])

export const grammarGames = pgTable('grammar_games', {
  id: uuid('id').primaryKey().defaultRandom(),
  topicId: uuid('topic_id').notNull().references(() => grammarTopics.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  position: integer('position').notNull().default(1),
  createdAt: created(),
  updatedAt: updated()
}, t => [
  index('grammar_games_topic_idx').on(t.topicId, t.position)
])

export const grammarQuestions = pgTable('grammar_questions', {
  id: uuid('id').primaryKey().defaultRandom(),
  gameId: uuid('game_id').notNull().references(() => grammarGames.id, { onDelete: 'cascade' }),
  position: integer('position').notNull().default(1),
  type: text('type').notNull(),
  prompt: text('prompt').notNull().default(''),
  context: text('context'),
  audioRef: text('audio_ref'),
  imageRef: text('image_ref'),
  config: jsonb('config').notNull().default({}),
  acceptedAnswers: jsonb('accepted_answers').notNull().default([]),
  explanation: text('explanation'),
  points: integer('points').notNull().default(1),
  createdAt: created(),
  updatedAt: updated()
}, t => [
  index('grammar_questions_game_idx').on(t.gameId, t.position)
])

export const grammarProgress = pgTable('grammar_progress', {
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  topicId: uuid('topic_id').notNull().references(() => grammarTopics.id, { onDelete: 'cascade' }),
  /** Map of gameId (or 'practice') -> best percentage 0..100. */
  best: jsonb('best').$type<Record<string, number>>().notNull().default({}),
  stars: integer('stars').notNull().default(0),
  plays: integer('plays').notNull().default(0),
  lastAt: timestamp('last_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  primaryKey({ columns: [t.userId, t.topicId] }),
  index('grammar_progress_user_idx').on(t.userId, t.lastAt)
])

export const grammarPlays = pgTable('grammar_plays', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  topicId: uuid('topic_id').notNull().references(() => grammarTopics.id, { onDelete: 'cascade' }),
  gameId: uuid('game_id').references(() => grammarGames.id, { onDelete: 'set null' }),
  percent: integer('percent').notNull().default(0),
  correct: integer('correct').notNull().default(0),
  total: integer('total').notNull().default(0),
  createdAt: created()
}, t => [
  index('grammar_plays_user_idx').on(t.userId, t.createdAt),
  index('grammar_plays_topic_idx').on(t.topicId, t.createdAt)
])

// ---------- guide_videos: a short how-to video, shown on the student and teacher pages an admin picks ----------
export const guideVideos = pgTable('guide_videos', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** Heading over the video; the page's name is used when empty. */
  title: text('title'),
  /** A YouTube or Vimeo address, or a video file (uploaded here or pasted). */
  url: text('url').notNull(),
  /** Where it shows: GUIDE_PAGES keys, "student:/tests" or "teacher:/builder" (shared/utils/guides.ts). */
  pages: text('pages').array().notNull().default([]),
  /** Its place among the guides of a page with more than one (lowest first). */
  position: integer('position').notNull().default(0),
  updatedById: uuid('updated_by_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: created(),
  updatedAt: updated()
})

// ---------- speaking_mocks: a Multilevel Speaking mock exam a teacher runs for a candidate in the room ----------
// The candidate has no account: the teacher types their name, runs the test's Speaking on their own
// device (no skipping, as in the real exam), and each answer is kept as soon as it is recorded.
export const speakingMocks = pgTable('speaking_mocks', {
  id: uuid('id').primaryKey().defaultRandom(),
  teacherId: uuid('teacher_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  /** The test it was sat from; its title is kept too, so the result outlives the test. */
  testId: uuid('test_id').references(() => tests.id, { onDelete: 'set null' }),
  testTitle: text('test_title').notNull(),
  candidateName: text('candidate_name').notNull(),
  /** IN_PROGRESS while it runs (or was cut off), DONE once every turn is recorded. */
  status: text('status').notNull().default('IN_PROGRESS'),
  /** The teacher's mark out of 75 (Multilevel), and what they wrote for the candidate. */
  score: integer('score'),
  feedback: text('feedback'),
  /** The AI examiner's marking of the answers (a free review owned by the teacher), as a suggestion. */
  aiReviewId: uuid('ai_review_id').references(() => aiReviews.id, { onDelete: 'set null' }),
  /** The candidate's link to their result (no sign-in: the token is the key); null when not shared. */
  shareToken: text('share_token').unique(),
  /** Whether the shared result shows the AI's detailed feedback too. */
  shareAi: boolean('share_ai').notNull().default(true),
  createdAt: created(),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
  gradedAt: timestamp('graded_at', { withTimezone: true })
}, t => [
  index('speaking_mocks_teacher_idx').on(t.teacherId, t.createdAt)
])

export const speakingMockResponses = pgTable('speaking_mock_responses', {
  id: uuid('id').primaryKey().defaultRandom(),
  mockId: uuid('mock_id').notNull().references(() => speakingMocks.id, { onDelete: 'cascade' }),
  partId: uuid('part_id').notNull().references(() => speakingParts.id, { onDelete: 'cascade' }),
  position: integer('position').notNull().default(0),
  audioRef: text('audio_ref').notNull(),
  durationSeconds: integer('duration_seconds').notNull().default(0),
  createdAt: created()
}, t => [
  uniqueIndex('speaking_mock_responses_turn_uq').on(t.mockId, t.partId, t.position)
])

// ---------- Live Speaking (server/utils/speaking-arena.ts) ----------
// Students find a partner (Quick Match), open small voice rooms of their own and answer a daily topic,
// with no teacher needed. Voice goes browser to browser (WebRTC); the server keeps who is where.

/** A question to talk about: IELTS parts, everyday discussion, debate, picture, vocabulary. */
export const speakingTopics = pgTable('speaking_topics', {
  id: uuid('id').primaryKey().defaultRandom(),
  title: text('title').notNull(),
  /** The question or statement, as shown on the topic card. */
  prompt: text('prompt').notNull(),
  /** IELTS | DISCUSSION | DEBATE | PODCAST | PICTURE | VOCABULARY */
  category: text('category').notNull(),
  /** A2 | B1 | B2 | C1 */
  level: text('level').notNull().default('B1'),
  /** More questions to carry the talk on, one at a time. */
  followUps: jsonb('follow_ups').$type<string[]>().notNull().default([]),
  /** Words to try to use (vocabulary rooms). */
  words: jsonb('words').$type<string[]>().notNull().default([]),
  imageUrl: text('image_url'),
  /** The day it is the Daily Topic (Tashkent date), when a moderator chose one. */
  dailyOn: date('daily_on', { mode: 'string' }),
  active: boolean('active').notNull().default(true),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: created(),
  updatedAt: updated()
}, t => [
  index('speaking_topics_cat_level_idx').on(t.category, t.level),
  uniqueIndex('speaking_topics_daily_uq').on(t.dailyOn).where(sql`daily_on is not null`)
])

/** A voice room: one a student opened, or a Quick Match's private room for two. */
export const speakingRooms = pgTable('speaking_rooms', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** ROOM (a student opened it) | MATCH (Quick Match) */
  kind: text('kind').notNull().default('ROOM'),
  creatorId: uuid('creator_id').references(() => users.id, { onDelete: 'set null' }),
  title: text('title').notNull(),
  category: text('category').notNull(),
  topicId: uuid('topic_id').references(() => speakingTopics.id, { onDelete: 'set null' }),
  level: text('level').notNull(),
  maxMembers: integer('max_members').notNull().default(4),
  durationMinutes: integer('duration_minutes').notNull().default(15),
  /** FREE (talk freely, raise a hand) | TURNS (one speaker at a time, in turn) */
  format: text('format').notNull().default('FREE'),
  turnSeconds: integer('turn_seconds').notNull().default(90),
  isPrivate: boolean('is_private').notNull().default(false),
  /** Private rooms are joined with the link carrying this code. */
  inviteCode: text('invite_code').notNull(),
  /** OPEN (waiting for people) | ACTIVE | COMPLETED | CANCELLED | EXPIRED */
  status: text('status').notNull().default('OPEN'),
  locked: boolean('locked').notNull().default(false),
  /** The talk as it goes: whose turn, until when, which question, raised hands. */
  state: jsonb('state').$type<Record<string, unknown>>().notNull().default({}),
  startedAt: timestamp('started_at', { withTimezone: true }),
  endsAt: timestamp('ends_at', { withTimezone: true }),
  endedAt: timestamp('ended_at', { withTimezone: true }),
  createdAt: created(),
  updatedAt: updated()
}, t => [
  index('speaking_rooms_status_idx').on(t.status, t.createdAt),
  index('speaking_rooms_creator_idx').on(t.creatorId, t.createdAt)
])

export const speakingRoomMembers = pgTable('speaking_room_members', {
  id: uuid('id').primaryKey().defaultRandom(),
  roomId: uuid('room_id').notNull().references(() => speakingRooms.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  /** HOST | MEMBER */
  role: text('role').notNull().default('MEMBER'),
  joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
  /** Set when they leave; cleared when they come back. */
  leftAt: timestamp('left_at', { withTimezone: true }),
  /** Seconds they were in the room while it was active (for rewards and stats). */
  activeSeconds: integer('active_seconds').notNull().default(0),
  /** Removed by the host: cannot come back. */
  removed: boolean('removed').notNull().default(false)
}, t => [
  uniqueIndex('speaking_room_members_uq').on(t.roomId, t.userId),
  index('speaking_room_members_user_idx').on(t.userId)
])

/** Students waiting for Quick Match (one row each while they wait). */
export const speakingQueue = pgTable('speaking_queue', {
  userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  level: text('level').notNull(),
  /** RANDOM | IELTS | DAILY | EDUCATION */
  topic: text('topic').notNull().default('RANDOM'),
  durationMinutes: integer('duration_minutes').notNull().default(10),
  /** Only similar levels (the same, then next to it after a wait), or any level. */
  similarLevel: boolean('similar_level').notNull().default(true),
  /** WAITING | PROPOSED */
  status: text('status').notNull().default('WAITING'),
  matchId: uuid('match_id'),
  joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
  /** Their page asked for news lately: still online and waiting. */
  seenAt: timestamp('seen_at', { withTimezone: true }).notNull().defaultNow()
}, t => [index('speaking_queue_status_idx').on(t.status, t.joinedAt)])

/** A proposed pair: both accept within the time, and a room opens. */
export const speakingMatches = pgTable('speaking_matches', {
  id: uuid('id').primaryKey().defaultRandom(),
  userA: uuid('user_a').notNull().references(() => users.id, { onDelete: 'cascade' }),
  userB: uuid('user_b').notNull().references(() => users.id, { onDelete: 'cascade' }),
  /** PROPOSED | ACCEPTED | DECLINED | EXPIRED */
  status: text('status').notNull().default('PROPOSED'),
  acceptedA: boolean('accepted_a').notNull().default(false),
  acceptedB: boolean('accepted_b').notNull().default(false),
  roomId: uuid('room_id').references(() => speakingRooms.id, { onDelete: 'set null' }),
  topic: text('topic').notNull().default('RANDOM'),
  level: text('level').notNull(),
  durationMinutes: integer('duration_minutes').notNull().default(10),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: created()
}, t => [
  index('speaking_matches_a_idx').on(t.userA, t.createdAt),
  index('speaking_matches_b_idx').on(t.userB, t.createdAt)
])

/** What one student thought of another's speaking after a room: a rating, a strength and a tip. */
export const speakingFeedback = pgTable('speaking_feedback', {
  id: uuid('id').primaryKey().defaultRandom(),
  roomId: uuid('room_id').notNull().references(() => speakingRooms.id, { onDelete: 'cascade' }),
  reviewerId: uuid('reviewer_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  targetId: uuid('target_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  rating: integer('rating').notNull(),
  strength: text('strength'),
  tip: text('tip'),
  createdAt: created()
}, t => [
  uniqueIndex('speaking_feedback_uq').on(t.roomId, t.reviewerId, t.targetId),
  index('speaking_feedback_target_idx').on(t.targetId)
])

/** Someone a student never wants to be matched or roomed with. */
export const speakingBlocks = pgTable('speaking_blocks', {
  blockerId: uuid('blocker_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  blockedId: uuid('blocked_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  createdAt: created()
}, t => [primaryKey({ columns: [t.blockerId, t.blockedId] }), index('speaking_blocks_blocked_idx').on(t.blockedId)])

/** A report about a student (in a room, or a shared daily answer), for the moderators. */
export const speakingReports = pgTable('speaking_reports', {
  id: uuid('id').primaryKey().defaultRandom(),
  reporterId: uuid('reporter_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  reportedId: uuid('reported_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  roomId: uuid('room_id').references(() => speakingRooms.id, { onDelete: 'set null' }),
  entryId: uuid('entry_id'),
  /** RUDE | HARASSMENT | INAPPROPRIATE | SPAM | NOT_ENGLISH | OTHER */
  reason: text('reason').notNull(),
  details: text('details'),
  /** OPEN | DISMISSED | ACTIONED */
  status: text('status').notNull().default('OPEN'),
  /** What the moderator did: a note, a ban's length. */
  resolution: text('resolution'),
  resolvedBy: uuid('resolved_by').references(() => users.id, { onDelete: 'set null' }),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  createdAt: created()
}, t => [index('speaking_reports_status_idx').on(t.status, t.createdAt), index('speaking_reports_reported_idx').on(t.reportedId)])

/** A student's answer to the Daily Topic: private unless they share it. */
export const speakingDailyEntries = pgTable('speaking_daily_entries', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  topicId: uuid('topic_id').references(() => speakingTopics.id, { onDelete: 'set null' }),
  /** The Tashkent day it answers. */
  day: date('day', { mode: 'string' }).notNull(),
  audioRef: text('audio_ref').notNull(),
  durationSeconds: integer('duration_seconds').notNull().default(0),
  shared: boolean('shared').notNull().default(false),
  /** Hidden by a moderator. */
  hidden: boolean('hidden').notNull().default(false),
  /** The AI's practice estimate, when they asked for one. */
  ai: jsonb('ai'),
  /** NONE | PENDING | DONE | FAILED */
  aiStatus: text('ai_status').notNull().default('NONE'),
  createdAt: created(),
  updatedAt: updated()
}, t => [
  uniqueIndex('speaking_daily_entries_user_day_uq').on(t.userId, t.day),
  index('speaking_daily_entries_day_idx').on(t.day, t.shared)
])

export const speakingDailyFeedback = pgTable('speaking_daily_feedback', {
  id: uuid('id').primaryKey().defaultRandom(),
  entryId: uuid('entry_id').notNull().references(() => speakingDailyEntries.id, { onDelete: 'cascade' }),
  reviewerId: uuid('reviewer_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  strength: text('strength').notNull(),
  tip: text('tip'),
  createdAt: created()
}, t => [uniqueIndex('speaking_daily_feedback_uq').on(t.entryId, t.reviewerId)])

// ---------- dictations: listen and write, on Discover (a teacher's own, private or public) ----------
/**
 * A dictation: a recording (an uploaded audio or video file, a YouTube video, or the computer's voice
 * reading the text) in timed segments. FULL: each segment is typed out in full and marked word by
 * word. GAPS: the script is shown with one- or two-word blanks to fill in while listening; a blank is
 * written in a segment's text as [word] or [two words], with other accepted spellings after | ([colour|color]).
 */
export const dictations = pgTable('dictations', {
  id: uuid('id').primaryKey().defaultRandom(),
  authorId: uuid('author_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  description: text('description'),
  /** A1..C2 */
  level: text('level').notNull().default('B1'),
  category: text('category'),
  /** PRIVATE (its author) | PUBLIC (every signed-in user, on Discover) */
  visibility: text('visibility').notNull().default('PRIVATE'),
  theme: text('theme').notNull().default('standard'),
  coverUrl: text('cover_url'),
  /** FULL | GAPS */
  mode: text('mode').notNull().default('FULL'),
  /** TTS | FILE | YOUTUBE */
  source: text('source').notNull().default('TTS'),
  mediaUrl: text('media_url'),
  youtubeUrl: text('youtube_url'),
  /** A video played as sound only (its picture hidden). */
  audioOnly: boolean('audio_only').notNull().default(false),
  /** The computer voice's language, for TTS. */
  ttsLang: text('tts_lang').notNull().default('en-GB'),
  /**
   * SEGMENTS: each segment is played on its own (it needs times, unless the computer voice reads it);
   * WHOLE: the whole recording is played through, like an exam's note completion.
   */
  playback: text('playback').notNull().default('SEGMENTS'),
  /** How many times each segment (SEGMENTS) or the whole recording (WHOLE) may be played; 0 = as often as they like. */
  maxPlays: integer('max_plays').notNull().default(3),
  segments: jsonb('segments').$type<Array<{ id: string, start: number, end: number, text: string, speaker?: string, heading?: string }>>().notNull().default([]),
  playsCount: integer('plays_count').notNull().default(0),
  createdAt: created(),
  updatedAt: updated()
}, t => [
  index('dictations_author_idx').on(t.authorId, t.updatedAt),
  index('dictations_visibility_idx').on(t.visibility, t.updatedAt)
])

/** One go at a dictation: its mark. */
export const dictationAttempts = pgTable('dictation_attempts', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  dictationId: uuid('dictation_id').notNull().references(() => dictations.id, { onDelete: 'cascade' }),
  percent: integer('percent').notNull().default(0),
  createdAt: created()
}, t => [
  index('dictation_attempts_user_idx').on(t.userId, t.createdAt),
  index('dictation_attempts_dictation_idx').on(t.dictationId, t.createdAt)
])

/**
 * Time spent in the app: per user, Tashkent day and page (the route's pattern, as /tests/[slug]/READING),
 * the seconds the page was open and in use (visible, and touched or playing in the last few minutes)
 * and how many times it was opened. Admins are not counted.
 */
export const usageDaily = pgTable('usage_daily', {
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  day: date('day', { mode: 'string' }).notNull(),
  path: text('path').notNull(),
  seconds: integer('seconds').notNull().default(0),
  views: integer('views').notNull().default(0)
}, t => [
  primaryKey({ columns: [t.userId, t.day, t.path] }),
  index('usage_daily_day_idx').on(t.day)
])

/**
 * Ads: a sponsor's (or Mockmee's own) card shown in the app's ad places to the people it targets:
 * students, teachers or visitors not signed in; an exam; a language; buyers or not. It runs between
 * its dates while active; among those that fit, the higher priority shows first, and nobody sees one
 * more than daily_cap times a day (0: no limit).
 */
export const ads = pgTable('ads', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** SPONSOR (labelled "Ad") | HOUSE (Mockmee's own promotion). */
  kind: text('kind').notNull().default('SPONSOR'),
  /** Who paid for it, for the admins' list and reports. */
  advertiser: text('advertiser'),
  title: text('title').notNull(),
  body: text('body'),
  imageUrl: text('image_url'),
  /** Where a click goes: https://… or a page of the site (/packs/…). */
  linkUrl: text('link_url').notNull(),
  ctaLabel: text('cta_label'),
  /** The ad places it shows in (shared/utils/ads.ts). */
  placements: text('placements').array().notNull().default([]),
  /** student | teacher | guest; empty: everyone. */
  audiences: text('audiences').array().notNull().default([]),
  /** IELTS | MULTILEVEL; empty: any exam. */
  exams: text('exams').array().notNull().default([]),
  /** uz | ru | en (the site's language); empty: any. */
  locales: text('locales').array().notNull().default([]),
  /** ALL | FREE (has bought nothing) | PAYING (has bought something). */
  buyers: text('buyers').notNull().default('ALL'),
  startsAt: timestamp('starts_at', { withTimezone: true }),
  endsAt: timestamp('ends_at', { withTimezone: true }),
  active: boolean('active').notNull().default(true),
  priority: integer('priority').notNull().default(0),
  dailyCap: integer('daily_cap').notNull().default(3),
  createdById: uuid('created_by_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: created(),
  updatedAt: updated()
}, t => [index('ads_active_idx').on(t.active)])

/** An ad's views (seen on screen) and clicks per Tashkent day and place. */
export const adDaily = pgTable('ad_daily', {
  adId: uuid('ad_id').notNull().references(() => ads.id, { onDelete: 'cascade' }),
  day: date('day', { mode: 'string' }).notNull(),
  placement: text('placement').notNull(),
  views: integer('views').notNull().default(0),
  clicks: integer('clicks').notNull().default(0)
}, t => [primaryKey({ columns: [t.adId, t.day, t.placement] })])

/**
 * How often one person saw and clicked an ad on a day: the daily limit, and how many people an ad
 * reached. A person is a user id, or for a visitor not signed in a random id kept in a cookie.
 */
export const adViewers = pgTable('ad_viewers', {
  adId: uuid('ad_id').notNull().references(() => ads.id, { onDelete: 'cascade' }),
  viewer: text('viewer').notNull(),
  day: date('day', { mode: 'string' }).notNull(),
  views: integer('views').notNull().default(0),
  clicks: integer('clicks').notNull().default(0)
}, t => [primaryKey({ columns: [t.adId, t.viewer, t.day] }), index('ad_viewers_day_idx').on(t.day)])

/**
 * Stories: rings at the top of the student and teacher home pages that open full screen, like
 * Instagram's. Admins make them. A story is a run of slides (photos or videos, each with an
 * optional caption and link) and shows to the people it targets between its dates.
 */
export const stories = pgTable('stories', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** The name under the ring (short). */
  title: text('title').notNull(),
  /** The round picture in the ring; the first slide's picture when empty. */
  coverUrl: text('cover_url'),
  /** StorySlide[] (shared/utils/stories.ts), in order. */
  slides: jsonb('slides').$type<{ id: string, kind: 'IMAGE' | 'VIDEO', url: string, duration: number, caption: string | null, linkUrl: string | null, linkLabel: string | null }[]>().notNull().default([]),
  /** student | teacher; empty: both. */
  audiences: text('audiences').array().notNull().default([]),
  /** IELTS | MULTILEVEL; empty: any exam. */
  exams: text('exams').array().notNull().default([]),
  /** uz | ru | en (the site's language); empty: any. */
  locales: text('locales').array().notNull().default([]),
  startsAt: timestamp('starts_at', { withTimezone: true }),
  endsAt: timestamp('ends_at', { withTimezone: true }),
  active: boolean('active').notNull().default(true),
  /** Its place in the row (smaller first); stories not seen yet come before seen ones. */
  sortOrder: integer('sort_order').notNull().default(0),
  createdById: uuid('created_by_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: created(),
  updatedAt: updated()
}, t => [index('stories_active_idx').on(t.active)])

/** What one person saw of a story: the slides they reached, and the links they opened. */
export const storyViews = pgTable('story_views', {
  storyId: uuid('story_id').notNull().references(() => stories.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  seenSlides: text('seen_slides').array().notNull().default([]),
  taps: integer('taps').notNull().default(0),
  firstSeenAt: timestamp('first_seen_at', { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow()
}, t => [primaryKey({ columns: [t.storyId, t.userId] }), index('story_views_user_idx').on(t.userId)])

/**
 * The mistakes notebook (mistakes.ts): what a student did with a question they got wrong or saved.
 * The wrong answers themselves come from `answers`; a row here says it was saved, mastered (a
 * right answer on a retry after the last wrong one) and how often it was retried.
 */
export const mistakeNotes = pgTable('mistake_notes', {
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  itemId: uuid('item_id').notNull().references(() => questionItems.id, { onDelete: 'cascade' }),
  /** The result it was saved from (for the test's name). */
  attemptId: uuid('attempt_id').references(() => attempts.id, { onDelete: 'set null' }),
  saved: boolean('saved').notNull().default(false),
  savedAt: timestamp('saved_at', { withTimezone: true }),
  masteredAt: timestamp('mastered_at', { withTimezone: true }),
  retries: integer('retries').notNull().default(0),
  lastRetryAt: timestamp('last_retry_at', { withTimezone: true }),
  lastRetryCorrect: boolean('last_retry_correct'),
  createdAt: created(),
  updatedAt: updated()
}, t => [primaryKey({ columns: [t.userId, t.itemId] }), index('mistake_notes_user_idx').on(t.userId)])

/** A conversation with the AI tutor (tutor.ts). */
export const tutorChats = pgTable('tutor_chats', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  createdAt: created(),
  updatedAt: updated()
}, t => [index('tutor_chats_user_idx').on(t.userId, t.updatedAt)])

export const tutorMessages = pgTable('tutor_messages', {
  id: uuid('id').primaryKey().defaultRandom(),
  chatId: uuid('chat_id').notNull().references(() => tutorChats.id, { onDelete: 'cascade' }),
  /** user | assistant */
  role: text('role').notNull(),
  content: text('content').notNull(),
  /** A question the message is about (a mistake from the notebook), as the tutor was shown it. */
  context: jsonb('context').$type<{ kind: 'QUESTION', groupId: string, label: string } | { kind: 'PRACTICE', slug: string, skill: string, label: string } | null>(),
  createdAt: created()
}, t => [index('tutor_messages_chat_idx').on(t.chatId, t.createdAt)])

/** Learners' certificates and result posters, added by admins, drifting past on the home page. */
export const successStories = pgTable('success_stories', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** The learner's name: the picture's alternative text. */
  name: text('name').notNull(),
  /** The certificate or result poster (it shows the score itself). */
  photoUrl: text('photo_url'),
  /** IELTS | MULTILEVEL */
  exam: text('exam').notNull(),
  /** uz | ru | en; empty: any. */
  locales: text('locales').array().notNull().default([]),
  active: boolean('active').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: created(),
  updatedAt: updated()
})

/** A placement test taken at onboarding (or later), the start of the daily plan. */
export const placementResults = pgTable('placement_results', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  /** A1..C1 */
  level: text('level').notNull(),
  correct: integer('correct').notNull(),
  total: integer('total').notNull(),
  /** Right answers by area: grammar, vocabulary, reading, listening. */
  areas: jsonb('areas').$type<Record<string, { correct: number, total: number }>>().notNull().default({}),
  answers: jsonb('answers').$type<Record<string, string>>().notNull().default({}),
  createdAt: created()
}, t => [index('placement_results_user_idx').on(t.userId, t.createdAt)])

/**
 * The daily live speaking practice with Mee (pages/tutor/talk.vue): a voice conversation through
 * Deepgram's voice agent, five minutes a day. What both said is kept for the feedback afterwards.
 */
export const talkSessions = pgTable('talk_sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  topic: text('topic').notNull(),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
  endedAt: timestamp('ended_at', { withTimezone: true }),
  /** Seconds the call lasted (what counts against the day's minutes). */
  seconds: integer('seconds').notNull().default(0),
  transcript: jsonb('transcript').$type<{ role: 'user' | 'assistant', text: string }[]>().notNull().default([]),
  /** Mee's notes on the call, written once when asked for. */
  feedback: jsonb('feedback').$type<TalkFeedback | null>(),
  createdAt: created()
}, t => [index('talk_sessions_user_idx').on(t.userId, t.startedAt)])
