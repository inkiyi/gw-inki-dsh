/**
 * 客户端半：设置页 + 右侧边栏面板。
 *
 * 两个界面：
 * 1. 设置页（`settings.section`）——设定参考文档的搜索范围、联网检索站点与默认值，
 *    并可预览当前范围内能扫到哪些范本。
 * 2. 侧栏面板（`sidebar.right.pane.tab` + `.title`）——把"扫描 → 分析 → 检索"
 *    三步的结果摆在会话右侧，随会话切换。
 *
 * 界面文字一律走 locale 服务；颜色只用 `--dsw-alias-*` 主题变量。
 * React 来自浏览器的模块表，不另装一份。
 *
 * 结构上刻意保持扁平：每个界面区块拆成独立的小组件，
 * 避免 `h(...)` 深层嵌套时括号难以配平。
 */

window.__ModuleLoader__.load({
  id: 'gw-inki-dsh',
  factory: (require) => {
    const module = { exports: {} }
    const exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

    const react = require('react')
    const { useCallback, useEffect, useMemo, useState, createElement: h } = react

    /** 本插件的 locale 命名空间。 */
    const NS = 'gw-inki-dsh'

    /** Host 侧配置路由。 */
    const SETTINGS_ROUTE = '/gw-inki-dsh/settings'

    /** 中文文案。 */
    const zh = {
      'title': '公文写作',
      'settings.nav': '公文写作',
      'settings.searchPaths': '参考文档搜索范围',
      'settings.searchPaths.hint': '要扫描的目录。相对路径按会话工作区解析，绝对路径直接使用。',
      'settings.sites': '联网检索站点',
      'settings.sites.hint': '检索权威公文时限定的政务站点。税务系统的全国、江苏省、南京市三级是包含关系，同时勾选时只按最宽的那一级检索。',
      'settings.maxResults': '每次最多返回几条原文',
      'settings.maxDepth': '目录递归深度',
      'settings.defaultYear': '默认年份',
      'settings.defaultYear.hint': '留空表示不限年份。',
      'settings.save': '保存',
      'settings.saving': '保存中…',
      'settings.saved': '已保存',
      'settings.saveFailed': '保存失败',
      'settings.preview': '预览搜索结果',
      'settings.previewing': '扫描中…',
      'settings.previewEmpty': '当前范围内没有找到范本文件（支持 .docx / .txt / .md）。',
      'settings.noPreview': '尚未扫描。',
      'settings.addPath': '添加目录',
      'settings.removePath': '移除',
      'settings.pathPlaceholder': '例如 D:\\公文\\年度总结',
      'settings.sources': '可用权威来源',
      'panel.tab': '范本',
      'panel.search': '搜索范本…',
      'panel.empty': '当前搜索范围内没有范本文件。到设置里调整搜索范围。',
      'panel.analyzing': '分析中…',
      'panel.official': '检索权威公文',
      'panel.officialHint': '按主题检索国务院、人民日报等站点公开的总结、计划、专报。',
      'panel.officialRun': '检索',
      'panel.officialRunning': '检索中…',
      'panel.officialEmpty': '未取到权威来源正文。换个更贴近公文标题的词再试。',
      'panel.charCount': '字',
      'panel.paragraphs': '段',
      'panel.genre': '文种',
      'panel.characters': '文体',
      'panel.structure': '结构',
      'panel.summarization': '要点归纳',
      'panel.metaphor': '比喻',
      'panel.loading': '加载中…',
      'panel.error': '出错了',
    }

    /** 英文文案。 */
    const en = {
      'title': 'Gongwen writing',
      'settings.nav': 'Gongwen writing',
      'settings.searchPaths': 'Template search scope',
      'settings.searchPaths.hint': 'Directories to scan. Relative paths resolve against the session working directory.',
      'settings.sites': 'Authoritative sites',
      'settings.sites.hint': 'Government sites the web search is restricted to. The national, Jiangsu and Nanjing tax services nest, so selecting all three searches the broadest only.',
      'settings.maxResults': 'Max documents per search',
      'settings.maxDepth': 'Directory depth',
      'settings.defaultYear': 'Default year',
      'settings.defaultYear.hint': 'Leave empty for no year filter.',
      'settings.save': 'Save',
      'settings.saving': 'Saving…',
      'settings.saved': 'Saved',
      'settings.saveFailed': 'Save failed',
      'settings.preview': 'Preview search results',
      'settings.previewing': 'Scanning…',
      'settings.previewEmpty': 'No template files found in this scope (.docx / .txt / .md).',
      'settings.noPreview': 'Not scanned yet.',
      'settings.addPath': 'Add directory',
      'settings.removePath': 'Remove',
      'settings.pathPlaceholder': 'e.g. D:\\Documents\\Annual Reports',
      'settings.sources': 'Available sources',
      'panel.tab': 'Templates',
      'panel.search': 'Search templates…',
      'panel.empty': 'No templates in the current scope. Adjust the search scope in settings.',
      'panel.analyzing': 'Analyzing…',
      'panel.official': 'Find authoritative documents',
      'panel.officialHint': 'Search published summaries, plans and special reports on gov.cn, People\'s Daily and other government sites.',
      'panel.officialRun': 'Search',
      'panel.officialRunning': 'Searching…',
      'panel.officialEmpty': 'No authoritative document found. Try words closer to a document title.',
      'panel.charCount': 'chars',
      'panel.paragraphs': 'paras',
      'panel.genre': 'Genre',
      'panel.characters': 'Register',
      'panel.structure': 'Structure',
      'panel.summarization': 'Summarization',
      'panel.metaphor': 'Metaphor',
      'panel.loading': 'Loading…',
      'panel.error': 'Something went wrong',
    }

    /* ------------------------------------------------------------------ *
     * Host 通信
     * ------------------------------------------------------------------ */

    /**
     * 读取 Host 侧配置。
     * @returns {Promise<object>} 配置快照。
     */
    async function readSettings() {
      const res = await fetch(SETTINGS_ROUTE, { method: 'GET', credentials: 'same-origin', cache: 'no-store' })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const body = await res.json()
      if (!body?.ok) throw new Error(body?.error ?? '读取配置失败')
      return body.settings
    }

    /**
     * 写回 Host 侧配置。
     * @param {object} patch - 待改字段。
     * @returns {Promise<object>} 保存后的配置快照。
     */
    async function writeSettings(patch) {
      const res = await fetch(SETTINGS_ROUTE, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const body = await res.json()
      if (!body?.ok) throw new Error(body?.error ?? '保存配置失败')
      return body.settings
    }

    /**
     * 拼接路径。
     * @param {string} base - 基准目录。
     * @param {string} part - 相对部分。
     * @returns {string} 拼接结果。
     */
    function joinPath(base, part) {
      if (base.length === 0) return part
      const sep = base.includes('\\') && !base.includes('/') ? '\\' : '/'
      return base.endsWith(sep) ? base + part : base + sep + part
    }

    /**
     * 判断是不是绝对路径。
     * @param {string} p - 路径。
     * @returns {boolean} 绝对路径返回 true。
     */
    function isAbsolute(p) {
      return /^[a-zA-Z]:[\\/]|^[\\/]{1,2}/u.test(p)
    }

    /**
     * 列出当前范围内的范本文件。
     * @returns {Promise<Array<object>>} 范本列表。
     */
    async function listTemplates() {
      const settings = await readSettings()
      const cwd = window.__DSH_BOOT__?.cwd ?? ''
      const roots = settings.searchPaths.map((p) => (isAbsolute(p) ? p : joinPath(cwd, p)))
      const out = []
      for (const root of roots) {
        const url = `${SETTINGS_ROUTE}?action=scan&root=${encodeURIComponent(root)}`
        const res = await fetch(url, { method: 'GET', credentials: 'same-origin', cache: 'no-store' })
        if (!res.ok) continue
        const body = await res.json()
        if (body?.ok && Array.isArray(body.files)) out.push(...body.files)
      }
      return out
    }

    /**
     * 分析一份范本。
     * @param {string} root - 范本所在目录。
     * @param {string} relPath - 相对路径。
     * @returns {Promise<object>} 分析结果。
     */
    async function analyzeTemplate(root, relPath) {
      const url = `${SETTINGS_ROUTE}?action=analyze&root=${encodeURIComponent(root)}&path=${encodeURIComponent(relPath)}`
      const res = await fetch(url, { method: 'GET', credentials: 'same-origin', cache: 'no-store' })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const body = await res.json()
      if (!body?.ok) throw new Error(body?.error ?? '分析失败')
      return body.analysis
    }

    /**
     * 检索权威公文。
     * @param {string} topic - 主题词。
     * @param {string} docType - 文种。
     * @returns {Promise<object>} 检索结果。
     */
    async function fetchOfficial(topic, docType) {
      const url = `${SETTINGS_ROUTE}?action=official&topic=${encodeURIComponent(topic)}&docType=${encodeURIComponent(docType)}`
      const res = await fetch(url, { method: 'GET', credentials: 'same-origin', cache: 'no-store' })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const body = await res.json()
      if (!body?.ok) throw new Error(body?.error ?? '检索失败')
      return body
    }

    /* ------------------------------------------------------------------ *
     * 通用小组件
     * ------------------------------------------------------------------ */

    /** 区块容器。 */
    const SECTION = { display: 'flex', flexDirection: 'column', gap: '8px' }
    /** 区块标题。 */
    const HEADING = { margin: 0, font: 'var(--dsw-font-sm-15)', color: 'var(--dsw-alias-label-primary)' }
    /** 说明文字。 */
    const HINT = { margin: 0, font: 'var(--dsw-font-xs-13)', color: 'var(--dsw-alias-label-secondary)' }
    /** 弱化文字。 */
    const MUTED = { margin: 0, font: 'var(--dsw-font-xs-13)', color: 'var(--dsw-alias-label-tertiary)' }
    /** 输入框。 */
    const INPUT = {
      boxSizing: 'border-box', padding: '6px 8px', borderRadius: 'var(--dsw-radius-sm)',
      background: 'var(--dsw-alias-bg-layer-2)', color: 'var(--dsw-alias-label-primary)',
      border: '.5px solid var(--dsw-alias-border-l2)', font: 'var(--dsw-font-xs-13)',
    }
    /** 次要按钮。 */
    const BUTTON = {
      padding: '6px 12px', borderRadius: 'var(--dsw-radius-sm)', cursor: 'pointer',
      background: 'var(--dsw-alias-bg-layer-2)', color: 'var(--dsw-alias-label-primary)',
      border: '.5px solid var(--dsw-alias-border-l2)', font: 'var(--dsw-font-xs-13)',
    }

    /**
     * 一个带标题的区块。
     * @param {string} title - 标题。
     * @param {object} [hint] - 说明。
     * @param {*} children - 子元素。
     * @returns 区块元素。
     */
    function Section(title, hint, children) {
      return h('section', { style: SECTION },
        h('h3', { style: HEADING }, title),
        hint ? h('p', { style: HINT }, hint) : null,
        children)
    }

    /**
     * 一个数值输入项。
     * @param {string} label - 标签。
     * @param {number} value - 当前值。
     * @param {number} min - 最小值。
     * @param {number} max - 最大值。
     * @param {Function} onChange - 变更回调。
     * @returns 输入项元素。
     */
    function NumberField(label, value, min, max, onChange) {
      const input = h('input', {
        type: 'number',
        value,
        min,
        max,
        onChange: (e) => onChange(Number(e.target.value)),
        style: Object.assign({}, INPUT, { width: '90px' }),
      })
      const wrap = h('label', { style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
        h('span', { style: HINT }, label),
        input)
      return wrap
    }

    /**
     * 一行"标签：值"。
     * @param {string} label - 标签。
     * @param {string} value - 值。
     * @returns 行元素。
     */
    function StatRow(label, value) {
      const key = h('span', { style: { flex: '0 0 68px', font: 'var(--dsw-font-xs-13)', color: 'var(--dsw-alias-label-tertiary)' } }, label)
      const val = h('span', { style: { flex: '1 1 auto', minWidth: 0, font: 'var(--dsw-font-xs-13)', color: 'var(--dsw-alias-label-primary)' } }, value)
      return h('div', { style: { display: 'flex', gap: '8px', alignItems: 'baseline' } }, key, val)
    }

    /* ------------------------------------------------------------------ *
     * 设置页
     * ------------------------------------------------------------------ */

    /**
     * 设置页主体。
     * @param props - 宿主传入的属性（含 locale 翻译函数）。
     * @returns 设置页元素。
     */
    function SettingsRoot(props) {
      const t = props.t ?? ((key) => key)
      const [settings, setSettings] = useState(null)
      const [paths, setPaths] = useState([])
      const [newPath, setNewPath] = useState('')
      const [sites, setSites] = useState([])
      const [maxResults, setMaxResults] = useState(4)
      const [maxDepth, setMaxDepth] = useState(6)
      const [defaultYear, setDefaultYear] = useState('')
      const [state, setState] = useState('idle')
      const [preview, setPreview] = useState(null)
      const [error, setError] = useState(null)

      useEffect(() => {
        let alive = true
        readSettings().then((s) => {
          if (!alive) return
          setSettings(s)
          setPaths([...(s.searchPaths ?? [])])
          setSites([...(s.officialSites ?? [])])
          setMaxResults(s.maxResults ?? 4)
          setMaxDepth(s.maxDepth ?? 6)
          setDefaultYear(s.defaultYear ?? '')
        }).catch((e) => { if (alive) setError(e.message) })
        return () => { alive = false }
      }, [])

      const save = useCallback(async () => {
        setState('saving')
        setError(null)
        try {
          const saved = await writeSettings({
            searchPaths: paths,
            officialSites: sites,
            maxResults,
            maxDepth,
            defaultYear,
          })
          setSettings(saved)
          setState('saved')
        } catch (e) {
          setError(e.message)
          setState('failed')
        }
      }, [paths, sites, maxResults, maxDepth, defaultYear])

      const runPreview = useCallback(async () => {
        setState('previewing')
        setError(null)
        try {
          setPreview(await listTemplates())
        } catch (e) {
          setError(e.message)
        } finally {
          setState('idle')
        }
      }, [])

      const addPath = useCallback(() => {
        const value = newPath.trim()
        if (value.length === 0) return
        setPaths((cur) => (cur.includes(value) ? cur : [...cur, value]))
        setNewPath('')
      }, [newPath])

      const toggleSite = useCallback((site) => {
        setSites((cur) => (cur.includes(site) ? cur.filter((s) => s !== site) : [...cur, site]))
      }, [])

      const siteOptions = settings?.siteOptions ?? []
      const sourceList = settings?.sourceList ?? []

      // 搜索路径列表
      const pathRows = paths.map((p, i) => {
        const code = h('code', {
          style: Object.assign({}, INPUT, {
            flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }),
        }, p)
        const remove = h('button', {
          type: 'button',
          onClick: () => setPaths((cur) => cur.filter((_, idx) => idx !== i)),
          style: Object.assign({}, BUTTON, { flex: '0 0 auto' }),
        }, t('settings.removePath'))
        return h('div', {
          key: `${p}-${i}`,
          style: { display: 'flex', alignItems: 'center', gap: '8px' },
        }, code, remove)
      })

      const pathInput = h('input', {
        type: 'text',
        value: newPath,
        placeholder: t('settings.pathPlaceholder'),
        onChange: (e) => setNewPath(e.target.value),
        onKeyDown: (e) => { if (e.key === 'Enter') addPath() },
        style: Object.assign({}, INPUT, { flex: '1 1 auto', minWidth: 0 }),
      })
      const addButton = h('button', {
        type: 'button',
        onClick: addPath,
        style: Object.assign({}, BUTTON, { flex: '0 0 auto' }),
      }, t('settings.addPath'))
      const pathBox = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
        pathRows,
        h('div', { style: { display: 'flex', gap: '8px' } }, pathInput, addButton))

      // 站点选择：显示中文名，悬停给出域名与层级；配置里存的是 site 值。
      const siteChips = siteOptions.map((option) => {
        // 兼容两种形态：带 name 的目录项，或纯字符串。
        const value = typeof option === 'string' ? option : option.site
        const label = typeof option === 'string' ? option : (option.name ?? option.site)
        const tier = typeof option === 'string' ? '' : (option.tier ?? '')
        const note = typeof option === 'string' ? '' : (option.note ?? '')
        const title = [tier, value, note].filter((x) => x.length > 0).join(' · ')

        const box = h('input', {
          type: 'checkbox',
          checked: sites.includes(value),
          onChange: () => toggleSite(value),
        })
        const chip = h('label', {
          title,
          style: {
            display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer',
            padding: '4px 10px', borderRadius: '999px',
            background: sites.includes(value) ? 'var(--dsw-alias-bg-multi-select)' : 'var(--dsw-alias-bg-layer-2)',
            border: '.5px solid var(--dsw-alias-border-l2)',
            font: 'var(--dsw-font-xs-13)', color: 'var(--dsw-alias-label-primary)',
          },
        }, box, label)
        return h('span', { key: value }, chip)
      })
      const siteBox = h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '8px' } }, siteChips)

      // 数值项
      const numbers = h('section', { style: { display: 'flex', flexWrap: 'wrap', gap: '16px' } },
        NumberField(t('settings.maxResults'), maxResults, 1, 8, setMaxResults),
        NumberField(t('settings.maxDepth'), maxDepth, 1, 12, setMaxDepth),
        h('label', { style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
          h('span', { style: HINT }, t('settings.defaultYear')),
          h('input', {
            type: 'text',
            value: defaultYear,
            placeholder: '2025',
            onChange: (e) => setDefaultYear(e.target.value),
            style: Object.assign({}, INPUT, { width: '120px' }),
          }),
          h('span', { style: MUTED }, t('settings.defaultYear.hint'))))

      // 保存行
      const saveButton = h('button', {
        type: 'button',
        disabled: state === 'saving',
        onClick: save,
        style: {
          padding: '7px 18px', borderRadius: 'var(--dsw-radius-sm)',
          cursor: state === 'saving' ? 'default' : 'pointer',
          background: 'var(--dsw-alias-state-business-primary)',
          color: 'var(--dsw-alias-label-primary-inverted)',
          border: 'none', font: 'var(--dsw-font-xs-13)',
        },
      }, state === 'saving' ? t('settings.saving') : t('settings.save'))

      const saveStatus = state === 'saved'
        ? h('span', { style: HINT }, t('settings.saved'))
        : null
      const errorText = error
        ? h('span', { style: { font: 'var(--dsw-font-xs-13)', color: 'var(--dsw-alias-state-danger)' } }, `${t('settings.saveFailed')}: ${error}`)
        : null
      const saveRow = h('section', { style: { display: 'flex', alignItems: 'center', gap: '12px' } },
        saveButton, saveStatus, errorText)

      // 预览
      const previewButton = h('button', {
        type: 'button',
        onClick: runPreview,
        style: Object.assign({}, BUTTON, { alignSelf: 'flex-start' }),
      }, state === 'previewing' ? t('settings.previewing') : t('settings.preview'))

      let previewBody
      if (preview === null) {
        previewBody = h('p', { style: MUTED }, t('settings.noPreview'))
      } else if (preview.length === 0) {
        previewBody = h('p', { style: MUTED }, t('settings.previewEmpty'))
      } else {
        const rows = preview.map((f, i) => h('div', {
          key: `${f.relPath}-${i}`,
          style: { font: 'var(--dsw-font-xs-13)', color: 'var(--dsw-alias-label-secondary)' },
        }, `· ${f.relPath} — ${f.genreName}（${f.charCount} ${t('panel.charCount')}）`))
        previewBody = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '4px' } }, rows)
      }
      const previewSection = h('section', { style: SECTION }, previewButton, previewBody)

      // 来源清单
      let sourceSection = null
      if (sourceList.length > 0) {
        const rows = sourceList.map((s) => h('div', {
          key: s.id,
          style: { font: 'var(--dsw-font-xs-13)', color: 'var(--dsw-alias-label-secondary)' },
        }, `· ${s.name}（${s.tier}）— ${s.note}`))
        sourceSection = Section(t('settings.sources'), null, h('div', { style: { display: 'flex', flexDirection: 'column', gap: '4px' } }, rows))
      }

      return h('div', {
        className: 'fbw-settings',
        style: { display: 'flex', flexDirection: 'column', gap: '20px', padding: '4px 2px' },
      },
        Section(t('settings.searchPaths'), t('settings.searchPaths.hint'), pathBox),
        Section(t('settings.sites'), t('settings.sites.hint'), siteBox),
        numbers,
        saveRow,
        previewSection,
        sourceSection)
    }

    /* ------------------------------------------------------------------ *
     * 侧栏面板
     * ------------------------------------------------------------------ */

    /**
     * 侧栏面板主体。
     * @param props - 宿主传入的属性。
     * @returns 面板元素。
     */
    function PanelBody(props) {
      const t = props.t ?? ((key) => key)
      const [templates, setTemplates] = useState(null)
      const [filter, setFilter] = useState('')
      const [selected, setSelected] = useState(null)
      const [analysis, setAnalysis] = useState(null)
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState(null)
      const [topic, setTopic] = useState('')
      const [docType, setDocType] = useState('')
      const [official, setOfficial] = useState(null)

      const reload = useCallback(() => {
        listTemplates().then(setTemplates).catch((e) => setError(e.message))
      }, [])

      useEffect(() => { reload() }, [reload])

      const visible = useMemo(() => {
        if (templates === null) return []
        const needle = filter.trim().toLowerCase()
        if (needle.length === 0) return templates
        return templates.filter((f) => {
          const path = (f.relPath ?? '').toLowerCase()
          const genre = (f.genreName ?? '').toLowerCase()
          return path.includes(needle) || genre.includes(needle)
        })
      }, [templates, filter])

      const runAnalyze = useCallback(async (file) => {
        setSelected(file)
        setAnalysis(null)
        setBusy(true)
        setError(null)
        try {
          setAnalysis(await analyzeTemplate(file.root, file.relPath))
        } catch (e) {
          setError(e.message)
        } finally {
          setBusy(false)
        }
      }, [])

      const runOfficial = useCallback(async () => {
        if (topic.trim().length === 0) return
        setBusy(true)
        setError(null)
        setOfficial(null)
        try {
          setOfficial(await fetchOfficial(topic.trim(), docType.trim()))
        } catch (e) {
          setError(e.message)
        } finally {
          setBusy(false)
        }
      }, [topic, docType])

      // 搜索框
      const searchBox = h('input', {
        type: 'text',
        value: filter,
        placeholder: t('panel.search'),
        onChange: (e) => setFilter(e.target.value),
        style: Object.assign({}, INPUT, { width: '100%' }),
      })

      // 范本列表
      let listBody
      if (templates === null) {
        listBody = h('p', { style: MUTED }, t('panel.loading'))
      } else if (visible.length === 0) {
        listBody = h('p', { style: MUTED }, t('panel.empty'))
      } else {
        const rows = visible.map((f, i) => {
          const title = h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, f.relPath)
          const meta = h('span', { style: { color: 'var(--dsw-alias-label-tertiary)' } },
            `${f.genreName} · ${f.charCount} ${t('panel.charCount')} · ${f.paragraphCount ?? '—'} ${t('panel.paragraphs')}`)
          const button = h('button', {
            type: 'button',
            onClick: () => runAnalyze(f),
            style: {
              textAlign: 'left', cursor: 'pointer', padding: '6px 8px', borderRadius: 'var(--dsw-radius-sm)',
              background: selected?.relPath === f.relPath ? 'var(--dsw-alias-bg-multi-select)' : 'transparent',
              border: '.5px solid var(--dsw-alias-border-l2)',
              color: 'var(--dsw-alias-label-primary)', font: 'var(--dsw-font-xs-13)',
              display: 'flex', flexDirection: 'column', gap: '2px',
            },
          }, title, meta)
          return h('div', { key: `${f.relPath}-${i}` }, button)
        })
        listBody = h('div', {
          style: { display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '260px', overflowY: 'auto' },
        }, rows)
      }

      // 分析结果
      let analysisSection = null
      if (selected !== null) {
        const name = h('div', {
          style: { font: 'var(--dsw-font-xs-13)', color: 'var(--dsw-alias-label-primary)', fontWeight: 600 },
        }, selected.relPath)
        let stats = null
        if (busy) {
          stats = h('p', { style: MUTED }, t('panel.analyzing'))
        } else if (analysis !== null) {
          const genre = `${analysis.genre?.best?.name ?? '—'}（${analysis.genre?.confidence ?? '—'}）`
          const register = `句长 ${analysis.register?.avgSentenceLength ?? '—'}｜四字格 ${analysis.register?.siziTermCount ?? 0}`
          const structure = `层级 ${analysis.structure?.maxLevel ?? 0}｜动宾 ${Math.round((analysis.structure?.verbLedRatio ?? 0) * 100)}%`
          const summarization = `每千字 ${analysis.summarization?.figureDensity ?? 0} 个数字｜问题 ${analysis.summarization?.problemMarkerCount ?? 0} 处`
          const metaphor = `${analysis.metaphor?.metaphorCount ?? 0} 处｜${analysis.metaphor?.metaphorTendency ?? '—'}`
          stats = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
            StatRow(t('panel.genre'), genre),
            StatRow(t('panel.characters'), register),
            StatRow(t('panel.structure'), structure),
            StatRow(t('panel.summarization'), summarization),
            StatRow(t('panel.metaphor'), metaphor))
        }
        analysisSection = h('section', {
          style: {
            display: 'flex', flexDirection: 'column', gap: '8px', paddingTop: '8px',
            borderTop: '.5px solid var(--dsw-alias-border-l2)',
          },
        }, name, stats)
      }

      // 权威检索
      const topicInput = h('input', {
        type: 'text',
        value: topic,
        placeholder: '营商环境',
        onChange: (e) => setTopic(e.target.value),
        style: Object.assign({}, INPUT, { flex: '1 1 auto', minWidth: 0 }),
      })
      const docTypeInput = h('input', {
        type: 'text',
        value: docType,
        placeholder: '工作总结',
        onChange: (e) => setDocType(e.target.value),
        style: Object.assign({}, INPUT, { flex: '0 0 92px', minWidth: 0 }),
      })
      const runButton = h('button', {
        type: 'button',
        onClick: runOfficial,
        style: Object.assign({}, BUTTON, { flex: '0 0 auto' }),
      }, busy ? t('panel.officialRunning') : t('panel.officialRun'))

      let officialBody = null
      if (official !== null) {
        const results = official.results ?? []
        if (results.length === 0) {
          officialBody = h('p', { style: MUTED }, t('panel.officialEmpty'))
        } else {
          const rows = results.map((r, i) => {
            const link = h('a', {
              href: r.url,
              target: '_blank',
              rel: 'noreferrer',
              style: { font: 'var(--dsw-font-xs-13)', color: 'var(--dsw-alias-label-primary)', textDecoration: 'none' },
            }, `${i + 1}. ${r.title ?? r.url}`)
            const meta = h('div', {
              style: { font: 'var(--dsw-font-xs-13)', color: 'var(--dsw-alias-label-tertiary)' },
            }, `${r.sourceName ?? ''} · ${r.contentLength ?? 0} ${t('panel.charCount')}`)
            return h('div', { key: r.url ?? i, style: { display: 'flex', flexDirection: 'column', gap: '2px' } }, link, meta)
          })
          officialBody = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } }, rows)
        }
      }

      const officialSection = h('section', {
        style: {
          display: 'flex', flexDirection: 'column', gap: '6px', paddingTop: '8px',
          borderTop: '.5px solid var(--dsw-alias-border-l2)',
        },
      },
        h('div', {
          style: { font: 'var(--dsw-font-xs-13)', color: 'var(--dsw-alias-label-primary)', fontWeight: 600 },
        }, t('panel.official')),
        h('p', { style: MUTED }, t('panel.officialHint')),
        h('div', { style: { display: 'flex', gap: '6px' } }, topicInput, docTypeInput, runButton),
        officialBody)

      const errorText = error
        ? h('p', { style: { font: 'var(--dsw-font-xs-13)', color: 'var(--dsw-alias-state-danger)' } }, `${t('panel.error')}: ${error}`)
        : null

      return h('div', {
        className: 'fbw-panel',
        style: { display: 'flex', flexDirection: 'column', gap: '12px', padding: '8px 10px', minWidth: 0 },
      }, searchBox, listBody, analysisSection, officialSection, errorText)
    }

    /**
     * 侧栏标签页标题。
     * @param props - 宿主传入的属性。
     * @returns 标题元素。
     */
    function PanelTitle(props) {
      const t = props.t ?? ((key) => key)
      return h('span', {
        style: { font: 'var(--dsw-font-xs-13)', color: 'var(--dsw-alias-label-primary)' },
      }, t('panel.tab'))
    }

    /* ------------------------------------------------------------------ *
     * 注册
     * ------------------------------------------------------------------ */

    /** Cordis 插件名。 */
    exports.name = 'gw-inki-dsh'

    /** 客户端依赖：locale 提供文案，slots 提供插槽注册。 */
    exports.inject = ['locale', 'slots']

    /**
     * 注册设置页与侧栏面板。
     * @param ctx - 客户端 context。
     */
    exports.apply = (ctx) => {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }))

      const t = ctx.locale.bind(NS)

      // 设置页
      ctx.slots.inject('settings.section', () => ctx.slots.register({
        name: 'settings.section',
        id: 'gw-inki-dsh',
        order: 120,
        label: () => t('settings.nav'),
        locale: NS,
        inject: () => ({ t }),
      }, SettingsRoot))

      // 右侧边栏面板：只有宿主提供了 sidebar-right 服务时才注册。
      const sidebarRight = ctx.get('sidebarRight')
      const sidebarRightTabs = ctx.get('sidebarRightTabs')
      if (sidebarRight !== undefined && sidebarRightTabs !== undefined) {
        ctx.effect(() => sidebarRightTabs.register({
          id: 'gw-inki-dsh',
          kind: 'fanben',
          multiple: false,
          priority: 'extension',
          title: () => t('title'),
        }))

        ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab',
          key: 'gw-inki-dsh',
          locale: NS,
          inject: () => ({ t }),
        }, PanelBody))

        ctx.slots.inject('sidebar.right.pane.tab.title', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab.title',
          key: 'gw-inki-dsh',
          locale: NS,
          inject: () => ({ t }),
        }, PanelTitle))
      }
    }

    return module.exports
  },
})
