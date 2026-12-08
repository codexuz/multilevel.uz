<script setup lang="ts">
import { uploadFile } from '~/services/http'

/**
 * Broadcasts: news and updates sent by Telegram (the bot, and the channels if picked), by email, or
 * both (email then goes only to those the bot cannot reach), to everyone or to students, teachers,
 * one exam's candidates or one language's readers. Written in Uzbek, Russian and English; each reader
 * gets theirs, else the first written. A test goes to the admin first; the list below shows each
 * one's progress.
 */
definePageMeta({ middleware: 'admin' })
useSeoMeta({ title: 'Broadcasts', robots: 'noindex' })
const toast = useToast()
const { confirm } = useDialogs()

type Lang = 'uz' | 'ru' | 'en'
type Via = 'TELEGRAM' | 'EMAIL' | 'BOTH'
interface Broadcast { id: string, texts: Partial<Record<Lang, string>>, imageUrl: string | null, buttonText: string | null, buttonUrl: string | null, audience: { role: string, exam: string, locale: string }, via: Via, channelIds: string[] | null, status: 'SENDING' | 'DONE', total: number, sent: number, failed: number, emailTotal: number, emailSent: number, emailFailed: number, createdAt: string, finishedAt: string | null }
interface Channel { id: string, title: string, exam: string | null, locale: string }
const { data, refresh } = await useFetch<{ items: Broadcast[], channels: Channel[], botReady: boolean, emailReady: boolean }>('/api/admin/broadcasts', { default: () => ({ items: [], channels: [], botReady: false, emailReady: false }) })

const LANGS: { value: Lang, label: string }[] = [{ value: 'uz', label: 'O‘zbekcha' }, { value: 'ru', label: 'Русский' }, { value: 'en', label: 'English' }]
const form = reactive({ texts: { uz: '', ru: '', en: '' } as Record<Lang, string>, imageUrl: '', buttonText: '', buttonUrl: '', role: 'ALL', exam: 'ANY', locale: 'ANY', channelIds: [] as string[], via: (!data.value.botReady && data.value.emailReady ? 'EMAIL' : 'TELEGRAM') as Via })
const byTelegram = computed(() => form.via !== 'EMAIL')
const byEmail = computed(() => form.via !== 'TELEGRAM')
const viaItems = computed(() => [
  { value: 'TELEGRAM', label: 'Telegram', description: 'Bot readers', disabled: !data.value.botReady },
  { value: 'EMAIL', label: 'Email', description: 'Everyone with an email', disabled: !data.value.emailReady },
  { value: 'BOTH', label: 'Telegram + email', description: 'Email to those the bot cannot reach', disabled: !data.value.botReady || !data.value.emailReady }
])
/** Whatever is picked can actually be sent (the bot and/or email set up). */
const viaReady = computed(() => (!byTelegram.value || data.value.botReady) && (!byEmail.value || data.value.emailReady))
const lang = ref<Lang>('uz')
const langTabs = computed(() => LANGS.map(l => ({ label: l.label, value: l.value, icon: form.texts[l.value].trim() ? 'i-lucide-circle-check' : undefined })))
const written = computed(() => LANGS.filter(l => form.texts[l.value].trim()).map(l => l.value))
const max = computed(() => (form.imageUrl ? 1000 : 3800))

