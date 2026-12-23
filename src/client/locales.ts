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
  | 'rulesToggleClosed'
  | 'rulesToggleOpen'
  | 'rulesPanelLabel'
  | 'rulesOrderLabel'
  | 'rulesOrderBody'
  | 'rulesBudgetLabel'
  | 'rulesBudgetBody'
  | 'rulesSyncLabel'
  | 'rulesSyncBody'
  | 'rulesNestedLabel'
  | 'rulesNestedBody'
  | 'globalTitle'
  | 'globalChainBudget'
  | 'globalOverBudget'
  | 'projectsTitle'
  | 'projectCount'
  | 'projectChainBudget'
  | 'projectOverBudget'
  | 'save'
  | 'saved'
  | 'revert'
  | 'close'
  | 'retry'
  | 'remove'
  | 'chooseDirectory'
  | 'add'
  | 'conflict'
  | 'reloadFromDisk'
  | 'overwrite'
  | 'loading'
  | 'noProjects'
  | 'projectOption'
  | 'sourceManual'
  | 'sourceAuto'
  | 'manualPathPlaceholder'
  | 'globalPlaceholder'
  | 'projectRootBadge'
  | 'newTag'
  | 'slotWithBytes'
  | 'slotDedup'
  | 'chipBytes'
  | 'chipDedup'
  | 'chipOverLimit'
  | 'chipNotText'
  | 'globalStatusAbsentClean'
  | 'globalStatusAbsentDirty'
  | 'globalStatusSaved'
  | 'globalStatusUnsaved'
  | 'draftStatusSaved'
  | 'draftStatusUnsaved'
  | 'draftStatusNewUnsaved'
  | 'tooltipGlobalOverLimit'
  | 'tooltipGlobalNotText'
  | 'tooltipGlobalDedup'
  | 'tooltipSlotOverLimit'
  | 'tooltipSlotNotText'
  | 'tooltipSlotReadFailed'
  | 'tooltipSlotDedup'
  | 'newFileTitle'
  | 'tooLargeGlobalBody'
  | 'notTextGlobalBody'
  | 'globalReadFailed'
  | 'anyGlobalOverLimit'
  | 'flashGlobalSavedDiverged'
  | 'flashGlobalSaved'
  | 'flashProjectSaved'
  | 'flashProjectAdded'
  | 'flashProjectsConflict'
  | 'flashProjectRemoved'
  | 'confirmRemoveProject'
  | 'flashPickerUnavailable'
  | 'saveFailed'
  | 'addFailed'
  | 'removeFailed'
  | 'errorAbsolutePath'
  | 'newSessionHint'
  | 'apiErrorNotReady'
  | 'apiErrorReadonly'
  | 'apiErrorContentTypeJsonRequired'
  | 'apiErrorCrossOriginForbidden'
  | 'apiErrorHostNotAllowed'
  | 'apiErrorOwnerRequired'
  | 'apiErrorBodyTooLarge'
  | 'apiErrorBadJson'
  | 'apiErrorInvalidName'
  | 'apiErrorInvalidTarget'
  | 'apiErrorInvalidDir'
  | 'apiErrorDirMissing'
  | 'apiErrorNotADirectory'
  | 'apiErrorUnknownProject'
  | 'apiErrorDirNotEditable'
  | 'apiErrorFileTooLarge'
  | 'apiErrorNotText'
  | 'apiErrorRevisionRequired'
  | 'apiErrorUnknownOp'
  | 'apiFallbackProjectsUnavailable'
  | 'apiFallbackOperationFailed'
  | 'apiFallbackChainUnavailable'
  | 'apiFallbackFileUnreadable'
  | 'apiFallbackSaveFailed'

