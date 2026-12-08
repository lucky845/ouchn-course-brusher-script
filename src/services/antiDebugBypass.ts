/**
 * 平台反调试 / DevTools 限制绕过服务
 *
 * 新版平台在页面中注入了反调试逻辑（debugger 陷阱、DevTools 检测、
 * F12/右键/快捷键拦截等），导致脚本调试与运行受影响。
 * 本模块在脚本最早期执行，尽力中和这些限制，保证刷课脚本正常工作。
 *
 * v2.4.0 起补入一整层"DevTools 检测对抗"，思路参考 Greasyfork 上的
 * “浏览器控制台防检测”（作者 PY-DNG，MIT），但全部自实现、不引入任何外部 @require：
 * 1. debugger 陷阱：setTimeout/setInterval、Function 构造器、Function.prototype.constructor
 * 2. 时间源同步：同一段同步代码内 performance.now / Date.now / Date#getTime 取值恒定，
 *    让 “取时 → 跑检测 → 再取时 → 差值超阈值 ⇒ DevTools 已打开” 这类判定永远失败
 * 3. console.clear 限流：页面用 setInterval 高频清屏时不再生效
 * 4. console 日志陷阱：日志参数带被篡改的 toString / 自有 id getter 时直接丢弃，
 *    DevTools 打开也不会触发那些 getter
 * 5. devtoolsFormatters：塞进黑洞数组，检测用的 header() 回调永远不会被浏览器调用
 * 6. 视口尺寸伪装：outerWidth/outerHeight 恒等于 inner*，抹掉内外尺寸差
 * 7. 快捷键拦截：捕获阶段拦掉 F12、Ctrl+Shift+I/J/C、Cmd+Alt+I 与右键菜单
 *
 * 所有包装过的原生函数都经 Proxy，`toString()` 仍返回 `[native code]` 字样，
 * 页面反查改造痕迹时看不出来；重复安装由 WeakSet 去重，不会层层套娃。
 *
 * 注意：本模块只在 document-start 安装一次。它属于"安全底座"，受面板里的
 * “防检测”开关控制的仍然只是行为模拟（antiDetection.ts，随机滚动/心跳）。
 */

import { createLogger } from '../utils/logger'

const logger = createLogger('AntiDebug')

/** 页面上下文（unsafeWindow 不可用时退回当前 window） */
type PageRealm = Window & typeof globalThis

/** console.clear 两次生效之间的最小间隔（毫秒） */
const CLEAR_MIN_INTERVAL_MS = 750
/** 页面加载后的保护期，期间不执行 console.clear（毫秒） */
const CLEAR_STARTUP_PROTECTION_MS = 5000
/** Date#getTime 只有落在"此刻"附近的实例才用冻结值，超过该窗口视为解析出来的具体时间 */
const DATE_NOW_MATCH_MS = 60_000
/** 原生函数 toString 的固定文本，用于识别被改写过的 toString */
const NATIVE_TO_STRING_TEXT = 'function toString() { [native code] }'

/**
 * 取出原型方法的原始引用。
 *
 * 这类方法依赖调用时的 this，直接写 `Function.prototype.toString` 会被
 * unbound-method 规则判为"可能丢失 this"；本模块要的恰恰是这个未绑定的原件，
 * 因此用 Reflect.get 显式表达意图，而不是逐处加 eslint-disable。
 */
function readNativeMethod<T>(owner: object, prop: PropertyKey): T {
  return Reflect.get(owner, prop) as T
}

/** 安装前抓一份原生 toString，后面所有实现都基于它，避免被页面抢先改写 */
let nativeToString = readNativeMethod<typeof Function.prototype.toString>(Function.prototype, 'toString')

/** 已安装过的 realm，重复调用直接跳过，避免层层套 Proxy */
const installedRealms = new WeakSet<object>()

/** 取页面上下文的 window：反检测必须作用在页面原生对象上，沙箱里的那套页面检测代码看不到 */
function getPageRealm(): PageRealm {
  if (typeof unsafeWindow === 'undefined' || !unsafeWindow) {
    return window as PageRealm
  }
  return unsafeWindow
}

/** 安装前抓下来的原生实现 */
interface RealmNatives {
  toString: typeof Function.prototype.toString
  dateNow: ()=> number
  dateGetTime: (this: Date)=> number
  performanceNow: ()=> number
  consoleClear: ()=> void
  consoleLog: (...data: any[])=> void
  consoleTable: (...data: any[])=> void
  setInterval: (handler: TimerHandler, timeout?: number, ...args: unknown[])=> number
  setTimeout: (handler: TimerHandler, timeout?: number, ...args: unknown[])=> number
}

