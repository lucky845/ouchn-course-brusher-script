export enum SpeedMode {
  NORMAL = 'normal',
  FAST = 'fast',
  STEALTH = 'stealth'
}

export enum PanelEdge {
  LEFT = 'left',
  RIGHT = 'right',
  NONE = 'none'
}

export enum PanelType {
  FLOATING = 'floating',
  COURSE = 'course',
  QUIZ = 'quiz',
  MOD = 'mod'
}

export const PLAYBACK_RATES = {
  NORMAL: 1,
  FAST_1_5: 1.5,
  FAST_2: 2,
  FAST_3: 3
} as const

export type PlaybackRate = typeof PLAYBACK_RATES[keyof typeof PLAYBACK_RATES]

export enum QuestionType {
  SINGLE_CHOICE = '单选题',
  MULTIPLE_CHOICE = '多选题',
  TRUE_FALSE = '判断题',
  SHORT_ANSWER = '简答题',
  CLOZE = '完形填空',
  MATCHING = '匹配题',
  ORDERING = '排序题',
  DRAG_DROP = '拖放匹配',
  NUMERICAL = '数字题',
  CALCULATION = '计算题',
  RANDOM = '随机题',
  UNKNOWN = '未知题型',
  ESSAY = '论述题',
  FILL_BLANK = '填空题',
  COMPREHENSIVE = '综合题'
}

export interface QuestionImage {
  src: string
  alt: string
}

export interface QuestionContent {
  text: string
  images: QuestionImage[]
}

export interface QuestionOption extends QuestionContent {
  label: string
}

export interface Question extends QuestionContent {
  id: string
  number: string
  anchorId?: string
  type: QuestionType
  options: QuestionOption[]
  dropTargets: string[]
  warnings: string[]
}

export interface Settings {
  videoCheckInterval: number
  pageWaitTime: number
  speedMode: SpeedMode
  videoPlaybackRate: number
  antiDetection: boolean
  wakeLock: boolean
  /** 刷课视频静音播放（避免刷课时出声打扰） */
  muted: boolean
  /** 面板主题：auto 跟随系统 / light 浅色 / dark 深色 */
  theme: ThemeMode
}

/** 面板主题模式 */
export type ThemeMode = 'auto' | 'light' | 'dark'

export interface SessionStats {
  startTime: number
  itemsCompleted: number
}

export interface PanelPosition {
  x: number
  y: number
  edge?: PanelEdge
}

export interface ProgressStats {
  total: number
  current: number
  percentage: number
  sessionTime: number
  itemsCompleted: number
}

export interface ExtractResult {
  success: boolean
  count: number
  message: string
  questions?: Question[]
}

export interface VideoState {
  video: HTMLVideoElement | null
  isPlaying: boolean
  playbackRate: number
  checkInterval: number | null
}

export interface WakeLockState {
  lock: any
  enabled: boolean
  reAcquireTimer: number | null
}

// ===== 首页/学期/课程信息 =====
export interface CourseInfo {
  name: string
  progress: number
  isCompleted: boolean
  pendingTasks: number
  credits: number
  score: number
  examType: string
  hasHomework: boolean
  coverUrl?: string
  semester?: string
  viewCourseUrl?: string
  studyUrl?: string
  studyButton?: HTMLButtonElement
  viewButton?: HTMLButtonElement
}

export interface SemesterInfo {
  name: string
  isCurrent: boolean
  courses: CourseInfo[]
}

// ===== 课程详情页/章节信息 =====
export enum ChapterStatus {
  COMPLETED = 'completed',
  IN_PROGRESS = 'in_progress',
  NOT_STARTED = 'not_started'
}

export interface ChapterItem {
  name: string
  status: ChapterStatus
  progress: number
  element: HTMLElement | null
  linkUrl?: string
  activities: ActivityItem[]
}

export interface ActivityItem {
  name: string
  type: string
  status: ChapterStatus
  moduleId?: string  // 活动模块ID，如 "1764"
  url?: string
  element?: HTMLElement
}

export interface CourseDetailInfo {
  courseId: string
  courseName: string
  overallProgress: number
  chapters: ChapterItem[]
  totalChapters: number
  completedChapters: number
}

export interface CoursePageState {
  courseInfo: CourseDetailInfo | null
  isLoading: boolean
  lastUpdateTime: number
}