export const zh: Record<LocaleKey, string> = {
  title: '个性化指令',
  rulesToggleClosed: '规则与说明 ▾',
  rulesToggleOpen: '规则与说明 ▴',
  rulesPanelLabel: '规则与说明',
  rulesOrderLabel: '加载顺序',
  rulesOrderBody: '~/.dsh/AGENTS.md → ~/.agents/AGENTS.md → 项目根 → 工作目录，越具体越优先；同候选组内容一致仅加载一次。',
  rulesBudgetLabel: '独立预算',
  rulesBudgetBody: '全局链与项目链各自独立享有默认 64.0 KB 渲染预算（合计约 128 KB；自定义 maxBytes 时以宿主配置为准）。读数为源文件估算，已排除超 1 MiB、含空字节或无效 UTF-8 及去重文件。',
  rulesSyncLabel: '生效时机',
  rulesSyncBody: '无文件监视器。保存后新会话保证生效；已开启会话在下一次成功的 read/write/edit 工具触达或会话恢复后同步。',
  rulesNestedLabel: '嵌套目录',
  rulesNestedBody: '工作目录以下更深的嵌套指令仅在官方 read/write/edit 工具触达该目录后动态加载；如需编辑请外部修改，或将该子目录作为项目加入。',
  globalTitle: '全局指令',
  globalChainBudget: '全局链 {used} / {budget}',
  globalOverBudget: '⚠ 超出全局链预算',
  projectsTitle: '项目指令',
  projectCount: '{count} 个项目',
  projectChainBudget: '项目链 {used} / {budget}',
  projectOverBudget: '⚠ 超出项目链预算',
  save: '保存',
  saved: '已保存',
  revert: '还原',
  close: '关闭',
  retry: '重试',
  remove: '移除',
  chooseDirectory: '选择目录…',
  add: '添加',
  conflict: '文件已被外部修改，重新加载将丢弃本地未保存修改。',
  reloadFromDisk: '从磁盘重新加载（丢弃本地修改）',
  overwrite: '用当前内容覆盖',
  loading: '加载中…',
  noProjects: '（暂无项目）',
  projectOption: '{label}（{source}）',
  sourceManual: '手动',
  sourceAuto: '自动',
  manualPathPlaceholder: '或粘贴项目绝对路径，如 E:\\path\\to\\project',
  globalPlaceholder: '## 全局偏好\n\n在这里写下希望所有会话遵守的约定，例如语言、代码风格、回复习惯……',
  projectRootBadge: '项目根',
  newTag: '新建',
  slotWithBytes: '{name} · {size}',
  slotDedup: '⧉ {name}（同 {other}）',
  chipBytes: '· {size}',
  chipDedup: '⧉ 同 {path}',
  chipOverLimit: '⚠ 超限',
  chipNotText: '⚠ 非文本',
  globalStatusAbsentClean: '未创建 · 输入后保存将新建文件',
  globalStatusAbsentDirty: '{size} · 新建未保存',
  globalStatusSaved: '{size} · 已保存',
  globalStatusUnsaved: '{size} · 未保存',
  draftStatusSaved: '{size} · 已保存',
  draftStatusUnsaved: '{size} · 未保存',
  draftStatusNewUnsaved: '{size} · 新建未保存',
  tooltipGlobalOverLimit: '超过 1 MiB：加载器会整体跳过该文件，不计入预算',
  tooltipGlobalNotText: '包含空字节或无效 UTF-8 编码：加载器会跳过该文件，编辑器拒绝载入以防损坏',
  tooltipGlobalDedup: '与 {path} 内容一致，加载器在同一候选组内去重；编辑会改变去重结果',
  tooltipSlotOverLimit: '超过 1 MiB：加载器会整体跳过该文件，不计入预算',
  tooltipSlotNotText: '包含空字节或无效 UTF-8 编码：加载器会跳过该文件，点击将报错并拒绝载入以防损坏',
  tooltipSlotReadFailed: '读取失败：加载器无法读取该文件，不计入预算',
  tooltipSlotDedup: '与同级文件内容一致，加载器已去重；编辑会破坏去重',
  newFileTitle: '新建 {path}',
  tooLargeGlobalBody: '⚠ {path} 超过 1 MiB：加载器会整体跳过它（不计入预算），编辑器也不载入这么大的正文——请在本插件外编辑该文件。',
  notTextGlobalBody: '⚠ {path} 包含空字节或无效 UTF-8 编码：加载器会跳过它（不计入预算），编辑器拒绝载入以免损坏文件——请在本插件外处理该文件。',
  globalReadFailed: '全局文件读取失败：{message}',
  anyGlobalOverLimit: '⚠ 存在超过 1 MiB 的全局文件：加载器会整体跳过它（未计入全局链预算）。',
  flashGlobalSavedDiverged: '已保存，但保存期间你又有新的输入尚未写入磁盘——请再次保存。',
  flashGlobalSaved: '全局指令已保存。新会话保证生效；已开启的会话会在下一次成功的 read/write/edit 工具操作或会话恢复后同步。',
  flashProjectSaved: '已保存 {path}。新会话保证生效；已开启的会话会在下一次成功的 read/write/edit 工具操作或会话恢复后同步。',
  flashProjectAdded: '项目已添加。',
  flashProjectsConflict: '项目列表已被其他窗口修改，请重试。',
  flashProjectRemoved: '已移除。',
  confirmRemoveProject: '从列表移除项目「{label}」？\n（只从编辑器列表移除，不会删除任何文件）',
  flashPickerUnavailable: '目录选择器不可用，请在下方粘贴路径。',
  saveFailed: '保存失败',
  addFailed: '添加失败',
  removeFailed: '移除失败',
  errorAbsolutePath: '请提供绝对路径（如 E:\\path\\to\\project）。',
  newSessionHint: '保存后新会话保证生效；已开启的会话会在下一次成功的 read/write/edit 工具操作或会话恢复后同步。',
  apiErrorNotReady: '插件服务尚未就绪，请稍后重试。',
  apiErrorReadonly: '设置当前为只读，无法写入。',
  apiErrorContentTypeJsonRequired: '请求被拒绝：写入只接受 JSON。',
  apiErrorCrossOriginForbidden: '请求被拒绝：跨源写入。',
  apiErrorHostNotAllowed: '请求被拒绝：目标主机不是本机回环地址。',
  apiErrorOwnerRequired: '请求被拒绝：只有宿主所有者会话可以访问个性化指令。',
  apiErrorBodyTooLarge: '请求体超过上限。',
  apiErrorBadJson: '请求体不是合法 JSON。',
  apiErrorInvalidName: '非法的文件名。',
  apiErrorInvalidTarget: '非法的目标。',
  apiErrorInvalidDir: '请提供项目的绝对路径。',
  apiErrorDirMissing: '目录不存在或无法访问。',
  apiErrorNotADirectory: '该路径不是目录。',
  apiErrorUnknownProject: '未知项目。',
  apiErrorDirNotEditable: '该目录不在可编辑范围内。',
  apiErrorFileTooLarge: '文件超过 1 MiB 上限（加载器同样会跳过它）。',
  apiErrorNotText: '文件包含空字节或无效 UTF-8 编码（加载器会跳过它），请在编辑器外处理。',
  apiErrorRevisionRequired: '缺少版本号，请刷新后重试。',
  apiErrorUnknownOp: '未知操作。',
  apiFallbackProjectsUnavailable: '项目列表不可用（插件未加载？）',
  apiFallbackOperationFailed: '操作失败',
  apiFallbackChainUnavailable: '项目链不可用',
  apiFallbackFileUnreadable: '文件不可读',
  apiFallbackSaveFailed: '保存失败',
}

