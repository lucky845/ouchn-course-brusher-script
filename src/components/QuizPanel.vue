<template>
  <div
    class="quiz-panel"
    :class="{ dragging: isDragging, snapping: isSnapping, 'opens-right': opensRight }"
    :style="panelStyle"
    @keydown.esc.stop="closePanel"
  >
    <button
      ref="toggle"
      type="button"
      class="quiz-btn ouch-float-btn"
      :aria-expanded="isOpen"
      aria-controls="ouch-quiz-content"
      aria-label="答题助手"
      @pointerdown.prevent="onDragStart"
      @click.stop="togglePanel"
    >
      <span aria-hidden="true">📝</span>
    </button>

    <section
      v-show="isOpen"
      id="ouch-quiz-content"
      class="panel ouch-panel"
      aria-label="答题助手"
      @click.stop
    >
      <div class="ouch-titlebar">
        <span>答题助手</span>
        <button
          type="button"
          class="ouch-btn-close"
          aria-label="关闭答题助手"
          @click="closePanel"
        >
          ✕
        </button>
      </div>
      <div class="panel-body ouch-panel-body ouch-scroll">
        <button type="button" class="ouch-btn" @click="extractPage">提取本页</button>
        <div class="ouch-status" role="status">{{ status }}</div>

        <template v-if="questions.length">
          <div class="result-actions">
            <label><input
              type="checkbox"
              :checked="allSelected"
              :indeterminate="partSelected"
              @change="toggleAll"
            /> 全选</label>
            <button
              type="button"
              class="ouch-btn"
              :disabled="!selected.length || copying"
              @click="copyQuestions(selected)"
            >
              复制所选（{{ selected.length }}）
            </button>
          </div>
          <article v-for="question in questions" :key="question.id" class="question-item ouch-card">
            <div class="question-actions">
              <label>
                <input
                  v-model="selection"
                  type="checkbox"
                  :value="question.id"
                  :aria-label="`选择第 ${question.number} 题`"
                />
                第 {{ question.number }} 题
              </label>
              <button
                v-if="question.anchorId"
                type="button"
                class="ouch-btn"
                @click="locateQuestion(question.anchorId)"
              >
                定位
              </button>
              <button
                type="button"
                class="ouch-btn"
                :disabled="copying"
                @click="copyQuestions([question])"
              >
                复制本题
              </button>
            </div>
            <div class="question-type">{{ question.type }}</div>
            <div v-if="question.text" class="question-text">{{ question.text }}</div>
            <img
              v-for="(image, index) in question.images"
              :key="index"
              :src="image.src"
              :alt="image.alt || '题图'"
              loading="lazy"
              @error="markImageFailure(question.id)"
            />
            <template v-if="question.dropTargets.length">
              <div class="question-type">拖放目标</div>
              <ul class="options">
                <li v-for="(target, index) in question.dropTargets" :key="index" class="question-text">{{ target }}</li>
              </ul>
              <div class="question-type">可拖动选项</div>
            </template>
            <ul v-if="question.options.length" class="options">
              <li v-for="(option, index) in question.options" :key="index">
                <div class="question-text">
                  <strong
                    v-if="option.label"
                    :class="{ 'multiline-label': option.text.includes('\n') }"
                  >{{ option.label }}. </strong>{{ option.text || '〔选项内容缺失〕' }}
                </div>
                <img
                  v-for="(image, imageIndex) in option.images"
                  :key="imageIndex"
                  :src="image.src"
                  :alt="image.alt || '选项图片'"
                  loading="lazy"
                  @error="markImageFailure(question.id)"
                />
              </li>
            </ul>
            <ul v-if="question.warnings.length || failedImages.has(question.id)" class="warnings">
              <li v-for="warning in question.warnings" :key="warning">{{ warning }}</li>
              <li v-if="failedImages.has(question.id)">题图预览失败，可定位查看原题</li>
            </ul>
          </article>
        </template>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useDraggablePanel } from '../composables/useDraggablePanel'
import { quizExtractorService } from '../services/quizExtractor'
import { PanelType, type Question } from '../types'
import { getPanelConfig, QUIZ_PREVIEW_LAYOUT } from '../utils/panel'

const config = getPanelConfig(PanelType.QUIZ)
const { position, isSnapping, isDragging, onDragStart, didDragMove, resetDragMove } =
  useDraggablePanel(PanelType.QUIZ, config.width, config.height, config.margin, config.dragThreshold)

