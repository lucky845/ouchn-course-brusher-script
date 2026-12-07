import { afterEach, describe, expect, it } from 'vitest'
import { QuestionType } from '../types'
import { quizExtractorService } from './quizExtractor'

function loadQuiz(markup: string): void {
  const parsed = new DOMParser().parseFromString(markup, 'text/html')
  document.body.replaceChildren(...parsed.body.children)
}

afterEach(() => document.body.replaceChildren())

describe('提取本页题目', () => {
  it('根据实际控件识别多选，保留原题号和原选项标签', () => {
    loadQuiz(`<div class="que multichoice" id="question-12-17">
      <h3>试题 <span class="qno">17</span></h3>
      <div class="qtext">哪些值符合条件？</div>
      <div class="answer">
        <div><input type="checkbox" aria-labelledby="choice-a"><div id="choice-a"><span class="answernumber">A. </span>ABC</div></div>
        <div><input type="checkbox" aria-labelledby="choice-c"><div id="choice-c"><span class="answernumber">C. </span>abc</div></div>
      </div>
      <div class="clearchoice"><input type="radio"></div>
    </div>`)
    const result = quizExtractorService.extractQuestions()
    expect(result.questions).toMatchObject([{
      number: '17', anchorId: 'question-12-17', type: QuestionType.MULTIPLE_CHOICE,
      options: [{ label: 'A', text: 'ABC' }, { label: 'C', text: 'abc' }], warnings: []
    }])
    expect(quizExtractorService.formatQuestions(result.questions || [])).toContain('  A. ABC\n  C. abc')
  })

  it('保留题图地址、表格、代码和含系统关键词的有效题干', () => {
    loadQuiz(`<div class="que essay"><div class="qtext">
      <p>题目要求如下。</p><img src="https://school.example/diagram.png" alt="事务流程">
      <table><tr><th>操作</th><th>结果</th></tr><tr><td>提交</td><td>成功</td></tr></table>
      <pre>SELECT a\n  FROM T</pre></div><textarea></textarea></div>`)
    const questions = quizExtractorService.extractQuestions().questions || []
    expect(questions[0].text).toContain('题目要求如下。')
    expect(questions[0].text).toContain('操作 | 结果\n提交 | 成功')
    expect(questions[0].text).toContain('SELECT a\n  FROM T')
    expect(questions[0].images).toEqual([{ src: 'https://school.example/diagram.png', alt: '事务流程' }])
    expect(quizExtractorService.formatQuestions(questions)).toContain('[题图：事务流程] https://school.example/diagram.png')
  })

  it('读取拖放答案库，并标记缺少题干或选项的题', () => {
    loadQuiz(`<div class="que ddmatch"><div class="qtext">SELECT ___</div>
      <div class="ablock"><table><tr><td class="text">SELECT __(1)__ FROM</td><td class="control">将答案拖放至此</td></tr>
      <tr><td class="text">FROM __(2)__</td><td class="control"><span class="matchdrag">已放入选项</span></td></tr></table>
      <ul class="matchorigin visibleifjs"><li class="matchdrag">项目名</li><li class="matchdrag">运动员</li></ul></div></div>
      <div class="que multichoice"><div class="answer"><div><input type="radio"></div></div></div>`)
    const { questions } = quizExtractorService.extractQuestions()
    expect(questions).toMatchObject([
      { type: QuestionType.DRAG_DROP, dropTargets: ['SELECT __(1)__ FROM', 'FROM __(2)__'], options: [{ text: '项目名' }, { text: '运动员' }]},
      { type: QuestionType.SINGLE_CHOICE, warnings: ['未提取到题干', '选项可能不完整']}
    ])
    expect(quizExtractorService.formatQuestions(questions || [])).toContain('拖放目标\nSELECT __(1)__ FROM\nFROM __(2)__\n可拖动选项\n  项目名')
  })

  it('从 Moodle 完形填空容器读取整段短文，并在原位置标记下拉框', () => {
    loadQuiz(`<div class="que multianswer"><span class="qno">6</span>
      <div class="formulation clearfix"><h4 class="accesshide">试题正文</h4>
        <p>Read the passage.</p><p>We will <span class="subquestion"><label>回答</label>
        <select><option value=""></option><option value="0">carry on</option><option value="1">B. wait</option><option value="2">leave</option></select></span>
        tomorrow. I will <span class="subquestion"><label>回答</label><select><option value=""></option>
        <option value="0">look</option><option value="1">go</option></select></span> home.</p></div></div>`)
    const { questions } = quizExtractorService.extractQuestions()
    expect(questions).toMatchObject([{
      number: '6', type: QuestionType.CLOZE, warnings: [],
      options: [{ label: '空格 1', text: 'A. carry on\nB. wait\nC. leave' }, { label: '空格 2', text: 'look / go' }]
    }])
    expect(questions?.[0].text.replace(/\s+/g, ' ')).toBe('Read the passage. We will 〔空格 1〕 tomorrow. I will 〔空格 2〕 home.')
    const copied = quizExtractorService.formatQuestions(questions || [])
    expect(copied).toContain('空格 1.\n    A. carry on\n    B. wait\n    C. leave')
    expect(copied).toContain('空格 2. look / go')
  })

  it('保留 OUCHN 综合题材料并按原题号排列子题', () => {
    loadQuiz(`<div class="subject analysis" id="subject-21"><span class="subject-number">21</span>
      <div class="subject-description">阅读材料</div>
      <div class="subject sub-subject"><div class="subject-description">第一小题</div>
        <div class="option"><span class="option-index">A.</span><span class="option-content">选项甲</span></div>
        <div class="option"><span class="option-index">B.</span><span class="option-content">选项乙</span></div>
      </div></div>`)
    expect(quizExtractorService.extractQuestions().questions).toMatchObject([{
      number: '21.1', anchorId: 'subject-21', text: '阅读材料\n\n第一小题', options: [{ label: 'A' }, { label: 'B' }]
    }])
  })
})
