/**
 * DeepSeek Harness plugin for `gw-inki-dsh`（范本仿写）.
 *
 * 两件事：
 * 1. 注册一个 skill provider，把本包的 `SKILL.md` 挂进 agent 的 skill 目录。
 * 2. 注册三个工具，把"确定性"的部分交给机器，把"语义"的部分留给模型：
 *    - `fanben_scan`       扫描工作区里的范本文件，列出候选与文种初判。
 *    - `fanben_analyze`    对指定范本做文体/结构/要点/比喻的机械分析。
 *    - `fanben_fetch_official` 联网检索并抓取权威公文原文（国务院/人民日报/各级政府）。
 *
 * 分工原则：工具只给**事实**（长度、层级、命中数、URL），模型只做**归纳**（这是什么文体、
 * 这段在讲什么、这个比喻好不好）。工具不去替模型下结论，模型也不去替工具数句子。
 */

import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { analyzeTemplate } from './lib/analyze.mjs'
import { detectGenre } from './lib/genre.mjs'
import { isTemplateCandidate, listTemplateCandidates, readTemplateText } from './lib/extract.mjs'
import {
  DEFAULT_OFFICIAL_SITES,
  DEFAULT_SEARCH_PATHS,
  normalizePaths,
  normalizeSites,
  readConfig,
  resolveConfig,
} from './lib/config.mjs'
import { Config } from './lib/config-schema.mjs'
import { SITE_CATALOG, SITE_OPTIONS } from './lib/schema.mjs'
import {
  AUTHORITATIVE_SOURCES,
  buildQuerySet,
  collapseNestedSites,
  extractArticle,
  filterAuthoritative,
  filterBySites,
  findJsRedirectTarget,
  recommendSources,
} from './lib/sources.mjs'

/** Skill identifier; also the name the catalog and the `/`-gesture use. */
const SKILL_NAME = 'gw-inki-dsh'
/** Provider identity recorded on every candidate and definition. */
const PROVIDER_NAME = 'gw-inki-dsh'
/**
 * Precedence rank for packaged skill providers. Mirrors `BUNDLED_SKILL_RANK`
 * in `@deepseek-ai/dsh-skill` (600), repeated here so this package needs no
 * runtime dependency on the harness packages.
 */
const BUNDLED_SKILL_RANK = 600
/** Absolute package folder, which is also the skill's resource base. */
const RESOURCE_DIR = fileURLToPath(new URL('./', import.meta.url)).replace(/[\\/]+$/u, '')
/** Absolute path of the instruction body. */
const SKILL_PATH = join(RESOURCE_DIR, 'SKILL.md')
/** Base handed to consumers so `references/...` resolves against this package. */
const RESOURCE_BASE = { kind: 'directory', path: RESOURCE_DIR }
/** Both the model and the user may invoke this skill. */
const INVOCATION = { modelInvocable: true, userInvocable: true }

/** Tool names this plugin owns. */
const TOOL_SCAN = 'fanben_scan'
const TOOL_ANALYZE = 'fanben_analyze'
const TOOL_OFFICIAL = 'fanben_fetch_official'

/**
 * Split a skill file into its frontmatter description and instruction body.
 *
 * Only top-level scalar keys are read: the body is what the model sees, the
 * description is what routing sees. A missing frontmatter or description is an
 * authoring error worth failing loudly, because the registry would otherwise
 * publish an unroutable skill.
 *
 * @param raw - complete `SKILL.md` text.
 * @param path - file path used in diagnostics.
 * @returns the frontmatter description and the body after the frontmatter.
 */
