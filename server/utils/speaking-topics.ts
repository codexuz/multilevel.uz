import * as z from 'zod/v4'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { ARENA_LEVELS, ROOM_CATEGORY_IDS, levelIndex } from '../../shared/utils/speaking-arena'
import { speakingTopics } from '../database/schema'

/**
 * The Live Speaking topic bank: a starter set put in on first use, which moderators add to and edit
 * (admin/speaking). A topic is a card: the main question, a few more to carry the talk on, and for
 * vocabulary rooms the words to try.
 */

type Seed = [category: string, level: string, title: string, prompt: string, followUps: string[], words?: string[]]

const SEED: Seed[] = [
  // IELTS Speaking (Part 1, 2 and 3 style)
  ['IELTS', 'B1', 'Your hometown', 'Tell your partner about the place where you grew up.', ['What do you like most about it?', 'How has it changed in recent years?', 'Would you like to live there in the future? Why?']],
  ['IELTS', 'B1', 'Free time', 'What do you usually do in your free time?', ['Has this changed since you were a child?', 'Do you prefer spending free time alone or with others?', 'Do people in your country have enough free time?']],
  ['IELTS', 'B1', 'Food', 'Describe a meal you really enjoy.', ['Who usually cooks in your family?', 'Is traditional food still popular with young people?', 'How have eating habits changed in your country?']],
  ['IELTS', 'B2', 'A useful skill', 'Describe a skill you learned that is useful in your life. Say what it is, how you learned it and why it is useful.', ['Which skills should schools teach that they do not?', 'Is it better to learn a skill from a teacher or online?', 'Will people need different skills in twenty years?']],
  ['IELTS', 'B2', 'A memorable journey', 'Describe a journey you remember well. Say where you went, who you were with and why you remember it.', ['Why do people enjoy travelling?', 'Is tourism always good for a place?', 'How will travel change in the future?']],
  ['IELTS', 'B2', 'A person you admire', 'Describe a person you admire. Say who they are, how you know them and why you admire them.', ['What qualities make a good role model?', 'Do famous people have a responsibility to behave well?', 'Are role models more important for children or adults?']],
  ['IELTS', 'B2', 'A book or film', 'Describe a book or film that made you think. Say what it was about and why it stayed with you.', ['Do people read less than they used to?', 'Should films based on true stories be completely accurate?', 'What can young people learn from stories?']],
  ['IELTS', 'C1', 'Technology at work', 'Describe a piece of technology that changed the way people work.', ['Do machines create more jobs than they take away?', 'How should workers prepare for automation?', 'Is constant connection to work a problem?']],
  ['IELTS', 'C1', 'Environment', 'Describe something you do to protect the environment.', ['Whose responsibility is it to protect the environment: governments, companies or individuals?', 'Is it fair to ask poorer countries to cut pollution?', 'What will cities look like in fifty years?']],
  ['IELTS', 'A2', 'Your daily routine', 'Talk about a normal day in your life, from morning to evening.', ['What is your favourite part of the day?', 'What do you do at the weekend?', 'Would you like to change anything in your routine?']],
  ['IELTS', 'A2', 'Weather', 'What is the weather like in your city now?', ['What is your favourite season? Why?', 'What do you like to do on a rainy day?', 'Does the weather change your mood?']],
  ['IELTS', 'B1', 'Music', 'What kind of music do you like and when do you listen to it?', ['Did you ever learn to play an instrument?', 'Is live music better than recorded music?', 'Should music be taught at school?']],

  // Free discussion
  ['DISCUSSION', 'A2', 'My favourite place', 'Where is your favourite place to relax? Describe it.', ['How often do you go there?', 'Who do you go with?']],
  ['DISCUSSION', 'A2', 'Pets', 'Do you have a pet, or would you like one?', ['Which animal makes the best pet?', 'What do pets teach children?']],
  ['DISCUSSION', 'B1', 'City or village', 'Would you prefer to live in a big city or a small town? Why?', ['What would you miss about the other place?', 'Where would you like to raise children?']],
  ['DISCUSSION', 'B1', 'Social media', 'How much time do you spend on social media, and is it a good use of time?', ['Which app could you not live without?', 'Should children under 13 use social media?']],
  ['DISCUSSION', 'B1', 'Dream job', 'Describe your dream job. Why would it suit you?', ['What would a normal day look like?', 'Is money or happiness more important in a job?']],
  ['DISCUSSION', 'B1', 'Learning English', 'What is the hardest part of learning English for you?', ['What helps you most?', 'How do you practise speaking outside class?']],
  ['DISCUSSION', 'B2', 'Friendship', 'What makes someone a good friend?', ['Can you be real friends with someone online only?', 'Do friendships change as we get older?']],
  ['DISCUSSION', 'B2', 'Money and happiness', 'Can money buy happiness?', ['What is the best thing you ever spent money on?', 'Should young people save or enjoy their money?']],
  ['DISCUSSION', 'B2', 'Studying abroad', 'Would you like to study in another country? Where and why?', ['What would be the biggest challenge?', 'Does studying abroad make people more independent?']],
  ['DISCUSSION', 'C1', 'Success', 'How do you define success?', ['Is luck or hard work more important?', 'Does society put too much pressure on young people to succeed?']],
  ['DISCUSSION', 'B1', 'Holidays', 'Describe your best holiday so far.', ['Do you prefer the sea or the mountains?', 'Where would you go with an unlimited budget?']],
  ['DISCUSSION', 'B1', 'Sport', 'Do you play or watch any sport?', ['Should sport be compulsory at school?', 'Why do people love watching football so much?']],

  // Debate
  ['DEBATE', 'B1', 'Homework', 'Students should not get homework.', ['Who benefits from homework?', 'What could replace it?']],
  ['DEBATE', 'B2', 'Online education', 'Online education is better than traditional education.', ['What do students lose when they learn online?', 'Which subjects work best online?']],
  ['DEBATE', 'B2', 'School uniforms', 'All schools should have a uniform.', ['Do uniforms reduce bullying?', 'Do they limit self-expression?']],
  ['DEBATE', 'B2', 'Phones at school', 'Smartphones should be banned in schools.', ['Can phones help learning?', 'Who should decide: teachers, parents or students?']],
  ['DEBATE', 'C1', 'Artificial intelligence', 'Artificial intelligence will do more good than harm.', ['Which jobs will change the most?', 'Should AI be allowed to write school essays?']],
  ['DEBATE', 'B2', 'Fast food', 'Fast food should be taxed like cigarettes.', ['Is it fair to tax what people eat?', 'Whose job is it to teach healthy eating?']],
  ['DEBATE', 'C1', 'Space exploration', 'Money spent on space exploration should be spent on problems on Earth.', ['What has space research given us?', 'Should private companies explore space?']],
  ['DEBATE', 'B1', 'Video games', 'Video games are good for young people.', ['What skills can games teach?', 'How much gaming is too much?']],

  // Podcast-style group talks
  ['PODCAST', 'B2', 'Life hacks', 'Share one small habit that made your life better.', ['How long did it take to become a habit?', 'Which habit would you like to start next?']],
  ['PODCAST', 'B2', 'Hidden talents', 'What is something you are good at that most people do not know?', ['How did you discover it?', 'Would you like to do it as a job?']],
  ['PODCAST', 'B1', 'Weekend plans', 'What are you doing this weekend? Recommend something to the others.', ['What is the best thing to do in your city at the weekend?']],
  ['PODCAST', 'C1', 'Changing your mind', 'Talk about a time you changed your mind about something important.', ['What made you change it?', 'Is changing your mind a strength or a weakness?']],

  // Picture description
  ['PICTURE', 'A2', 'A busy market', 'Imagine a busy market on a Saturday morning. Describe what you can see, hear and smell.', ['What would you buy there?', 'Do you prefer markets or supermarkets?']],
  ['PICTURE', 'B1', 'A family photo', 'Think of a family photo you like. Describe who is in it, where it was taken and what was happening.', ['Why do people keep old photos?', 'Do we take too many photos today?']],
  ['PICTURE', 'B1', 'A city at night', 'Picture a city street at night. Describe the people, the lights and the mood.', ['Do you like going out at night?', 'Is your city safe at night?']],
  ['PICTURE', 'B2', 'A classroom in 2050', 'Describe what a classroom might look like in 2050.', ['What will teachers do?', 'Will students still go to school?']],

  // Vocabulary practice
  ['VOCABULARY', 'B1', 'Travel words', 'Plan a trip together. Try to use all the words on the card.', ['Where are you going and how will you get there?'], ['itinerary', 'destination', 'luggage', 'accommodation', 'sightseeing', 'budget']],
  ['VOCABULARY', 'B2', 'Work words', 'Talk about the job you would like. Use the words on the card.', ['What would your first year be like?'], ['deadline', 'colleague', 'promotion', 'flexible', 'responsibility', 'salary']],
  ['VOCABULARY', 'B2', 'Environment words', 'Discuss one problem in your city and how to solve it. Use the words on the card.', ['Who should pay for the solution?'], ['pollution', 'renewable', 'waste', 'sustainable', 'emissions', 'recycle']],
  ['VOCABULARY', 'C1', 'Opinion words', 'Give your opinion on whether cities should be car-free. Use the words on the card.', ['What would change first?'], ['arguably', 'inevitably', 'drawback', 'outweigh', 'compelling', 'nevertheless']]
]

