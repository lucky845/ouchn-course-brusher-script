/**
 * 油猴脚本管理器（Tampermonkey / Violentmonkey）注入的全局声明。
 *
 * 本脚本以 `@grant unsafeWindow` 声明了页面上下文的 window 对象。
 * 反检测必须作用在页面上下文的原生对象上：沙箱内的 `window.Date`、
 * `window.Function` 与页面自己用的是两套对象，改沙箱那一套页面检测代码看不到。
 */
declare const unsafeWindow: (Window & typeof globalThis) | undefined
