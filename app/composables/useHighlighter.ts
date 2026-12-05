export interface HighlightEntry {
  id: string
  text: string
  color: string
  comment?: string
}

export interface HighlightPopupState {
  visible: boolean
  x: number
  y: number
  highlightId: string | null
}

const ATTR = 'data-highlight-id'
/** About half the toolbar's width, to keep it inside the panel. */
const TOOLBAR_HALF = 150
const CLASS = 'exam-highlight'
let nextId = 1

function findTextRange(root: Node, searchText: string): Range | null {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const segments: { node: Text, start: number }[] = []
  let full = ''
  while (walker.nextNode()) {
    const node = walker.currentNode as Text
    if (node.parentElement?.closest(`mark.${CLASS}`)) continue
    segments.push({ node, start: full.length })
    full += node.textContent ?? ''
  }
  const idx = full.indexOf(searchText)
  if (idx === -1) return null
  const endIdx = idx + searchText.length
  let startNode: Text | null = null
  let startOffset = 0
  let endNode: Text | null = null
  let endOffset = 0
  for (const seg of segments) {
    const segEnd = seg.start + (seg.node.textContent?.length ?? 0)
    if (!startNode && idx >= seg.start && idx < segEnd) {
      startNode = seg.node
      startOffset = idx - seg.start
    }
    if (endIdx > seg.start && endIdx <= segEnd) {
      endNode = seg.node
      endOffset = endIdx - seg.start
      break
    }
  }
  if (!startNode || !endNode) return null
  const range = document.createRange()
  range.setStart(startNode, startOffset)
  range.setEnd(endNode, endOffset)
  return range
}

function wrapRange(range: Range, id: string, color: string, hasComment: boolean) {
  const textNodes: Text[] = []
  const walker = document.createTreeWalker(range.commonAncestorContainer, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const n = walker.currentNode as Text
    if (range.intersectsNode(n)) textNodes.push(n)
  }
  if (range.commonAncestorContainer.nodeType === Node.TEXT_NODE && !textNodes.length) {
    textNodes.push(range.commonAncestorContainer as Text)
  }
  for (const textNode of textNodes) {
    const start = textNode === range.startContainer ? range.startOffset : 0
    const end = textNode === range.endContainer ? range.endOffset : textNode.length
    if (start >= end) continue
    const mark = document.createElement('mark')
    mark.setAttribute(ATTR, id)
    mark.className = hasComment ? `${CLASS} has-note` : CLASS
    mark.style.backgroundColor = color
    const highlighted = textNode.splitText(start)
    highlighted.splitText(end - start)
    mark.appendChild(highlighted.cloneNode(true))
    highlighted.parentNode!.replaceChild(mark, highlighted)
  }
}