let seeded = false

/** Puts the starter topics in once, when the bank is empty. */
export async function ensureSpeakingTopics() {
  if (seeded) return
  const db = useDb()
  const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(speakingTopics)
  if (!row?.n) {
    await db.insert(speakingTopics).values(SEED.map(([category, level, title, prompt, followUps, words]) => ({ category, level, title, prompt, followUps, words: words ?? [] })))
    console.info(`[speaking] ${SEED.length} starter topics added`)
  }
  seeded = true
}

/** A topic for a room or a match: of these categories, near this level, chosen at random. */
export async function pickTopic(categories: readonly string[], level: string) {
  await ensureSpeakingTopics()
  const db = useDb()
  const at = levelIndex(level)
  const near = ARENA_LEVELS.filter((_, i) => Math.abs(i - at) <= 1)
  const [topic] = await db.select().from(speakingTopics)
    .where(and(eq(speakingTopics.active, true), inArray(speakingTopics.category, [...categories]), inArray(speakingTopics.level, [...near])))
    .orderBy(sql`(${speakingTopics.level} = ${level}) desc, random()`).limit(1)
  if (topic) return topic
  const [any] = await db.select().from(speakingTopics).where(and(eq(speakingTopics.active, true), inArray(speakingTopics.category, [...categories]))).orderBy(sql`random()`).limit(1)
  return any ?? null
}