// ---- who it reaches ----
const counts = ref<{ telegram: number, email: number } | null>(null)
const count = computed(() => (counts.value ? counts.value.telegram + counts.value.email : null))
let counting: ReturnType<typeof setTimeout> | undefined
watch(() => [form.role, form.exam, form.locale, form.via], () => {
  clearTimeout(counting)
  counting = setTimeout(async () => {
    counts.value = await $fetch<{ telegram: number, email: number }>('/api/admin/broadcasts/audience', { query: { role: form.role, exam: form.exam, locale: form.locale, via: form.via } }).catch(() => null)
  }, 200)
}, { immediate: true })
const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`

// ---- the picture ----
const uploading = ref(false)
async function onImage(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0]
  if (!file) return
  uploading.value = true
  try {
    form.imageUrl = (await uploadFile(file, { purpose: 'course-image' })).url
  } catch (err) {
    toast.add({ title: 'Not uploaded', description: errorMessage(err), color: 'error' })
  } finally {
    uploading.value = false
  }
}

// ---- preview: what Telegram shows (the server formats the same way) ----
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
function formatted(text: string) {
  return esc(text.trim())
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/(^|[\s(])_(.+?)_(?=[\s).,!?]|$)/gm, '$1<i>$2</i>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label: string, url: string) => `<a href="${url.replace(/"/g, '&quot;')}" target="_blank" rel="noopener" class="text-sky-600 underline">${label}</a>`)
}
const previewText = computed(() => form.texts[lang.value].trim() || form.texts.uz.trim() || form.texts.ru.trim() || form.texts.en.trim())
/** The email's subject: the first line of the text, without formatting. */
const emailSubject = computed(() => (previewText.value.split('\n').map(x => x.trim()).find(Boolean) ?? '')
  .replace(/\*\*/g, '').replace(/(^|\s)_(.+?)_(?=\s|$)/g, '$1$2').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1'))

const body = () => ({
  texts: Object.fromEntries(written.value.map(l => [l, form.texts[l]])),
  imageUrl: form.imageUrl || null,
  buttonText: form.buttonText || null,
  buttonUrl: form.buttonUrl || null
})
// ---- the email, as the server builds it ----
const previewTab = ref<'telegram' | 'email'>(form.via === 'EMAIL' ? 'email' : 'telegram')
watch(() => form.via, (v) => {
  if (v === 'EMAIL') previewTab.value = 'email'
  else if (v === 'TELEGRAM') previewTab.value = 'telegram'
})
const emailHtml = ref('')
/** The preview grows to the whole email (it runs no scripts; same origin only lets us measure it). */
function fitFrame(e: Event) {
  const f = e.target as HTMLIFrameElement
  const h = f.contentDocument?.documentElement.scrollHeight
  if (h) f.style.height = `${h}px`
}
let rendering: ReturnType<typeof setTimeout> | undefined
watch(() => [byEmail.value, form.texts.uz, form.texts.ru, form.texts.en, form.imageUrl, form.buttonText, form.buttonUrl, lang.value], () => {
  clearTimeout(rendering)
  if (!byEmail.value || !written.value.length) {
    emailHtml.value = ''
    return
  }
  rendering = setTimeout(async () => {
    emailHtml.value = (await $fetch<{ html: string }>('/api/admin/broadcasts/preview', { method: 'POST', body: { ...body(), lang: lang.value } }).catch(() => null))?.html ?? ''
  }, 400)
}, { immediate: true })

const testing = ref(false)
async function sendTest() {
  testing.value = true
  try {
    const res = await $fetch<{ telegram: boolean, email: boolean }>('/api/admin/broadcasts/test', { method: 'POST', body: { ...body(), via: form.via } })
    const where = [res.telegram ? 'your Telegram' : null, res.email ? 'your email' : null].filter(Boolean).join(' and ')
    toast.add({ title: `Test sent to ${where}`, color: 'success', icon: 'i-lucide-check' })
  } catch (e) {
    toast.add({ title: 'Test not sent', description: errorMessage(e), color: 'error' })
  } finally {
    testing.value = false
  }
}
const sending = ref(false)
async function send() {
  const n = count.value ?? 0
  const parts = [byTelegram.value ? `${people(counts.value?.telegram ?? 0)} on Telegram` : null, byEmail.value ? `${people(counts.value?.email ?? 0)} by email` : null].filter(Boolean).join(' and ')
  const channels = byTelegram.value && form.channelIds.length ? `It is also posted to ${form.channelIds.length} channel${form.channelIds.length === 1 ? '' : 's'}. ` : ''
  const ok = await confirm({
    title: `Send to ${people(n)}?`,
    description: `${parts}. ${channels}It cannot be taken back once sent.`,
    confirmLabel: 'Send',
    color: 'primary'
  })
  if (!ok) return
  sending.value = true
  try {
    await $fetch('/api/admin/broadcasts', { method: 'POST', body: { ...body(), via: form.via, audience: { role: form.role, exam: form.exam, locale: form.locale }, channelIds: byTelegram.value ? form.channelIds : [] } })
    toast.add({ title: 'Sending…', description: 'Progress shows below.', color: 'success' })
    form.texts = { uz: '', ru: '', en: '' }
    form.imageUrl = ''
    form.buttonText = ''
    form.buttonUrl = ''
    form.channelIds = []
    await refresh()
  } catch (e) {
    toast.add({ title: 'Not sent', description: errorMessage(e), color: 'error' })
  } finally {
    sending.value = false
  }
}
const ready = computed(() => written.value.length > 0 && written.value.every(l => form.texts[l].length <= max.value) && (!form.buttonText || !!form.buttonUrl))

// ---- history: follow one being sent ----
let poll: ReturnType<typeof setInterval> | undefined
onMounted(() => (poll = setInterval(() => data.value.items.some(b => b.status === 'SENDING') && refresh(), 3000)))
onBeforeUnmount(() => clearInterval(poll))
const ROLE: Record<string, string> = { ALL: 'Everyone', STUDENTS: 'Students', TEACHERS: 'Teachers' }
const audienceText = (b: Broadcast) => [ROLE[b.audience.role] ?? 'Everyone', b.audience.exam !== 'ANY' ? examLabel(b.audience.exam as Exam) : null, b.audience.locale !== 'ANY' ? b.audience.locale.toUpperCase() : null].filter(Boolean).join(' · ')
const firstText = (b: Broadcast) => (b.texts.uz ?? b.texts.ru ?? b.texts.en ?? '').replace(/\*\*|__?/g, '')
const pct = (b: Broadcast) => {
  const all = b.total + b.emailTotal
  return all ? Math.min(100, Math.round((b.sent + b.failed + b.emailSent + b.emailFailed) / all * 100)) : 100
}
const VIA: Record<Via, { label: string, icon: string }> = {
  TELEGRAM: { label: 'Telegram', icon: 'i-simple-icons-telegram' },
  EMAIL: { label: 'Email', icon: 'i-lucide-mail' },
  BOTH: { label: 'Telegram + email', icon: 'i-lucide-send' }
}
const progressText = (b: Broadcast) => [
  b.via !== 'EMAIL' ? `Telegram ${b.sent}/${b.total}${b.failed ? ` (${b.failed} failed)` : ''}` : null,
  b.via !== 'TELEGRAM' ? `Email ${b.emailSent}/${b.emailTotal}${b.emailFailed ? ` (${b.emailFailed} failed)` : ''}` : null
].filter(Boolean).join(' · ')
</script>

<template>
  <AppPage
    title="Broadcasts"
    icon="i-lucide-megaphone"
  >
    <div class="flex flex-col gap-5">
      <UAlert
        v-if="!data.botReady && !data.emailReady"
        icon="i-lucide-bot-off"
        color="warning"
        variant="subtle"
        title="Neither Telegram nor email is set up"
        description="Set TELEGRAM_BOT_TOKEN, or the SMTP settings and MAIL_FROM, on the server to send broadcasts."
      />

      <div class="grid lg:grid-cols-[1fr_22rem] gap-5 items-start">
        <UCard :ui="{ body: 'flex flex-col gap-4' }">
          <div>
            <UTabs
              v-model="lang"
              :items="langTabs"
              :content="false"
              size="sm"
              class="w-full sm:w-fit"
              data-testid="bc-lang"
            />
            <UTextarea
              v-model="form.texts[lang]"
              :rows="7"
              autoresize
              :maxrows="16"
              :placeholder="lang === 'uz' ? 'Yangiliklar va yangilanishlar…' : lang === 'ru' ? 'Новости и обновления…' : 'News and updates…'"
              class="w-full mt-2"
              data-testid="bc-text"
            />
            <div class="flex flex-wrap justify-between gap-2 text-xs mt-1">
              <span class="text-muted">**bold** · _italic_ · [link text](https://…) · Readers get their language, else the first one written.</span>
              <span :class="form.texts[lang].length > max ? 'text-error font-bold' : 'text-muted'">{{ form.texts[lang].length }} / {{ max }}</span>
            </div>
            <p
              v-if="byEmail && emailSubject"
              class="text-xs mt-1.5 truncate"
              data-testid="bc-subject"
            >
              <UIcon
                name="i-lucide-mail"
                class="size-3.5 align-[-2px] text-primary"
              />
              <span class="text-muted">Email subject (the first line):</span> <strong>{{ emailSubject }}</strong>
            </p>
          </div>

          <div class="grid sm:grid-cols-2 gap-3">
            <UFormField
              label="Picture (optional)"
              :help="byTelegram ? 'On Telegram the text becomes its caption (at most 1000 characters).' : 'Shown above the text.'"
            >
              <div class="flex items-center gap-2">
                <label class="cursor-pointer">
                  <UButton
                    as="span"
                    :label="form.imageUrl ? 'Change' : 'Upload'"
                    icon="i-lucide-image"
                    size="sm"
                    color="neutral"
                    variant="outline"
                    :loading="uploading"
                  />
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    class="hidden"
                    @change="onImage"
                  >
                </label>
                <UButton
                  v-if="form.imageUrl"
                  icon="i-lucide-x"
                  size="sm"
                  color="error"
                  variant="ghost"
                  aria-label="Remove the picture"
                  @click="form.imageUrl = ''"
                />
              </div>
            </UFormField>
            <div class="grid grid-cols-2 gap-2">
              <UFormField label="Button text">
                <UInput
                  v-model="form.buttonText"
                  placeholder="Try it"
                  :maxlength="40"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Button link">
                <UInput
                  v-model="form.buttonUrl"
                  placeholder="/tests or https://…"
                  class="w-full"
                />
              </UFormField>
            </div>
          </div>

          <div class="rounded-lg bg-elevated/40 p-3 flex flex-col gap-3">
            <p class="text-sm font-bold text-highlighted">
              Send by
            </p>
            <URadioGroup
              v-model="form.via"
              :items="viaItems"
              variant="card"
              orientation="horizontal"
              indicator="hidden"
              :ui="{ fieldset: 'grid grid-cols-1 sm:grid-cols-3 gap-2', item: 'p-2.5 has-data-[state=checked]:bg-primary/10 has-data-[state=checked]:ring-primary' }"
              data-testid="bc-via"
            />
            <p class="text-sm font-bold text-highlighted">
              Who gets it
            </p>
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <USelect
                v-model="form.role"
                :items="[{ label: 'Everyone', value: 'ALL' }, { label: 'Students', value: 'STUDENTS' }, { label: 'Teachers', value: 'TEACHERS' }]"
                data-testid="bc-role"
              />
              <USelect
                v-model="form.exam"
                :items="[{ label: 'Any exam', value: 'ANY' }, { label: 'IELTS', value: 'IELTS' }, { label: 'Multilevel', value: 'MULTILEVEL' }]"
                data-testid="bc-exam"
              />
              <USelect
                v-model="form.locale"
                :items="[{ label: 'Any language', value: 'ANY' }, ...LANGS.map(l => ({ label: l.label, value: l.value }))]"
              />
            </div>
            <p
              class="text-sm"
              data-testid="bc-count"
            >
              <UIcon
                name="i-lucide-users"
                class="size-4 align-[-3px] text-primary"
              />
              <template v-if="form.via === 'TELEGRAM'">
                Reaches <strong class="tabular-nums">{{ counts?.telegram ?? '…' }}</strong> {{ counts?.telegram === 1 ? 'person' : 'people' }} on Telegram
                <span class="text-muted">(connected the bot, notifications on)</span>
              </template>
              <template v-else-if="form.via === 'EMAIL'">
                Reaches <strong class="tabular-nums">{{ counts?.email ?? '…' }}</strong> {{ counts?.email === 1 ? 'person' : 'people' }} by email
                <span class="text-muted">(have an email address, emails on)</span>
              </template>
              <template v-else>
                Reaches <strong class="tabular-nums">{{ counts?.telegram ?? '…' }}</strong> on Telegram
                and <strong class="tabular-nums">{{ counts?.email ?? '…' }}</strong> more by email
                <span class="text-muted">(the bot cannot reach them)</span>
              </template>
            </p>
            <p
              v-if="byEmail && (counts?.email ?? 0) > 250"
              class="text-xs text-warning"
            >
              <UIcon
                name="i-lucide-triangle-alert"
                class="size-3.5 align-[-2px]"
              />
              Check your email service's daily limit (free plans allow a few hundred a day): emails over it fail, and homework emails that day may too.
            </p>
            <div
              v-if="byTelegram && data.channels.length"
              class="flex flex-col gap-1.5"
            >
              <p class="text-xs font-bold text-muted">
                Also post to channels
              </p>
              <UCheckbox
                v-for="c in data.channels"
                :key="c.id"
                :model-value="form.channelIds.includes(c.id)"
                :label="`${c.title}${c.exam ? ` · ${examLabel(c.exam as Exam)}` : ''} · ${c.locale.toUpperCase()}`"
                @update:model-value="v => (form.channelIds = v ? [...form.channelIds, c.id] : form.channelIds.filter(x => x !== c.id))"
              />
            </div>
          </div>

          <div class="flex flex-wrap justify-end gap-2">
            <UButton
              label="Send a test to me"
              icon="i-lucide-flask-conical"
              color="neutral"
              variant="outline"
              :loading="testing"
              :disabled="!ready || !viaReady"
              data-testid="bc-test"
              @click="sendTest"
            />
            <UButton
              :label="`Send to ${count ?? '…'} ${count === 1 ? 'person' : 'people'}`"
              :icon="VIA[form.via].icon"
              :loading="sending"
              :disabled="!ready || !viaReady || !count"
              data-testid="bc-send"
              @click="send"
            />
          </div>
        </UCard>

        <!-- Preview, as Telegram shows it, or the email as the server builds it -->
        <div class="lg:sticky lg:top-20 flex flex-col gap-2">
          <div class="flex items-center justify-between gap-2">
            <p class="text-xs font-bold text-muted uppercase tracking-wide">
              Preview ({{ LANGS.find(l => l.value === lang)?.label }})
            </p>
            <UTabs
              v-if="form.via === 'BOTH'"
              v-model="previewTab"
              :items="[{ label: 'Telegram', value: 'telegram' }, { label: 'Email', value: 'email' }]"
              :content="false"
              size="xs"
              data-testid="bc-preview-tab"
            />
          </div>
          <div
            v-if="previewTab === 'email'"
            class="rounded-2xl overflow-hidden ring ring-default bg-[#f4f5fb]"
          >
            <iframe
              v-if="emailHtml"
              :srcdoc="emailHtml"
              title="Email preview"
              sandbox="allow-same-origin"
              class="w-full h-[30rem] border-0 block"
              data-testid="bc-email-preview"
              @load="fitFrame"
            />
            <p
              v-else
              class="p-6 text-sm text-muted text-center"
            >
              Write the message to see the email.
            </p>
          </div>
          <div
            v-else
            class="rounded-2xl bg-[#c9dcb1] dark:bg-[#0e1621] p-4"
          >
            <div class="max-w-[19rem] rounded-2xl rounded-bl-md bg-white dark:bg-[#182533] text-[#000] dark:text-white shadow-sm overflow-hidden">
              <img
                v-if="form.imageUrl"
                :src="form.imageUrl"
                alt=""
                class="w-full max-h-56 object-cover"
              >
              <!-- eslint-disable vue/no-v-html -- escaped above, then only <b>, <i> and <a> added -->
              <div
                class="px-3 py-2 text-[15px] leading-snug whitespace-pre-line break-words"
                data-testid="bc-preview"
                v-html="previewText ? formatted(previewText) : '<span class=&quot;opacity-50&quot;>Your message…</span>'"
              />
              <!-- eslint-enable vue/no-v-html -->
            </div>
            <div
              v-if="form.buttonText"
              class="max-w-[19rem] mt-1 rounded-lg bg-white/70 dark:bg-[#182533]/80 text-center text-sm font-semibold text-[#3a6d99] dark:text-sky-300 py-2"
            >
              {{ form.buttonText }}
            </div>
          </div>
        </div>
      </div>

      <!-- Sent -->
      <section class="flex flex-col gap-2">
        <h2 class="text-sm font-extrabold uppercase tracking-wide text-muted">
          Sent
        </h2>
        <UEmpty
          v-if="!data.items.length"
          icon="i-lucide-megaphone"
          title="No broadcasts yet"
          variant="naked"
        />
        <div
          v-else
          class="rounded-[var(--card-radius)] ring-2 ring-default divide-y divide-default overflow-hidden bg-default"
          data-testid="bc-history"
        >
          <div
            v-for="b in data.items"
            :key="b.id"
            class="p-3 sm:p-4 flex flex-col gap-2"
          >
            <div class="flex flex-wrap items-center gap-2">
              <UBadge
                :label="b.status === 'SENDING' ? 'Sending…' : 'Sent'"
                :color="b.status === 'SENDING' ? 'warning' : 'success'"
                variant="subtle"
                size="sm"
              />
              <UBadge
                :label="VIA[b.via ?? 'TELEGRAM'].label"
                :icon="VIA[b.via ?? 'TELEGRAM'].icon"
                color="neutral"
                variant="outline"
                size="sm"
              />
              <span class="text-xs text-muted">{{ audienceText(b) }} · written in {{ Object.keys(b.texts).map(l => l.toUpperCase()).join(', ') }}<template v-if="b.channelIds?.length"> · {{ b.channelIds.length }} channel{{ b.channelIds.length === 1 ? '' : 's' }}</template></span>
              <span class="ms-auto text-xs text-muted">{{ localeDate(b.createdAt, intlLocale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) }}</span>
            </div>
            <p class="text-sm text-toned line-clamp-2">
              {{ firstText(b) }}
            </p>
            <div class="flex items-center gap-3">
              <div class="h-2 flex-1 rounded-full bg-accented/70 overflow-hidden">
                <div
                  class="h-full rounded-full bg-primary transition-[width]"
                  :style="{ width: `${pct(b)}%` }"
                />
              </div>
              <span
                class="text-xs tabular-nums text-muted whitespace-nowrap"
                data-testid="bc-progress"
              >{{ progressText(b) }}</span>
            </div>
          </div>
        </div>
      </section>
    </div>
  </AppPage>
</template>
