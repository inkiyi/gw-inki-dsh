/**
 * 排查个别站点的正文可达性。
 * 用法：node scripts/probe-site.mjs <indexUrl> [关键词过滤]
 */

import { extractArticle } from '../lib/sources.mjs'

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36',
  'Accept-Language': 'zh-CN,zh;q=0.9',
}

/**
 * 取文本。
 * @param {string} url - 地址。
 * @returns {Promise<{ status: number, text: string }>} 结果。
 */
async function getText(url) {
  const response = await fetch(url, { headers: HEADERS, redirect: 'follow', signal: AbortSignal.timeout(25000) })
  const buffer = Buffer.from(await response.arrayBuffer())
  const sniff = buffer.subarray(0, 2000).toString('latin1')
  const charset = (/charset\s*=\s*["']?([\w-]+)/iu.exec(sniff)?.[1] ?? 'utf-8').toLowerCase()
  const text = charset.startsWith('gb') ? new TextDecoder('gb18030').decode(buffer) : new TextDecoder('utf-8').decode(buffer)
  return { status: response.status, text, finalUrl: response.url, bytes: buffer.length }
}

const indexUrl = process.argv[2]
if (indexUrl === undefined) {
  console.error('用法：node scripts/probe-site.mjs <indexUrl>')
  process.exit(1)
}

const home = await getText(indexUrl)
console.log(`索引页 ${indexUrl}\n  HTTP ${home.status}  ${(home.bytes / 1024).toFixed(0)} KB\n`)

const hrefs = [...home.text.matchAll(/href\s*=\s*["']([^"'#]+)["']/giu)].map((m) => m[1])
const homeHost = new URL(home.finalUrl ?? indexUrl).hostname
const candidates = []
for (const raw of hrefs) {
  let url
  try {
    url = new URL(raw, home.finalUrl ?? indexUrl)
  } catch {
    continue
  }
  if (!url.hostname.endsWith(homeHost.replace(/^www\./u, ''))) continue
  if (!/(\/art|content|xxgk|\/col\/|\.s?html?$)/iu.test(url.pathname)) continue
  if (candidates.includes(url.href)) continue
  candidates.push(url.href)
  if (candidates.length >= 5) break
}

console.log(`候选正文页 ${candidates.length} 条：`)
for (const url of candidates) {
  try {
    const page = await getText(url)
    const article = extractArticle(page.text)
    const flag = article.text.length > 400 ? '✓' : (article.text.length > 100 ? '△' : '✗')
    console.log(`\n  ${flag} [${page.status}] 容器=${article.container ?? '未命中'}  正文=${article.text.length}字`)
    console.log(`     ${url}`)
    if (article.text.length > 0) console.log(`     样本：${article.text.slice(0, 90).replace(/\s+/gu, ' ')}`)
  } catch (error) {
    console.log(`\n  ✗ FAIL ${url} — ${error.message}`)
  }
}
