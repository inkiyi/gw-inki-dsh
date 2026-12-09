/**
 * 插件的可调配置：参考文档的搜索范围、联网检索范围、工具默认值。
 *
 * 这些值存在插件的 Config 里（用户可在 cordis.patch.yml 或插件设置页改），
 * 工具执行时优先用"调用参数 > 配置 > 内置默认"的顺序取值。
 */

/** 内置默认：扫描哪些目录找范本。 */
export const DEFAULT_SEARCH_PATHS = ['.']

/** 内置默认：联网检索限定哪些政务站点。空数组表示不限（插件在多站间检索）。 */
export const DEFAULT_OFFICIAL_SITES = ['gov.cn', 'people.com.cn']

/**
 * 归一化搜索路径列表：去空白、去重、去掉空项。
 * @param {unknown} value - 原始值。
 * @returns {string[]} 归一化后的路径数组。
 */
export function normalizePaths(value) {
  if (!Array.isArray(value)) return []
  const seen = new Set()
  const out = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const trimmed = item.trim()
    if (trimmed.length === 0 || seen.has(trimmed)) continue
    seen.add(trimmed)
    out.push(trimmed)
  }
  return out
}

/**
 * 归一化站点列表。
 *
 * 保留路径段：南京市税务局这类站点没有独立子域名，门户在省局域名下的
 * `/col/col8424` 路径，去掉路径就退化成整省范围了。只统一大小写、
 * 去掉协议前缀与末尾斜杠。
 *
 * @param {unknown} value - 原始值。
 * @returns {string[]} 归一化后的站点片段数组。
 */
export function normalizeSites(value) {
  return normalizePaths(value).map((s) => s
    .toLowerCase()
    .replace(/^https?:\/\//u, '')
    .replace(/\/+$/u, ''))
}

/**
 * 读取插件当前生效的配置快照。
 *
 * 顺序：调用参数 → 插件 Config → 内置默认。
 *
 * @param {object} ctx - host context。
 * @param {object} [overrides] - 本次调用的参数覆盖。
 * @returns {{ searchPaths: string[], officialSites: string[], maxResults: number, defaultYear: string, maxDepth: number }} 生效配置。
 */
export function resolveConfig(ctx, overrides = {}) {
  const config = readConfig(ctx)

  const configuredPaths = normalizePaths(config.searchPaths)
  const configuredSites = normalizeSites(config.officialSites)

  const searchPaths = Array.isArray(overrides.searchPaths)
    ? normalizePaths(overrides.searchPaths)
    : configuredPaths
  const officialSites = Array.isArray(overrides.officialSites)
    ? normalizeSites(overrides.officialSites)
    : configuredSites

  const maxResults = Number.isFinite(overrides.maxResults)
    ? clamp(overrides.maxResults, 1, 8, 4)
    : clamp(config.maxResults, 1, 8, 4)

  const maxDepth = Number.isFinite(overrides.maxDepth)
    ? clamp(overrides.maxDepth, 1, 12, 6)
    : clamp(config.maxDepth, 1, 12, 6)

  const defaultYear = typeof overrides.year === 'string' && overrides.year.trim().length > 0
    ? overrides.year.trim()
    : typeof config.defaultYear === 'string' ? config.defaultYear.trim() : ''

  return {
    searchPaths: searchPaths.length > 0 ? searchPaths : [...DEFAULT_SEARCH_PATHS],
    // 站点为空表示"不限站点"，由检索模块在多个政务站点间搜索。
    officialSites: officialSites.length > 0 ? officialSites : [...DEFAULT_OFFICIAL_SITES],
    maxResults,
    maxDepth,
    defaultYear,
  }
}

/**
 * 从 Config 服务读出当前配置。
 *
 * 宿主把配置挂在 `ctx.config` 上；不同版本的宿主给的是"字段表"或"已求值的值"，
 * 两种形态都要认。
 *
 * @param {object} ctx - host context。
 * @returns {object} 配置对象（未设置时返回空对象）。
 */
export function readConfig(ctx) {
  const service = ctx.get('config')
  if (service === undefined || service === null) return {}

  const entry = typeof service.get === 'function' ? service.get('gw-inki-dsh') : undefined
  if (entry === undefined || entry === null) return {}

  const value = entry.value ?? entry
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return {}

  /** @type {Record<string, unknown>} */
  const out = {}
  for (const [key, field] of Object.entries(value)) {
    if (field === null || typeof field !== 'object' || Array.isArray(field)) {
      // 已是普通值（如宿主把配置求值后给出）。数组也是 object，要单独认出来。
      if (field !== undefined) out[key] = field
      continue
    }
    // 字段表形态：schemastery 的 `default` 是方法，值在 `defaultValue`；
    // 最小实现两者并存——先取 defaultValue，再取非函数的 default。
    if (field.defaultValue !== undefined) {
      out[key] = field.defaultValue
      continue
    }
    const alt = field.default
    if (typeof alt !== 'function' && alt !== undefined) out[key] = alt
  }
  return out
}

/**
 * 把数值夹到区间内。
 * @param {unknown} value - 原值。
 * @param {number} min - 下界。
 * @param {number} max - 上界。
 * @param {number} fallback - 缺省值。
 * @returns {number} 结果。
 */
function clamp(value, min, max, fallback) {
  const num = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback
  return Math.min(Math.max(num, min), max)
}