/** Today's Daily Topic: the one a moderator set for the day, or one chosen by the date (the same for everyone). */
export async function dailyTopic(day: string) {
  await ensureSpeakingTopics()
  const db = useDb()
  const [set] = await db.select().from(speakingTopics).where(eq(speakingTopics.dailyOn, day)).limit(1)
  if (set) return set
  const pool = await db.select().from(speakingTopics)
    .where(and(eq(speakingTopics.active, true), inArray(speakingTopics.category, ['IELTS', 'DISCUSSION', 'DEBATE'])))
    .orderBy(speakingTopics.createdAt, speakingTopics.id)
  if (!pool.length) return null
  const n = [...day].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)
  return pool[n % pool.length]!
}

/** What a moderator sends to add or edit a topic. */
export const SpeakingTopicBody = z.object({
  title: z.string().trim().min(1).max(80),
  prompt: z.string().trim().min(1).max(400),
  category: z.enum(ROOM_CATEGORY_IDS as [string, ...string[]]),
  level: z.enum(ARENA_LEVELS),
  followUps: z.array(z.string().trim().min(1).max(300)).max(8).default([]),
  words: z.array(z.string().trim().min(1).max(40)).max(12).default([]),
  imageUrl: z.string().url().nullish(),
  dailyOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).or(z.literal('')).nullish(),
  active: z.boolean().default(true)
})