export function parseSkill(raw, path) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(raw)
  if (match === null || match[1] === undefined) {
    throw new Error(`gw-inki-dsh: ${path} has no YAML frontmatter`)
  }
  const line = /^description:[ \t]*(.+)$/mu.exec(match[1])
  if (line === null || line[1] === undefined) {
    throw new Error(`gw-inki-dsh: ${path} has no description in its frontmatter`)
  }
  const quoted = /^(['"])([\s\S]*)\1$/u.exec(line[1].trim())
  const description = (quoted?.[2] ?? line[1]).trim()
  if (description.length === 0) {
    throw new Error(`gw-inki-dsh: ${path} has an empty description`)
  }
  return { description, content: raw.slice(match[0].length).trim() }
}

/**
 * Build the candidate the registry merges into its catalog.
 *
 * @param description - routing text read from the skill frontmatter.
 * @returns one bundled-skill candidate pointing at this package.
 */
function candidate(description) {
  return {
    name: SKILL_NAME,
    description,
    invocation: INVOCATION,
    provider: PROVIDER_NAME,
    source: 'bundled',
    rank: BUNDLED_SKILL_RANK,
    resourceBase: RESOURCE_BASE,
    locator: SKILL_PATH,
    path: SKILL_PATH,
  }
}

/** The provider this package contributes to `ctx.skills`. */
const provider = {
  name: PROVIDER_NAME,
  /**
   * List the packaged skill.
   * @param options - lookup options; only `signal` is honoured.
   * @returns the single candidate this package owns.
   */
  async list(options) {
    const raw = await readFile(SKILL_PATH, { encoding: 'utf8', signal: options?.signal })
    return [candidate(parseSkill(raw, SKILL_PATH).description)]
  },
  /**
   * Load the instruction body for a listed candidate.
   * @param _candidate - the candidate previously returned by `list`.
   * @param options - lookup options; only `signal` is honoured.
   * @returns the complete skill definition, body without frontmatter.
   */
  async get(_candidate, options) {
    const raw = await readFile(SKILL_PATH, { encoding: 'utf8', signal: options?.signal })
    const { description, content } = parseSkill(raw, SKILL_PATH)
    return {
      name: SKILL_NAME,
      description,
      invocation: INVOCATION,
      provider: PROVIDER_NAME,
      source: 'bundled',
      resourceBase: RESOURCE_BASE,
      content,
      path: SKILL_PATH,
    }
  },
}

/** Cordis plugin name. */
export const name = 'gw-inki-dsh'

/** Services this plugin needs before it mounts. */
export const inject = ['skills', 'tools', 'web']

/**
 * 插件配置。
 *
 * `live()` 字段能在设置页直接改；其余字段只能在 cordis.patch.yml 里改。
 * 定义在 `lib/config-schema.mjs`，与单元测试共用同一份。
 */
export { Config }

/** Host 侧 HTTP 路由前缀，客户端设置页通过它读写配置。 */
const SETTINGS_ROUTE = '/gw-inki-dsh/settings'

/**
 * 扫描一个目录下的范本——设置页预览与侧栏列表用。
 *
 * @param {object} ctx - host context。
 * @param {string} root - 目录绝对路径。
 * @returns {Promise<object>} 扫描结果。
 */
async function scanOne(ctx, root) {
  const resolved = resolveConfig(ctx)
  const candidates = await listTemplateCandidates(root, {
    maxFiles: 200,
    maxDepth: resolved.maxDepth,
  })

  /** @type {Array<object>} */
  const files = []
  for (const candidate of candidates) {
    if (files.length >= 60) break
    const read = await readTemplateText(candidate.path)
    if (!read.ok) {
      files.push({
        relPath: candidate.relPath,
        root,
        ext: candidate.ext,
        size: candidate.size,
        readable: false,
        reason: read.reason,
        charCount: 0,
        genreName: '未识别',
        genreConfidence: 'low',
      })
      continue
    }
    const genre = detectGenre(read.text, candidate.relPath)
    const analysis = analyzeTemplate(read.text)
    files.push({
      relPath: candidate.relPath,
      root,
      ext: candidate.ext,
      size: candidate.size,
      readable: true,
      charCount: read.text.length,
      paragraphCount: analysis.register.paragraphCount,
      headingCount: analysis.structure.headingCount,
      genreName: genre.best.name,
      genreConfidence: genre.confidence,
      title: genre.title,
    })
  }
  return { root, files, count: files.length }
}

/**
 * 检索权威公文——侧栏面板用。
 *
 * @param {object} ctx - host context。
 * @param {string} topic - 主题词。
 * @param {string} docType - 文种。
 * @returns {Promise<object>} 检索结果。
 */
async function searchOfficial(ctx, topic, docType) {
  const resolved = resolveConfig(ctx)
  const queries = buildQuerySet({
    topic: topic.trim(),
    docType: docType.trim(),
    year: resolved.defaultYear,
    sites: resolved.officialSites,
  })

  /** @type {Map<string, { url: string, title?: string, snippet?: string }>} */
  const found = new Map()
  for (const q of queries) {
    try {
      const result = await ctx.web.search({ query: q.query, maxResults: 8 })
      for (const source of result.sources ?? []) {
        if (!isValidSource(source)) continue
        if (!found.has(source.url)) found.set(source.url, source)
      }
      if (found.size >= resolved.maxResults * 3) break
    } catch {
      // 单条检索失败不影响其余检索式。
    }
  }

  // 先用查询限定；再按所选站点做后置过滤——`site:` 只是提示，
  // 搜索服务可能仍返回其他政务域名。过滤后为空则退回原集合并标记。
  const scoped = collapseNestedSites(resolved.officialSites)
  const authoritativeAll = filterAuthoritative([...found.values()])
  const authoritativeScoped = filterBySites(authoritativeAll, scoped)
  const siteFilterFellBack = scoped.length > 0 && authoritativeScoped.length === 0 && authoritativeAll.length > 0
  const authoritative = (siteFilterFellBack ? authoritativeAll : authoritativeScoped)
    .slice(0, resolved.maxResults)

  /** @type {Array<object>} */
  const results = []
  for (const source of authoritative) {
    const entry = {
      url: source.url,
      title: source.title ?? '',
      sourceName: sourceNameOf(source.url),
      contentLength: 0,
    }
    try {
      const article = await fetchArticleText(ctx, source.url)
      entry.contentLength = article.text.length
      entry.excerpt = article.text.slice(0, 300)
      if (article.container !== null) entry.container = article.container
      if (article.finalUrl !== source.url) entry.resolvedUrl = article.finalUrl
    } catch {
      entry.contentLength = 0
    }
    results.push(entry)
  }
  return {
    results,
    count: results.length,
    queries,
    scopedSites: scoped,
    siteFilterFellBack,
    ...(siteFilterFellBack
      ? { note: '所选站点内没有命中结果，已退回全部权威政务站点；如需严格限定可换用更贴近公文标题的词。' }
      : {}),
  }
}

/**
 * 抓取一篇文章的正文。
 *
 * 政务站点的根地址常见"设备跳转壳"（几百字节的 script，把 PC 端送到 /index.html）。
 * HTTP 抓取不执行 JS，只拿到壳。这里在正文异常短时识别跳转目标并跟一次。
 *
 * @param {object} ctx - host context。
 * @param {string} url - 页面地址。
 * @param {AbortSignal} [signal] - 取消信号。
 * @returns {Promise<{ text: string, container: string | null, finalUrl: string }>} 正文与命中的容器。
 */
async function fetchArticleText(ctx, url, signal) {
  const fetched = await ctx.web.fetch({ url }, signal)
  const html = fetched.body?.content ?? ''
  let article = extractArticle(html)
  let finalUrl = url

  if (article.text.length < 200) {
    const target = findJsRedirectTarget(html, url)
    if (target !== null && target !== url) {
      try {
        const second = await ctx.web.fetch({ url: target }, signal)
        const retried = extractArticle(second.body?.content ?? '')
        if (retried.text.length > article.text.length) {
          article = retried
          finalUrl = target
        }
      } catch {
        // 跟跳转失败就用原结果。
      }
    }
  }
  return { text: article.text, container: article.container, finalUrl }
}

/**
 * Register the bundled skill provider and the analysis tools.
 * @param ctx - host context carrying the skill registry, tool registry and web service.
 */
export function apply(ctx) {
  ctx.skills.registerProvider(() => provider)

  const disposers = [
    ctx.tools.register(scanTool(ctx)),
    ctx.tools.register(analyzeTool(ctx)),
    ctx.tools.register(officialTool(ctx)),
  ]

  // 客户端设置页与侧栏面板通过这条 HTTP 路由读写配置。
  // `webServer` 只在 web 组合里存在；headless 下不激活这个子上下文。
  ctx.inject(['webServer'], (webCtx) => {
    webCtx.effect(() => webCtx.webServer.register({
      kind: 'exact',
      path: SETTINGS_ROUTE,
      handler: async (req, res) => {
        const reply = (status, body) => {
          res.writeHead(status, {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
          })
          res.end(JSON.stringify(body))
        }
        try {
          if (req.method === 'GET') {
            const url = new URL(req.url ?? '/', 'http://localhost')
            const action = url.searchParams.get('action')

            if (action === 'scan') {
              const root = url.searchParams.get('root')
              if (root === null || root.length === 0) {
                reply(400, { ok: false, error: '缺少 root 参数' })
                return
              }
              reply(200, { ok: true, ...(await scanOne(ctx, root)) })
              return
            }
            if (action === 'analyze') {
              const root = url.searchParams.get('root') ?? ''
              const path = url.searchParams.get('path') ?? ''
              if (path.length === 0) {
                reply(400, { ok: false, error: '缺少 path 参数' })
                return
              }
              const absolute = isAbsolutePath(path) ? path : join(root, path)
              const read = await readTemplateText(absolute)
              if (!read.ok) {
                reply(400, { ok: false, error: read.reason })
                return
              }
              const analysis = analyzeTemplate(read.text, basename(path))
              reply(200, {
                ok: true,
                analysis: {
                  genre: detectGenre(read.text, basename(path)),
                  register: analysis.register,
                  structure: analysis.structure,
                  summarization: analysis.summarization,
                  metaphor: analysis.metaphor,
                },
              })
              return
            }
            if (action === 'official') {
              const topic = url.searchParams.get('topic') ?? ''
              const docType = url.searchParams.get('docType') ?? ''
              if (topic.trim().length === 0) {
                reply(400, { ok: false, error: '缺少 topic 参数' })
                return
              }
              reply(200, { ok: true, ...(await searchOfficial(ctx, topic, docType)) })
              return
            }

            reply(200, { ok: true, settings: settingsView(ctx) })
            return
          }
          if (req.method === 'POST') {
            const chunks = []
            for await (const chunk of req) chunks.push(chunk)
            const raw = Buffer.concat(chunks).toString('utf8')
            const patch = raw.length > 0 ? JSON.parse(raw) : {}
            const settings = await updateSettings(ctx, patch)
            reply(200, { ok: true, settings })
            return
          }
          reply(405, { ok: false, error: 'GET 或 POST' })
        } catch (error) {
          reply(500, {
            ok: false,
            error: error instanceof Error ? error.message : String(error),
          })
        }
      },
    }), `webServer.register(${SETTINGS_ROUTE})`)
  })

  ctx.effect(() => () => {
    for (const dispose of disposers) dispose()
  })
}

/**
 * 组装设置页要显示的配置快照。
 * @param {object} ctx - host context。
 * @returns {object} 设置快照。
 */
function settingsView(ctx) {
  const resolved = resolveConfig(ctx)
  return {
    searchPaths: resolved.searchPaths,
    officialSites: resolved.officialSites,
    maxResults: resolved.maxResults,
    maxDepth: resolved.maxDepth,
    defaultYear: resolved.defaultYear,
    siteOptions: SITE_CATALOG.map((entry) => ({
      site: entry.site,
      name: entry.name,
      tier: entry.tier,
      note: entry.note,
    })),
    /** 兼容字段：只要值列表的调用方（如旧客户端）仍可用。 */
    siteValues: [...SITE_OPTIONS],
    sourceList: AUTHORITATIVE_SOURCES.map((s) => ({
      id: s.id,
      name: s.name,
      site: s.site,
      tier: s.tier,
      note: s.note,
    })),
  }
}

/**
 * 写回配置。
 *
 * 走配置编辑器，改动会被持久化到 profile 的 cordis.patch.yml。
 * 改普通字段会重启本插件；这里改的都是 volatile 字段，就地生效。
 *
 * @param {object} ctx - host context。
 * @param {object} patch - 待改字段。
 * @returns {Promise<object>} 保存后的设置快照。
 */
async function updateSettings(ctx, patch) {
  const entry = ctx.fiber?.entry
  const editor = ctx.get('configEditor')
  if (entry === undefined || editor === undefined) {
    throw new Error('当前 profile 未提供配置编辑器，设置无法保存')
  }
  const next = { ...(patch ?? {}) }
  if (Array.isArray(next.searchPaths)) next.searchPaths = normalizePaths(next.searchPaths)
  if (Array.isArray(next.officialSites)) next.officialSites = normalizeSites(next.officialSites)

  await editor.edit(entry, (current) => {
    const merged = { ...current, ...next }
    // 空数组会让 schema 校验失败（.min(1)），用回退值代替。
    if (Array.isArray(merged.searchPaths) && merged.searchPaths.length === 0) {
      merged.searchPaths = [...DEFAULT_SEARCH_PATHS]
    }
    if (Array.isArray(merged.officialSites) && merged.officialSites.length === 0) {
      merged.officialSites = [...DEFAULT_OFFICIAL_SITES]
    }
    return merged
  })
  return settingsView(ctx)
}

/**
 * 按配置扫描范本——设置页的"预览搜索结果"用。
 *
 * @param {object} ctx - host context。
 * @param {object} [options] - 扫描选项。
 * @returns {Promise<object>} 扫描结果。
 */
async function scanTemplates(ctx, options = {}) {
  const resolved = resolveConfig(ctx, options)
  const roots = resolved.searchPaths.map((p) =>
    isAbsolutePath(p) ? p : join(ctx.get('workingDirectory')?.defaultDirectory ?? '.', p))

  /** @type {Array<object>} */
  const files = []
  for (const root of roots) {
    const candidates = await listTemplateCandidates(root, { maxFiles: 200, maxDepth: resolved.maxDepth })
    for (const candidate of candidates) {
      if (files.length >= 60) break
      const read = await readTemplateText(candidate.path)
      const genre = read.ok ? detectGenre(read.text, candidate.relPath) : null
      files.push({
        relPath: candidate.relPath,
        root,
        ext: candidate.ext,
        size: candidate.size,
        readable: read.ok,
        reason: read.reason,
        charCount: read.ok ? read.text.length : 0,
        genreName: genre?.best.name ?? '未识别',
        genreConfidence: genre?.confidence ?? 'low',
        title: genre?.title ?? '',
      })
    }
  }
  return { roots, files, count: files.length }
}

/**
 * Build the `fanben_scan` tool: list template candidates under a directory.
 *
 * @param ctx - host context.
 * @returns a tool definition.
 */
function scanTool(ctx) {
  return {
    name: TOOL_SCAN,
    description:
      '扫描目录里的公范例本文件（.docx/.txt/.md），列出候选并对每份做文种初判与篇幅统计。' +
      '用于"我的范本在哪个文件夹里"这类定位需求。不读全文，不做文体判断。',
    parameters: {
      type: 'object',
      properties: {
        directory: {
          type: 'string',
          description: '要扫描的目录绝对路径。省略时扫描当前会话工作目录。',
        },
        keyword: {
          type: 'string',
          description: '按文件名或路径包含该关键词过滤候选。',
        },
        maxFiles: {
          type: 'number',
          description: '最多返回多少个候选，默认 40，上限 200。',
        },
      },
    },
    output: {
      schema: { type: 'object' },
      render(args, value) {
        const items = Array.isArray(value?.files) ? value.files : []
        if (items.length === 0) {
          return [{ type: 'text', text: '该目录下未发现可用的范本候选文件（支持 .docx / .txt / .md）。' }]
        }
        const lines = items.map((f) => {
          const genre = f.genre?.best
          const conf = f.genre?.confidence ?? 'low'
          return [
            `- ${f.relPath}`,
            `  文种初判：${genre?.name ?? '未识别'}（置信度 ${conf}）`,
            `  篇幅：${f.charCount} 字 / ${f.paragraphCount} 段 / ${f.headingCount} 个层级标题`,
            f.genre?.title ? `  文档标题：${f.genre.title}` : '',
          ].filter(Boolean).join('\n')
        })
        const head = `在 ${value.root} 下找到 ${items.length} 个范本候选：\n`
        return [{ type: 'text', text: head + lines.join('\n') }]
      },
    },
    async execute(args, exec) {
      const resolved = resolveConfig(ctx, {
        ...(typeof args?.maxFiles === 'number' ? { maxFiles: args.maxFiles } : {}),
      })
      const maxFiles = clampInt(args?.maxFiles, 1, 200, 40)
      const cwd = ctx.get('workingDirectory')?.defaultDirectory ?? '.'

      // 显式给了 directory 就只扫那一个；否则按设置页配置的搜索范围扫。
      const explicit = typeof args?.directory === 'string' && args.directory.trim().length > 0
      const roots = explicit
        ? [args.directory.trim()]
        : resolved.searchPaths.map((p) => (isAbsolutePath(p) ? p : join(cwd, p)))

      if (roots.length === 0) {
        throw new Error('无法确定扫描目录，请显式传入 directory 参数或在设置里配置搜索范围')
      }

      /** @type {Array<object>} */
      const candidates = []
      for (const root of roots) {
        const found = await listTemplateCandidates(root, { maxFiles: maxFiles * 3, maxDepth: resolved.maxDepth })
        for (const item of found) candidates.push({ ...item, root })
        if (candidates.length >= maxFiles * 3) break
      }

      const keyword = typeof args?.keyword === 'string' ? args.keyword.trim().toLowerCase() : ''
      const filtered = keyword.length > 0
        ? candidates.filter((c) => c.relPath.toLowerCase().includes(keyword))
        : candidates

      /** @type {Array<object>} */
      const files = []
      for (const candidateFile of filtered) {
        if (files.length >= maxFiles) break
        if (!isTemplateCandidate(candidateFile.path)) continue
        const read = await readTemplateText(candidateFile.path)
        if (!read.ok) {
          files.push({
            relPath: candidateFile.relPath,
            root: candidateFile.root,
            size: candidateFile.size,
            ext: candidateFile.ext,
            readable: false,
            reason: read.reason,
          })
          continue
        }
        const genre = detectGenre(read.text, candidateFile.relPath)
        const analysis = analyzeTemplate(read.text)
        files.push({
          relPath: candidateFile.relPath,
          root: candidateFile.root,
          size: candidateFile.size,
          ext: candidateFile.ext,
          readable: true,
          charCount: read.text.length,
          paragraphCount: analysis.register.paragraphCount,
          headingCount: analysis.structure.headingCount,
          genre,
        })
      }

      return toLosslessJson({
        root: roots.length === 1 ? roots[0] : roots.join(', '),
        roots,
        scannedCount: candidates.length,
        matchedCount: filtered.length,
        files,
        hint: files.length === 0
          ? '没有匹配项。可以放宽 keyword，或确认范本是否为 .docx/.txt/.md 格式。'
          : '下一步：对感兴趣的候选用 fanben_analyze 做完整文体分析。',
      })
    },
  }
}

/**
 * Build the `fanben_analyze` tool: mechanical analysis of one template.
 *
 * @param ctx - host context.
 * @returns a tool definition.
 */
function analyzeTool(ctx) {
  return {
    name: TOOL_ANALYZE,
    description:
      '对一份范本做机械分析，输出文体、层级结构、要点归纳方式、比喻用法四类统计事实。' +
      '结果是客观计数与原文摘录，不含风格判断——判断由模型完成。',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: '范本文件的绝对路径。',
        },
        directory: {
          type: 'string',
          description: '可选：当 path 是相对路径时，用它作为基准目录。',
        },
        includeText: {
          type: 'boolean',
          description: '是否附带范本正文全文。默认 false；需要细读原文时置 true。',
        },
        maxTextChars: {
          type: 'number',
          description: '附带正文时的最大字符数，默认 12000。',
        },
      },
      required: ['path'],
    },
    output: {
      schema: { type: 'object' },
      render(args, value) {
        if (value?.error) return [{ type: 'text', text: `分析失败：${value.error}` }]
        const r = value.register
        const s = value.structure
        const m = value.summarization
        const p = value.metaphor
        const g = value.genre

        const outline = s.outline.length > 0
          ? s.outline.map((o) => `  ${'　'.repeat(Math.max(o.level - 1, 0))}${o.label}${o.title}`).join('\n')
          : '  （未识别到层级序号）'

        return [{
          type: 'text',
          text: [
            `范本：${value.path}`,
            `文种初判：${g.best.name}（置信度 ${g.confidence}）｜标题：${g.title || '（未识别）'}`,
            '',
            '【文体】',
            `  篇幅 ${r.charCount} 字 / ${r.paragraphCount} 段 / ${r.sentenceCount} 句`,
            `  平均句长 ${r.avgSentenceLength} 字，中位 ${r.medianSentenceLength} 字，最长 ${r.longestSentence} 字`,
            `  平均段长 ${r.avgParagraphLength} 字`,
            `  四字格词组 ${r.siziTermCount} 处（密度 ${r.siziDensity}）`,
            `  语气标记：${Object.entries(r.toneMarkers).filter(([, v]) => v > 0).map(([k, v]) => `${k}×${v}`).join('、') || '无'}`,
            '',
            '【结构】',
            `  层级标题 ${s.headingCount} 个，最大层级 ${s.maxLevel}，层级分布 ${JSON.stringify(s.levelCounts)}`,
            `  分条标题 ${s.itemTitleCount} 个，平均 ${s.avgItemTitleLength} 字，动宾开头占比 ${(s.verbLedRatio * 100).toFixed(0)}%`,
            `  篇幅最重的部分：${s.heaviestSections.map((x) => `${x.title || '（无题）'} ${(x.ratio * 100).toFixed(0)}%`).join('、')}`,
            '  大纲：',
            outline,
            '',
            '【要点归纳】',
            `  数字 ${m.numberFigureCount} 处（其中百分比 ${m.percentFigureCount}、同比类 ${m.comparativeCount}），每千字 ${m.figureDensity} 个`,
            `  并列标记 ${m.parallelMarkerCount} 处`,
            `  问题表述 ${m.problemMarkerCount} 处｜原因表述 ${m.causeMarkerCount} 处｜举措表述 ${m.measureMarkerCount} 处`,
            `  首个数字出现在全文 ${(m.dataPosition * 100).toFixed(0)}% 处`,
            '',
            '【比喻】',
            `  命中 ${p.metaphorCount} 处（占句子 ${(p.metaphorSentenceRatio * 100).toFixed(1)}%）`,
            `  高频信号词：${p.topSignals.join('、') || '无'}`,
            `  倾向：${p.metaphorTendency}`,
            p.samples.length > 0 ? `  样例：\n${p.samples.map((x) => `    · ${x.sentence}`).join('\n')}` : '',
          ].filter((line) => line !== '').join('\n'),
        }]
      },
    },
    async execute(args, exec) {
      const rawPath = typeof args?.path === 'string' ? args.path.trim() : ''
      if (rawPath.length === 0) throw new Error('必须提供 path 参数')

      const base = typeof args?.directory === 'string' && args.directory.length > 0
        ? args.directory
        : ctx.get('workingDirectory')?.defaultDirectory
      const path = isAbsolutePath(rawPath) ? rawPath : join(base ?? '.', rawPath)

      const read = await readTemplateText(path)
      if (!read.ok) return toLosslessJson({ error: read.reason, path })

      const includeText = args?.includeText === true
      const maxTextChars = clampInt(args?.maxTextChars, 500, 60000, 12000)
      const genre = detectGenre(read.text, basename(path))
      const analysis = analyzeTemplate(read.text, basename(path))

      return toLosslessJson({
        path,
        charCount: read.text.length,
        genre,
        register: analysis.register,
        structure: analysis.structure,
        summarization: analysis.summarization,
        metaphor: analysis.metaphor,
        ...(includeText ? { text: read.text.slice(0, maxTextChars), textTruncated: read.text.length > maxTextChars } : {}),
      })
    },
  }
}

