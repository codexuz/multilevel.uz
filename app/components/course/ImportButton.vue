<script setup lang="ts">
/**
 * Imports a course from a JSON file ("mockmee/course", made by Export in the course builder): it
 * becomes a new private draft of mine, opened in the builder. What could not come across is listed.
 */
const props = withDefaults(defineProps<{ label?: boolean }>(), { label: true })
const { t } = useI18n()
const toast = useToast()
const router = useRouter()
const { refresh: refreshMe } = useMe()
const input = ref<HTMLInputElement>()
const busy = ref(false)
interface Result { id: string, title: string, units: number, items: number, exercises: number, questions: number, skipped: string[] }
const result = ref<Result | null>(null)

async function pick(e: Event) {
  const el = e.target as HTMLInputElement
  const file = el.files?.[0]
  el.value = ''
  if (!file) return
  if (file.size > 50 * 1024 * 1024) {
    toast.add({ title: t('courseFile.tooBig'), color: 'error' })
    return
  }
  let data: unknown
  try {
    data = JSON.parse(await file.text())
  } catch {
    toast.add({ title: t('courseFile.notJson'), color: 'error' })
    return
  }
  busy.value = true
  try {
    const r = await $fetch<Result>('/api/courses/import', { method: 'POST', body: data as Record<string, unknown> })
    await refreshMe()
    if (r.skipped.length) {
      result.value = r
    } else {
      toast.add({ title: t('courseFile.imported', { title: r.title }), description: t('courseFile.importedText', { items: r.items, questions: r.questions }), color: 'success' })
      await router.push(`/courses/manage/${r.id}`)
    }
  } catch (err) {
    toast.add({ title: t('courseFile.notImported'), description: errorMessage(err), color: 'error' })
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <UButton
    :label="props.label ? t('courseFile.import') : undefined"
    icon="i-lucide-file-up"
    color="neutral"
    variant="outline"
    :loading="busy"
    :aria-label="t('courseFile.import')"
    data-testid="course-import"
    @click="input?.click()"
  />
  <input
    ref="input"
    type="file"
    accept="application/json,.json"
    class="hidden"
    data-testid="course-import-input"
    @change="pick"
  >
  <UModal
    :open="!!result"
    :title="result ? t('courseFile.imported', { title: result.title }) : ''"
    :description="result ? t('courseFile.importedText', { items: result.items, questions: result.questions }) : ''"
    @update:open="v => !v && (result = null)"
  >
    <template #body>
      <div
        v-if="result"
        class="flex flex-col gap-3"
      >
        <UAlert
          color="warning"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          :title="t('courseFile.skippedTitle', { n: result.skipped.length })"
          :description="t('courseFile.skippedText')"
        />
        <ul class="text-sm text-toned list-disc ps-5 max-h-60 overflow-y-auto flex flex-col gap-1">
          <li
            v-for="(s, i) in result.skipped"
            :key="i"
          >
            {{ s }}
          </li>
        </ul>
        <div class="flex justify-end">
          <UButton
            :to="`/courses/manage/${result.id}`"
            :label="t('courseFile.openIt')"
            trailing-icon="i-lucide-arrow-right"
            @click="result = null"
          />
        </div>
      </div>
    </template>
  </UModal>
</template>
