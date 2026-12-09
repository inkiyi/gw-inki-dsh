/**
 * 权威公文来源定向：把「找国务院/人民日报/各级政府的总结、计划、专报」翻译成
 * 可执行的检索式与站点白名单。
 *
 * 本模块只负责"去哪找、怎么搜"——构造检索 query、筛掉非权威域名。
 * 真正的搜索与抓取由插件注册的工具调用 DSH 的 web 服务完成。
 */

/**
 * 权威来源登记表。`host` 用于结果筛选，`site` 用于拼 `site:` 限定式。
 */
export const AUTHORITATIVE_SOURCES = [
  {
    id: 'gov-cn',
    name: '中国政府网',
    host: 'www.gov.cn',
    site: 'gov.cn',
    tier: '国务院',
    note: '国务院文件、国务院常务会议、年度《政府工作报告》、各部门政策文件',
    docTypes: ['计划', '总结', '专报', '报告', '通知', '意见'],
  },
  {
    id: 'people-daily',
    name: '人民日报／人民网',
    host: 'www.people.com.cn',
    site: 'people.com.cn',
    tier: '中央党报',
    note: '党报评论、典型经验报道、各级党委政府做法通稿',
    docTypes: ['总结', '经验', '报道', '评论'],
  },
  {
    id: 'xinhua',
    name: '新华网',
    host: 'www.news.cn',
    site: 'news.cn',
    tier: '中央通讯社',
    note: '国务院政策发布、年度成就报道',
    docTypes: ['总结', '报告', '报道'],
  },
  {
    id: 'mof',
    name: '财政部',
    host: 'www.mof.gov.cn',
    site: 'mof.gov.cn',
    tier: '国务院组成部门',
    note: '财政预算执行情况报告、年度预算报告、财会总结',
    docTypes: ['报告', '总结', '计划'],
  },
  {
    id: 'ndrc',
    name: '国家发展改革委',
    host: 'www.ndrc.gov.cn',
    site: 'ndrc.gov.cn',
    tier: '国务院组成部门',
    note: '年度国民经济和社会发展计划报告、专项规划、形势研判',
    docTypes: ['计划', '总结', '报告', '规划'],
  },
  {
    id: 'stats',
    name: '国家统计局',
    host: 'www.stats.gov.cn',
    site: 'stats.gov.cn',
    tier: '国务院组成部门',
    note: '国民经济和社会发展统计公报、年度统计分析',
    docTypes: ['公报', '总结', '报告'],
  },
  {
    id: 'gov-workreport',
    name: '中国政府网·政府工作报告',
    host: 'www.gov.cn',
    site: 'gov.cn',
    tier: '国务院',
    note: '《政府工作报告》全文，历年文本是总结与计划的顶级范本',
    docTypes: ['计划', '报告'],
    specialQuery: '"政府工作报告" 全文',
  },
  {
    id: 'gov-zcfu',
    name: '国务院政策文件库',
    host: 'www.gov.cn',
    site: 'gov.cn',
    tier: '国务院',
    note: '国务院令、国务院文件、国务院函',
    docTypes: ['通知', '意见', '命令'],
    specialQuery: '国务院令 国务院文件 全文',
  },
  {
    id: 'chinatax',
    name: '国家税务总局',
    host: 'www.chinatax.gov.cn',
    site: 'chinatax.gov.cn',
    tier: '国务院直属机构',
    note: '税收政策文件、年度税务工作总结、纳税服务与征管改革典型经验',
    docTypes: ['通知', '公告', '意见', '总结', '报告'],
  },
  {
    id: 'chinatax-jiangsu',
    name: '国家税务总局江苏省税务局',
    host: 'jiangsu.chinatax.gov.cn',
    site: 'jiangsu.chinatax.gov.cn',
    tier: '省级税务',
    note: '江苏省税务局政策文件、年度工作总结、征管服务经验',
    docTypes: ['通知', '公告', '总结', '报告'],
  },
  {
    id: 'chinatax-nanjing',
    name: '国家税务总局江苏省南京市税务局',
    host: 'jiangsu.chinatax.gov.cn',
    site: 'jiangsu.chinatax.gov.cn/col/col8424',
    tier: '市级税务',
    note: '南京市税务局信息公开与工作动态（门户位于省局域名下的 /col/col8424 路径）',
    docTypes: ['通知', '公告', '总结', '报告'],
  },
  {
    id: 'jiangsu-gov',
    name: '江苏省人民政府',
    host: 'www.jiangsu.gov.cn',
    site: 'jiangsu.gov.cn',
    tier: '省级政府',
    note: '省政府及办公厅文件、省政府工作报告、年度统计公报',
    docTypes: ['通知', '意见', '报告', '总结', '计划'],
  },
  {
    id: 'nanjing-gov',
    name: '南京市人民政府',
    host: 'www.nanjing.gov.cn',
    site: 'nanjing.gov.cn',
    tier: '市级政府',
    note: '市政府及办公厅文件、市政府工作报告、政府信息公开年度报告',
    docTypes: ['通知', '意见', '报告', '总结', '计划'],
  },
]