export function useHighlighter() {
  const container = ref<HTMLElement | null>(null)
  const highlights = ref<HighlightEntry[]>([])
  const popup = ref<HighlightPopupState>({ visible: false, x: 0, y: 0, highlightId: null })
  let savedRange: Range | null = null

  function reapply() {
    const root = container.value
    if (!root) return
    for (const entry of highlights.value) {
      if (root.querySelector(`mark[${ATTR}="${entry.id}"]`)) continue
      const range = findTextRange(root, entry.text)
      if (range) wrapRange(range, entry.id, entry.color, !!entry.comment)
    }
  }
  onUpdated(() => nextTick(reapply))

  function closePopup() {
    popup.value = { visible: false, x: 0, y: 0, highlightId: null }
    savedRange = null
  }

  /**
   * Under the words, centred on them but kept inside the panel. After a touch it sits lower, clear of
   * the selection handles, and below the phone's own Copy menu (which phones put above the words).
   */
  function position(rect: DOMRect, touch = false) {
    const c = container.value?.getBoundingClientRect()
    const width = c?.width ?? 0
    const half = Math.min(TOOLBAR_HALF, width / 2)
    const x = rect.left + rect.width / 2 - (c?.left ?? 0)
    return { x: width ? Math.min(Math.max(half, x), width - half) : x, y: rect.bottom - (c?.top ?? 0) + (touch ? 30 : 4) }
  }

  function addHighlight(color: string) {
    const range = savedRange
    if (!range || range.collapsed || !container.value) {
      closePopup()
      return null
    }
    const id = `hl-${nextId++}`
    const entry: HighlightEntry = { id, text: range.toString(), color, comment: '' }
    wrapRange(range, id, color, false)
    window.getSelection()?.removeAllRanges()
    highlights.value.push(entry)
    closePopup()
    return id
  }

  function updateComment(id: string, comment: string) {
    const h = highlights.value.find(x => x.id === id)
    if (h) h.comment = comment
    container.value?.querySelectorAll(`mark[${ATTR}="${id}"]`).forEach((m) => {
      m.classList.toggle('has-note', !!comment)
    })
  }

  function removeHighlight(id: string) {
    container.value?.querySelectorAll(`mark[${ATTR}="${id}"]`).forEach((mark) => {
      const parent = mark.parentNode
      if (!parent) return
      while (mark.firstChild) parent.insertBefore(mark.firstChild, mark)
      parent.removeChild(mark)
      parent.normalize()
    })
    highlights.value = highlights.value.filter(h => h.id !== id)
    closePopup()
  }

  function onMouseUp(e: MouseEvent) {
    const sel = window.getSelection()
    const mark = (e.target as HTMLElement).closest(`mark.${CLASS}`)
    const hId = mark?.getAttribute(ATTR)
    if (mark && hId) {
      sel?.removeAllRanges()
      popup.value = { visible: true, ...position(mark.getBoundingClientRect()), highlightId: hId }
      return
    }
    if (!sel || sel.isCollapsed || !sel.toString().trim()) {
      closePopup()
      return
    }
    const target = e.target as HTMLElement
    if (target.closest('input, textarea, select, button, [role="combobox"]')) return
    const range = sel.getRangeAt(0)
    savedRange = range.cloneRange()
    popup.value = { visible: true, ...position(range.getBoundingClientRect()), highlightId: null }
  }

  // ─── Phones and tablets ───
  // A selection made by touch (a long press, then the handles) sends no mouseup, so the toolbar
  // follows the selection itself: once it settles inside this panel, the toolbar opens under it, and
  // it moves with the handles. Mouse selections keep opening on mouseup as before.
  let lastPointer = ''
  let settle: ReturnType<typeof setTimeout> | null = null
  const onPointerDown = (e: PointerEvent) => (lastPointer = e.pointerType)
  function onSelectionChange() {
    if (lastPointer !== 'touch' && lastPointer !== 'pen') return
    if (settle) clearTimeout(settle)
    settle = setTimeout(() => {
      const root = container.value
      const sel = window.getSelection()
      if (!root || !sel || sel.isCollapsed || !sel.rangeCount || !sel.toString().trim()) return
      const range = sel.getRangeAt(0)
      const inside = range.commonAncestorContainer
      const el = inside.nodeType === Node.ELEMENT_NODE ? inside as Element : inside.parentElement
      if (!root.contains(inside) || el?.closest('input, textarea, select, [contenteditable="true"]')) return
      savedRange = range.cloneRange()
      popup.value = { visible: true, ...position(range.getBoundingClientRect(), true), highlightId: null }
    }, 350)
  }
  /** A long press on selected words here: this panel's toolbar, not the browser's menu (where it allows). */
  function onContextMenu(e: MouseEvent) {
    const sel = window.getSelection()
    const onMark = (e.target as HTMLElement).closest(`mark.${CLASS}`)
    if (onMark || (sel && !sel.isCollapsed && sel.toString().trim() && container.value?.contains(sel.anchorNode))) {
      e.preventDefault()
      if (onMark) onMouseUp(e)
    }
  }
  onMounted(() => {
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('selectionchange', onSelectionChange)
  })
  onBeforeUnmount(() => {
    document.removeEventListener('pointerdown', onPointerDown, true)
    document.removeEventListener('selectionchange', onSelectionChange)
    if (settle) clearTimeout(settle)
  })

  /** The words selected when the toolbar opened (a copy), or null when it opened on a highlight. */
  const selection = () => savedRange?.cloneRange() ?? null

  return { container, highlights, popup, addHighlight, updateComment, removeHighlight, closePopup, onMouseUp, onContextMenu, selection }
}
