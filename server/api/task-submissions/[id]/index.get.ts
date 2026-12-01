import type { TaskMarking } from '../../../../shared/utils/tasks'

// A hand-in, for the teacher of its group: the student's work, the AI's review, and the task.
export default defineEventHandler(async (event) => {
  const r = await requireSubmissionTeacher(event, String(getRouterParam(event, 'id')))
  return { ...submissionForTeacher(r), task: { ...r.task, marking: r.task.marking as TaskMarking }, group: { id: r.group.id, name: r.group.name }, dueAt: r.dueAt }
})