function captureNatives(realm: PageRealm): RealmNatives {
  const consoleRef = realm.console
  return {
    toString: nativeToString,
    dateNow: realm.Date.now,
    dateGetTime: readNativeMethod<RealmNatives['dateGetTime']>(realm.Date.prototype, 'getTime'),
    performanceNow: realm.performance.now.bind(realm.performance),
    consoleClear: consoleRef.clear,
    consoleLog: consoleRef.log,
    consoleTable: consoleRef.table,
    setInterval: realm.setInterval.bind(realm) as RealmNatives['setInterval'],
    setTimeout: realm.setTimeout.bind(realm) as RealmNatives['setTimeout']
  }
}

/**
 * 用 Proxy 包住原生函数：调用时先交给 hook 处理，toString 仍返回原生字样。
 * V8 对 Proxy 调用 Function.prototype.toString 输出的是 "function () { [native code] }"，
 * 因此页面用 `fn.toString().includes('native code')` 反查是否被改写时看不出来。
 */
function wrapNative<T extends (...args: any[])=> any>(
  original: T,
  hook: (target: T, thisArg: unknown, args: any[], isConstruct: boolean)=> unknown
): T {
  const toStringProxy = new Proxy(nativeToString, {
    apply: () => nativeToString.call(original)
  })

  return new Proxy(original, {
    apply: (target, thisArg, args) => hook(target as T, thisArg, args as any[], false),
    construct: (target, args) => hook(target as T, undefined, args as any[], true) as object,
    get: (target, prop) => {
      if (prop === 'toString') return toStringProxy
      return Reflect.get(target as object, prop, target)
    }
  }) as T
}

/** 覆盖对象上的属性，失败只记日志不抛错（页面可能已把属性设成不可配置） */
function defineValue(target: object, prop: PropertyKey, value: unknown): void {
  try {
    Object.defineProperty(target, prop, { value, writable: true, configurable: true })
  } catch (error) {
    logger.warn(`无法覆盖 ${String(prop)}，页面可能已锁定该属性`, error)
  }
}

/**
 * 1. setInterval / setTimeout 里的 debugger 陷阱
 *
 * 平台的典型写法是 `setInterval(() => { debugger }, 200)`：一旦 DevTools 打开就反复断住。
 * 命中 debugger 的回调直接被替换成空函数——回调本身执行了却没有断点，页面也察觉不到异常。
 */
function installTimerGuards(realm: PageRealm, natives: RealmNatives): void {
  // 同一个回调会被反复传入（页面心跳每几秒一次），缓存 toString 结果避免每次都做正则
  const debuggerCache = new WeakMap<object, boolean>()

  const containsDebugger = (handler: unknown): boolean => {
    if (typeof handler !== 'function') {
      // 字符串形式的代码（setTimeout('debugger', 100)）同样会断点
      return typeof handler === 'string' && /debugger\b/.test(handler)
    }
    const cached = debuggerCache.get(handler)
    if (cached !== undefined) return cached
    let hit = false
    try {
      hit = /debugger\b/.test(natives.toString.call(handler))
    } catch {
      // toString 被页面篡改并抛错时按"没有陷阱"处理，避免误杀正常回调
      hit = false
    }
    debuggerCache.set(handler, hit)
    return hit
  }

  const patchedSetInterval = wrapNative(natives.setInterval, (target, thisArg, args) => {
    const [handler, timeout, ...rest] = args
    if (containsDebugger(handler)) {
      return Reflect.apply(target, thisArg, [() => {}, 1 << 30])
    }
    return Reflect.apply(target, thisArg, [handler, timeout, ...rest])
  })

  const patchedSetTimeout = wrapNative(natives.setTimeout, (target, thisArg, args) => {
    const [handler, timeout, ...rest] = args
    if (containsDebugger(handler)) {
      return Reflect.apply(target, thisArg, [() => {}, 0])
    }
    return Reflect.apply(target, thisArg, [handler, timeout, ...rest])
  })

  defineValue(realm, 'setInterval', patchedSetInterval)
  defineValue(realm, 'setTimeout', patchedSetTimeout)
}

/**
 * 2. Function 构造器注入 debugger
 *
 * `(() => {}).constructor('debugger')()` 与 `new Function('debugger')` 都会造出一个
 * 只要执行就断住的函数。这里把源码里的 debugger 语句剔除，再走原生构造器，
 * 函数照常可用、断点不复存在。Function.prototype.constructor 与 window.Function
 * 指向同一个对象，但页面两种写法都有，两处都要接。
 */
