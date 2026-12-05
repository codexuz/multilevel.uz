<script setup lang="ts">
import type { LmsMedia } from '#shared/utils/lms'
import { uploadFile } from '~/services/http'

/**
 * One piece of question content a teacher writes: text, with an optional picture and/or sound
 * (a choice, a side of a matching pair, a card to sort). The picture comes from the media picker
 * (Unsplash photos, an upload or the AI); the sound is uploaded.
 */
const model = defineModel<LmsMedia>({ required: true })
defineProps<{ placeholder?: string, noAudio?: boolean }>()
const { t } = useI18n()
const toast = useToast()
const busy = ref<'audio' | null>(null)
const pickerOpen = ref(false)
const audioInput = ref<HTMLInputElement>()

async function uploadAudio(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  busy.value = 'audio'
  try {
    const up = await uploadFile(file, { purpose: 'course-audio' })
    model.value = { ...model.value, audioRef: up.url }
  } catch (err) {
    toast.add({ title: t('courses.notUploaded'), description: errorMessage(err), color: 'error' })
  } finally {
    busy.value = null
  }
}
const clear = (kind: 'imageRef' | 'audioRef') => { model.value = { ...model.value, [kind]: null } }
</script>

<template>
  <div class="flex-1 min-w-0 flex flex-col gap-1.5">
    <div class="flex items-center gap-1">
      <UInput
        :model-value="model.text"
        :placeholder="placeholder"
        class="flex-1 min-w-0"
        @update:model-value="model = { ...model, text: String($event ?? '') }"
      />
      <UTooltip :text="t('qe.addPicture')">
        <UButton
          icon="i-lucide-image-plus"
          size="sm"
          :color="model.imageRef ? 'primary' : 'neutral'"
          :variant="model.imageRef ? 'soft' : 'ghost'"
          :aria-label="t('qe.addPicture')"
          @click="pickerOpen = true"
        />
      </UTooltip>
      <UTooltip
        v-if="!noAudio"
        :text="t('qe.addSound')"
      >
        <UButton
          icon="i-lucide-audio-lines"
          size="sm"
          :color="model.audioRef ? 'primary' : 'neutral'"
          :variant="model.audioRef ? 'soft' : 'ghost'"
          :loading="busy === 'audio'"
          :aria-label="t('qe.addSound')"
          @click="audioInput?.click()"
        />
      </UTooltip>
      <input
        ref="audioInput"
        type="file"
        accept="audio/*"
        class="hidden"
        @change="uploadAudio"
      >
      <AuthoringMediaPicker
        v-model:open="pickerOpen"
        :title="t('qe.addPicture')"
        :suggest="model.text"
        shape="square"
        @pick="model = { ...model, imageRef: $event }"
      />
    </div>
    <div
      v-if="model.imageRef || model.audioRef"
      class="flex items-center gap-2 flex-wrap"
    >
      <span
        v-if="model.imageRef"
        class="relative inline-block"
      >
        <img
          :src="mediaUrl(model.imageRef)"
          alt=""
          class="h-12 w-16 rounded-md object-cover ring ring-default"
        >
        <button
          type="button"
          class="absolute -top-1.5 -right-1.5 size-5 rounded-full bg-default ring ring-default grid place-items-center cursor-pointer"
          :aria-label="t('common.remove')"
          @click="clear('imageRef')"
        >
          <UIcon
            name="i-lucide-x"
            class="size-3"
          />
        </button>
      </span>
      <span
        v-if="model.audioRef"
        class="flex items-center gap-1 min-w-0 flex-1"
      >
        <AudioPlayer
          :src="mediaUrl(model.audioRef)"
          compact
          class="flex-1 min-w-0"
        />
        <UButton
          icon="i-lucide-x"
          size="xs"
          color="neutral"
          variant="ghost"
          :aria-label="t('common.remove')"
          @click="clear('audioRef')"
        />
      </span>
    </div>
  </div>
</template>
