<script setup lang="ts">
/** A course on a list: its cover, title and teacher, lessons/progress, and a direct Enroll / Continue button right on the card. */
export interface CourseCard {
  id: string
  slug: string
  title: string
  summary: string | null
  coverUrl?: string | null
  exam: string | null
  level: string | null
  visibility: string
  published: boolean
  teacher: { name: string, avatarUrl: string | null } | null
  lessons: number
  learners: number
  done?: number
}
const props = defineProps<{
  course: CourseCard
  to: string
  manage?: boolean
  enrolled?: boolean
  canEnroll?: boolean
  enrolling?: boolean
}>()
const emit = defineEmits<{ enroll: [course: CourseCard] }>()
const { t } = useI18n()
const { loggedIn } = useMe()
const meta = computed(() => [
  props.manage ? null : props.course.teacher?.name,
  t('courses.lessons', { n: props.course.lessons }, props.course.lessons),
  props.manage ? t('courses.learners', { n: props.course.learners }, props.course.learners) : null
].filter(Boolean).join(' · '))
const progress = computed(() => (props.course.done != null && props.course.lessons ? Math.round(props.course.done / props.course.lessons * 100) : null))
</script>

<template>
  <article
    class="group flex flex-col rounded-2xl border-2 border-accented border-b-4 bg-default overflow-hidden hover:border-primary/50 transition-all duration-200"
    data-testid="course-card"
  >
    <NuxtLink
      :to="to"
      class="flex-1 flex flex-col focus-visible:outline-2 focus-visible:outline-primary"
    >
      <div class="relative aspect-video bg-elevated overflow-hidden">
        <img
          v-if="course.coverUrl"
          :src="course.coverUrl"
          alt=""
          loading="lazy"
          class="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        >
        <div
          v-else
          class="size-full grid place-items-center bg-primary/8 text-primary/45"
        >
          <UIcon
            name="i-lucide-graduation-cap"
            class="size-12"
          />
        </div>
        <div
          v-if="progress != null && progress === 100"
          class="absolute top-2.5 end-2.5 inline-flex items-center gap-1 rounded-full bg-xp px-2.5 py-1 text-xs font-extrabold text-white shadow-sm"
        >
          <UIcon
            name="i-lucide-trophy"
            class="size-3.5"
          />
          100%
        </div>
      </div>
      <div class="flex-1 flex flex-col p-4 pb-3">
        <div class="flex flex-wrap items-center gap-1.5 mb-2">
          <UBadge
            v-if="course.exam"
            :label="examLabel(course.exam)"
            color="primary"
            variant="subtle"
            size="sm"
          />
          <UBadge
            v-if="course.level"
            :label="course.level"
            color="neutral"
            variant="subtle"
            size="sm"
          />
          <UBadge
            v-if="manage"
            :label="course.visibility === 'PUBLIC' ? t('courses.public') : t('courses.private')"
            :icon="course.visibility === 'PUBLIC' ? 'i-lucide-globe' : 'i-lucide-lock'"
            color="neutral"
            variant="outline"
            size="sm"
          />
          <UBadge
            v-if="manage && !course.published"
            :label="t('courses.draft')"
            color="warning"
            variant="subtle"
            size="sm"
          />
        </div>
        <p class="font-extrabold text-base text-highlighted line-clamp-2 leading-snug">
          {{ course.title }}
        </p>
        <p
          v-if="course.summary"
          class="text-sm text-muted mt-1 line-clamp-2"
        >
          {{ course.summary }}
        </p>
        <div class="flex items-center gap-2 mt-auto pt-3 text-xs font-semibold text-muted">
          <UAvatar
            v-if="course.teacher && !manage"
            :src="course.teacher.avatarUrl ?? undefined"
            :alt="course.teacher.name"
            size="2xs"
          />
          <span class="truncate">{{ meta }}</span>
        </div>
        <div
          v-if="progress != null"
          class="mt-3 flex items-center gap-2"
        >
          <div class="flex-1 h-2.5 rounded-full bg-accented/80 overflow-hidden">
            <div
              class="relative h-full rounded-full bg-correct transition-[width] duration-500"
              :style="{ width: `${Math.max(progress > 0 ? 8 : 0, progress)}%` }"
            >
              <span class="absolute inset-x-1.5 top-0.5 h-0.5 rounded-full bg-white/40" />
            </div>
          </div>
          <span class="text-xs font-extrabold tabular-nums text-correct">{{ progress }}%</span>
        </div>
      </div>
    </NuxtLink>

    <!-- Direct Card Action Footer (Enroll right on the card, or Start/Continue) -->
    <div
      v-if="!manage && (canEnroll || enrolled)"
      class="px-4 pb-4 pt-1"
    >
      <template v-if="canEnroll && !enrolled">
        <UButton
          v-if="loggedIn"
          :label="t('courses.enroll')"
          icon="i-lucide-sparkles"
          color="primary"
          size="md"
          block
          :loading="enrolling"
          class="duo-press font-extrabold border-primary-700"
          data-testid="card-enroll"
          @click="emit('enroll', course)"
        />
        <UButton
          v-else
          :to="`/login?next=${encodeURIComponent(to)}`"
          :label="t('courses.signInToEnroll')"
          icon="i-lucide-log-in"
          color="primary"
          size="md"
          block
          class="duo-press font-extrabold"
          data-testid="card-enroll-login"
        />
      </template>
      <UButton
        v-else-if="enrolled"
        :to="to"
        :label="(course.done ?? 0) > 0 ? t('courses.continue') : t('courses.start')"
        trailing-icon="i-lucide-arrow-right"
        color="success"
        variant="soft"
        size="md"
        block
        class="font-extrabold"
      />
    </div>
  </article>
</template>
