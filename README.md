# Mockmee (mockmee.uz)

Online **IELTS** (Academic & General Training) and **Multilevel (CEFR)** English mock tests, gamified courses, vocabulary training, and teacher classroom tools. Anyone can browse the test and course catalogues; sitting a test or enrolling in a course uses a free sign-in (Telegram or Google), which saves every result and connects students with their teachers and AI/human examiners.

Built with Nuxt 4 (SSR), Nuxt UI v4, Tailwind CSS v4, Nitro, Drizzle ORM on PostgreSQL, and JWT cookie auth with Google OAuth and Telegram Login. The tests, exam screens, review, and builder share the `erp-lms/ielts-test` data structure, question types, marking rules, and import/export format across both Multilevel and IELTS formats.

## What it does

- **Open to browse, signed in to sit.** `/tests`, `/Tests/{slug}`, `/courses`, and the public answer & sample hubs (`/listening`, `/reading`, `/writing`) are server-rendered with structured data and listed in `/sitemap.xml`.
- **IELTS & Multilevel in one platform.** Students choose their target exam (`IELTS` or `MULTILEVEL`) during onboarding. Listening and Reading are scored on the 0–75 scale (Multilevel) or 0–9 half-band scale (IELTS); Writing and Speaking support both AI evaluation and teacher/examiner marking.
- **Full tests or one part at a time.** `/tests` lists full tests, single parts (Listening and Reading parts, Writing tasks, Speaking parts), or curated **Packs** (`/tests?view=packs`, `/packs/{slug}`), filtered by keywords, skill, part, and question type. A single part is sat at `/tests/{slug}/{skill}?part=N` with its own share of the time.
- **Gamified Courses & LMS (`/courses`, `/courses/manage/{id}`).** Duolingo-style gamified course paths alongside Tutor LMS–style modules, lessons, interactive quizzes (`QuestionPlayer` / `QuestionEditor`) including matching, sorting and speaking questions with pictures and sounds, and file/text assignments with teacher grading.
- **Vocabulary & Spaced Repetition (`/words`, `/teacher/vocabulary`).** A **Tilmoch** translator in Practice Mode and on review pages (select words, press Translate), **Speechify TTS** pronunciation cached in S3, personal word lists with Leitner spaced-repetition review (`shared/utils/word-review.ts`), and teacher-created vocabulary decks with flashcards, word games (`/words/play`), mastery matrices, and CSV exports.
- **Teacher Panel (`/teacher`, `/classes`, `/mocks`, `/builder`).** Teachers create classes (`/join/CODE`), track student skill levels and attempt history, assign any mix of test skills and parts (across tests) or vocabulary decks, schedule live online classes with Google Calendar / Meet (`/online`), author private isolated tests (`visibility = 'PRIVATE'`) shared only with chosen classes or students, and run in-person proctored **Mock Sessions** (`/mocks`, `/seat`).
- **Builder (`/builder`, admins & teachers).** Listening parts (with one-click AssemblyAI WebVTT transcription), Reading passages, Writing tasks, and Speaking parts in a library, assembled into tests section by section with `erp-lms/ielts-test` JSON import/export (see `examples/multilevel-practice-test-1.json`).
- **Mee, the AI tutor (`/tutor`).** A chat with Mee (the raindrop mascot) about the exam, a question in the Mistakes notebook, or the practice paper the learner has open: on practice papers Mee floats beside the paper, sees the learner's answers or draft, and gives hints rather than the key. Daily message limits are higher with Premium.
- **Daily speaking with Mee (`/tutor/talk`).** From the AI tutor's chat box (the voice button) or its sidebar, a full-screen live voice call with Mee on the day's topic, up to five minutes a day; Mee keeps turns short and recasts mistakes, and after the call the learner gets notes (strengths, better ways to say things, useful phrases, a level) and the transcript. Runs on Deepgram's Voice Agent (`DEEPGRAM_API_KEY`), relayed through `/_ws/talk` so the key never reaches the browser; the reverse proxy must pass WebSocket upgrades there. `TALK_THINK_MODEL` (default `gpt-4o-mini`) and `TALK_VOICE` (default `aura-2-thalia-en`) can change Mee's brain and voice.
- **Mistakes notebook (`/mistakes`) and Prediction tests (`/predictions`).** Every wrong answer from finished Listening and Reading attempts is collected for review and retry; Prediction tests are Premium papers built around the topics expected next.
- **Free score calculators (`/calculator/multilevel`, `/calculator/ielts`).** Public, server-rendered raw-score to scaled-score / band calculators, using the same conversion tables as the marking code (`shared/utils/calculators.ts`).
- **Certificates on the landing page (`/admin/results`).** Admins upload learners' result posters; active ones scroll in two marquee rows on the home page, filtered by locale.
- **Marking (`/marking`, admins & teachers).** Queue of student Writing and Speaking submissions with AI draft suggestions, criteria breakdown, and instant Telegram/FCM notification upon release.