/**
 * Build the `fanben_fetch_official` tool: retrieve authoritative government documents.
 *
 * @param ctx - host context.
 * @returns a tool definition.
 */
function officialTool(ctx) {
  return {
    name: TOOL_OFFICIAL,
    description:
      '从中国政府网、人民日报/人民网、新华网、国务院组成部门（含国家税务总局）' +
      '以及省市政府（江苏省人民政府、南京市人民政府）等站点检索并抓取权威公文原文' +
      '（总结、计划、专报、报告、通知等）。先用检索定位候选，再抓取正文段落。' +
      '返回每条结果的 URL、标题与正文摘录，供模型归纳写法。',
    parameters: {
      type: 'object',
      properties: {
        topic: {
          type: 'string',
          description: '主题关键词，如"营商环境""基层减负""安全生产"。',
        },
        docType: {
          type: 'string',
          description: '文种，如"工作总结""工作要点""专报"。留空则不限文种。',
        },
        year: {
          type: 'string',
          description: '年份，如"2025"。',
        },
        sites: {
          type: 'array',
          items: { type: 'string' },
          description:
            '限定站点片段。可取 gov.cn、people.com.cn、news.cn、mof.gov.cn、ndrc.gov.cn、' +
            'stats.gov.cn、chinatax.gov.cn、jiangsu.chinatax.gov.cn、' +
            'jiangsu.chinatax.gov.cn/col/col8424（南京市税务局）、jiangsu.gov.cn、nanjing.gov.cn。' +
            '留空则用设置里的站点；嵌套的税务站点只按最宽一级检索。',
        },
        maxResults: {
          type: 'number',
          description: '最多返回多少条抓取结果，默认 4，上限 8。',
        },
        fetchContent: {
          type: 'boolean',
          description: '是否抓取正文。默认 true；置 false 只返回检索结果清单。',
        },
        maxContentChars: {
          type: 'number',
          description: '每条正文的最大字符数，默认 6000。',
        },
      },
      required: ['topic'],
    },
    output: {
      schema: { type: 'object' },
      render(args, value) {
        if (value?.error) return [{ type: 'text', text: `检索失败：${value.error}` }]
        const results = value.results ?? []
        if (results.length === 0) {
          return [{
            type: 'text',
            text: `未取到权威来源正文。检索式：\n${(value.queries ?? []).map((q) => `  ${q.label}：${q.query}`).join('\n')}\n` +
              '建议：放宽 sites 限定、改用更贴近公文标题的词（如"工作经验"而非主题词）、或去掉年份。',
          }]
        }
        const blocks = results.map((r, i) => {
          const head = `【${i + 1}】${r.title ?? '(无标题)'}\n来源：${r.sourceName ?? r.url}\nURL：${r.url}`
          return r.content
            ? `${head}\n\n${r.content.slice(0, 2000)}${r.content.length > 2000 ? '\n…（正文已截断，完整长度 ' + r.content.length + ' 字）' : ''}`
            : `${head}\n\n（未抓取正文）`
        })
        const notes = []
        if (typeof value.scopedSites === 'object' && Array.isArray(value.scopedSites) && value.scopedSites.length > 0) {
          notes.push(`限定站点：${value.scopedSites.join('、')}`)
        }
        if (value.siteFilterFellBack === true) {
          notes.push('所选站点内没有命中结果，已退回全部权威政务站点——下面的来源不一定都在你勾选的站点内。')
        }
        if (value.results?.length >= 8) {
          notes.push('注意：结果已达上限，可能还有未取到的同类文本；需要更多请换角度再检索。')
        }
        const note = notes.length > 0 ? `\n\n${notes.map((n) => `· ${n}`).join('\n')}` : ''
        return [{ type: 'text', text: blocks.join('\n\n' + '─'.repeat(40) + '\n\n') + note }]
      },
    },
    async execute(args, exec) {
      const topic = typeof args?.topic === 'string' ? args.topic.trim() : ''
      if (topic.length === 0) throw new Error('必须提供 topic 参数')
      const docType = typeof args?.docType === 'string' ? args.docType.trim() : ''

      // 站点与年份：调用参数优先，其次设置页配置，最后内置默认。
      const resolved = resolveConfig(ctx, {
        ...(Array.isArray(args?.sites) ? { officialSites: args.sites } : {}),
        ...(typeof args?.year === 'string' ? { year: args.year } : {}),
        ...(typeof args?.maxResults === 'number' ? { maxResults: args.maxResults } : {}),
      })
      const year = resolved.defaultYear
      const sites = resolved.officialSites
      const maxResults = resolved.maxResults
      const fetchContent = args?.fetchContent !== false
      const maxContentChars = clampInt(args?.maxContentChars, 500, 40000, 6000)

      const queries = buildQuerySet({ topic, docType, year, sites })

      /** @type {Map<string, { url: string, title?: string, snippet?: string }>} */
      const found = new Map()
      /** @type {string[]} */
      const errors = []

      for (const q of queries) {
        try {
          const result = await ctx.web.search({ query: q.query, maxResults: 8 }, exec.signal)
          for (const source of result.sources ?? []) {
            if (!isValidSource(source)) continue
            if (!found.has(source.url)) found.set(source.url, source)
          }
          if (found.size >= maxResults * 3) break
        } catch (error) {
          errors.push(`${q.label}: ${error instanceof Error ? error.message : String(error)}`)
        }
      }

      // 先用查询限定；再按所选站点后置过滤（`site:` 只是提示）。
      const scoped = collapseNestedSites(sites)
      const authoritativeAll = filterAuthoritative([...found.values()])
      const authoritativeScoped = filterBySites(authoritativeAll, scoped)
      const siteFilterFellBack = scoped.length > 0 && authoritativeScoped.length === 0 && authoritativeAll.length > 0
      const authoritative = siteFilterFellBack ? authoritativeAll : authoritativeScoped
      const chosen = authoritative.slice(0, maxResults)

      /** @type {Array<object>} */
      const results = []
      for (const source of chosen) {
        const entry = {
          url: source.url,
          title: source.title ?? '',
          snippet: source.snippet ?? '',
          sourceName: sourceNameOf(source.url),
        }
        if (fetchContent) {
          try {
            const article = await fetchArticleText(ctx, source.url, exec.signal)
            entry.content = article.text.slice(0, maxContentChars)
            entry.contentTruncated = article.text.length > maxContentChars
            entry.contentLength = article.text.length
            entry.container = article.container
            if (article.finalUrl !== source.url) entry.resolvedUrl = article.finalUrl
          } catch (error) {
            entry.content = ''
            entry.error = `抓取失败：${error instanceof Error ? error.message : String(error)}`
          }
        }
        results.push(entry)
      }

      return toLosslessJson({
        topic,
        docType,
        year,
        queries,
        recommendedSources: recommendSources(docType),
        totalFound: found.size,
        authoritativeCount: authoritative.length,
        results,
        errors,
        scopedSites: scoped,
        siteFilterFellBack,
        note: siteFilterFellBack
          ? '所选站点内没有命中结果，已退回全部权威政务站点；如需严格限定可换用更贴近公文标题的词。'
          : (authoritative.length === 0 && found.size > 0
            ? `检索到 ${found.size} 条，但都不在权威政务域名内（已剔除百科、文库、资讯站等）。`
            : undefined),
      })
    },
  }
}

