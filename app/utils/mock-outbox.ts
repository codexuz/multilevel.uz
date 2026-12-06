import { uploadFile } from '~/services/http'

/**
 * Speaking mock answers not yet saved on the server, kept on this device (IndexedDB) so none is lost:
 * a recording is put here the moment it is made, and taken out only once the server has it. Whatever
 * is left (no connection, the tab closed, the phone died) is sent again the next time a Speaking mock
 * page is opened, by the same teacher on the same device.
 */
export interface MockAnswer {
  /** mockId:partId:position */
  key: string
  teacherId: string
  mockId: string
  partId: string
  position: number
  durationSeconds: number
  blob: Blob
  /** Set once the file is in storage, so a retry does not upload it again. */
  audioRef?: string
  at: number
}

const DB = 'mockee-speaking-mock'
const STORE = 'answers'
/** Where answers wait when IndexedDB cannot be used (private mode): kept while the page is open. */
const memory = new Map<string, MockAnswer>()

let opening: Promise<IDBDatabase | null> | null = null
function db(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  opening ??= new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB, 1)
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'key' })
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
      req.onblocked = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
  return opening
}

function run<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  return db().then(d => new Promise<T | null>((resolve) => {
    if (!d) return resolve(null)
    try {
      const req = work(d.transaction(STORE, mode).objectStore(STORE))
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  }))
}

export async function outboxPut(a: MockAnswer) {
  memory.set(a.key, a)
  await run('readwrite', s => s.put(a))
}

export async function outboxDelete(key: string) {
  memory.delete(key)
  await run('readwrite', s => s.delete(key))
}

/** The answers waiting for this teacher (of one mock, or of all). */
export async function outboxList(teacherId: string, mockId?: string): Promise<MockAnswer[]> {
  const stored = (await run<MockAnswer[]>('readonly', s => s.getAll() as IDBRequest<MockAnswer[]>)) ?? []
  const all = new Map(stored.map(a => [a.key, a]))
  for (const a of memory.values()) all.set(a.key, a)
  return [...all.values()].filter(a => a.teacherId === teacherId && (!mockId || a.mockId === mockId)).sort((x, y) => x.at - y.at)
}

/** A recording as storage takes it: an audio type, whatever the browser named it. */
function audioFile(a: MockAnswer) {
  const t = a.blob.type || ''
  const type = t.startsWith('audio/') ? t : t.includes('mp4') ? 'audio/mp4' : 'audio/webm'
  const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm'
  return new File([a.blob], `mock-${a.partId}-${a.position}.${ext}`, { type })
}

const status = (e: unknown) => Number((e as any)?.statusCode ?? (e as any)?.status ?? (e as any)?.response?.status ?? 0)

/**
 * Sends one waiting answer: the file (if not in storage yet), then the answer. 'saved' once the
 * server has it; 'gone' when it never can (the mock exam was deleted). Throws when it may work later.
 */
export async function deliverMockAnswer(a: MockAnswer): Promise<'saved' | 'gone'> {
  if (!a.audioRef) {
    const up = await uploadFile(audioFile(a), { purpose: 'recording' })
    a = { ...a, audioRef: up.url }
    await outboxPut(a)
  }
  try {
    await $fetch(`/api/teacher/speaking-mocks/${a.mockId}/responses`, {
      method: 'POST',
      body: { partId: a.partId, position: a.position, audioRef: a.audioRef, durationSeconds: a.durationSeconds }
    })
  } catch (e) {
    // The mock exam is gone (deleted), or the answer can never fit it: nothing to keep it for.
    if (status(e) === 404 || status(e) === 400) {
      await outboxDelete(a.key)
      return 'gone'
    }
    throw e
  }
  await outboxDelete(a.key)
  return 'saved'
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

/** Sends an answer, trying again with growing pauses (about a minute in all) before giving up for now. */
export async function deliverWithRetry(a: MockAnswer, waits = [2000, 4000, 8000, 15000, 30000]) {
  for (let i = 0; ; i++) {
    try {
      return await deliverMockAnswer(a)
    } catch (e) {
      if (i >= waits.length) throw e
      await sleep(waits[i]!)
      // A newer copy may hold the stored file's address already.
      a = (await outboxList(a.teacherId, a.mockId)).find(x => x.key === a.key) ?? a
    }
  }
}

let flushing: Promise<number> | null = null

/** One go at sending everything waiting for this teacher: how many went, and how many are left (of one mock, or of all). */
export async function flushMockOutbox(teacherId: string, mockId?: string) {
  flushing ??= (async () => {
    let saved = 0
    for (const a of await outboxList(teacherId)) {
      try {
        if (await deliverMockAnswer(a) === 'saved') saved++
      } catch { /* still waiting: the next go */ }
    }
    return saved
  })().finally(() => {
    flushing = null
  })
  const saved = await flushing
  return { saved, left: (await outboxList(teacherId, mockId)).length }
}
