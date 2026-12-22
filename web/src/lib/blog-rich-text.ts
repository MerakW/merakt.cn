export type BlogHeading = {
  id: string
  text: string
  level: 2 | 3
}

type LexicalNode = {
  type?: string
  tag?: string
  text?: string
  language?: string
  children?: LexicalNode[]
  root?: LexicalNode
}

function collectNodeText(node: unknown): string {
  if (!node || typeof node !== 'object') return ''
  const item = node as LexicalNode
  if (typeof item.text === 'string') return item.text
  if (item.type === 'linebreak') return ' '
  if (item.type === 'tab') return ' '
  if (!Array.isArray(item.children)) return ''
  return item.children.map(collectNodeText).join('')
}

function asciiSlug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 36)
    .replace(/-+$/, '')
}

export function createHeadingIdAllocator() {
  let index = 0
  const used = new Set<string>()
  return function allocate(text: string): string {
    index += 1
    const slug = asciiSlug(text)
    const base = slug ? `sec-${index}-${slug}` : `sec-${index}`
    let candidate = base
    let suffix = 2
    while (used.has(candidate)) {
      candidate = `${base}-${suffix}`
      suffix += 1
    }
    used.add(candidate)
    return candidate
  }
}

export function extractHeadings(data: unknown): BlogHeading[] {
  if (!data || typeof data !== 'object') return []
  const root = (data as LexicalNode).root ?? (data as LexicalNode)
  const headings: BlogHeading[] = []
  const allocate = createHeadingIdAllocator()

  function walk(node: unknown) {
    if (!node || typeof node !== 'object') return
    const item = node as LexicalNode
    if (item.type === 'heading' && (item.tag === 'h2' || item.tag === 'h3')) {
      const text = collectNodeText(item).replace(/\s+/g, ' ').trim()
      if (text) {
        headings.push({
          id: allocate(text),
          text,
          level: item.tag === 'h3' ? 3 : 2,
        })
      }
      return
    }
    if (Array.isArray(item.children)) {
      for (const child of item.children) walk(child)
    }
  }

  walk(root)
  return headings
}

export function extractCodeText(node: unknown): { code: string; language?: string } {
  if (!node || typeof node !== 'object') return { code: '' }
  const item = node as LexicalNode
  const language = typeof item.language === 'string' && item.language.trim() ? item.language.trim() : undefined

  function collectCode(current: unknown): string {
    if (!current || typeof current !== 'object') return ''
    const entry = current as LexicalNode
    if (typeof entry.text === 'string') return entry.text
    if (entry.type === 'linebreak') return '\n'
    if (entry.type === 'tab') return '\t'
    if (!Array.isArray(entry.children)) return ''
    return entry.children.map(collectCode).join('')
  }

  return {
    code: collectCode(item).replace(/\n+$/, ''),
    language,
  }
}
