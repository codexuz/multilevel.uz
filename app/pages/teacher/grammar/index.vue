<script setup lang="ts">
import type { GrammarLevel, GrammarStatus } from '#shared/utils/grammar'

definePageMeta({ middleware: 'teacher', layout: 'teacher' })

const { t } = useI18n()
const toast = useToast()
useSeoMeta({ title: () => t('grammar.teacherTitle'), robots: 'noindex' })

interface MyGrammarTopic {
  id: string
  slug: string
  level: GrammarLevel
  title: string
  summary: string | null
  status: GrammarStatus
  reviewNote: string | null
  updatedAt: string
  publishedAt: string | null
  games: number
  plays: number
}

const { data, status } = await useFetch<{ topics: MyGrammarTopic[] }>('/api/teacher/grammar', {
  default: () => ({ topics: [] })
})

const search = ref('')
const levelFilter = ref<string>('ALL')
const levelTabs = computed(() => [
  { label: t('grammar.allLevels'), value: 'ALL' },
  ...GRAMMAR_LEVELS.map(l => ({ label: l, value: l }))
])

const shown = computed(() => {
  const q = search.value.trim().toLowerCase()
  return data.value.topics.filter(tp =>
    (levelFilter.value === 'ALL' || tp.level === levelFilter.value)
    && (!q || tp.title.toLowerCase().includes(q) || (tp.summary ?? '').toLowerCase().includes(q))
  )
})

const levelItems = GRAMMAR_LEVELS.map(l => ({ label: l, value: l as string }))

// Create blank topic
const newOpen = ref(false)
const creating = ref(false)
const blankForm = reactive({ title: '', level: 'B1', summary: '' })
watch(newOpen, o => o && Object.assign(blankForm, { title: '', level: levelFilter.value === 'ALL' ? 'B1' : levelFilter.value, summary: '' }))

async function createBlank() {
  if (!blankForm.title.trim()) return
  creating.value = true
  try {
    const res = await $fetch<{ id: string }>('/api/teacher/grammar', { method: 'POST', body: blankForm })
    await navigateTo(`/teacher/grammar/${res.id}`)
  } catch (e) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
  } finally {
    creating.value = false
  }
}

// Draft with AI
const aiOpen = ref(false)
const drafting = ref(false)
const aiForm = reactive({ title: '', level: 'B1', notes: '' })
watch(aiOpen, o => o && Object.assign(aiForm, { title: '', level: levelFilter.value === 'ALL' ? 'B1' : levelFilter.value, notes: '' }))

async function draftWithAi() {
  if (!aiForm.title.trim()) return
  drafting.value = true
  try {
    const res = await $fetch<{ id: string }>('/api/teacher/grammar/draft', { method: 'POST', body: aiForm })
    aiOpen.value = false
    await navigateTo(`/teacher/grammar/${res.id}`)
  } catch (e) {
    toast.add({ title: t('grammar.aiDraftFailed'), description: errorMessage(e), color: 'error' })
  } finally {
    drafting.value = false
  }
}

function statusColor(s: GrammarStatus) {
  if (s === 'PUBLISHED') return 'success'
  if (s === 'PENDING') return 'warning'
  if (s === 'REJECTED') return 'error'
  return 'neutral'
}
</script>

