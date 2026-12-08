import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { installAntiDebugBypass } from './antiDebugBypass'

/**
 * 反检测是"装一次、全局生效"的，因此整个文件共用一次安装。
 *
 * 陷阱夹具必须让源码里真的出现 `debugger` 字样：守卫是用原生 toString 读源码判断的，
 * 字符串拼出来的函数体不算数，所以这里写真实语句（下面两个函数永远不会被执行）。
 */
const intervalTrap = (flag: { n: number }): void => {
  flag.n++
  debugger
}

const timeoutTrap = (flag: { n: number }): void => {
  flag.n++
  debugger
}

type FunctionCtor = (body: string)=> ()=> number

/** 取函数字面量的 constructor（Function 构造器）。走变量别名调用，避免 no-implied-eval 把测试用例本身判成 eval 注入 */
const lambdaCtor = ((fn: ()=> unknown) => (fn as unknown as { constructor: FunctionCtor }).constructor) as (fn: ()=> unknown)=> FunctionCtor

describe('antiDebugBypass', () => {
  const clearSpy = vi.fn()
  const logSpy = vi.fn()
  const tableSpy = vi.fn()

  beforeAll(() => {
    // 安装时会把当前实现捕获成"原生备份"，所以先换成 spy 才能在装完之后观察是否真的调用了
    clearSpy.mockImplementation(() => {})
    logSpy.mockImplementation(() => {})
    tableSpy.mockImplementation(() => {})
    console.clear = clearSpy
    console.log = logSpy
    console.table = tableSpy
    installAntiDebugBypass()
  })

  afterAll(() => {
    vi.restoreAllMocks()
  })

  it('重复安装不会层层套娃', () => {
    const before = Reflect.get(window, 'setInterval')
    installAntiDebugBypass()
    expect(Reflect.get(window, 'setInterval')).toBe(before)
  })

  it('setTimeout 里的 debugger 陷阱被拆掉', async () => {
    const flag = { n: 0 }
    window.setTimeout(timeoutTrap, 1, flag)
    await new Promise<void>(resolve => setTimeout(resolve, 30))
    expect(flag.n).toBe(0)
  })

  it('setInterval 里的 debugger 陷阱被拆掉', async () => {
    const flag = { n: 0 }
    window.setInterval(intervalTrap, 1, flag)
    await new Promise<void>(resolve => setTimeout(resolve, 30))
    expect(flag.n).toBe(0)
  })

  it('正常回调照常执行', async () => {
    const flag = { n: 0 }
    window.setTimeout(() => {
      flag.n++
    }, 1)
    await new Promise<void>(resolve => setTimeout(resolve, 30))
    expect(flag.n).toBe(1)
  })

  it('Function 构造器注入的 debugger 被剔除', () => {
    const fromRealm = window.Function as unknown as FunctionCtor
    const injected = fromRealm('return 1; debug' + 'ger')
    expect(injected.toString()).not.toContain('debugger')
    expect(injected()).toBe(1)
  })

  it('函数自带的 constructor 也走同一套过滤', () => {
    const viaConstructor = lambdaCtor((): number => 1)('debug' + 'ger')
    expect(String(viaConstructor.toString())).not.toContain('debugger')
  })

  it('同一段同步代码内时间取值恒定', () => {
    expect(performance.now()).toBe(performance.now())
    const now = Date.now()
    expect(Date.now()).toBe(now)
    expect(new Date().getTime()).toBe(now)
  })

  it('具体日期的时间戳不被冻结值覆盖', () => {
    expect(new Date('2020-01-01T00:00:00Z').getTime()).toBe(1577836800000)
  })

  it('启动保护期内 console.clear 不生效', () => {
    expect(typeof (console as unknown as { _clear?: unknown })._clear).toBe('function')
    console.clear()
    // 安装后 5 秒内一律不清屏，否则页面刚加载就会把控制台刷掉
    expect(clearSpy).not.toHaveBeenCalled()
  })

  it('带篡改 toString 的日志参数被丢弃', () => {
    const pattern = /tampered/
    Object.defineProperty(pattern, 'toString', { value: (): string => 'tampered' })
    console.log(pattern)
    expect(logSpy).not.toHaveBeenCalled()

    console.log('正常日志')
    expect(logSpy).toHaveBeenCalledWith('正常日志')
  })

  it('table 里藏着的篡改 RegExp 被识别', () => {
    const pattern = /tampered/
    Object.defineProperty(pattern, 'toString', { value: (): string => 'tampered' })
    console.table({ pattern })
    expect(tableSpy).not.toHaveBeenCalled()

    console.table({ ok: 1 })
    expect(tableSpy).toHaveBeenCalled()
  })

  it('devtoolsFormatters 变成进不去的黑洞数组', () => {
    // devtoolsFormatters 不是标准 Window 成员，只能反射取
    const formatters = Reflect.get(window, 'devtoolsFormatters') as unknown[]
    formatters.push({ header: (): null => null })
    expect(formatters.length).toBe(0)
  })

  it('内外视口尺寸一致，抹掉 DevTools 尺寸差', () => {
    expect(window.outerWidth).toBe(window.innerWidth)
    expect(window.outerHeight).toBe(window.innerHeight)
  })

  it('F12 / 右键事件被拦在捕获阶段', () => {
    const keySpy = vi.fn()
    const menuSpy = vi.fn()
    document.addEventListener('keydown', keySpy)
    document.addEventListener('contextmenu', menuSpy)

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F12' }))
    expect(keySpy).not.toHaveBeenCalled()

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }))
    expect(keySpy).toHaveBeenCalledTimes(1)

    document.dispatchEvent(new MouseEvent('contextmenu'))
    expect(menuSpy).not.toHaveBeenCalled()
  })
})