function installFunctionGuard(realm: PageRealm, natives: RealmNatives): void {
  const stripDebugger = (args: any[]): any[] => {
    if (args.length === 0) return args
    const last = args.length - 1
    const source = args[last]
    if (typeof source !== 'string' || !/debugger\b/.test(source)) return args
    const next = args.slice()
    next[last] = source.replace(/debugger\b/g, '')
    return next
  }

  const guard = (target: any, thisArg: unknown, args: any[], isConstruct: boolean): unknown => {
    const next = stripDebugger(args)
    return isConstruct ? Reflect.construct(target, next) : Reflect.apply(target, thisArg, next)
  }

  const nativeFunction = realm.Function as any
  const patchedFunction = wrapNative(nativeFunction, guard)

  defineValue(nativeFunction.prototype, 'constructor', patchedFunction)
  defineValue(realm, 'Function', patchedFunction)

  // natives 只是为了保持签名一致，构造器守卫不需要它；显式消费一次避免未使用告警
  void natives
}

/**
 * 3. 时间源同步
 *
 * 检测器普遍用 `const start = now(); 跑一段检测; const end = now(); end - start > 阈值`
 * 判断 DevTools 是否打开。把三种取时方式在"同一段同步执行"内冻成同一个值，
 * 这段差值恒为 0，判定永远不会成立。
 *
 * 冻结边界放在微任务上：同一段同步代码跨不过微任务边界，因此期间取值恒定；
 * 一回到事件循环（下一次任务）就重新采样，不会给业务代码喂过期时间戳。
 */
function installTimeSync(realm: PageRealm, natives: RealmNatives): void {
  const createFrozenClock = (sample: ()=> number): (()=> number) => {
    let value = 0
    let stale = true
    return (): number => {
      if (stale) {
        value = sample()
        stale = false
        Promise.resolve().then(() => {
          stale = true
        })
      }
      return value
    }
  }

  const dateClock = createFrozenClock(() => natives.dateNow())
  const performanceClock = createFrozenClock(() => natives.performanceNow())

  defineValue(realm.Date, 'now', wrapNative(natives.dateNow, () => dateClock()))

  if (realm.performance) {
    defineValue(realm.performance, 'now', wrapNative(natives.performanceNow, () => performanceClock()))
  }

  defineValue(
    realm.Date.prototype,
    'getTime',
    wrapNative(natives.dateGetTime, (target, thisArg) => {
      const real = Reflect.apply(target, thisArg as Date, []) as number
      // 只有"代表此刻"的实例才用冻结值；解析出来的历史/未来时间（课程截止日期等）必须原样返回，
      // 否则 new Date(deadline).getTime() 会变成当前时间
      return Math.abs(real - natives.dateNow()) <= DATE_NOW_MATCH_MS ? dateClock() : real
    })
  )
}

/**
 * 4. console 侧的两类检测
 *
 * - 高频清屏：`setInterval(() => console.clear(), 100)` 会让人完全没法看控制台
 * - 日志陷阱：把带自定义 toString、或带自有 id getter 的对象丢给 console.log，
 *   只有 DevTools 打开时浏览器才会去序列化它、读 getter，于是 getter 被触发即可反证
 *
 * 命中可疑参数时直接丢弃这一次日志（连参数都不传），getter 不会被读取。
 */
function installConsoleGuards(realm: PageRealm, natives: RealmNatives): void {
  const consoleRef = realm.console
  if (!consoleRef) return

  // 保留原生存档：需要手动清屏时用 console._clear()
  defineValue(consoleRef, '_clear', natives.consoleClear.bind(consoleRef))

  const installedAt = natives.performanceNow()
  let lastClearAt = installedAt
  defineValue(
    consoleRef,
    'clear',
    wrapNative(natives.consoleClear, (target, thisArg) => {
      const now = natives.performanceNow()
      const allowed = now - lastClearAt > CLEAR_MIN_INTERVAL_MS && now - installedAt > CLEAR_STARTUP_PROTECTION_MS
      lastClearAt = now
      if (allowed) Reflect.apply(target, thisArg as Console, [])
    })
  )

  const isTamperedToString = (value: { toString: ()=> string }): boolean => {
    try {
      return natives.toString.call(value.toString) !== NATIVE_TO_STRING_TEXT
    } catch {
      // 读 toString 的过程本身抛错（getter 陷阱），按可疑处理
      return true
    }
  }

  const isSuspiciousArg = (value: unknown): boolean => {
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return false
    const tag = Object.prototype.toString.call(value)
    if (tag === '[object Date]') return isTamperedToString(value as Date)
    if (tag === '[object RegExp]') return isTamperedToString(value as RegExp)
    if (typeof value === 'function') return isTamperedToString(value as unknown as ()=> string)
    // 元素 + 自有 id：DevTools 打印元素时会读 id，getter 随之被触发
    const node = value as Node
    return node.nodeType === 1 && Object.prototype.hasOwnProperty.call(node, 'id')
  }

  defineValue(
    consoleRef,
    'log',
    wrapNative(natives.consoleLog, (target, thisArg, args) => {
      if (args.length > 0 && isSuspiciousArg(args[0])) return
      return Reflect.apply(target, thisArg as Console, args)
    })
  )

  defineValue(
    consoleRef,
    'table',
    wrapNative(natives.consoleTable, (target, thisArg, args) => {
      const first = args[0]
      if (first !== null && typeof first === 'object') {
        // 检测器会把带篡改 toString 的 RegExp 藏进对象属性，table 展开时才会读到
        for (const key of Reflect.ownKeys(first)) {
          const item = (first as Record<PropertyKey, unknown>)[key]
          if (Object.prototype.toString.call(item) === '[object RegExp]' && isTamperedToString(item as RegExp)) return
        }
      }
      return Reflect.apply(target, thisArg as Console, args)
    })
  )
}