/** 明显不是权威公文的域名关键词，用于过滤搜索噪音。 */
const NOISE_PATTERNS = [
  /baidu\.com/iu, /so\.com/iu, /sogou\.com/iu, /bing\.com/iu,
  /zhihu\.com/iu, /weibo\.com/iu, /douyin\.com/iu, /xiaohongshu\.com/iu,
  /csdn\.net/iu, /jianshu\.com/iu, /cnblogs\.com/iu, /51cto\.com/iu,
  /wenku\.baidu\.com/iu, /docin\.com/iu, /doc88\.com/iu, /book118\.com/iu,
  /taobao\.com/iu, /jd\.com/iu, /amazon\./iu, /facebook\.com/iu, /twitter\.com/iu,
  /youtube\.com/iu, /pinterest\./iu, /quora\.com/iu, /medium\.com/iu,
]

/**
 * 判断一个 URL 是否来自权威政务来源。
 * @param {string} url - 待判断的 URL。
 * @returns {boolean} 权威来源返回 true。
 */
export function isAuthoritativeUrl(url) {
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    return false
  }
  const host = parsed.hostname.toLowerCase()
  if (NOISE_PATTERNS.some((re) => re.test(host))) return false

  /**
   * 主机是否落在某个域下（含该域本身）。
   * @param {string} domain - 域名。
   * @returns {boolean} 命中返回 true。
   */
  const under = (domain) => host === domain || host.endsWith(`.${domain}`)

  // 政务、事业域名：注意要能命中**裸域名**（gov.cn 本身不带前导点）。
  if (under('gov.cn') || under('gov') || under('org.cn')) return true
  // 中央党报与通讯社。
  if (under('people.com.cn') || under('news.cn') || under('xinhuanet.com')) return true
  return false
}

/**
 * 从搜索结果里筛出权威来源。
 * @param {Array<{ url: string, title?: string, snippet?: string }>} sources - 搜索结果。
 * @returns {Array<{ url: string, title?: string, snippet?: string }>} 过滤后的结果。
 */
export function filterAuthoritative(sources) {
  return sources.filter((s) => isAuthoritativeUrl(s.url))
}

/**
 * 判断宽站点是否覆盖窄站点。
 *
 * 两种覆盖：
 * - 子域覆盖：`chinatax.gov.cn` 覆盖 `jiangsu.chinatax.gov.cn`
 * - 路径覆盖：`jiangsu.chinatax.gov.cn` 覆盖 `jiangsu.chinatax.gov.cn/col/col8424`
 *
 * @param {string} broader - 较宽的站点。
 * @param {string} narrower - 较窄的站点。
 * @returns {boolean} 覆盖返回 true。
 */
function siteCovers(broader, narrower) {
  if (broader === narrower) return false
  const [bHost, ...bRest] = broader.split('/')
  const [nHost, ...nRest] = narrower.split('/')
  const bPath = bRest.length > 0 ? `/${bRest.join('/')}` : ''
  const nPath = nRest.length > 0 ? `/${nRest.join('/')}` : ''

  // 宽站点带路径：必须同主机，且路径是前缀。
  if (bPath.length > 0) {
    if (nHost !== bHost) return false
    return nPath === bPath || nPath.startsWith(`${bPath}/`)
  }
  // 宽站点只是主机：同主机或它的子域都算被覆盖。
  return nHost === bHost || nHost.endsWith(`.${bHost}`)
}