/**
 * 判断搜索结果来源条目是否可用。
 * @param {unknown} source - 来源条目。
 * @returns {boolean} 可用返回 true。
 */
function isValidSource(source) {
  return typeof source?.url === 'string'
    && source.url.startsWith('http')
    && typeof source.title === 'string'
}

/**
 * 由 URL 推出来源站点名。
 * @param {string} url - 页面地址。
 * @returns {string} 中文站点名。
 */
function sourceNameOf(url) {
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    return '未知来源'
  }
  const host = parsed.hostname.toLowerCase()
  const path = parsed.pathname.toLowerCase()

  /**
   * 主机是否落在某个域下。
   * @param {string} domain - 域名。
   * @returns {boolean} 是该域本身或其子域返回 true。
   */
  const under = (domain) => host === domain || host.endsWith(`.${domain}`)

  // 税务系统：必须排在通用 gov.cn 判断之前，否则会被误认成"中国政府网"。
  if (under('chinatax.gov.cn')) {
    if (path.startsWith('/col/col8424')) return '国家税务总局江苏省南京市税务局'
    if (host === 'jiangsu.chinatax.gov.cn') return '国家税务总局江苏省税务局'
    return '国家税务总局'
  }

  // 地方政府：先精确到省/市，再落到其他政务站点。
  if (under('jiangsu.gov.cn') || under('js.gov.cn')) return '江苏省人民政府'
  if (under('nanjing.gov.cn')) return '南京市人民政府'

  // 中央部委、党报与通讯社。
  if (under('mof.gov.cn')) return '财政部'
  if (under('ndrc.gov.cn')) return '国家发展改革委'
  if (under('stats.gov.cn')) return '国家统计局'
  if (under('people.com.cn')) return '人民网／人民日报'
  if (under('news.cn') || under('xinhuanet.com')) return '新华网'

  // 只有国务院门户本身才叫"中国政府网"；其余政务站点如实显示域名。
  if (host === 'gov.cn' || host === 'www.gov.cn') return '中国政府网'
  return host
}