export const en: Record<LocaleKey, string> = {
  title: 'Personalization',
  rulesToggleClosed: 'Rules & limits ▾',
  rulesToggleOpen: 'Rules & limits ▴',
  rulesPanelLabel: 'Rules & limits',
  rulesOrderLabel: 'Order',
  rulesOrderBody: '~/.dsh/AGENTS.md → ~/.agents/AGENTS.md → project root → working directory; more specific wins. Identical content in the same candidate group loads once.',
  rulesBudgetLabel: 'Budgets',
  rulesBudgetBody: 'The global chain and the project chain each get an independent default 64.0 KB rendering budget (about 128 KB combined; a host-configured maxBytes may differ). Counts are source-file estimates and exclude files over 1 MiB, files with NUL bytes or invalid UTF-8, and deduplicated files.',
  rulesSyncLabel: 'Sync',
  rulesSyncBody: 'No file watcher. Saves are guaranteed in new sessions; open sessions sync on the next successful read/write/edit tool touch or on session resume.',
  rulesNestedLabel: 'Nested',
  rulesNestedBody: 'Nested instruction files below the working directory load dynamically only after a first-party read/write/edit tool touches that directory. To edit them, change them externally or add that subdirectory as a project.',
  globalTitle: 'Global instructions',
  globalChainBudget: 'Global chain {used} / {budget}',
  globalOverBudget: '⚠ Global chain over budget',
  projectsTitle: 'Project instructions',
  projectCount: '{count} projects',
  projectChainBudget: 'Project chain {used} / {budget}',
  projectOverBudget: '⚠ Project chain over budget',
  save: 'Save',
  saved: 'Saved',
  revert: 'Revert',
  close: 'Close',
  retry: 'Retry',
  remove: 'Remove',
  chooseDirectory: 'Choose directory…',
  add: 'Add',
  conflict: 'File changed on disk. Reloading discards unsaved local edits.',
  reloadFromDisk: 'Reload (discard edits)',
  overwrite: 'Overwrite with mine',
  loading: 'Loading…',
  noProjects: 'No projects yet',
  projectOption: '{label} ({source})',
  sourceManual: 'manual',
  sourceAuto: 'auto',
  manualPathPlaceholder: 'Or paste an absolute project path, e.g. E:\\path\\to\\project',
  globalPlaceholder: '## Global preferences\n\nWrite conventions every session should follow, such as language, code style, and reply habits…',
  projectRootBadge: 'Root',
  newTag: 'New',
  slotWithBytes: '{name} · {size}',
  slotDedup: '⧉ {name} (same as {other})',
  chipBytes: '· {size}',
  chipDedup: '⧉ same as {path}',
  chipOverLimit: '⚠ Over limit',
  chipNotText: '⚠ Non-text',
  globalStatusAbsentClean: 'Not created yet · Save to create',
  globalStatusAbsentDirty: '{size} · New unsaved',
  globalStatusSaved: '{size} · Saved',
  globalStatusUnsaved: '{size} · Unsaved',
  draftStatusSaved: '{size} · Saved',
  draftStatusUnsaved: '{size} · Unsaved',
  draftStatusNewUnsaved: '{size} · New unsaved',
  tooltipGlobalOverLimit: 'Over 1 MiB: the loader skips this file entirely and excludes it from the budget',
  tooltipGlobalNotText: 'Contains NUL bytes or invalid UTF-8: the loader skips this file and the editor refuses to load it to prevent corruption',
  tooltipGlobalDedup: 'Matches {path}; the loader deduplicates within the same candidate group. Editing changes the dedup result',
  tooltipSlotOverLimit: 'Over 1 MiB: the loader skips this file entirely and excludes it from the budget',
  tooltipSlotNotText: 'Contains NUL bytes or invalid UTF-8: the loader skips this file; opening it reports an error and refuses to load to prevent corruption',
  tooltipSlotReadFailed: 'Read failed: the loader could not read this file and excludes it from the budget',
  tooltipSlotDedup: 'Matches a sibling file; the loader deduplicated it. Editing breaks the dedup',
  newFileTitle: 'Create {path}',
  tooLargeGlobalBody: '⚠ {path} is over 1 MiB: the loader skips it entirely (not counted in the budget), and the editor will not load a body this large — edit this file outside the plugin.',
  notTextGlobalBody: '⚠ {path} contains NUL bytes or invalid UTF-8: the loader skips it (not counted in the budget), and the editor refuses to load it to prevent file corruption — handle this file outside the plugin.',
  globalReadFailed: 'Failed to read the global file: {message}',
  anyGlobalOverLimit: '⚠ A global file over 1 MiB exists: the loader skips it entirely (not counted in the global chain budget).',
  flashGlobalSavedDiverged: 'Saved, but you typed more while saving and it is not on disk yet — save again.',
  flashGlobalSaved: 'Global instructions saved. New sessions are guaranteed to pick this up; open sessions sync on the next successful read/write/edit tool touch or on session resume.',
  flashProjectSaved: 'Saved {path}. New sessions are guaranteed to pick this up; open sessions sync on the next successful read/write/edit tool touch or on session resume.',
  flashProjectAdded: 'Project added.',
  flashProjectsConflict: 'The project list was changed in another window. Try again.',
  flashProjectRemoved: 'Removed.',
  confirmRemoveProject: 'Remove project "{label}" from the list?\n(This only removes it from the editor list; no files are deleted.)',
  flashPickerUnavailable: 'Directory picker unavailable. Paste a path below.',
  saveFailed: 'Save failed',
  addFailed: 'Failed to add',
  removeFailed: 'Failed to remove',
  errorAbsolutePath: 'Provide an absolute path (e.g. E:\\path\\to\\project).',
  newSessionHint: 'New sessions are guaranteed to pick this up; open sessions sync on the next successful read/write/edit tool touch or on session resume.',
  apiErrorNotReady: 'Plugin service is not ready yet. Try again shortly.',
  apiErrorReadonly: 'Settings are currently read-only and cannot be written.',
  apiErrorContentTypeJsonRequired: 'Request rejected: writes only accept JSON.',
  apiErrorCrossOriginForbidden: 'Request rejected: cross-origin write.',
  apiErrorHostNotAllowed: 'Request rejected: target host is not a loopback address.',
  apiErrorOwnerRequired: 'Request rejected: only the host owner session can access personalization instructions.',
  apiErrorBodyTooLarge: 'Request body is too large.',
  apiErrorBadJson: 'Request body is not valid JSON.',
  apiErrorInvalidName: 'Invalid file name.',
  apiErrorInvalidTarget: 'Invalid target.',
  apiErrorInvalidDir: 'Provide an absolute project path.',
  apiErrorDirMissing: 'Directory does not exist or is not accessible.',
  apiErrorNotADirectory: 'That path is not a directory.',
  apiErrorUnknownProject: 'Unknown project.',
  apiErrorDirNotEditable: 'That directory is outside the editable range.',
  apiErrorFileTooLarge: 'File exceeds the 1 MiB limit (the loader skips it too).',
  apiErrorNotText: 'File contains NUL bytes or invalid UTF-8 (the loader skips it). Handle it outside the editor.',
  apiErrorRevisionRequired: 'Missing revision. Refresh and try again.',
  apiErrorUnknownOp: 'Unknown operation.',
  apiFallbackProjectsUnavailable: 'Project list unavailable (is the plugin loaded?)',
  apiFallbackOperationFailed: 'Operation failed',
  apiFallbackChainUnavailable: 'Project chain unavailable',
  apiFallbackFileUnreadable: 'File unreadable',
  apiFallbackSaveFailed: 'Save failed',
}
