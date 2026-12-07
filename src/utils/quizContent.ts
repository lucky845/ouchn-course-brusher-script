import type { QuestionContent, QuestionImage } from '../types'

const BLOCKS = new Set(['DIV', 'P', 'LI', 'UL', 'OL', 'TABLE', 'TR', 'BLOCKQUOTE', 'SECTION', 'PRE'])
const OMIT = 'script, style, template, [hidden], .sr-only, .visually-hidden, .accesshide, .subquestion label, .answernumber, .option-index, .specificfeedback, .feedback, input, select, textarea, button'

export function readQuizContent(root: Element | null, blanks?: ReadonlyMap<Element, number>): QuestionContent {
  const images: QuestionImage[] = []
  const text = root ? readNode(root).replace(/^[\t ]*\n|\n[\t ]*$/g, '').replace(/\n(?:[\t ]*\n){2,}/g, '\n\n').trim() : ''
  return { text, images }

  function readNode(node: Node, preserveSpace = false): string {
    if (node.nodeType === Node.TEXT_NODE) {
      return preserveSpace ? node.textContent || '' : (node.textContent || '').replace(/\s+/g, ' ')
    }
    if (!(node instanceof Element)) return ''
    const blank = blanks?.get(node)
    if (blank !== undefined) return `〔空格 ${blank}〕`
    if (node.matches(OMIT)) return ''
    const tag = node.tagName
    if (tag === 'BR') return '\n'
    if (node instanceof HTMLImageElement) {
      const src = node.currentSrc || (node.getAttribute('src') ? node.src : '')
      const alt = node.alt.trim()
      if (/^https?:\/\//i.test(src)) images.push({ src, alt })
      return `[图片${alt ? `：${alt}` : ''}]`
    }
    if (tag === 'TR') {
      return `\n${Array.from(node.children, cell => readNode(cell).trim()).join(' | ')}`
    }
    const contents = Array.from(node.childNodes, child => readNode(child, preserveSpace || tag === 'PRE')).join('')
    if (tag === 'SUB') return `_{${contents}}`
    if (tag === 'SUP') return `^{${contents}}`
    return BLOCKS.has(tag) ? `\n${contents}\n` : contents
  }
}
