/**
 * Vite 客户端类型引用。
 *
 * `src/main.ts` 以副作用方式 `import './styles/theme.css'` 引入设计令牌，
 * 而 `.css` 不是 TypeScript 能解析的模块——需要 Vite 提供的
 * `declare module '*.css'` 声明才能通过类型检查。
 *
 * 缺少本文件时，开启 `noUncheckedSideEffectImports`（TS 5.6+）的环境
 * 会报 “找不到 './styles/theme.css' 的副作用导入的模块或类型声明”。
 */
/// <reference types="vite/client" />