/**
 * 去掉被更宽站点覆盖的窄站点。
 *
 * 三个税务站点是嵌套的（全国 ⊃ 江苏省 ⊃ 南京市）。
 * 用户同时勾选时，只保留最宽的那个即可——`site:chinatax.gov.cn`
 * 本来就包含江苏与南京的页面，再并列会让检索式冗长且无增益。
 *
 * @param {string[]} sites - 归一化后的站点列表。
 * @returns {string[]} 去冗余后的站点列表。
 */
export function collapseNestedSites(sites) {
  const unique = [...new Set(sites.filter((s) => typeof s === 'string' && s.length > 0))]
  return unique.filter((candidate) => !unique.some((other) => siteCovers(other, candidate)))
}

/**
 * 判断一个 URL 是否落在某个站点限定内。
 *
 * 站点带路径时要求同主机且路径命中（南京市税务局靠这个区分）；
 * 站点只是主机时，该主机及其子域都算命中。
 *
 * @param {string} url - 页面地址。
 * @param {string} site - 站点限定（主机，或主机+路径）。
 * @returns {boolean} 命中返回 true。
 */
export function matchesSite(url, site) {
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    return false
  }
  const host = parsed.hostname.toLowerCase()
  const path = parsed.pathname.toLowerCase()

  const [sHost, ...sRest] = site.toLowerCase().split('/')
  const sPath = sRest.length > 0 ? `/${sRest.join('/')}` : ''

  if (sPath.length > 0) {
    if (host !== sHost && !host.endsWith(`.${sHost}`)) return false
    return path === sPath || path.startsWith(`${sPath}/`)
  }
  return host === sHost || host.endsWith(`.${sHost}`)
}

/**
 * 按所选站点过滤结果。
 *
 * `site:` 只是搜索服务的查询提示，它可能仍返回其他政务域名。
 * 用户既然明确勾了站点，结果就该落在这些站点内，否则"选择站点"没有意义。
 * 传空数组表示不限定，原样返回。
 *
 * @param {Array<{ url: string }>} sources - 搜索结果。
 * @param {string[]} sites - 站点限定（调用方应已做嵌套去冗余）。
 * @returns {Array<{ url: string }>} 落在限定内的结果。
 */
export function filterBySites(sources, sites) {
  if (!Array.isArray(sites) || sites.length === 0) return sources
  return sources.filter((source) => sites.some((site) => matchesSite(source.url, site)))
}

/**
 * 找页面里的 JS 跳转目标。
 *
 * 不少政务站点的根地址是个几百字节的"设备跳转壳"，用一小段 script 把
 * PC 端送到 /index.html、移动端送到 /zgnjsjb/index.html。HTTP 抓取不会执行
 * JS，于是只会拿到壳本身。识别出来就能跟一次。
 *
 * 只在页面**很短**时才认，避免把正常长页面里的脚本误当跳转。
 *
 * @param {string} html - 页面 HTML。
 * @param {string} baseUrl - 该页面的地址，用于解析相对路径。
 * @returns {string | null} 绝对跳转地址，没识别到返回 null。
 */
