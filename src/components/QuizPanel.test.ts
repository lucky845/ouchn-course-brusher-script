import { createApp, nextTick } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import QuizPanel from './QuizPanel.vue'
import { quizExtractorService } from '../services/quizExtractor'
import { PanelEdge, PanelType } from '../types'
import { settingsStoreService } from '../services/settingsStore'

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
  document.body.replaceChildren()
})

it('向内展开、预览时不写剪贴板，并只复制当前勾选题', async () => {
  settingsStoreService.savePanelPosition(PanelType.QUIZ, 180, PanelEdge.LEFT)
  const clipboard = vi.spyOn(quizExtractorService, 'copyToClipboard').mockResolvedValue(true)
  const page = new DOMParser().parseFromString(`<div class="que essay" id="question-6"><span class="qno">6</span><div class="qtext">第一题</div></div>
    <div class="que essay" id="question-7"><span class="qno">7</span><div class="qtext">第二题</div></div>`, 'text/html')
  const host = document.createElement('div')
  document.body.append(...page.body.children, host)
  const app = createApp(QuizPanel)
  app.mount(host)
  try {
    const click = async (selector: string): Promise<void> => {
      host.querySelector<HTMLElement>(selector)?.click()
      await nextTick()
    }
    await click('.quiz-btn')
    expect(host.querySelector('.quiz-panel')?.classList.contains('opens-right')).toBe(true)
    await click('.panel-body > button')
    expect(host.querySelectorAll('article')).toHaveLength(2)
    expect(clipboard).not.toHaveBeenCalled()
    await click('input[aria-label="选择第 7 题"]')
    await click('.result-actions button')
    expect(clipboard).toHaveBeenCalledExactlyOnceWith('7. [论述题] 第二题')
    await click('.panel-body > button')
    expect(host.querySelector<HTMLButtonElement>('.result-actions button')?.disabled).toBe(true)
    await click('article button:last-child')
    expect(clipboard).toHaveBeenLastCalledWith('6. [论述题] 第一题')
  } finally {
    app.unmount()
  }
})