## Access, Packs, and Credits

| Free tests | Test Packs (`/packs/{slug}`) | Reward Credits (`/earn`) |
| --- | --- | --- |
| Every test marked Free, checked instantly with score, band/CEFR level, answer key, and daily AI explanations | Curated bundles of premium tests or skill parts unlocked permanently upon purchase | Earned by inviting friends or joining the Multilevel / IELTS Telegram channels; 1 credit unlocks 1 premium test permanently |

- **Packs** are managed on `/admin/packs` and sold via **Click.uz** (`/api/billing/click/prepare` and `/api/billing/click/complete`) or via Telegram (`NUXT_PUBLIC_SALES_TELEGRAM`) where an admin grants the order on `/admin/users` or `/admin/orders`.
- Legacy routes (`/pricing`, `/promo`, `/packs`) redirect to `/tests?view=packs`.

### AI feedback on Writing

With `OPENAI_API_KEY` set, Writing gets a **Get AI feedback** button: on the practice screen
after writing, and on a handed-in Writing's result while it waits for an examiner. OpenAI's
`gpt-6-luna` (a low-cost reasoning model; `AI_FEEDBACK_MODEL` and `AI_FEEDBACK_EFFORT` change the
model and its reasoning effort, `medium` by default) rates
each task on task achievement, organisation, vocabulary and grammar (0–5, anchored to CEFR),
lists the corrections that matter most and rewrites one sentence a level up; the score out of 75
is worked out from those marks (Task 1.1 counts 20%, Task 1.2 30%, Task 2 50%) and is shown as an
estimate. The answer is structured output checked against a schema, and the essays are not stored
by OpenAI (`store: false`). It runs in the background (`ai_reviews`); the page waits for it, and a Telegram message
says when it is ready. Without Premium a user gets `AI_FEEDBACK_FREE_PER_MONTH` (2) a month, with
Premium `AI_FEEDBACK_PREMIUM_PER_DAY` (10) a day; staff have no limit; failed ones do not count.
Reward bonuses an admin grants (`users.ai_bonus_reviews`) are used once the allowance runs out.

### Speaking, as the exam runs it

Speaking runs by itself, like the exam (and like the edumoschool speaking bot it follows): a
microphone check (record three seconds, hear it back), then for each part a short introduction,
and for each turn the examiner reading the question aloud, the time to prepare, a beep and the
recording, straight on to the next. Part 1.1 and 1.2 are answered question by question (5 + 30
seconds; the pictures of Part 1.2 10 + 45), Part 2 and Part 3 in one turn of 60 + 120 seconds
(`shared/utils/speaking.ts`; a part's own times from the builder win). There is no going back and
no second take; "Start now" and "Finish answer" only cut a wait short. Each answer is its own
recording (`speaking_responses.position`), uploaded while the exam goes on.

The examiner's voice is OpenAI text-to-speech (`AI_TTS_MODEL`, `gpt-4o-mini-tts` by default;
`AI_TTS_VOICE`, `sage`), made once per question and kept in storage (`tts/…`); without OpenAI or
storage the browser's own voice reads the question.

### AI feedback on Speaking

