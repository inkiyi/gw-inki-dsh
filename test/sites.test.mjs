/**
 * 权威站点目录测试：新增的税务三级与省市两级政府站点。
 * 运行：node test/sites.test.mjs
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { apply } from '../index.js'
import { normalizeSites } from '../lib/config.mjs'
import { SITE_CATALOG, SITE_OPTIONS } from '../lib/schema.mjs'
import {
  AUTHORITATIVE_SOURCES,
  buildSearchQuery,
  collapseNestedSites,
  filterBySites,
  findJsRedirectTarget,
  isAuthoritativeUrl,
  matchesSite,
} from '../lib/sources.mjs'

/** 新增的五个站点。 */
const NEW_SITES = [
  { site: 'chinatax.gov.cn', name: '国家税务总局' },
  { site: 'jiangsu.chinatax.gov.cn', name: '国家税务总局江苏省税务局' },
  { site: 'jiangsu.chinatax.gov.cn/col/col8424', name: '国家税务总局江苏省南京市税务局' },
  { site: 'jiangsu.gov.cn', name: '江苏省人民政府' },
  { site: 'nanjing.gov.cn', name: '南京市人民政府' },
]

test('站点目录包含新增的五个站点，且都带中文名', () => {
  for (const expected of NEW_SITES) {
    const found = SITE_CATALOG.find((entry) => entry.site === expected.site)
    assert.ok(found !== undefined, `缺少站点 ${expected.site}`)
    assert.equal(found.name, expected.name)
    assert.ok(typeof found.tier === 'string' && found.tier.length > 0)
  }
  // 原有站点保持不动
  for (const site of ['gov.cn', 'people.com.cn', 'news.cn', 'mof.gov.cn', 'ndrc.gov.cn', 'stats.gov.cn']) {
    assert.ok(SITE_OPTIONS.includes(site), `原有站点 ${site} 丢失`)
  }
  assert.equal(SITE_OPTIONS.length, SITE_CATALOG.length)
})

test('站点目录中的每个值都能通过权威域名判定', () => {
  for (const entry of SITE_CATALOG) {
    const host = entry.site.split('/')[0]
    assert.equal(isAuthoritativeUrl(`https://${host}/a/b.htm`), true, `${entry.site} 应判为权威`)
  }
})

test('normalizeSites 保留路径段（南京市税务局靠路径区分）', () => {
  assert.deepEqual(
    normalizeSites(['https://Jiangsu.Chinatax.Gov.CN/col/col8424/', 'ChinaTax.gov.cn']),
    ['jiangsu.chinatax.gov.cn/col/col8424', 'chinatax.gov.cn'],
  )
  // 纯主机不受影响
  assert.deepEqual(normalizeSites(['https://www.nanjing.gov.cn/']), ['www.nanjing.gov.cn'])
})

test('税务三级嵌套：同时勾选时只保留最宽的一级', () => {
  const all = ['chinatax.gov.cn', 'jiangsu.chinatax.gov.cn', 'jiangsu.chinatax.gov.cn/col/col8424']
  assert.deepEqual(collapseNestedSites(all), ['chinatax.gov.cn'])

  // 只选窄项时必须保留，否则会把整省结果当成本市结果
  assert.deepEqual(collapseNestedSites(['jiangsu.chinatax.gov.cn']), ['jiangsu.chinatax.gov.cn'])
  assert.deepEqual(collapseNestedSites(['jiangsu.chinatax.gov.cn/col/col8424']), ['jiangsu.chinatax.gov.cn/col/col8424'])

  // 省 + 市 -> 只留省
  assert.deepEqual(
    collapseNestedSites(['jiangsu.chinatax.gov.cn', 'jiangsu.chinatax.gov.cn/col/col8424']),
    ['jiangsu.chinatax.gov.cn'],
  )
})

test('互不包含的站点全部保留', () => {
  const independent = ['chinatax.gov.cn', 'mof.gov.cn', 'nanjing.gov.cn']
  assert.deepEqual(collapseNestedSites(independent), independent)
})