<template>
  <AppPage
    :title="t('grammar.teacherTitle')"
    icon="i-lucide-compass"
  >
    <template #actions>
      <UButton
        :label="t('grammar.viewPublicIsland')"
        icon="i-lucide-external-link"
        color="neutral"
        variant="ghost"
        to="/grammar"
      />
      <UButton
        :label="t('grammar.aiDraft')"
        icon="i-lucide-sparkles"
        color="primary"
        data-testid="grammar-ai-draft"
        @click="aiOpen = true"
      />
      <UButton
        :label="t('grammar.newTopic')"
        icon="i-lucide-plus"
        color="neutral"
        variant="outline"
        data-testid="grammar-new-topic"
        @click="newOpen = true"
      />
    </template>

    <div class="flex flex-col gap-5">
      <template v-if="data.topics.length">
        <div class="flex flex-wrap items-center gap-2">
          <UTabs
            v-model="levelFilter"
            :items="levelTabs"
            :content="false"
            size="sm"
          />
          <UInput
            v-model="search"
            icon="i-lucide-search"
            :placeholder="t('grammar.searchTopics')"
            class="w-full sm:w-64 sm:ms-auto"
          />
        </div>

        <div class="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
          <NuxtLink
            v-for="tp in shown"
            :key="tp.id"
            :to="`/teacher/grammar/${tp.id}`"
            class="tile p-4 flex flex-col gap-3 hover:bg-elevated/50 transition"
            data-testid="teacher-grammar-card"
          >
            <div class="flex items-start justify-between gap-2">
              <div class="flex items-center gap-2">
                <UBadge
                  :label="`${GRAMMAR_ISLAND_META[tp.level]?.emoji ?? '🏝️'} ${tp.level}`"
                  color="primary"
                  variant="soft"
                />
                <UBadge
                  :label="t(`grammar.status.${tp.status}`)"
                  :color="statusColor(tp.status)"
                  variant="subtle"
                  size="sm"
                />
              </div>
              <span class="text-xs text-muted">
                {{ new Date(tp.updatedAt).toLocaleDateString() }}
              </span>
            </div>

            <div class="flex-1 min-w-0">
              <p class="font-extrabold text-highlighted truncate">
                {{ tp.title }}
              </p>
              <p
                v-if="tp.summary"
                class="text-xs text-muted line-clamp-2 mt-1"
              >
                {{ tp.summary }}
              </p>
            </div>

            <UAlert
              v-if="tp.status === 'REJECTED' && tp.reviewNote"
              color="error"
              variant="soft"
              icon="i-lucide-message-square-warning"
              :title="tp.reviewNote"
              class="text-xs"
            />

            <div class="flex items-center justify-between text-xs text-muted pt-1 border-t border-default">
              <span>{{ t('grammar.gameCount', { n: tp.games }, tp.games) }}</span>
              <span>{{ t('grammar.playCount', { n: tp.plays }, tp.plays) }}</span>
            </div>
          </NuxtLink>
        </div>

        <UEmpty
          v-if="!shown.length"
          icon="i-lucide-search-x"
          :title="t('grammar.noMatch')"
          variant="naked"
        />
      </template>

      <UEmpty
        v-else-if="status !== 'pending'"
        icon="i-lucide-compass"
        :title="t('grammar.teacherEmptyTitle')"
        :description="t('grammar.teacherEmptyDesc')"
        :actions="[
          { label: t('grammar.aiDraft'), icon: 'i-lucide-sparkles', color: 'primary', onClick: () => { aiOpen = true } },
          { label: t('grammar.newTopic'), icon: 'i-lucide-plus', color: 'neutral', variant: 'outline', onClick: () => { newOpen = true } }
        ]"
      />
    </div>

    <!-- AI Draft Modal -->
    <UModal
      v-model:open="aiOpen"
      :title="t('grammar.aiDraftTitle')"
      :description="t('grammar.aiDraftDesc')"
    >
      <template #body>
        <form
          class="grid gap-3"
          @submit.prevent="draftWithAi"
        >
          <UFormField
            :label="t('grammar.topicTitle')"
            required
          >
            <UInput
              v-model="aiForm.title"
              :placeholder="t('grammar.topicTitlePlaceholder')"
              class="w-full"
              autofocus
            />
          </UFormField>
          <UFormField
            :label="t('grammar.level')"
            required
          >
            <USelect
              v-model="aiForm.level"
              :items="levelItems"
              class="w-40"
            />
          </UFormField>
          <UFormField :label="t('grammar.aiNotes')">
            <UTextarea
              v-model="aiForm.notes"
              :rows="3"
              :placeholder="t('grammar.aiNotesPlaceholder')"
              class="w-full"
            />
          </UFormField>
          <button
            type="submit"
            class="hidden"
          />
        </form>
      </template>
      <template #footer>
        <div class="flex justify-end gap-2 w-full">
          <UButton
            :label="t('common.cancel')"
            color="neutral"
            variant="ghost"
            @click="aiOpen = false"
          />
          <UButton
            :label="t('grammar.generateDraft')"
            icon="i-lucide-sparkles"
            :loading="drafting"
            :disabled="!aiForm.title.trim()"
            @click="draftWithAi"
          />
        </div>
      </template>
    </UModal>

    <!-- Blank Topic Modal -->
    <UModal
      v-model:open="newOpen"
      :title="t('grammar.newTopic')"
    >
      <template #body>
        <form
          class="grid gap-3"
          @submit.prevent="createBlank"
        >
          <UFormField
            :label="t('grammar.topicTitle')"
            required
          >
            <UInput
              v-model="blankForm.title"
              :placeholder="t('grammar.topicTitlePlaceholder')"
              class="w-full"
              autofocus
            />
          </UFormField>
          <UFormField
            :label="t('grammar.level')"
            required
          >
            <USelect
              v-model="blankForm.level"
              :items="levelItems"
              class="w-40"
            />
          </UFormField>
          <UFormField :label="t('grammar.summary')">
            <UInput
              v-model="blankForm.summary"
              :placeholder="t('grammar.summaryPlaceholder')"
              class="w-full"
            />
          </UFormField>
          <button
            type="submit"
            class="hidden"
          />
        </form>
      </template>
      <template #footer>
        <div class="flex justify-end gap-2 w-full">
          <UButton
            :label="t('common.cancel')"
            color="neutral"
            variant="ghost"
            @click="newOpen = false"
          />
          <UButton
            :label="t('grammar.createTopic')"
            :loading="creating"
            :disabled="!blankForm.title.trim()"
            @click="createBlank"
          />
        </div>
      </template>
    </UModal>
  </AppPage>
</template>
