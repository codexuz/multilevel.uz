/** A learner's name where other learners see it: "Aziz Karimov" → "Aziz K."; no name → null. */
export function publicName(name: string | null | undefined): string | null {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return null
  return parts.length === 1 ? parts[0]! : `${parts[0]} ${parts.at(-1)![0]!.toUpperCase()}.`
}
