import { QuestionType, type ExtractResult, type Question, type QuestionContent, type QuestionOption } from '../types'
import { copyToClipboard } from '../utils/clipboard'
import { readQuizContent } from '../utils/quizContent'
import { isTextPlaceholder } from '../utils/text'

const QUESTION_SELECTOR = '.que, .subject'
const FALLBACK_SELECTOR = '[id^="question-"], [class~="question"]'
const STEM_SELECTOR = '.qtext, .subject-description'
const NUMBER_SELECTOR = '.qno, .question-number, .subject-number, .subject-index, .info .no'
const SUBQUESTION_SELECTOR = '.sub-subject'
const ANSWER_INPUTS = '.answer input[type="radio"], .answer input[type="checkbox"]'
const TYPE_CLASSES: Record<string, QuestionType> = {
  truefalse: QuestionType.TRUE_FALSE,
  multichoiceset: QuestionType.MULTIPLE_CHOICE,
  shortanswer: QuestionType.SHORT_ANSWER,
  essay: QuestionType.ESSAY,
  match: QuestionType.MATCHING,
  numerical: QuestionType.NUMERICAL,
  calculated: QuestionType.CALCULATION,
  cloze: QuestionType.CLOZE,
  multianswer: QuestionType.CLOZE,
  gapselect: QuestionType.CLOZE,
  ddwtos: QuestionType.DRAG_DROP,
  ddmatch: QuestionType.DRAG_DROP,
  ddimageortext: QuestionType.DRAG_DROP,
  ddmarker: QuestionType.DRAG_DROP,
  ordering: QuestionType.ORDERING
}
const TYPE_TEXT: Array<[RegExp, QuestionType]> = [
  [/单选/, QuestionType.SINGLE_CHOICE], [/多选/, QuestionType.MULTIPLE_CHOICE],
  [/判断|是非|true.*false/i, QuestionType.TRUE_FALSE], [/论述/, QuestionType.ESSAY],
  [/简答/, QuestionType.SHORT_ANSWER], [/完形填空|补全对话/, QuestionType.CLOZE],
  [/填空/, QuestionType.FILL_BLANK], [/拖放/, QuestionType.DRAG_DROP],
  [/匹配/, QuestionType.MATCHING], [/计算/, QuestionType.CALCULATION], [/排序/, QuestionType.ORDERING]
]

function detectType(element: Element, controls: HTMLInputElement[]): QuestionType {
  if (element.classList.contains('multichoice')) {
    return controls.some(input => input.type === 'checkbox') ? QuestionType.MULTIPLE_CHOICE : QuestionType.SINGLE_CHOICE
  }
  for (const [name, type] of Object.entries(TYPE_CLASSES)) {
    if (element.classList.contains(name)) return type
  }
  const title = element.querySelector('.summary-sub-title, .qtype')?.textContent || ''
  const identified = TYPE_TEXT.find(([pattern]) => pattern.test(title))
  if (identified) return identified[1]
  if (controls.some(input => input.type === 'checkbox')) return QuestionType.MULTIPLE_CHOICE
  if (controls.length || element.querySelector('.option')) return QuestionType.SINGLE_CHOICE
  if (element.querySelector('select')) return QuestionType.CLOZE
  if (element.querySelector('textarea')) return QuestionType.ESSAY
  if (element.querySelector('input[type="text"], [contenteditable="true"]')) return QuestionType.FILL_BLANK
  return QuestionType.UNKNOWN
}

function readOption(container: Element, content: Element = container): QuestionOption {
  const labelNode = container.querySelector('.answernumber, .option-index')
  const label = (labelNode?.textContent || '').trim().replace(/[.．、:：\s]+$/, '')
  return { label, ...readQuizContent(content) }
}

function extractChoices(element: Element, controls: HTMLInputElement[]): QuestionOption[] {
  if (controls.length) {
    return controls.map((input) => {
      const reference = input.getAttribute('aria-labelledby')?.split(/\s+/)[0]
      const referenced = reference ? element.ownerDocument.getElementById(reference) : null
      const row = input.closest('.answer > div, .answer > li, .option')
      const content = row?.querySelector('.option-content') || input.labels?.[0] || (referenced && element.contains(referenced) ? referenced : null) || row
      return content ? readOption(row || content, content) : { label: '', text: '', images: []}
    })
  }
  return Array.from(element.querySelectorAll('.option'), option =>
    readOption(option, option.querySelector('.option-content') || option))
}

function getControls(element: Element): HTMLInputElement[] {
  const inputs = element.querySelectorAll<HTMLInputElement>(ANSWER_INPUTS)
  const candidates = inputs.length ? inputs : element.querySelectorAll<HTMLInputElement>('input[type="radio"], input[type="checkbox"]')
  return Array.from(candidates).filter(input => !input.closest('.qflag, .clearchoice, .info'))
}

function extractStructuredOptions(element: Element, type: QuestionType, selects: HTMLSelectElement[]): QuestionOption[] {
  if (type === QuestionType.DRAG_DROP || type === QuestionType.ORDERING) {
    const selector = element.classList.contains('ddmatch')
      ? '.matchorigin .matchdrag'
      : '.matchdrag, .draghome, .sortablelist > li'
    return Array.from(element.querySelectorAll(selector), node => readOption(node))
  }
  if (type !== QuestionType.MATCHING && type !== QuestionType.CLOZE) return []
  return selects.map((select, index) => {
    const prompt = select.closest('tr')?.querySelector('td.text')?.textContent?.trim()
    const options = Array.from(select.options, option => option.value ? option.text.trim() : '')
      .filter(text => !isTextPlaceholder(text))
    const text = options.length === 3
      ? options.map((option, i) => /^[ABC][.．、)）]\s*/i.test(option) ? option : `${'ABC'[i]}. ${option}`).join('\n')
      : options.join(' / ')
    return { label: prompt || `空格 ${index + 1}`, text, images: []}
  })
}

