// API DTO shapes for accounts and admin lists (camelCase, as returned by /api/*). The test
// shapes, shared with the erp-lms IELTS app, are in ./ielts.ts.

export type UserRole = 'student' | 'teacher' | 'center_owner' | 'admin'

export interface Me {
  id: string
  /** Null for an account made with Telegram. */
  email: string | null
  telegramUsername: string | null
  /** Telegram is linked: the account can sign in with it. */
  telegram: boolean
  /** Messages from the bot (marking done, AI feedback ready, invites). */
  telegramNotify: boolean
  emailNotify: boolean
  emailAvailable: boolean
  /** Has pressed Start in the bot. */
  telegramBot: boolean
  name: string | null
  avatarUrl: string | null
  role: UserRole
  currentLevel: string | null
  learningDuration: string | null
  targetLevel: string | null
  targetScore: number | null
  /** The exam they prepare for, or null before they chose. */
  exam: 'IELTS' | 'MULTILEVEL' | null
  /** IELTS: the overall band they aim for. */
  targetBand: number | null
  onboarded: boolean
  /** Premium now (staff always): every test and every explanation. */
  premium: boolean
  /** Premium time bought before subscriptions were stopped, while it runs. */
  premiumUntil: string | null
  /** Results whose explanations can still be opened today. */
  explanations?: { left: number, limit: number }
  /** Credits earned (invites, the Telegram channel) that open premium tests. */
  rewardCredits: number
  /** Credits one premium test takes to open. */
  unlockCost: number
  /** Premium tests opened with credits. */
  unlockedTests: string[]
  mockOnly?: boolean
  runsMocks?: boolean
  /** May run Speaking mock exams (Multilevel teachers and admins). */
  speakingMocks?: boolean
  /** Has a marking queue (an admin, or a teacher with classes). */
  marks?: boolean
  /** In a teacher's class: that teacher marks my Writing and Speaking. */
  teacherMarks?: boolean
  /** Single parts (section items) bought in packs. */
  unlockedParts?: string[]
  /** The classes I am in as a student, with their teachers. */
  classes?: { id: string, name: string, teacher: string }[]
  /** I have classes of my own (I teach). */
  teaches?: boolean
}

export interface DeviceSessionDto {
  id: string
  deviceLabel: string | null
  userAgent: string | null
  ipAddress: string | null
  lastSeenAt: string
  createdAt: string
  current: boolean
}

export interface AdminUserDto {
  id: string
  name: string | null
  email: string | null
  telegramUsername: string | null
  telegram: boolean
  avatarUrl: string | null
  role: UserRole
  banned: boolean
  createdAt: string
}

export interface Paginated<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}
