/**
 * 定位宿主的 schemastery，并在拿不到时给一个等价的最小实现。
 *
 * schemastery 随宿主提供。本包被安装成 profile 里的符号链接，真实路径在工作区——
 * Node 的模块解析从真实路径往上走，走不到 ASAR 里的宿主 node_modules，
 * 所以裸 `import` 会解析失败。这里按优先级试三条路：
 *
 * 1. 普通解析——插件被正常安装（npm 包）时直接可用。
 * 2. 从宿主安装目录解析——本地目录安装（符号链接）时走这条（宿主运行时）。
 * 3. 都没有——退回最小实现。这只发生在纯 Node（单元测试）里；宿主里第 2 条必然成功。
 *
 * 宿主真正在意的是 schema 的**形状**（字段名、类型、默认值、描述、volatile），
 * 最小实现保证这个形状一致，所以测试可以脱离宿主跑。
 */

import { createRequire } from 'node:module'

/**
 * 宿主安装目录。宿主启动时注入 `DSH_INSTALL_DIR`。
 * @returns {string | undefined} 安装目录。
 */
function installDir() {
  return globalThis.process?.env?.DSH_INSTALL_DIR
}

/**
 * 载入 schemastery。
 * @returns {object | null} schemastery 的 `Schema`，找不到时为 null。
 */
function tryLoadSchema() {
  const attempts = [
    () => createRequire(import.meta.url)('@deepseek-ai/schemastery'),
    () => {
      const dir = installDir()
      if (dir === undefined || dir.length === 0) return undefined
      return createRequire(`${dir}/package.json`)('@deepseek-ai/schemastery')
    },
  ]

  for (const attempt of attempts) {
    try {
      const mod = attempt()
      if (mod === undefined || mod === null) continue
      const resolved = /** @type {{ default?: unknown }} */ (mod).default ?? mod
      if (resolved !== undefined && resolved !== null) return /** @type {object} */ (resolved)
    } catch {
      // 下一条路径。
    }
  }
  return null
}

/**
 * 最小 schema 字段。
 *
 * 只保留宿主与设置页关心的属性：类型、默认值、描述、范围、volatile 标记。
 */
class MiniField {
  /**
   * @param {string} type - 类型名。
   * @param {object} [options] - 选项。
   */
  constructor(type, options = {}) {
    this.type = type
    this._default = options.default
    this._description = options.description ?? ''
    this._role = options.role
    this._min = options.min
    this._max = options.max
    this._volatile = false
  }

  /** 标记为可由设置页直接编辑。 */
  volatile() {
    this._volatile = true
    return this
  }

  /** 设置默认值。 */
  default(value) {
    this._default = value
    return this
  }

  /** 设置描述。 */
  description(value) {
    this._description = value
    return this
  }

  /** 设置表单控件角色。 */
  role(value) {
    this._role = value
    return this
  }

  /** 设置下界。 */
  min(value) {
    this._min = value
    return this
  }

  /** 设置上界。 */
  max(value) {
    this._max = value
    return this
  }

  /** 默认值。 */
  get defaultValue() {
    return this._default
  }
}

/**
 * 最小 object schema。
 *
 * schemastery 的 `Schema.object(fieldMap)` 直接吃字段表，且产物可调用——
 * 调用后得到默认配置对象。这里保持同样的两个行为，宿主与测试按同一口径取值。
 */
class MiniObject extends MiniField {
  /**
   * @param {Record<string, MiniField>} [fieldMap] - 字段表。
   */
  constructor(fieldMap = {}) {
    super('object', {})
    /** @type {Record<string, MiniField>} */
    const fields = { ...fieldMap }
    const callable = function callableConfig() {
      /** @type {Record<string, unknown>} */
      const out = {}
      for (const [key, field] of Object.entries(fields)) {
        if (field?.defaultValue !== undefined) out[key] = field.defaultValue
      }
      return out
    }
    Object.setPrototypeOf(callable, MiniObject.prototype)
    callable._fields = fields
    return callable
  }