const toggle = ref<HTMLButtonElement | null>(null)
const isOpen = ref(false)
const status = ref('打开作答页或评阅页后提取题目')
const questions = ref<Question[]>([])
const selection = ref<string[]>([])
const failedImages = ref(new Set<string>())
const copying = ref(false)
const selected = computed(() => questions.value.filter(question => selection.value.includes(question.id)))
const allSelected = computed(() => questions.value.length > 0 && selected.value.length === questions.value.length)
const partSelected = computed(() => selected.value.length > 0 && !allSelected.value)
const opensRight = computed(() => position.value.x + config.width / 2 < window.innerWidth / 2)
const panelStyle = computed(() => ({
  transform: `translate(${position.value.x}px, ${position.value.y}px)`,
  '--quiz-y': `${position.value.y}px`,
  '--quiz-width': `${QUIZ_PREVIEW_LAYOUT.width}px`,
  '--quiz-edge': `${QUIZ_PREVIEW_LAYOUT.viewportMargin}px`,
  '--quiz-offset': `${config.width + QUIZ_PREVIEW_LAYOUT.gap}px`,
  '--quiz-min-room': `${QUIZ_PREVIEW_LAYOUT.minVerticalRoom}px`,
  '--quiz-side-reserve': `${config.width + config.margin + QUIZ_PREVIEW_LAYOUT.gap + QUIZ_PREVIEW_LAYOUT.viewportMargin}px`
}))

function togglePanel(): void {
  if (!didDragMove()) isOpen.value = !isOpen.value
  resetDragMove()
}

function closePanel(): void {
  if (!isOpen.value) return
  isOpen.value = false
  toggle.value?.focus()
}

function extractPage(): void {
  const result = quizExtractorService.extractQuestions()
  questions.value = result.questions || []
  selection.value = []
  failedImages.value = new Set()
  status.value = result.message
}

function toggleAll(): void {
  selection.value = allSelected.value ? [] : questions.value.map(question => question.id)
}

function markImageFailure(id: string): void {
  failedImages.value.add(id)
}

function locateQuestion(id: string): void {
  const target = document.getElementById(id)
  if (!target) {
    status.value = '当前页面已变更，请重新提取'
    return
  }
  target.scrollIntoView({ block: 'center' })
}

async function copyQuestions(items: Question[]): Promise<void> {
  copying.value = true
  try {
    const copied = await quizExtractorService.copyToClipboard(quizExtractorService.formatQuestions(items))
    status.value = copied ? `已复制 ${items.length} 道题` : '复制失败，可手动选取题目文本'
  } catch (error) {
    console.warn('[答题助手] 复制失败', error)
    status.value = '复制失败，可手动选取题目文本'
  } finally {
    copying.value = false
  }
}
</script>

<style>
.quiz-panel {
  position: fixed;
  inset: 0 auto auto 0;
  z-index: 999999;
}

.quiz-panel.snapping { transition: transform 0.26s var(--ouch-ease-snap); }
.quiz-panel .quiz-btn { border: 0; touch-action: none; user-select: none; cursor: grab; }
.quiz-panel.dragging .quiz-btn { cursor: grabbing; }
.quiz-panel .quiz-btn span { font-size: 28px; }

.quiz-panel .panel {
  --quiz-top: clamp(calc(var(--quiz-edge) - var(--quiz-y)), calc(100dvh - var(--quiz-min-room) - var(--quiz-y)), 0px);
  position: absolute;
  display: flex;
  flex-direction: column;
  top: var(--quiz-top);
  right: var(--quiz-offset);
  width: min(var(--quiz-width), calc(100vw - var(--quiz-side-reserve)));
  max-height: calc(100dvh - var(--quiz-y) - var(--quiz-top) - var(--quiz-edge));
}

.quiz-panel.opens-right .panel { left: var(--quiz-offset); right: auto; }
.quiz-panel .panel-body { display: flex; flex-direction: column; gap: 10px; overflow-y: auto; min-height: 0; }
.quiz-panel .result-actions,
.quiz-panel .question-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.quiz-panel .result-actions { justify-content: space-between; }
.quiz-panel .question-actions label { margin-right: auto; }
.quiz-panel .question-item { padding: 10px; }
.quiz-panel .question-type { color: var(--ouch-text-muted); margin: 6px 0; }
.quiz-panel .multiline-label { display: block; }
.quiz-panel .question-text { white-space: pre-wrap; overflow-wrap: anywhere; }
.quiz-panel .question-item img { display: block; max-width: 100%; height: auto; margin: 6px 0; }
.quiz-panel .options,
.quiz-panel .warnings { padding-inline-start: 20px; margin: 6px 0 0; }
.quiz-panel .warnings { color: var(--ouch-warn); }
</style>