test('gov.cn 覆盖其子域（site:gov.cn 本就包含所有政务站点）', () => {
  // 这是站点限定的语义事实，不是缺陷：选了中国政府网就等于选了全政务域。
  assert.deepEqual(collapseNestedSites(['gov.cn', 'jiangsu.gov.cn']), ['gov.cn'])
  assert.deepEqual(collapseNestedSites(['gov.cn', 'nanjing.gov.cn']), ['gov.cn'])
  // 但不同顶级域之间不互相覆盖
  assert.deepEqual(collapseNestedSites(['gov.cn', 'people.com.cn']), ['gov.cn', 'people.com.cn'])
})

test('检索式对嵌套站点去冗余', () => {
  const query = buildSearchQuery({
    topic: '税收征管改革',
    docType: '工作总结',
    sites: ['chinatax.gov.cn', 'jiangsu.chinatax.gov.cn', 'jiangsu.chinatax.gov.cn/col/col8424'],
  })
  assert.ok(query.includes('site:chinatax.gov.cn'))
  assert.ok(!query.includes('site:jiangsu.chinatax.gov.cn'), `不应并列窄项：${query}`)
  assert.ok(query.includes('"工作总结"'))
})

test('只选南京市时检索式按路径限定', () => {
  const query = buildSearchQuery({ topic: '纳税服务', sites: ['jiangsu.chinatax.gov.cn/col/col8424'] })
  assert.ok(query.includes('site:jiangsu.chinatax.gov.cn/col/col8424'), query)
})

test('权威来源清单包含税务与地方政府站点', () => {
  const ids = AUTHORITATIVE_SOURCES.map((s) => s.id)
  for (const id of ['chinatax', 'chinatax-jiangsu', 'chinatax-nanjing', 'jiangsu-gov', 'nanjing-gov']) {
    assert.ok(ids.includes(id), `缺少来源 ${id}`)
  }
})

/**
 * 造一个最小 host，只用于验证 sourceNameOf 的站点命名。
 * @param {Array<{url: string, title: string}>} sources - 模拟搜索结果。
 * @param {object} [config] - 覆盖插件配置。
 * @returns {object} 设置路由。
 */
function hostForSources(sources, config = { maxResults: 8 }) {
  const routes = new Map()
  const ctx = {
    skills: { registerProvider() {} },
    tools: { register() { return () => {} } },
    web: {
      async search() { return { sources } },
      async fetch(request) {
        return { body: { content: `<div class="TRS_Editor"><p>${'正文'.repeat(40)}</p></div>` }, url: request.url }
      },
    },
    get(name) {
      if (name === 'workingDirectory') return { defaultDirectory: '.' }
      if (name === 'config') return { get: () => ({ value: config }) }
      return undefined
    },
    inject(deps, callback) {
      if (Array.isArray(deps) && deps.includes('webServer')) {
        callback({
          effect(fn) { fn(); return () => {} },
          webServer: { register(route) { routes.set(route.path, route); return () => {} } },
        })
      }
    },
    effect(fn) { fn(); return () => {} },
  }
  apply(ctx)
  return routes.get('/gw-inki-dsh/settings')
}

test('检索结果按站点正确命名，不把子域误报成中国政府网', async () => {
  const urls = [
    ['https://www.chinatax.gov.cn/chinatax/n810219/n1/c1.html', '国家税务总局'],
    ['https://jiangsu.chinatax.gov.cn/art/2025/1/1/art_1.html', '国家税务总局江苏省税务局'],
    ['https://jiangsu.chinatax.gov.cn/col/col8424/index.html', '国家税务总局江苏省南京市税务局'],
    ['https://www.jiangsu.gov.cn/art/2025/1/1/art_2.html', '江苏省人民政府'],
    ['https://www.nanjing.gov.cn/zdgk/xxgkzl/index.html', '南京市人民政府'],
    ['https://www.gov.cn/zhengce/content/2025/x.htm', '中国政府网'],
    ['https://www.ndrc.gov.cn/xxgk/x.htm', '国家发展改革委'],
  ]
  const route = hostForSources(urls.map(([url], i) => ({ url, title: `文件${i}` })))

  let status = 0
  let body = ''
  const res = { writeHead(code) { status = code }, end(payload) { body = payload } }
  await route.handler({ method: 'GET', url: '/?action=official&topic=测试' }, res)

  assert.equal(status, 200)
  const parsed = JSON.parse(body)
  const byUrl = new Map(parsed.results.map((r) => [r.url, r.sourceName]))
  for (const [url, expected] of urls) {
    assert.equal(byUrl.get(url), expected, `${url} 应命名为 ${expected}`)
  }
})

