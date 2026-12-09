/**
 * 逐个站点抓取体检。
 *
 * 对目录里的每个站点：
 * 1. 取首页，记录状态码、字节数、字符集；
 * 2. 从首页捞出同站点的正文类链接（art/col/content 等）；
 * 3. 抽两条真实内容页用插件自己的 `extractArticle` 跑一遍，
 *    看正文容器是否命中、抽出多少字。
 *
 * 直接用 Node 原生 fetch——不依赖搜索服务，测的是"能不能抓到、抓得干不干净"。
 *
 * 运行：node scripts/check-sites.mjs
 */

import { SITE_CATALOG } from '../lib/schema.mjs'
import { extractArticle } from '../lib/sources.mjs'

/** 伪装成普通浏览器，避免个别站点直接拒掉无 UA 的请求。 */
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
}

/**
 * 带超时地取一个地址。
 * @param {string} url - 地址。
 * @param {number} [timeoutMs] - 超时。
 * @returns {Promise<{ ok: boolean, status: number, text: string, bytes: number, error?: string, finalUrl?: string }>} 结果。
 */
async function getText(url, timeoutMs = 20000) {
  try {
    const response = await fetch(url, {
      headers: HEADERS,
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
    })
    const buffer = Buffer.from(await response.arrayBuffer())
    // 先看 charset 声明，GBK 站点按 gbk 解码，否则按 utf-8。
    const sniff = buffer.subarray(0, 2000).toString('latin1')
    const charsetMatch = /charset\s*=\s*["']?([\w-]+)/iu.exec(sniff)
    const charset = (charsetMatch?.[1] ?? 'utf-8').toLowerCase()
    let text
    try {
      text = charset === 'gb2312' || charset === 'gbk' || charset === 'gb18030'
        ? new TextDecoder('gb18030').decode(buffer)
        : new TextDecoder('utf-8').decode(buffer)
    } catch {
      text = buffer.toString('utf8')
    }
    return {
      ok: response.ok,
      status: response.status,
      text,
      bytes: buffer.length,
      charset,
      finalUrl: response.url,
    }
  } catch (error) {
    return {
      ok: false,
      status: 0,
      text: '',
      bytes: 0,
      charset: '',
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

/**
 * 从首页里挑出同站点的正文候选链接。
 * @param {string} html - 首页 HTML。
 * @param {string} baseUrl - 首页地址。
 * @param {string} host - 站点主机。
 * @param {number} [limit] - 最多取几条。
 * @returns {string[]} 候选地址。
 */
function pickArticleLinks(html, baseUrl, host, limit = 2) {
  const hrefs = [...html.matchAll(/href\s*=\s*["']([^"'#]+)["']/giu)].map((m) => m[1])
  /** @type {string[]} */
  const out = []
  const seen = new Set()
  for (const raw of hrefs) {
    let url
    try {
      url = new URL(raw, baseUrl)
    } catch {
      continue
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') continue
    if (!url.hostname.toLowerCase().endsWith(host.split('/')[0].replace(/^www\./u, ''))) continue
    // 正文页特征：art/col/content/detail/xx.html
    if (!/(\/(art|col|content|detail|tzgg|xxgk)\b|\.s?html?$)/iu.test(url.pathname)) continue
    if (url.pathname === '/' || url.pathname.length < 6) continue
    const key = url.href
    if (seen.has(key)) continue
    seen.add(key)
    out.push(key)
    if (out.length >= limit) break
  }
  return out
}

/**
 * 各站点的权威首页地址。
 *
 * 注意：`site` 值（用于 `site:` 检索限定）不一定是可解析的主机名——
 * 比如站点值写 `gov.cn`，可访问的主机是 `www.gov.cn`。
 * 所以这里显式列出真实首页，而不是拿 `site` 拼 URL。
 */
const HOME_URLS = {
  'gov.cn': 'https://www.gov.cn/',
  'people.com.cn': 'https://www.people.com.cn/',
  'news.cn': 'https://www.news.cn/',
  'mof.gov.cn': 'https://www.mof.gov.cn/',
  'ndrc.gov.cn': 'https://www.ndrc.gov.cn/',
  'stats.gov.cn': 'https://www.stats.gov.cn/',
  'chinatax.gov.cn': 'https://www.chinatax.gov.cn/',
  'jiangsu.chinatax.gov.cn': 'https://jiangsu.chinatax.gov.cn/',
  'jiangsu.chinatax.gov.cn/col/col8424': 'https://jiangsu.chinatax.gov.cn/col/col8424/',
  'jiangsu.gov.cn': 'https://www.jiangsu.gov.cn/',
  // 根地址是 JS 设备跳转壳（642 字节），PC 端真实首页在 /index.html。
  'nanjing.gov.cn': 'https://www.nanjing.gov.cn/index.html',
}

/** 统计结果。 */
const report = []

for (const entry of SITE_CATALOG) {
  const homeUrl = HOME_URLS[entry.site] ?? `https://${entry.site}/`

  const home = await getText(homeUrl)
  const row = {
    name: entry.name,
    site: entry.site,
    homeStatus: home.status,
    homeBytes: home.bytes,
    charset: home.charset,
    homeError: home.error,
    links: [],
  }

  if (home.ok) {
    const host = new URL(home.finalUrl ?? homeUrl).hostname
    const candidates = pickArticleLinks(home.text, home.finalUrl ?? homeUrl, host, 2)
    for (const link of candidates) {
      const page = await getText(link)
      const article = page.ok ? extractArticle(page.text) : { text: '', container: null }
      row.links.push({
        url: link,
        status: page.status,
        bytes: page.bytes,
        container: article.container,
        textLength: article.text.length,
        sample: article.text.slice(0, 60).replace(/\s+/gu, ' '),
      })
    }
  }
  report.push(row)
}

// 打印
for (const row of report) {
  const head = `${row.name}  (${row.site})`
  console.log(`\n${'='.repeat(70)}\n${head}`)
  if (row.homeError !== undefined) {
    console.log(`  首页失败：${row.homeError}`)
    continue
  }
  console.log(`  首页 HTTP ${row.homeStatus}  ${(row.homeBytes / 1024).toFixed(0)} KB  charset=${row.charset}`)
  if (row.links.length === 0) {
    console.log('  ⚠ 首页未找到可测的正文链接')
    continue
  }
  for (const link of row.links) {
    const container = link.container ?? '未命中'
    const flag = link.textLength > 400 ? '✓' : (link.textLength > 100 ? '△' : '✗')
    console.log(`  ${flag} [${link.status}] 容器=${container}  正文=${link.textLength}字`)
    console.log(`     ${link.url}`)
    if (link.textLength > 0) console.log(`     样本：${link.sample}`)
  }
}

// 汇总
const ok = report.filter((r) => r.links.some((l) => l.textLength > 400)).length
const weak = report.filter((r) => r.links.length > 0 && r.links.every((l) => l.textLength <= 400) && r.links.some((l) => l.textLength > 0)).length
const fail = report.filter((r) => r.homeError !== undefined || r.links.length === 0 || r.links.every((l) => l.textLength === 0)).length
console.log(`\n${'='.repeat(70)}`)
console.log(`汇总：正常 ${ok} / 偏弱 ${weak} / 失败 ${fail}  （共 ${report.length}）`)
for (const r of report) {
  const best = Math.max(0, ...r.links.map((l) => l.textLength))
  const mark = best > 400 ? '✓' : (best > 100 ? '△' : '✗')
  console.log(`  ${mark} ${String(best).padStart(6)}字  ${r.site}`)
}