export function findJsRedirectTarget(html, baseUrl) {
  if (typeof html !== 'string' || html.length === 0) return null
  // 正常内容页动辄几十 KB；只有壳才这么短。
  if (html.length > 4000) return null

  const patterns = [
    /var\s+pc\s*=\s*["']([^"']+)["']/u,
    /window\.location(?:\.href)?\s*=\s*["']([^"']+)["']/u,
    /location\.replace\(\s*["']([^"']+)["']\s*\)/u,
    /<meta[^>]+http-equiv\s*=\s*["']?refresh["']?[^>]+content\s*=\s*["'][^"']*url=([^"'>\s]+)/iu,
  ]
  for (const pattern of patterns) {
    const match = pattern.exec(html)
    if (match === null || match[1] === undefined) continue
    const raw = match[1].trim()
    if (raw.length === 0 || raw.startsWith('#') || raw.startsWith('javascript:')) continue
    try {
      return new URL(raw, baseUrl).href
    } catch {
      continue
    }
  }
  return null
}

/**
 * 构造检索式。
 *
 * 组合逻辑：`{site限定} {文种词} {主题词} {年份}`。文种词与主题词之间用空格，
 * 由搜索引擎自行处理；加上 site 限定把结果压到政务站点。
 *
 * @param {object} options - 检索选项。
 * @param {string} [options.topic] - 主题，如"营商环境"。
 * @param {string} [options.docType] - 文种，如"工作总结"。
 * @param {string} [options.year] - 年份，如"2025"。
 * @param {string[]} [options.sites] - 限定站点（site 片段）。
 * @param {boolean} [options.broaden] - 放宽站点限定，用多站 OR 检索。
 * @returns {string} 检索式。
 */
export function buildSearchQuery(options = {}) {
  const topic = (options.topic ?? '').trim()
  const docType = (options.docType ?? '').trim()
  const year = (options.year ?? '').trim()

  /** @type {string[]} */
  const parts = []

  if (options.broaden === true || (options.sites ?? []).length === 0) {
    parts.push('(site:gov.cn OR site:people.com.cn OR site:news.cn)')
  } else {
    // 嵌套站点先去冗余，避免 (site:chinatax.gov.cn OR site:jiangsu.chinatax.gov.cn) 这类重复。
    const sitePart = collapseNestedSites(options.sites ?? []).map((s) => `site:${s}`).join(' OR ')
    parts.push(`(${sitePart})`)
  }

  if (docType.length > 0) parts.push(`"${docType}"`)
  if (topic.length > 0) parts.push(topic)
  if (year.length > 0) parts.push(year)

  return parts.join(' ').trim()
}

/**
 * 生成一组互补的检索式，覆盖不同切入角度。
 *
 * 单条检索常常只命中标题，搜不到正文里的总结与专报；换角度搜（如加上"以来"
 * "工作"等正文特征词）能显著提高召回。
 *
 * @param {object} options - 检索选项。
 * @returns {Array<{ label: string, query: string }>} 检索式列表。
 */
export function buildQuerySet(options = {}) {
  const topic = (options.topic ?? '').trim()
  const docType = (options.docType ?? '').trim()
  const year = (options.year ?? '').trim()
  const sites = options.sites ?? []

  /** @type {Array<{ label: string, query: string }>} */
  const queries = []

  queries.push({ label: '主检索', query: buildSearchQuery({ ...options, sites }) })

  if (docType.length > 0 && topic.length > 0) {
    queries.push({
      label: '正文特征词',
      query: buildSearchQuery({ ...options, sites, docType: '', topic: `${topic} 工作 ${docType}` }),
    })
    queries.push({
      label: '站点全站',
      query: buildSearchQuery({ ...options, sites: [], broaden: true, docType, topic }),
    })
  }

  if (docType.length > 0) {
    queries.push({
      label: '文种专检',
      query: buildSearchQuery({ ...options, sites, docType: `${docType} 全文`, topic }),
    })
  }

  if (year.length > 0 && topic.length > 0) {
    queries.push({
      label: '年份限定',
      query: buildSearchQuery({ ...options, sites, docType, topic: `${topic} ${year}` }),
    })
  }

  // 去重并限制条数，避免无谓的网络开销。
  const seen = new Set()
  return queries.filter((q) => {
    if (q.query.length === 0 || seen.has(q.query)) return false
    seen.add(q.query)
    return true
  }).slice(0, 4)
}

/**
 * 依据文种推荐最可能出稿的来源。
 * @param {string} docType - 文种名，如"工作总结"。
 * @returns {Array<{ id: string, name: string, site: string, tier: string, note: string }>} 推荐来源。
 */
export function recommendSources(docType = '') {
  const type = docType.trim()
  /** @type {Array<{ id: string, name: string, site: string, tier: string, note: string }>} */
  const out = []
  for (const source of AUTHORITATIVE_SOURCES) {
    if (type.length === 0 || source.docTypes.some((t) => type.includes(t) || t.includes(type))) {
      out.push({
        id: source.id,
        name: source.name,
        site: source.site,
        tier: source.tier,
        note: source.note,
      })
    }
  }
  if (out.length === 0) {
    for (const source of AUTHORITATIVE_SOURCES.slice(0, 4)) {
      out.push({ id: source.id, name: source.name, site: source.site, tier: source.tier, note: source.note })
    }
  }
  return out
}

/**
 * 从 HTML 粗提取正文，剥掉脚本与样式。
 * @param {string} html - HTML 文本。
 * @returns {string} 纯文本。
 */
export function htmlToText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/giu, '')
    .replace(/<style[\s\S]*?<\/style>/giu, '')
    .replace(/<!--[\s\S]*?-->/gu, '')
    .replace(/<\/(p|div|br|tr|h[1-6]|li)>/giu, '\n')
    .replace(/<br\s*\/?>/giu, '\n')
    .replace(/<[^>]+>/gu, '')
    .replace(/&nbsp;/gu, ' ')
    .replace(/&amp;/gu, '&')
    .replace(/&lt;/gu, '<')
    .replace(/&gt;/gu, '>')
    .replace(/&quot;/gu, '"')
    .replace(/&#(\d+);/gu, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/[ \t]{2,}/gu, ' ')
    .replace(/\n{3,}/gu, '\n\n')
    .trim()
}

