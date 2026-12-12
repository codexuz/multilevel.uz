const siteName = 'Mockmee'
const siteUrl = (process.env.NUXT_PUBLIC_SITE_URL || 'https://mockmee.uz').replace(/\/$/, '')
const siteDescription = 'Mockmee: online IELTS and Multilevel (CEFR) English mock tests in the official format: Listening, Reading, Writing and Speaking, marked instantly.'
const noIndex = { robots: false, sitemap: false }
// Pages for signed-in people, a mock session's seat, and private links: kept out of search engines
// (an X-Robots-Tag noindex) and out of the sitemap, which otherwise lists every page file. A path
// with /** covers the page itself too (/results and /results/…).
const privatePaths = [
  '/account/**', '/admin/**', '/billing/**', '/builder/**', '/classes/**', '/dashboard', '/feedback/**', '/join/**',
  '/courses/manage/**', '/login', '/marking/**', '/mocks/**', '/online', '/onboarding', '/profile', '/report/**', '/results/**',
  '/seat', '/settings', '/share/**', '/teacher/**', '/words/**'
]

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  modules: [
    '@nuxt/eslint',
    '@nuxt/ui',
    'nuxt-auth-utils',
    '@nuxtjs/robots',
    '@nuxtjs/sitemap',
    '@nuxtjs/i18n'
  ],
  devtools: {
    enabled: true
  },
  css: ['~/assets/css/main.css', '~/assets/css/ielts-exam.css'],
  site: {
    url: siteUrl,
    name: siteName,
    description: siteDescription,
    defaultLocale: 'en',
    indexable: process.env.NUXT_SITE_INDEXABLE !== 'false'
  },

  runtimeConfig: {
    // Database
    databaseUrl: process.env.DATABASE_URL,
    // JWT secrets
    jwtAccessSecret: process.env.JWT_ACCESS_SECRET,
    jwtRefreshSecret: process.env.JWT_REFRESH_SECRET,
    // Server-only S3 credentials
    s3Endpoint: process.env.S3_ENDPOINT,
    s3Region: process.env.S3_REGION,
    s3Bucket: process.env.S3_BUCKET,
    s3AccessKeyId: process.env.S3_ACCESS_KEY_ID,
    s3SecretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
    // AssemblyAI (Listening part audio -> WebVTT transcription)
    assemblyaiApiKey: process.env.ASSEMBLYAI_API_KEY,
    // Tilmoch / Tahrirchi translate-v2 API (floating vocabulary widget)
    tilmochApiKey: process.env.TILMOCH_API_KEY,
    tilmochApiUrl: process.env.TILMOCH_API_URL || 'https://websocket.tahrirchi.uz/translate-v2',
    tilmochModel: process.env.TILMOCH_MODEL || 'sayqalchi',
    // Unsplash (photos for deck and grammar covers, backgrounds, cards and answers). Without it the
    // media picker offers uploads and AI pictures only.
    unsplashAccessKey: process.env.UNSPLASH_ACCESS_KEY,
    // Speechify TTS API (vocabulary pronunciation, cached in S3)
    speechifyApiKey: process.env.SPEECHIFY_API_KEY,
    speechifyModel: process.env.SPEECHIFY_MODEL || 'simba-3.5',
    speechifyVoiceId: process.env.SPEECHIFY_VOICE_ID || 'geffen_32',
    // Click.uz merchant (SHOP API). Without these, plans are sold privately on Telegram.
    clickServiceId: process.env.CLICK_SERVICE_ID,
    clickMerchantId: process.env.CLICK_MERCHANT_ID,
    clickSecretKey: process.env.CLICK_SECRET_KEY,
    clickMerchantUserId: process.env.CLICK_MERCHANT_USER_ID,
    // Firebase Admin (push send)
    firebaseProjectId: process.env.FIREBASE_PROJECT_ID,
    firebaseClientEmail: process.env.FIREBASE_CLIENT_EMAIL,
    firebasePrivateKey: process.env.FIREBASE_PRIVATE_KEY,
    // Telegram sign-in (Login Widget): the bot's token from @BotFather
    telegramBotToken: process.env.TELEGRAM_BOT_TOKEN,
    // Google OAuth (consumed by nuxt-auth-utils' defineOAuthGoogleEventHandler)
    oauth: {
      google: {
        clientId: process.env.NUXT_OAUTH_GOOGLE_CLIENT_ID,
        clientSecret: process.env.NUXT_OAUTH_GOOGLE_CLIENT_SECRET
      }
    },
    public: {
      siteUrl,
      // Where plans are bought privately when Click is not set up (an admin's Telegram).
      salesTelegram: process.env.NUXT_PUBLIC_SALES_TELEGRAM || process.env.NUXT_PUBLIC_TELEGRAM_URL || 'https://t.me/sizlidersizadmin2',
      socialLinks: {
        telegramUrl: process.env.NUXT_PUBLIC_TELEGRAM_URL || 'https://t.me/sizlidersizadmin2',
        youtubeUrl: process.env.NUXT_PUBLIC_YOUTUBE_URL || 'https://www.youtube.com/@multileveluz'
      },
      // Public base URL objects are served from (CDN / bucket public URL)
      s3PublicUrl: process.env.S3_PUBLIC_URL,
      // Firebase web SDK config (client FCM) — default to '' so Nitro preserves keys for runtime NUXT_PUBLIC_FIREBASE_* env overrides
      firebase: {
        apiKey: process.env.NUXT_PUBLIC_FIREBASE_API_KEY || '',
        authDomain: process.env.NUXT_PUBLIC_FIREBASE_AUTH_DOMAIN || '',
        projectId: process.env.NUXT_PUBLIC_FIREBASE_PROJECT_ID || '',
        messagingSenderId: process.env.NUXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || '',
        appId: process.env.NUXT_PUBLIC_FIREBASE_APP_ID || '',
        vapidKey: process.env.NUXT_PUBLIC_FIREBASE_VAPID_KEY || ''
      }
    }
  },

  // Open to search engines: the home page, the catalogue and each test's page (/tests/{slug}).
  // Everything behind a sign-in is not indexed (privatePaths above); a course's lesson, sitting a section, its result
  // and its review (/tests/{slug}/{skill}/…) say noindex on the page itself, as a pattern for them
  // here would catch /tests/{slug} too.
  routeRules: {
    '/': { prerender: false },
    // Learning centres were removed: their pages lead to the teachers' page and My classes.
    '/centres': { redirect: { to: '/teach', statusCode: 301 } },
    '/centres/**': { redirect: { to: '/teach', statusCode: 301 } },
    '/centre': { redirect: '/classes' },
    // A teacher's courses live in the Teacher panel; the builder stays at /courses/manage/{id}.
    '/courses/manage': { redirect: '/teacher/courses' },
    '/centre/**': { redirect: '/classes' },
    // Premium plans and promo days are no longer sold: premium tests open with packs (the catalogue's
    // Packs) or credits.
    '/pricing': { redirect: { to: '/tests?view=packs', statusCode: 301 } },
    '/promo': { redirect: { to: '/tests?view=packs', statusCode: 301 } },
    // Packs are a segment of the catalogue.
    '/packs': { redirect: '/tests?view=packs' },
    // Live mocks were retired: the catalogue has every test they ran.
    '/live': { redirect: { to: '/tests', statusCode: 301 } },
    '/admin/live': { redirect: '/admin' },
    ...Object.fromEntries(privatePaths.map(path => [path, noIndex]))
  },

  // No sourcemaps in the production build: making them for the server bundle (with its large
  // dependencies) ran the build out of memory on the deploy server.
  sourcemap: { server: false, client: false },

  compatibilityDate: '2026-06-30',
  // Background jobs on a timer (server/tasks): exam plan, marking and online class reminders, live mocks, and inactive user cleanup.
  // Times are UTC (Tashkent is UTC+5).
  nitro: {
    // websocket: the live speaking call (server/routes/_ws/talk.ts).
    experimental: { tasks: true, websocket: true },
    hooks: {
      // Nitropack's recursive MatchedRoutes<R> conditional type hits TS2589 once InternalApi
      // exceeds ~224 routes; $fetch/useFetch calls in this app specify their own response types.
      'types:extend'(types) {
        types.routes = {}
      }
    },
    scheduledTasks: {
      '7 * * * *': ['live:mocks', 'reminders:marking', 'reminders:work', 'reminders:missed-work'],
      // Online classes starting soon.
      '*/5 * * * *': ['lessons:remind'],
      // 07:15 in Tashkent: warn/purge student accounts inactive > 30 days.
      '15 2 * * *': ['users:purge-inactive'],
      // 09:41 in Tashkent
      '41 4 * * *': ['reminders:plan']
    }
  },
  vite: {
    optimizeDeps: {
      include: [
        '@nuxt/ui > prosemirror-state',
        '@nuxt/ui > prosemirror-transform',
        '@nuxt/ui > prosemirror-model',
        '@nuxt/ui > prosemirror-view',
        '@nuxt/ui > prosemirror-gapcursor',
        // The editor's tables (components/builder/RichEditor.vue) and Nuxt UI's bubble menu must share one copy.
        '@nuxt/ui > prosemirror-tables',
        '@tiptap/extension-table'
      ]
    }
  },

  eslint: {
    config: {
      stylistic: {
        commaDangle: 'never',
        braceStyle: '1tbs'
      }
    }
  },
  // English, Uzbek (Latin) and Russian. The address stays the same in every language: the choice is
  // kept in a cookie (the browser's language on a first visit) and on the account, for the bot's messages.
  i18n: {
    strategy: 'no_prefix',
    defaultLocale: 'en',
    locales: [
      { code: 'en', language: 'en-GB', name: 'English', file: 'en.json' },
      { code: 'uz', language: 'uz-Latn-UZ', name: 'O‘zbekcha', file: 'uz.json' },
      { code: 'ru', language: 'ru-RU', name: 'Русский', file: 'ru.json' }
    ],
    detectBrowserLanguage: { useCookie: true, cookieKey: 'lang', fallbackLocale: 'en' },
    vueI18n: './i18n.config.ts'
  },

  // Only the Lucide set goes into the server bundle: bundling every installed collection (Logos,
  // Simple Icons, and Carbon, Remix and Tabler that other packages pull in) took the production build
  // past 8 GB of memory. The few brand icons the app shows are in the client bundle.
  icon: {
    serverBundle: { collections: ['lucide'] },
    clientBundle: {
      scan: true,
      icons: ['logos:google-meet', 'logos:google-icon', 'logos:telegram', 'simple-icons:google', 'simple-icons:telegram', 'simple-icons:youtube']
    }
  },

  sitemap: {
    sources: ['/api/__sitemap__/urls'],
    exclude: privatePaths
  }
})
