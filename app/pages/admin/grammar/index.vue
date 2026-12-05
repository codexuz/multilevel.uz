<script setup lang="ts">
import type { GrammarLevel, GrammarStatus } from '#shared/utils/grammar'

definePageMeta({ middleware: 'admin', layout: 'admin' })

const { t } = useI18n()
const toast = useToast()
useSeoMeta({ title: () => t('grammar.adminTitle'), robots: 'noindex' })

interface AdminTopic {
  id: string
  slug: string
  level: GrammarLevel
  title: string
  summary: string | null
  status: GrammarStatus
  position: number
  reviewNote: string | null
  submittedAt: string | null
  publishedAt: string | null
  updatedAt: string
  author: string | null
  games: number
  questions: number
}

const statusFilter = ref<string>('PENDING')
const statusTabs = computed(() => [
  { label: t('grammar.status.PENDING'), value: 'PENDING' },
  { label: t('grammar.status.PUBLISHED'), value: 'PUBLISHED' },
  { label: t('grammar.status.REJECTED'), value: 'REJECTED' },
  { label: t('grammar.allStatuses'), value: 'ALL' }
])

const { data, refresh, status } = await useFetch<{ topics: AdminTopic[] }>('/api/admin/grammar', {
  query: computed(() => ({ status: statusFilter.value })),
  default: () => ({ topics: [] })
})

const busyId = ref<string | null>(null)

async function approve(tp: AdminTopic) {
  busyId.value = tp.id
  try {
    await $fetch(`/api/admin/grammar/${tp.id}/review`, {
      method: 'POST',
      body: { action: 'APPROVE', position: tp.position }
    })
    toast.add({ title: t('grammar.approvedToast'), color: 'success', icon: 'i-lucide-check' })
    await refresh()
  } catch (e) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
  } finally {
    busyId.value = null
  }
}

const noteModalOpen = ref(false)
const noteAction = ref<'REJECT' | 'UNPUBLISH'>('REJECT')
const noteTarget = ref<AdminTopic | null>(null)
const noteText = ref('')

function openNoteModal(tp: AdminTopic, action: 'REJECT' | 'UNPUBLISH') {
  noteTarget.value = tp
  noteAction.value = action
  noteText.value = ''
  noteModalOpen.value = true
}

async function submitNoteAction() {
  if (!noteTarget.value) return
  if (noteAction.value === 'REJECT' && !noteText.value.trim()) return
  busyId.value = noteTarget.value.id
  try {
    await $fetch(`/api/admin/grammar/${noteTarget.value.id}/review`, {
      method: 'POST',
      body: { action: noteAction.value, note: noteText.value.trim() || undefined }
    })
    noteModalOpen.value = false
    toast.add({ title: t('grammar.reviewSaved'), color: 'success', icon: 'i-lucide-check' })
    await refresh()
  } catch (e) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
  } finally {
    busyId.value = null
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
    :title="t('grammar.adminTitle')"
    icon="i-lucide-compass"
    wide
  >
    <template #actions>
      <UButton
        :label="t('grammar.viewPublicIsland')"
        icon="i-lucide-external-link"
        color="neutral"
        variant="ghost"
        to="/discover?kind=grammar"
      />
      <UButton
        :label="t('grammar.newTopic')"
        icon="i-lucide-plus"
        color="primary"
        to="/teacher/library?kind=GRAMMAR"
      />
    </template>

    <div class="flex flex-col gap-5">
      <UTabs
        v-model="statusFilter"
        :items="statusTabs"
        :content="false"
        size="sm"
        class="w-full sm:w-fit"
      />

      <div
        v-if="data.topics.length"
        class="flex flex-col gap-3"
      >
        <UCard
          v-for="tp in data.topics"
          :key="tp.id"
        >
          <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div class="min-w-0 flex-1 flex flex-col gap-1.5">
              <div class="flex flex-wrap items-center gap-2">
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
                <h2 class="font-extrabold text-highlighted text-base truncate">
                  {{ tp.title }}
                </h2>
              </div>

              <p
                v-if="tp.summary"
                class="text-sm text-muted"
              >
                {{ tp.summary }}
              </p>

              <div class="flex flex-wrap items-center gap-3 text-xs text-dimmed">
                <span v-if="tp.author">{{ t('grammar.byAuthor', { name: tp.author }) }}</span>
                <span>{{ t('grammar.gameCount', { n: tp.games }, tp.games) }}</span>
                <span>{{ t('grammar.questionCount', { n: tp.questions }, tp.questions) }}</span>
                <span>#{{ tp.position }}</span>
              </div>

              <p
                v-if="tp.reviewNote"
                class="text-xs text-error mt-1"
              >
                {{ tp.reviewNote }}
              </p>
            </div>

            <div class="flex flex-wrap items-center gap-2 shrink-0">
              <UButton
                :label="t('grammar.preview')"
                icon="i-lucide-eye"
                color="neutral"
                variant="outline"
                size="sm"
                :to="`/grammar/${tp.slug}`"
              />
              <UButton
                :label="t('common.edit')"
                icon="i-lucide-pencil"
                color="neutral"
                variant="ghost"
                size="sm"
                :to="`/teacher/grammar/${tp.id}`"
              />
              <UButton
                v-if="tp.status !== 'PUBLISHED'"
                :label="t('grammar.approvePublish')"
                icon="i-lucide-check-circle-2"
                color="success"
                size="sm"
                :loading="busyId === tp.id"
                @click="approve(tp)"
              />
              <UButton
                v-if="tp.status === 'PENDING'"
                :label="t('grammar.requestChanges')"
                icon="i-lucide-message-square-warning"
                color="error"
                variant="soft"
                size="sm"
                @click="openNoteModal(tp, 'REJECT')"
              />
              <UButton
                v-if="tp.status === 'PUBLISHED'"
                :label="t('grammar.unpublish')"
                icon="i-lucide-eye-off"
                color="error"
                variant="ghost"
                size="sm"
                @click="openNoteModal(tp, 'UNPUBLISH')"
              />
            </div>
          </div>
        </UCard>
      </div>

      <UEmpty
        v-else-if="status !== 'pending'"
        icon="i-lucide-check-circle-2"
        :title="t('grammar.adminEmptyTitle')"
        :description="t('grammar.adminEmptyDesc')"
      />
    </div>

    <!-- Reject / Unpublish Feedback Modal -->
    <UModal
      v-model:open="noteModalOpen"
      :title="noteAction === 'REJECT' ? t('grammar.requestChanges') : t('grammar.unpublish')"
      :description="noteTarget?.title"
    >
      <template #body>
        <UFormField
          :label="t('grammar.reviewNoteLabel')"
          :required="noteAction === 'REJECT'"
        >
          <UTextarea
            v-model="noteText"
            :rows="3"
            :placeholder="t('grammar.reviewNotePlaceholder')"
            class="w-full"
            autofocus
          />
        </UFormField>
      </template>
      <template #footer>
        <div class="flex justify-end gap-2 w-full">
          <UButton
            :label="t('common.cancel')"
            color="neutral"
            variant="ghost"
            @click="noteModalOpen = false"
          />
          <UButton
            :label="noteAction === 'REJECT' ? t('grammar.sendFeedback') : t('grammar.unpublish')"
            color="error"
            :loading="!!busyId"
            :disabled="noteAction === 'REJECT' && !noteText.trim()"
            @click="submitNoteAction"
          />
        </div>
      </template>
    </UModal>
  </AppPage>
</template>