/**
 * 5. devtoolsFormatters
 *
 * 检测器的经典手法：往 window.devtoolsFormatters 塞一个 `{ header() { isOpen = true } }`，
 * 再 console.log 一个对象；只有 DevTools 真的打开时浏览器才会调用 header()。
 * 这里把它换成一个"黑洞数组"：push 不报错、长度恒为 0，回调永远不会被执行。
 */
function installDevtoolsFormattersSink(realm: PageRealm): void {
  const sink = new Proxy([] as unknown[], {
    get: (target, prop) => {
      if (prop === 'push' || prop === 'unshift') return () => 0
      return Reflect.get(target, prop, target)
    },
    set: () => true
  })

  try {
    Object.defineProperty(realm, 'devtoolsFormatters', {
      get: () => sink,
      set: () => true,
      configurable: true
    })
  } catch (error) {
    logger.warn('无法接管 devtoolsFormatters', error)
  }
}

/**
 * 6. 视口尺寸伪装
 *
 * 未打开 DevTools 时 outerWidth/outerHeight 与 inner* 一致；一旦打开，
 * 停靠式面板会挤小视口，差值立刻暴露。这里让内外尺寸恒等。
 */
function installViewportMask(realm: PageRealm): void {
  const mask = (prop: 'outerWidth' | 'outerHeight', read: ()=> number): void => {
    try {
      const descriptor = Object.getOwnPropertyDescriptor(realm, prop)
      // 不可配置时不要硬改，避免把页面弄崩
      if (descriptor && !descriptor.configurable) return
      Object.defineProperty(realm, prop, { get: read, configurable: true })
    } catch (error) {
      logger.warn(`无法伪装 ${prop}`, error)
    }
  }

  mask('outerWidth', () => realm.innerWidth)
  mask('outerHeight', () => realm.innerHeight)
}

/**
 * 7. 捕获阶段拦掉 F12 / Ctrl+Shift+I / 右键菜单等限制
 *
 * 页面自己的 keydown 处理器里常常写着 `if (e.key === 'F12') history.back()`，
 * 在捕获阶段先 stopImmediatePropagation，事件到不了页面的监听器。
 */
function installShortcutGuards(): void {
  if (typeof document === 'undefined') return

  const stopKey = (event: KeyboardEvent): void => {
    const key = (event.key || '').toLowerCase()
    const isDevtoolsShortcut =
      key === 'f12' ||
      (event.ctrlKey && event.shiftKey && (key === 'i' || key === 'j' || key === 'c')) ||
      (event.metaKey && event.altKey && key === 'i')
    if (isDevtoolsShortcut) {
      event.stopImmediatePropagation()
    }
  }
  document.addEventListener('keydown', stopKey, true)

  const stopContext = (event: MouseEvent): void => {
    event.stopImmediatePropagation()
  }
  document.addEventListener('contextmenu', stopContext, true)
}

export function installAntiDebugBypass(): void {
  if (typeof window === 'undefined') return

  const realm = getPageRealm()
  if (installedRealms.has(realm)) return

  // 先抓原生 toString，后面所有 wrap 都基于它
  nativeToString = readNativeMethod<typeof Function.prototype.toString>(Function.prototype, 'toString')
  const natives = captureNatives(realm)

  const steps: Array<[string, ()=> void]> = [
    ['定时器 debugger 陷阱', () => installTimerGuards(realm, natives)],
    ['Function 构造器守卫', () => installFunctionGuard(realm, natives)],
    ['时间源同步', () => installTimeSync(realm, natives)],
    ['console 守卫', () => installConsoleGuards(realm, natives)],
    ['devtoolsFormatters', () => installDevtoolsFormattersSink(realm)],
    ['视口尺寸伪装', () => installViewportMask(realm)],
    ['快捷键拦截', () => installShortcutGuards()]
  ]

  // 单步失败不影响其它步骤：反检测是尽力而为，失败要留下痕迹但不能拖垮脚本主体
  for (const [name, step] of steps) {
    try {
      step()
    } catch (error) {
      logger.warn(`${name} 安装失败，已跳过`, error)
    }
  }

  installedRealms.add(realm)
}

export default installAntiDebugBypass