Each recording is read from our own storage (never from an address the browser sends; a practice
recording must be the user's own upload) and transcribed with its word timings by Deepgram
(`DEEPGRAM_API_KEY`; `nova-3`, or `DEEPGRAM_MODEL`) or ElevenLabs (`ELEVENLABS_API_KEY`;
`scribe_v2`, or `ELEVENLABS_MODEL`). With both, `TRANSCRIBER` (`deepgram` or `elevenlabs`) picks the
first and the other is its backup. Fillers like "um" are kept, and the timings give each answer's
speed, pauses, fillers and how clearly each word came through (`server/utils/speech-metrics.ts`).

Each part is then marked on its own, all at once, as an examiner would: a CEFR sub-level (A1 …
C1+) on fluency, vocabulary, grammar, pronunciation (judged from the recognition's evidence, since
the model cannot hear) and task achievement, a comment on every answer, corrections, better words,
pronunciation tips and a model answer a level up. Each sub-level has its points on the 0–75 scale
(set so a part marked B2 throughout lands in the B2 band), an answer far shorter than its time
caps fluency and task achievement, and the parts weigh 20% (1.1), 25% (1.2), 25% (Part 2) and 30%
(Part 3) (`server/utils/speaking-score.ts`). A short last call writes the summary.

A handed-in Writing or Speaking gets one AI review automatically, free (it does not count toward the
allowance). On the marking page examiners see it as **AI suggests …** and can fill an empty score and
feedback with **Use AI draft**, then change what they hear differently.

### Languages

The site is in English, Uzbek (Latin script) and Russian (`@nuxtjs/i18n`, messages in
`i18n/locales/*.json`, Russian plural rules in `i18n/i18n.config.ts`). The address stays the same in
every language: the choice is kept in the `lang` cookie (the browser's language on a first visit)
and, once signed in, on the account (`users.locale`), so the bot writes to each user in their
language (`server/utils/messages.ts`; before they choose, the bot follows their Telegram app's
language). Dates and numbers follow the language. AI feedback is written in it too: comments,
strengths and priorities in Uzbek or Russian, while the candidate's words and the corrections stay
in English. The exam screens keep English instructions, as the real exam does; the admin and
builder pages are in English.

### Teacher panel, classes, and mock sessions

Any user can become a teacher from `/teach` or by creating their first class at `/classes` (legacy `/centres` and `/centre` routes redirect here). The Teacher panel (`/teacher`) has its own layout and navigation (`shared/utils/areas.ts`):

- **Classes & Assignments (`/teacher/classes`, `/classes/{id}`)**: Each class has a join link (`/join/CODE`). Teachers see each student's level per skill, activity, and attempt history, and set assignments (one or more pieces, each a whole skill or a single part, mixed across tests, in `assignment_pieces`; or a vocabulary deck) with due dates and Telegram reminders (`reminders:work`). A student has handed in an assignment once every piece is done. Once an assignment is due (or, with no due date, a week after it was set), the hourly `reminders:missed-work` job sends the class's teacher one message listing the students who have not handed it all in, with how much each did, and a button to the class.
- **Isolated Teacher Tests (`/builder`)**: Teachers can build their own private tests and library parts (`visibility = 'PRIVATE'`, `server/utils/test-access.ts`), which are hidden from the public catalogue and visible only to the classes or individual students the teacher grants access to.
- **Online Classes (`/online`)**: Teachers connect Google Calendar (`/auth/google-calendar`) to schedule live lessons with Google Meet links; `lessons:remind` notifies students 15 minutes before class starts.
- **In-person Mock Sessions (`/mocks`, `/seat`)**: Teachers and admins run proctored mock exam sessions using mock credits. Candidates check in at room computers via a 6-digit seat code on `/seat` (`mockOnly` accounts restricted strictly to the active session's unlocked sections) while the invigilator monitors live progress, enters marks, and exports CSV results.

### Gamified courses

- **Courses (`/courses`, `/courses/manage/{id}`)**: Teachers and admins build multi-module courses (`courses`, `course_modules`, `course_lessons`) containing video/article lessons, interactive quizzes (`lesson_exercises`, `exercise_questions`), and file/text assignments (`course_assignment_submissions`). Students progress along a Duolingo-style path (unit → lesson → exercises) or a standard curriculum view. A course exports to one JSON file (`mockmee/course`, from Export in the builder) and imports as a new private draft (Import course), with every unit, item, exercise and question (`server/utils/course-file.ts`).
- **Exercise questions**: 16 types, among them matching pairs, sort into groups and speaking (read aloud, checked word by word, or answer by voice, marked by AI and then the teacher). Choices, pairs and cards can carry pictures and sounds.

### Vocabulary, Tilmoch translator & Speechify TTS

- **Translator (`/api/translate`)**: In Practice Mode (Reading and Listening) and on review pages, selected words are translated into Uzbek or Russian by **Tilmoch / Tahrirchi** (`TILMOCH_API_KEY`) and can be saved to the user's word list (`/words`).
- **Vocabulary Voice (`/api/tts/vocab`)**: Pronunciations are generated via **Speechify TTS** (`SPEECHIFY_API_KEY`, `simba-3.5`) and cached permanently in S3 (`server/utils/vocab-voice.ts`).
- **Decks & Spaced Repetition (`/words`, `/teacher/vocabulary`)**: Personal words follow a 5-box Leitner review schedule (`shared/utils/word-review.ts`). Teachers also author structured vocabulary decks (`vocab_decks`, `vocab_cards`) assigned to classes, complete with flashcard study, interactive games (`/words/play`), per-word mastery matrices, and CSV exports.

### Growth dashboard

`/admin/growth` (admins) shows the last 7, 30 or 90 days in Tashkent days, each figure beside the
period before: new and active users per day, revenue per day (orders that cost money), how far new
users get (onboarding, a first test, the bot, a payment), how they signed in and how many were
invited, weekly retention of the last eight weeks' signups, the most sat tests and revenue by plan.
Charts are plain SVG (`app/components/viz`), with a tooltip on hover and a table under each.

### Usage

`/admin/usage` (admins, under Reports) shows how long students and teachers spend in the app and
where, over the last 7, 30 or 90 Tashkent days beside the period before: hours, people, minutes per
person a day and pages opened; time and people per day; time per feature (Reading test, My Words,
Live Speaking, Test builder…) and per page; and the 100 people who spend the most, each opening
their own days, features and pages. Students only or teachers only is a filter.

The page counts it (`app/plugins/usage.client.ts`): a page counts while the tab is visible and in
use, touched in the last three minutes or playing a recording or video (on test screens, fifteen
quiet minutes are allowed). Totals go to `POST /api/me/usage` every minute and when the tab is hidden
or closed, and are kept per user, day and page in `usage_daily`. A page is its route's pattern
(`/tests/[slug]/READING`), never a test's own address; features group pages
(`shared/utils/usage.ts`). Admins are not counted.

### Ads

`/admin/ads` (admins) runs our own ads: sponsor cards, labelled "Ad", and our own promotions,
labelled "From Mockmee". Each ad has a heading, a line of text, an optional picture (uploaded or an
https link), a link (https, or a page of the site), a button label, start and end dates, a priority
(0–10) and a cap on how many times a day one person sees it. It shows only in the places ticked for
it: the student dashboard, the test catalogue, the result page after a score, Discover, the public
answer pages and the teacher dashboard. There are no ad places on exam screens, reviews, sign-in or
onboarding. It can be limited to students, teachers or visitors who are not signed in; to Multilevel
or IELTS; to a language; and to people who have bought something, or who have not.

A page has one `<AdSlot placement="…" />` at most (`app/components/AdSlot.vue`). It asks
`GET /api/ads` for the ad that fits this person there: their targeting, today's cap, and any ads they
hid today on this device. The highest priority wins, then the ad they have seen least today. A view
counts once half the card has been on screen for a second (`POST /api/ads/:id/view`). Clicks go
through `/api/ads/:id/click`, which counts them and redirects to the link; links off the site open in
a new tab with `rel="sponsored nofollow noopener"`. Visitors who are not signed in are told apart by
an `adv` cookie, and admins are never counted. Numbers are kept per ad, day and place (`ad_daily`)
and per ad, person and day (`ad_viewers`). From those, each ad's panel shows views, clicks, click
rate and people reached, by day and by place, with a CSV report to send the advertiser.

### Stories

The student dashboard and the Teacher panel's home have a row of story rings, like Instagram's. A
ring stays bright until every slide of its story has been seen, then turns grey, and stories not seen
yet come first. Tapping a ring opens the story full screen, growing out of the ring
(`app/components/story/Viewer.vue`):

- **Moving:** tap the right of a slide to go on and the left to go back; hold to pause, which also
  hides the bars and caption.
- **Changing story:** swipe sideways to turn to the next or previous story on a 3D cube; a short
  swipe springs back. A story that ends turns to the next one by itself.
- **Closing:** swipe down, press Back on the phone, press Esc or tap ×.
- **Keyboard:** arrow keys move through slides and stories.
- **Photos and videos:** photos run for their own time (3–15 s). A video plays to its end (one minute
  at most), with sound when the browser allows it.
- **Photo shape:** a photo close to the screen's shape fills it; any other sits on a blurred copy of
  itself.
- **Captions and links:** a caption sits at the bottom of a slide, with an optional link button.
  Links off the site open in a new tab.

`/admin/stories` (admins) makes them:

- each story has a name, a ring picture (the first photo by default), photo and video slides
  (uploaded or linked), a caption and link per slide, who sees it (students, teachers, an exam, a
  language), start and end dates, and an on/off switch;
- the list is the row's order;
- each story shows how many people opened it, how many saw every slide, and its link taps;
- **Watch** plays a story, or the editor's draft, the way people see it. Watching it there is not
  counted.

What each person has seen is kept in `story_views`. Link taps go through `/api/stories/:id/go`, which
counts the tap and then follows the link.

### Catalogue order

On the builder's Tests tab, admins have **Catalogue order**: the exam's published public tests in the
order students see on `/tests`, to drag into place (by the handle, with a mouse or a finger) or move
with each row's buttons, then save (`tests.sort_order`). Tests not placed yet, such as newly published
ones, come first (pinned first, then by the numbers in the title); pinning a test takes it out of the
arranged order and puts it at the top. Single parts on `/tests` follow their tests' order.

### Leaderboard

`/leaderboard` ranks every student by XP, this week (from Monday, Tashkent time) or all time: the
top three on a podium, then the rest of the top 50, and the learner's own place pinned at the bottom
when they are further down. Names show as first name and initial; the board is cached for a minute
(`server/utils/leaderboard.ts`).

### Live mock (retired)

The live mock pages (`/live`, `/admin/live`) are gone: `/live` now redirects to `/tests`. The tables,
the admin API under `/api/admin/live` and the hourly `live:mocks` job are kept so past mocks and
their attempts stay readable; with no mock scheduled the job does nothing.

### Tests as PDF (Premium)

Premium users (and staff) have a **PDF** button on each test card and **Download PDF** on a test's
page. It opens `/tests/{slug}/pdf`: the whole test as an A4 paper (Reading passages and questions
with lines in the gaps, Writing tasks with lines to write on, Speaking cards, a note that Listening's
recording is played on the site) and, if wanted, the answer key at the end. The browser's print
window opens by itself; "Save as PDF" saves it. The paper comes from `/api/tests/{slug}/paper`,
which answers 402 without Premium.

### Exam plan

On **My results** a user sets the day of their exam and a target (B1 38+, B2 51+, C1 65+). They
get a countdown, each skill's level now (the average of their last three whole sections, or AI
estimates for Writing and Speaking), and this week's goals: a whole section of each skill below
target (all four in the last month), and their two weakest spots to practise. Goals tick off as they
do them; weeks run Monday to Sunday, Tashkent time (`server/utils/study-plan.ts`).

The bot writes each morning at 09:41 Tashkent (`reminders:plan`): 60, 30, 14, 7, 3 days and the day
before the exam, good luck on the day, and a nudge after three days without practice (at most every
three days), each naming the next goal. At most one message a day per user.

### Weak spots

**My results** opens with where the user loses marks (`/api/me/insights`, `server/utils/insights.ts`):
Listening and Reading by task type and part (their answers over the last 180 days), Writing and
Speaking by criterion and task (their last 10 AI reviews), and each skill's score over time. Up to
four weak spots (a task type under 70% right over at least 4 questions, or the lowest criterion
under 4/5) come with a **Practise** button for one part of a published test that has that task
type, or that task or part: one they can open and have not done first.

### Sharing results

A scored result has **Share result**: a 1200×630 picture ("Aziz scored 58/75, B2 in Multilevel
Reading", with the sharer's invite link), sent to Telegram, the phone's share sheet, copied, or
saved. The link opens `/share/<token>`, whose preview is the picture and whose button takes the
friend to the same test through the invite link. Links are signed with `JWT_ACCESS_SECRET`, so
only results their owner shared can be opened. The picture is drawn on the server (satori +
sharp) with the Roboto files in `server/assets/fonts` (SIL Open Font License).

### Telegram messages

The bot tells users when their Writing or Speaking is marked, when their AI feedback is ready, and
when an invite earns them credits, with a button back to the page. They can turn this off in
Settings.

A signed-in user who has not joined the bot gets a popup a few seconds into the app (at most once
every three days; "Not now" waits that long): **Join the bot** opens
`t.me/<bot>?start=<signed code>`, and pressing Start there connects their Telegram to their
account (also for Google accounts) and marks them as joined; the popup closes by itself. Settings
has the same button. Blocking the bot marks them as not joined again.

Before showing the popup the server asks Telegram whether the bot can already write to the user
(they pressed Start before, or allowed it when signing in with Telegram); if so they count as
joined and see nothing. After "Join the bot" the popup stays away for a day even if the Start was
not noticed.

The bot's webhook goes to `<site>/api/telegram/webhook`: set on start from an https
`NUXT_PUBLIC_SITE_URL`, and corrected to the address users are actually on when they open the join
link (Telegram's calls carry a secret made from the bot token). An admin can see where it points
and Telegram's last delivery error at `/api/admin/telegram` (add `?fix=1` to point it at the
address that page was opened on). Set `TELEGRAM_WEBHOOK=false` if the same bot's webhook is used
by something else (it cannot also be read with getUpdates).

### Promo codes and reminders

`/admin/promos` makes codes that take a percentage or an amount off plans (all, or some), or give
days of Premium on their own; each can have a usage limit and a last day, and each user uses a
code once. Buyers type it on Pricing, or follow its link (`/pricing?promo=CODE`, **Copy link**);
a code that brings the price to nothing switches the plan on without payment. The list shows each
code's uses and what it brought in.

Every hour a background job tells users in Telegram that their Premium ends within three days, and
again the day after it ended. `PREMIUM_RENEW_PROMO=CODE` adds that promo code to both messages (for
users who can still use it). An admin can run the job now with
`POST /api/admin/tasks/reminders:premium` (and `reminders:plan` for exam plan reminders, `live:mocks` for live mocks, `reminders:missed-work` for the teachers' missed-homework messages).

### Earning credits

Besides buying Premium, a user can open single Premium tests with **credits** they earn (not to be
confused with marking credits, shown as "Markings"). One credit opens one Premium test for good;
the test page offers it when they have enough. `/earn` shows the balance, the invite link and the
tasks.

- **Invite friends**: each user's link is `https://mockmee.uz/r/<code>`. A friend who opens it
  and makes an account within 30 days on that device starts with `REWARD_REFERRED_CREDITS` (1);
  the inviter gets `REWARD_REFERRER_CREDITS` (2) when that friend finishes their first test, at
  most `REFERRAL_MONTHLY_CAP` (30) friends in 30 days, so made-up accounts do not pay.
- **Join the Telegram channel**: set `TELEGRAM_CHANNEL=@yourchannel` and make the sign-in bot
  (`TELEGRAM_BOT_TOKEN`) an **admin of the channel** (it only needs to see members). The user
  joins, presses "I've joined — check", and the bot confirms they are in it:
  `REWARD_TELEGRAM_CHANNEL_CREDITS` (1), once. Their account needs Telegram linked; the page
  offers to connect it.
- `TEST_UNLOCK_CREDITS` (1) is what one test costs. Set any reward to `0` to turn it off.

## Exam formats (Multilevel & IELTS)

### Multilevel (CEFR)

| Section | Parts | Questions | Time |
| --- | --- | --- | --- |
| Listening | 6 | 35 (1–8, 9–14, 15–18, 19–23, 24–29, 30–35) | ~35 min |
| Reading | 5 | 35 (1–6, 7–14, 15–20, 21–29, 30–35) | 60 min |
| Writing | Task 1.1, Task 1.2, Task 2 (stored as tasks 1–3) | — | 60 min |
| Speaking | Part 1.1, 1.2, 2, 3 (stored as parts 1–4) | — | ~15 min |

Raw Listening and Reading scores convert to 0–75 with the official tables
(`server/utils/score.ts`); CEFR: 65+ C1, 51+ B2, 38+ B1, below that A2 (shown as "Below B1").

### IELTS (Academic & General Training)

| Section | Parts | Questions | Time |
| --- | --- | --- | --- |
| Listening | 4 | 40 | ~32 min |
| Reading | 3 passages | 40 | 60 min |
| Writing | Task 1 (150+ words), Task 2 (250+ words) | — | 60 min |
| Speaking | Part 1, Part 2 (cue card), Part 3 | — | ~14 min |

Raw Listening and Reading scores out of 40 convert to 0–9 half-bands using official Listening, Academic Reading, and General Training Reading conversion tables (`shared/utils/exams.ts`).

## Setup

```bash
npm ci
cp .env.example .env   # fill in the values
npm run db:migrate     # creates the tables (the server also does this when it starts)
npm run db:seed        # optional: loads examples/multilevel-practice-test-1.json, published
npm run dev            # http://localhost:3000
```

`.env.example` lists every key. In short: `DATABASE_URL`, the JWT secrets,
`NUXT_SESSION_PASSWORD`, the Google OAuth client (redirect URI `<origin>/auth/google`),
optionally a Telegram bot for signing in with Telegram (`TELEGRAM_BOT_TOKEN`),
S3-compatible storage (`S3_*`; uploads are stored public-read, so the bucket must allow
public objects), `NUXT_PUBLIC_SITE_URL` (used in the sitemap and canonical links) and,
optionally, Firebase for push.

### Signing in

Google, Telegram, or both: each button shows only when it is set up.

- **Google**: `NUXT_OAUTH_GOOGLE_CLIENT_ID` / `NUXT_OAUTH_GOOGLE_CLIENT_SECRET`, with the redirect
  URI `<origin>/auth/google`.
- **Telegram**: create a bot with [@BotFather](https://t.me/BotFather) (`/newbot`), then
  `/setdomain` → your site's domain (e.g. `mockmee.uz`), and set `TELEGRAM_BOT_TOKEN`.
  Telegram's own window asks the user to confirm; the server accepts the result only if
  Telegram signed it with that bot's token, within a day. Telegram gives no email, so such an
  account is known by its Telegram id and username. A Google user can add Telegram on their
  Profile (Sign-in → Connect) to sign in either way. Telegram only allows the domain set in
  BotFather, so it cannot be tried on `localhost`; use a tunnel or the live site.

### One person, two accounts

Telegram gives no email, so signing up once with Google and once with Telegram makes two
accounts. They can be combined: when someone signed in to one account proves they own the other's
Telegram or Google, the other account is merged into the one they are using (`/account/merge`,
behind a signed one-hour token naming both accounts). Results, AI feedback, purchases, Premium,
credits and opened tests move over, both ways of signing in open the kept account, and the other
account is deleted. This is offered when:

- on Profile, **Connect Telegram** or **Connect Google** finds that Telegram or Google already has
  an account;
- someone presses Start in the bot from a link made in the other account (the bot answers with a
  **Combine my accounts** button);
- a brand-new account is in onboarding ("Used Multilevel before with Google/Telegram?").

Two accounts that each have a different Google (or a different Telegram) are not combined. To keep
new duplicates from happening, the login page marks the way this device signed in last.

### Admins

New users are students. To make someone an admin:

- **On deploy**: list them in `ADMIN_EMAILS` (Google emails) or `ADMIN_TELEGRAM_IDS` (numeric
  Telegram ids; [@userinfobot](https://t.me/userinfobot) tells you yours), comma-separated.
  They become admins the next time they sign in. Nobody is demoted by leaving the list.
- **In the database** (for example from Coolify's terminal for the Postgres service, `psql`),
  after they have signed in once:

  ```sql
  update users set role = 'admin' where email = 'you@example.com';
  update users set role = 'admin' where telegram_username = 'yourname';
  ```

  Then they sign out and in again (the role is part of the sign-in token).
- **In the app**: an admin can change anyone's role on `/admin/users`.

## Database migrations

Migrations live in `server/database/migrations` and are applied when the server starts
(`server/plugins/migrate.ts`), so a deploy brings the database up to date by itself: whatever
has not run yet runs, in order, in one transaction, and requests wait until it is done. If a
migration fails, the server exits, the deploy's health check fails, and the old version keeps
running.

To change the schema, edit `server/database/schema.ts`, run `npm run db:generate`, review the
new SQL file, and commit it with the code that needs it. Never edit a migration that has been
deployed; add a new one.

- `DB_MIGRATE=false` turns migrating on start off (then run `npm run db:migrate` yourself).
- A database that already has tables but none of this app's migrations is refused. Use an empty
  database, or set `DB_DROP_LEGACY_TABLES=true` for one deploy to drop everything in it and start
  fresh (it does nothing once the first migration is recorded; remove it afterwards).

## Development

```bash
npm run dev        # dev server
npm run lint       # eslint
npm run typecheck  # vue-tsc
npm test           # unit tests (tsx --test)
npm run build      # production build
```

## Where things are

- `server/database/schema.ts` — 66 PostgreSQL tables: users & sessions; tests → sections → section items → parts / writing tasks / speaking parts; attempts, answers, essays, speaking responses, AI reviews; classes, assignments and their pieces, test sharing (`test_groups`, `test_students`), mock sessions; packs, orders, promo codes, reward/credit transactions; courses, modules, lessons, exercises, questions (and the removed speaking studio's tables, kept for their data); vocabulary cache, user words, decks, cards, progress.
- `shared/utils/` — role-partitioned app areas (`areas.ts`), Multilevel & IELTS format/band rules (`exams.ts`), speaking turn sequencing (`speaking.ts`), LMS question types (`lms.ts`), and Leitner spaced-repetition scheduling (`word-review.ts`).
- `server/utils/answers.ts`, `score.ts`, `speaking-score.ts`, `lms-grading.ts` — objective answer checking, 0–75 / band scoring, speaking length caps, and LMS quiz grading.
- `server/utils/content.ts`, `library.ts`, `marking.ts`, `test-file.ts`, `test-access.ts` — papers without keys, builder library, teacher test isolation & audience sharing, marking and review, import and export.
- `server/utils/courses.ts`, `ai-spoken.ts`, `vocab.ts`, `vocab-voice.ts`, `words.ts` — courses & LMS curriculum, marking spoken answers, vocabulary decks, Speechify TTS caching, and personal word lists.
- `server/api/tests/**`, `server/api/courses/**`, `server/api/vocab/**`, `server/api/mocks/**` — core domain APIs for tests, courses, vocabulary decks, and proctored mock sessions.
- `server/api/admin/**` — builder, marking, users, packs, orders, promos, broadcasts, channels, and live mocks.
- `server/utils/billing.ts`, `server/api/billing/**` — access (packs, credits, legacy subscriptions), Click.uz Prepare and Complete, orders.
- `app/pages/tests/**`, `app/pages/courses/**`, `app/pages/words/**`, `app/pages/teacher/**`, `app/pages/admin/**` — student, teacher, and admin UI views.
- `tests/` — unit tests for answer normalization/grading, Multilevel & IELTS scoring, role access boundaries, speaking steps, and Leitner review scheduling.