  /**
   * 取字段表。
   * @returns {Record<string, MiniField>} 字段表。
   */
  fields() {
    return this._fields ?? {}
  }

  /** 默认值映射。 */
  get defaultValue() {
    /** @type {Record<string, unknown>} */
    const out = {}
    for (const [key, field] of Object.entries(this.fields())) {
      if (field?.defaultValue !== undefined) out[key] = field.defaultValue
    }
    return out
  }
}

/** 最小 schema 工厂。 */
const MiniSchema = {
  string: (options = {}) => new MiniField('string', options),
  number: (options = {}) => new MiniField('number', options),
  natural: (options = {}) => new MiniField('natural', options),
  boolean: (options = {}) => new MiniField('boolean', options),
  array: (options = {}) => new MiniField('array', options),
  union: (options = {}) => new MiniField('union', options),
  object: (fieldMap = {}) => new MiniObject(fieldMap),
}

/**
 * 取 schema 工厂。
 *
 * 宿主里拿到真的 schemastery；纯 Node 里退回最小实现。
 *
 * @returns {{ Schema: object, isNative: boolean }} schema 工厂与是否原生。
 */
export function resolveSchema() {
  const native = tryLoadSchema()
  if (native !== null) return { Schema: native, isNative: true }
  return { Schema: MiniSchema, isNative: false }
}

/**
 * 把字段标成可由设置页直接编辑。
 *
 * 只有 `.volatile()` 字段会被配置表单提供；旧版 schemastery 没有这个方法，
 * 那里字段退回普通字段，只能通过 cordis.patch.yml 修改。
 *
 * @param {object} field - 字段 schema。
 * @returns 字段 schema。
 */
export function live(field) {
  return typeof field.volatile === 'function' ? field.volatile() : field
}

/**
 * 可选的权威站点目录。
 *
 * `site` 是写进配置、用于拼 `site:` 限定的值（主机名，或主机名+路径）；
 * `name` 是界面上显示的中文名。
 *
 * 注意嵌套关系：`chinatax.gov.cn` 覆盖 `jiangsu.chinatax.gov.cn`，
 * 后者又覆盖南京市局的 `/col/col8424` 路径。多选时由 `collapseNestedSites`
 * 去掉被覆盖的窄项。
 */
export const SITE_CATALOG = [
  { site: 'gov.cn', name: '中国政府网', tier: '国务院' },
  { site: 'people.com.cn', name: '人民日报／人民网', tier: '中央党报' },
  { site: 'news.cn', name: '新华网', tier: '中央通讯社' },
  { site: 'mof.gov.cn', name: '财政部', tier: '国务院组成部门' },
  { site: 'ndrc.gov.cn', name: '国家发展改革委', tier: '国务院组成部门' },
  { site: 'stats.gov.cn', name: '国家统计局', tier: '国务院组成部门' },
  { site: 'chinatax.gov.cn', name: '国家税务总局', tier: '国务院直属机构' },
  { site: 'jiangsu.chinatax.gov.cn', name: '国家税务总局江苏省税务局', tier: '省级税务' },
  {
    site: 'jiangsu.chinatax.gov.cn/col/col8424',
    name: '国家税务总局江苏省南京市税务局',
    tier: '市级税务',
    note: '南京市局无独立子域名，门户在省局域名下的 /col/col8424 路径。若搜索引擎忽略路径限定，结果会包含江苏全省页面。',
  },
  { site: 'jiangsu.gov.cn', name: '江苏省人民政府', tier: '省级政府' },
  { site: 'nanjing.gov.cn', name: '南京市人民政府', tier: '市级政府' },
]

/** 可选站点值（配置里存的就是这些字符串）。 */
export const SITE_OPTIONS = SITE_CATALOG.map((entry) => entry.site)

/**
 * 按站点值查中文名。
 * @param {string} site - 站点值。
 * @returns {string | undefined} 中文名。
 */
export function siteName(site) {
  return SITE_CATALOG.find((entry) => entry.site === site)?.name
}