/**
 * 找出 HTML 里最可能是正文的区块。
 *
 * 政务网站的正文通常落在 `TRS_Editor`、`Zoom`、`article`、`content` 这类容器里，
 * 优先取这些容器的内容；找不到就退回整页去标签文本。
 *
 * @param {string} html - HTML 文本。
 * @returns {{ text: string, container: string | null }} 正文与命中的容器名。
 */
export function extractArticle(html) {
  const candidates = [
    'TRS_Editor', 'TRS_UEDITOR', 'zoom', 'Zoom', 'article', 'article-content',
    'content', 'content_main', 'con_txt', 'text', 'detail', 'main-content', 'view',
  ]

  // 先按标签名找到所有可能承载正文的元素，再按候选容器名打分。
  // 不用一条巨型正则：属性顺序、引号种类、嵌套深度都会让巨型正则失配。
  const elements = findElementsByName(html)

  for (const name of candidates) {
    // 容器名里可能含下划线（`TRS_Editor`），不能用 `\b` 做边界——`_` 属于单词字符。
    const boundary = '(?<![A-Za-z0-9_])' + escapeRegExp(name) + '(?![A-Za-z0-9_])'
    const re = new RegExp(boundary, 'iu')
    for (const element of elements) {
      if (!re.test(element.attributes)) continue
      const text = htmlToText(element.inner)
      // 20 字是"这确实是一段正文"的下限；低于此多为导航块、面包屑或空壳容器。
      if (text.length > 20) return { text, container: name }
    }
  }
  return { text: htmlToText(html), container: null }
}

/**
 * 找出 HTML 里所有 div/section/td 元素及其属性与内部原始 HTML。
 *
 * 用开闭标签配对扫描，正确处理嵌套：对每个开标签，找到与之匹配的闭标签，
 * 取两者之间的内容。同名标签按出现顺序配对。
 *
 * @param {string} html - HTML 文本。
 * @returns {Array<{ attributes: string, inner: string }>} 元素列表。
 */
function findElementsByName(html) {
  /** @type {Array<{ attributes: string, inner: string }>} */
  const elements = []
  const tagRe = /<(\/?)(div|section|td|article)\b([^>]*)>/giu

  /** @type {Array<{ name: string, attributes: string, start: number }>} */
  const stack = []

  let match
  while ((match = tagRe.exec(html)) !== null) {
    const closing = match[1] === '/'
    const name = match[2].toLowerCase()
    const attributes = match[3] ?? ''

    if (!closing) {
      stack.push({ name, attributes, start: match.index + match[0].length })
      continue
    }
    // 找到最近一个同名开标签
    let openIndex = -1
    for (let i = stack.length - 1; i >= 0; i--) {
      if (stack[i].name === name) {
        openIndex = i
        break
      }
    }
    if (openIndex === -1) continue
    const open = stack[openIndex]
    const inner = html.slice(open.start, match.index)
    stack.length = openIndex
    elements.push({ attributes: open.attributes, inner })
  }

  // 元素按开标签出现顺序返回，便于按候选名稳定取第一个匹配项。
  elements.reverse()
  return elements
}

/**
 * 转义正则元字符。
 * @param {string} text - 原字符串。
 * @returns {string} 可安全用于正则的字面量。
 */
function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
}
