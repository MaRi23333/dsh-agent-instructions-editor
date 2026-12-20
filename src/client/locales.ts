/**
 * Locale dictionaries for the agent-instructions-editor settings section.
 * The namespace merge into `LocaleNamespaceMap` is what makes the slot-level
 * `locale` seat and the typed `t` prop work.
 */
import type {} from '@deepseek-ai/dsh-client-ui-slots'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    'agent-instructions-editor': LocaleKey
  }
}

export type LocaleKey =
  | 'title'
  | 'subtitle'
  | 'globalTitle'
  | 'projectsTitle'
  | 'save'
  | 'saved'
  | 'revert'
  | 'conflict'
  | 'reloadFromDisk'
  | 'overwrite'
  | 'newSessionHint'
  | 'rulesHint'

export const zh: Record<LocaleKey, string> = {
  title: '个性化指令',
  subtitle: '编辑 DeepSeek Harness 的基线指令文件（AGENTS.md 体系）：全局链（~/.dsh/AGENTS.md → ~/.agents/AGENTS.md）与项目基线链（项目根 → 工作目录），两条链各自拥有独立预算。',
  globalTitle: '全局指令',
  projectsTitle: '项目指令',
  save: '保存',
  saved: '已保存',
  revert: '还原',
  conflict: '文件已被外部修改',
  reloadFromDisk: '从磁盘重新加载',
  overwrite: '用当前内容覆盖',
  newSessionHint: '保存后新会话保证生效；已开启的会话会在下一次成功的 read/write/edit 工具操作或会话恢复后同步。',
  rulesHint: '加载规则：全局链（~/.dsh/AGENTS.md → ~/.agents/AGENTS.md）→ 项目根 → 工作目录，越具体的越优先；全局链与项目链各自独立适用默认 64.0 KB（65,536 字节）预算。工作目录之下更深的嵌套指令只有被官方 read/write/edit 工具触及后才会动态加载，请在外部修改或将该子目录作为项目加入。',
}

export const en: Record<LocaleKey, string> = {
  title: 'Personalization',
  subtitle: 'Edit the DeepSeek Harness baseline instruction files (the AGENTS.md family): the global chain (~/.dsh/AGENTS.md → ~/.agents/AGENTS.md) and the project baseline chain (project root → working directory), each with its own independent budget.',
  globalTitle: 'Global instructions',
  projectsTitle: 'Project instructions',
  save: 'Save',
  saved: 'Saved',
  revert: 'Revert',
  conflict: 'File changed on disk',
  reloadFromDisk: 'Reload from disk',
  overwrite: 'Overwrite with my version',
  newSessionHint: 'New sessions are guaranteed to pick this up; open sessions sync on the next successful read/write/edit tool touch or on session resume.',
  rulesHint: 'Loading order: global chain (~/.dsh/AGENTS.md → ~/.agents/AGENTS.md) → project root → working directory; more specific wins. The global chain and project chain each get their own default 64.0 KB (65,536-byte) budget. Deeper nested instruction files below the working directory load only after a first-party read/write/edit tool touches a file there — edit them externally or add that subdirectory as a project.',
}