test('匹配 JS 设备跳转壳（南京市政府首页就是这种）', () => {
  const stub = '<html><head><title>中国南京</title></head><body><script>'
    + 'var yd = "/zgnjsjb/index.html";var pc = "/index.html";'
    + '</script></body></html>'
  assert.equal(findJsRedirectTarget(stub, 'https://www.nanjing.gov.cn/'), 'https://www.nanjing.gov.cn/index.html')

  const metaStub = '<html><head><meta http-equiv="refresh" content="0;url=/home.htm"></head></html>'
  assert.equal(findJsRedirectTarget(metaStub, 'https://a.gov.cn/x/'), 'https://a.gov.cn/home.htm')

  const locationStub = '<script>window.location.href = "/main.html"</script>'
  assert.equal(findJsRedirectTarget(locationStub, 'https://a.gov.cn/'), 'https://a.gov.cn/main.html')
})

test('长页面里的脚本不当跳转，避免误跟', () => {
  const longPage = `<html>${'正文内容'.repeat(2000)}<script>var pc = "/nope.html";</script></html>`
  assert.equal(findJsRedirectTarget(longPage, 'https://a.gov.cn/'), null)
  assert.equal(findJsRedirectTarget('<html>没有跳转</html>', 'https://a.gov.cn/'), null)
  assert.equal(findJsRedirectTarget('', 'https://a.gov.cn/'), null)
})

test('抓取时遇到跳转壳会跟一次并取到正文', async () => {
  const stubUrl = 'https://www.nanjing.gov.cn/'
  const realUrl = 'https://www.nanjing.gov.cn/index.html'
  const stub = '<script>var pc = "/index.html";</script>'
  const real = `<div class="TRS_UEDITOR"><p>${'市委常委会召开会议研究部署重点工作。'.repeat(20)}</p></div>`

  const route = (() => {
    const routes = new Map()
    const ctx = {
      skills: { registerProvider() {} },
      tools: { register() { return () => {} } },
      web: {
        async search() { return { sources: [{ url: stubUrl, title: '南京市政府首页' }] } },
        async fetch(request) {
          return { body: { content: request.url === realUrl ? real : stub }, url: request.url }
        },
      },
      get(name) {
        if (name === 'workingDirectory') return { defaultDirectory: '.' }
        if (name === 'config') return { get: () => ({ value: { officialSites: ['nanjing.gov.cn'] } }) }
        return undefined
      },
      inject(deps, callback) {
        if (Array.isArray(deps) && deps.includes('webServer')) {
          callback({
            effect(fn) { fn(); return () => {} },
            webServer: { register(route) { routes.set(route.path, route); return () => {} } },
          })
        }
      },
      effect(fn) { fn(); return () => {} },
    }
    apply(ctx)
    return routes.get('/gw-inki-dsh/settings')
  })()

  let body = ''
  const res = { writeHead() {}, end(payload) { body = payload } }
  await route.handler({ method: 'GET', url: '/?action=official&topic=市委会议' }, res)

  const parsed = JSON.parse(body)
  assert.equal(parsed.results.length, 1)
  // 跟到真正的首页后，正文不该是那几百字节的壳
  assert.ok(parsed.results[0].contentLength > 300, `应取到正文，实际 ${parsed.results[0].contentLength} 字`)
  assert.equal(parsed.results[0].resolvedUrl, realUrl)
})