/**
 * 把工具返回值整理成无损 JSON。
 *
 * 宿主要求工具输出能无损往返 JSON；`undefined`、函数、NaN、Infinity 都不满足，
 * 会让整次调用报"value is not lossless JSON"。这里递归剔除这些值：
 * - `undefined` 与函数：整个键丢弃
 * - `NaN` / `Infinity`：转成 null
 *
 * @param {unknown} value - 原值。
 * @returns {unknown} 可安全序列化的值。
 */
function toLosslessJson(value) {
  if (value === null) return null
  if (Array.isArray(value)) {
    return value.map((item) => {
      const next = toLosslessJson(item)
      return next === undefined ? null : next
    })
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null
  }
  if (typeof value === 'function' || typeof value === 'undefined' || typeof value === 'symbol') {
    return undefined
  }
  if (typeof value !== 'object') return value

  /** @type {Record<string, unknown>} */
  const out = {}
  for (const [key, item] of Object.entries(value)) {
    const next = toLosslessJson(item)
    if (next !== undefined) out[key] = next
  }
  return out
}

/**
 * 把任意值夹到整数区间内。
 * @param {unknown} value - 原值。
 * @param {number} min - 下界。
 * @param {number} max - 上界。
 * @param {number} fallback - 缺省值。
 * @returns {number} 结果。
 */
function clampInt(value, min, max, fallback) {
  const num = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback
  return Math.min(Math.max(num, min), max)
}

/**
 * 判断路径是否为绝对路径。
 * @param {string} p - 路径。
 * @returns {boolean} 绝对路径返回 true。
 */
function isAbsolutePath(p) {
  return /^([a-zA-Z]:[\\/]|[\\/]{1,2})/u.test(p)
}

/**
 * 取路径的文件名部分。
 * @param {string} p - 路径。
 * @returns {string} 文件名。
 */
function basename(p) {
  const parts = p.split(/[\\/]/u)
  return parts[parts.length - 1] ?? p
}

export {
  SKILL_NAME,
  PROVIDER_NAME,
  BUNDLED_SKILL_RANK,
  SKILL_PATH,
  RESOURCE_BASE,
  TOOL_SCAN,
  TOOL_ANALYZE,
  TOOL_OFFICIAL,
  AUTHORITATIVE_SOURCES,
}
