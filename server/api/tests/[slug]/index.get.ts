// A published test's public page: what it is and what is in each section (no questions, no keys).
export default defineEventHandler(async (event) => {
  const test = await loadTest({ slug: getRouterParam(event, 'slug')! }, { publishedOnly: true })
  const user = await optionalUser(event)
  await assertCanViewTest(user, test)
  const summary = testSummary(test)

  // Probe Listening section & part audio URLs (cached) so students know before starting whether audio is playable.
  const listeningIdx = test.sections.findIndex((sec: any) => sec.skill === 'LISTENING')
  const listeningSec = listeningIdx >= 0 ? test.sections[listeningIdx] : null
  const listeningParts = listeningSec ? (listeningSec.items ?? []).filter((it: any) => it.part) : []
  const playable = listeningSec
    ? await checkAudioUrls([listeningSec.audioRef, ...listeningParts.map((it: any) => it.part?.audioRef)])
    : new Map<string, boolean>()
  const listeningAudio = computeListeningAudioStatus(
    !!listeningSec && listeningParts.length > 0,
    listeningSec?.audioRef,
    listeningParts.map((it: any) => it.part?.audioRef),
    playable
  )

  return {
    /** The packs it is sold in. */
    packs: test.visibility === 'PRIVATE' ? [] : await packsOfTest(test.id, user?.id),
    id: test.id,
    slug: test.slug,
    title: test.title,
    description: test.description,
    mode: test.mode,
    access: test.access,
    visibility: test.visibility,
    category: test.category,
    module: test.module,
    exam: examOfTest(test),
    source: test.source,
    publishedAt: test.publishedAt,
    updatedAt: test.updatedAt,
    ...listeningAudio,
    sections: summary.sections.map((s: any, i: number) => ({
      ...s,
      ...(s.skill === 'LISTENING' ? listeningAudio : {}),
      parts: (test.sections[i].items ?? []).map((item: any) => {
        if (item.part) {
          const ref = (item.part.audioRef ?? '').trim()
          const partPlayable = !!ref && playable.get(ref) === true
          return {
            kind: 'part',
            itemId: item.id,
            partNumber: item.part.partNumber,
            title: item.part.title,
            questions: (item.part.groups ?? []).reduce((n: number, g: any) => n + (g.items?.length ?? 0), 0),
            noAudio: s.skill === 'LISTENING' && !ref,
            audioAvailable: s.skill === 'LISTENING' ? partPlayable : undefined,
            audioBroken: s.skill === 'LISTENING' ? (!!ref && !partPlayable) : undefined
          }
        }
        return item.writingTask
          ? { kind: 'task', itemId: item.id, taskNumber: item.writingTask.taskNumber, title: item.writingTask.title, minWords: minimumWordsFor(item.writingTask) }
          : { kind: 'speaking', itemId: item.id, partNumber: item.speakingPart?.partNumber, title: item.speakingPart?.title }
      })
    }))
  }
})