function readQuestionNumber(element: Element, fallback: string): string {
  const sourceNumber = element.querySelector(NUMBER_SELECTOR)?.textContent?.trim()
  return sourceNumber?.match(/\d+(?:\.\d+)*/)?.[0] || fallback
}

function buildQuestion(element: Element, fallback: string, parent?: QuestionContent): Question {
  const number = readQuestionNumber(element, fallback)
  const controls = getControls(element)
  const type = detectType(element, controls)
  const selects = [QuestionType.CLOZE, QuestionType.MATCHING].includes(type)
    ? Array.from(element.querySelectorAll<HTMLSelectElement>('select'))
    : []
  const blanks = new Map(selects.map((select, index) => [select, index + 1]))
  const stemElement = element.querySelector(STEM_SELECTOR) ||
    (type === QuestionType.CLOZE ? element.querySelector('.formulation') : null)
  const stem = readQuizContent(stemElement, blanks)
  const choice = [QuestionType.SINGLE_CHOICE, QuestionType.MULTIPLE_CHOICE, QuestionType.TRUE_FALSE].includes(type)
  const options = choice ? extractChoices(element, controls) : extractStructuredOptions(element, type, selects)
  const isDragMatch = element.classList.contains('ddmatch')
  const dropTargets = isDragMatch
    ? Array.from(element.querySelectorAll('.ablock tr > td.text'), cell => readQuizContent(cell).text).filter(Boolean)
    : []
  const warnings: string[] = []
  if (isDragMatch && !dropTargets.length) warnings.push('未提取到拖放目标')
  if (!stem.text) warnings.push('未提取到题干')
  if (choice && (options.length < 2 || options.some(option => !option.text && !option.images.length))) warnings.push('选项可能不完整')
  if ([QuestionType.DRAG_DROP, QuestionType.MATCHING, QuestionType.CLOZE, QuestionType.ORDERING].includes(type) && !options.length) warnings.push('未提取到交互选项')
  if (type === QuestionType.UNKNOWN) warnings.push('题型未识别')
  const text = [parent?.text, stem.text].filter(Boolean).join('\n\n')
  const images = [...(parent?.images || []), ...stem.images]
  if ([text, ...options.map(option => option.text)].reduce((count, item) => count + (item.match(/\[图片(?:：[^\]]*)?\]/g)?.length || 0), 0) > images.length + options.reduce((count, option) => count + option.images.length, 0)) warnings.push('有图片无法读取链接')
  const target = element.id ? element : element.parentElement?.closest(':is(.que, .subject, .sub-subject)[id]')
  return { id: element.id || `quiz-question-${fallback}`, number, anchorId: target?.id || undefined, type, text, images, options, dropTargets, warnings }
}

export class QuizExtractorService {
  extractQuestions(): ExtractResult {
    try {
      const primary = Array.from(document.querySelectorAll(QUESTION_SELECTOR))
      const roots = primary.length
        ? primary.filter(element => !element.classList.contains('description') && !element.closest(SUBQUESTION_SELECTOR))
        : Array.from(document.querySelectorAll(FALLBACK_SELECTOR)).filter((element) => {
          const stem = element.querySelector(STEM_SELECTOR)
          return stem?.closest(FALLBACK_SELECTOR) === element
        })
      const questions = roots.flatMap((element, index) => {
        const fallback = String(index + 1)
        const subquestions = Array.from(element.querySelectorAll(SUBQUESTION_SELECTOR))
        if (!subquestions.length) return [buildQuestion(element, fallback)]
        const parentNumber = readQuestionNumber(element, fallback)
        const material = readQuizContent(element.querySelector('.subject-description, .qtext'))
        return subquestions.map((sub, i) => buildQuestion(sub, `${parentNumber}.${i + 1}`, material))
      })
      return { success: true, count: questions.length, questions, message: questions.length ? `本页找到 ${questions.length} 道题` : '本页未找到题目，请打开作答页或评阅页' }
    } catch (error) {
      console.warn('[答题助手] 读取题目失败', error)
      return { success: false, count: 0, questions: [], message: '读取题目失败，请刷新页面后重试' }
    }
  }

  formatQuestions(questions: Question[]): string {
    function formatContent(content: QuestionContent): string {
      return [content.text, ...content.images.map(image => `[题图${image.alt ? `：${image.alt}` : ''}] ${image.src}`)].filter(Boolean).join('\n')
    }
    return questions.map(question => [
      `${question.number}. [${question.type}] ${formatContent(question)}`,
      ...(question.dropTargets.length ? ['拖放目标', ...question.dropTargets, '可拖动选项'] : []),
      ...question.options.map((option) => {
        const content = formatContent(option) || '〔选项内容缺失〕'
        const label = option.label ? `${option.label}.${content.includes('\n') ? '\n    ' : ' '}` : ''
        return `  ${label}${content.replace(/\n/g, '\n    ')}`
      }),
      ...question.warnings.map(warning => `  提取提示：${warning}`)
    ].join('\n')).join('\n\n')
  }

  async copyToClipboard(text: string): Promise<boolean> {
    return copyToClipboard(text)
  }
}

export const quizExtractorService = new QuizExtractorService()
export default quizExtractorService