test('设置页返回带中文名与层级的站点选项', async () => {
  const route = hostForSources([])
  let body = ''
  const res = { writeHead() {}, end(payload) { body = payload } }
  await route.handler({ method: 'GET', url: '/' }, res)

  const parsed = JSON.parse(body)
  const options = parsed.settings.siteOptions
  assert.equal(options.length, SITE_CATALOG.length)
  assert.ok(options.every((o) => typeof o.site === 'string' && typeof o.name === 'string'))
  const tax = options.find((o) => o.site === 'jiangsu.chinatax.gov.cn/col/col8424')
  assert.equal(tax.name, '国家税务总局江苏省南京市税务局')
  assert.ok(tax.note.length > 0, '南京市局应带路径说明')
})

test('matchesSite 按主机与路径两层判定', () => {
  // 子域命中主机限定
  assert.equal(matchesSite('https://znhd.guangxi.chinatax.gov.cn/a.pdf', 'chinatax.gov.cn'), true)
  // 路径限定只收该路径
  assert.equal(matchesSite('https://jiangsu.chinatax.gov.cn/col/col8424/index.html', 'jiangsu.chinatax.gov.cn/col/col8424'), true)
  assert.equal(matchesSite('https://jiangsu.chinatax.gov.cn/art/2024/x.html', 'jiangsu.chinatax.gov.cn/col/col8424'), false)
  // 别的政务站点不算命中
  assert.equal(matchesSite('https://www.haimen.gov.cn/a.html', 'jiangsu.chinatax.gov.cn'), false)
})

test('filterBySites 是硬过滤，不是查询提示', async () => {
  // 搜索服务无视 site: 也返回了别的域名，结果必须被筛掉。
  const sources = [
    { url: 'https://jiangsu.chinatax.gov.cn/art/2025/1/1/a.html', title: '江苏省局文件' },
    { url: 'https://www.haimen.gov.cn/hmgsj/b.html', title: '海门税务局' },
    { url: 'http://js.xinhuanet.com/c.html', title: '新华网江苏' },
  ]
  const route = hostForSources(sources, { officialSites: ['jiangsu.chinatax.gov.cn'], maxResults: 8 })
  let body = ''
  const res = { writeHead() {}, end(payload) { body = payload } }
  await route.handler({ method: 'GET', url: '/?action=official&topic=税收征管' }, res)

  const parsed = JSON.parse(body)
  const names = parsed.results.map((r) => r.url)
  assert.equal(parsed.results.length, 1, `应只剩省局结果，实际 ${JSON.stringify(names)}`)
  assert.equal(parsed.results[0].sourceName, '国家税务总局江苏省税务局')
})

test('所选站点无命中时退回全部权威来源并明确标记', async () => {
  const route = (() => {
    const routes = new Map()
    const ctx = {
      skills: { registerProvider() {} },
      tools: { register() { return () => {} } },
      web: {
        async search() {
          return { sources: [{ url: 'https://www.gov.cn/zhengce/a.htm', title: '国务院文件' }] }
        },
        async fetch() { return { body: { content: `<div class="TRS_Editor"><p>${'正文'.repeat(40)}</p></div>` } } },
      },
      get(name) {
        if (name === 'workingDirectory') return { defaultDirectory: '.' }
        // 只选税务站点，但搜索服务只返回了国务院的结果
        if (name === 'config') return { get: () => ({ value: { officialSites: ['chinatax.gov.cn'] } }) }
        return undefined
      },
      inject(deps, callback) {
        if (Array.isArray(deps) && deps.includes('webServer')) {
          callback({
            effect(fn) { fn(); return () => {} },
            webServer: { register(route) { routes.set(route.path, route); return () => {} } },
          })
        }
      },
      effect(fn) { fn(); return () => {} },
    }
    apply(ctx)
    return routes.get('/gw-inki-dsh/settings')
  })()

  let body = ''
  const res = { writeHead() {}, end(payload) { body = payload } }
  await route.handler({ method: 'GET', url: '/?action=official&topic=测试' }, res)

  const parsed = JSON.parse(body)
  assert.equal(parsed.siteFilterFellBack, true, '应标记为已退回')
  assert.equal(parsed.results.length, 1, '退回后应给出结果，而不是空手而归')
  assert.ok(parsed.note.includes('退回'), parsed.note)
})
