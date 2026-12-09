/**
 * 配置与 Host 路由的测试：Config schema 校验、配置归一化、Host 路由读写。
 * 运行：node test/config.test.mjs
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { Config, apply } from '../index.js'
import { DEFAULT_OFFICIAL_SITES, DEFAULT_SEARCH_PATHS, normalizePaths, normalizeSites, resolveConfig } from '../lib/config.mjs'

/** 随包分发的示例范本（`test/fixtures/templates`），不依赖工作区。 */
const SAMPLES = fileURLToPath(new URL('./fixtures/templates/', import.meta.url))
/**
 * 相对路径的解析基准，模拟"会话工作目录"。
 * 取 fixtures 的上一级，这样 `searchPaths: ['templates']` 正好指到样本目录。
 */
const WORKSPACE = fileURLToPath(new URL('./fixtures/', import.meta.url))

test('Config schema 接受默认配置并给出默认值', () => {
  const parsed = Config()
  assert.ok(parsed !== undefined)
  // schemastery 的 object schema 调用后给出默认配置对象；
  // 最小实现同样可调用，取值口径一致。
  const value = parsed?.value ?? parsed
  const searchPaths = value?.searchPaths?.defaultValue ?? value?.searchPaths?.default ?? value?.searchPaths
  const sites = value?.officialSites?.defaultValue ?? value?.officialSites?.default ?? value?.officialSites
  assert.deepEqual(searchPaths, [...DEFAULT_SEARCH_PATHS])
  assert.deepEqual(sites, [...DEFAULT_OFFICIAL_SITES])
})

test('路径与站点归一化：去空白、去重、去 scheme', () => {
  assert.deepEqual(normalizePaths([' a ', 'a', '', 'b']), ['a', 'b'])
  // 站点保留路径段：南京市税务局这类站点没有独立子域名，靠路径区分。
  assert.deepEqual(normalizeSites(['https://GOV.CN/x', 'people.com.cn']), ['gov.cn/x', 'people.com.cn'])
  assert.deepEqual(normalizeSites(['https://www.nanjing.gov.cn/']), ['www.nanjing.gov.cn'])
  assert.deepEqual(normalizePaths('not-array'), [])
})

test('resolveConfig 的优先级：参数 > 配置 > 默认', () => {
  const ctx = {
    get(name) {
      if (name === 'config') {
        return { get: () => ({ value: { searchPaths: ['configured'], officialSites: ['gov.cn'], maxResults: 6 } }) }
      }
      return undefined
    },
  }
  const fromConfig = resolveConfig(ctx)
  assert.deepEqual(fromConfig.searchPaths, ['configured'])
  assert.deepEqual(fromConfig.officialSites, ['gov.cn'])
  assert.equal(fromConfig.maxResults, 6)

  const overridden = resolveConfig(ctx, { searchPaths: ['override'], officialSites: ['news.cn'], maxResults: 2 })
  assert.deepEqual(overridden.searchPaths, ['override'])
  assert.deepEqual(overridden.officialSites, ['news.cn'])
  assert.equal(overridden.maxResults, 2)

  // 配置缺失时回落到内置默认
  const empty = resolveConfig({ get: () => undefined })
  assert.deepEqual(empty.searchPaths, [...DEFAULT_SEARCH_PATHS])
  assert.deepEqual(empty.officialSites, [...DEFAULT_OFFICIAL_SITES])
})

test('resolveConfig 把越界的数值夹回区间', () => {
  const ctx = { get: () => undefined }
  assert.equal(resolveConfig(ctx, { maxResults: 99 }).maxResults, 8)
  assert.equal(resolveConfig(ctx, { maxResults: 0 }).maxResults, 1)
  assert.equal(resolveConfig(ctx, { maxDepth: 99 }).maxDepth, 12)
})

/**
 * 造一个带 webServer 的最小 host，捕获注册的路由。
 * @param {object} options - 覆盖项。
 * @returns {object} 测试夹具。
 */
function makeHost(options = {}) {
  const routes = new Map()
  const tools = new Map()
  let currentConfig = options.config ?? {}

  const ctx = {
    skills: { registerProvider() {} },
    tools: { register(d) { tools.set(d.name, d); return () => tools.delete(d.name) } },
    web: options.web ?? { async search() { return { sources: [] } }, async fetch() { return { body: { content: '' } } } },
    workingDirectory: { defaultDirectory: WORKSPACE },
    config: { get: () => ({ value: currentConfig }) },
    fiber: { entry: { id: 'gw-inki-dsh' } },
    get(name) {
      if (name === 'config') return this.config
      if (name === 'workingDirectory') return this.workingDirectory
      if (name === 'configEditor') {
        return {
          async edit(entry, change) {
            currentConfig = change(currentConfig)
            edited.push(currentConfig)
          },
        }
      }
      return undefined
    },
    inject(deps, callback) {
      if (Array.isArray(deps) && deps.includes('webServer')) {
        callback({
          effect(fn) { fn(); return () => {} },
          webServer: { register(route) { routes.set(route.path, route); return () => routes.delete(route.path) } },
        })
      }
    },
    effect(fn) { fn(); return () => {} },
  }

  const edited = []
  return { ctx, routes, tools, edited, getConfig: () => currentConfig }
}

test('Host 注册了设置路由与三个工具', () => {
  const host = makeHost()
  apply(host.ctx)
  assert.ok(host.routes.has('/gw-inki-dsh/settings'))
  assert.deepEqual([...host.tools.keys()].sort(), ['fanben_analyze', 'fanben_fetch_official', 'fanben_scan'])
})

test('设置路由 GET 返回配置快照', async () => {
  const host = makeHost({ config: { searchPaths: ['templates'], officialSites: ['gov.cn'], maxResults: 5 } })
  apply(host.ctx)
  const route = host.routes.get('/gw-inki-dsh/settings')

  let status = 0
  let body = ''
  const res = {
    writeHead(code) { status = code },
    end(payload) { body = payload },
  }
  await route.handler({ method: 'GET', url: '/' }, res)

  assert.equal(status, 200)
  const parsed = JSON.parse(body)
  assert.equal(parsed.ok, true)
  assert.deepEqual(parsed.settings.searchPaths, ['templates'])
  assert.deepEqual(parsed.settings.officialSites, ['gov.cn'])
  assert.equal(parsed.settings.maxResults, 5)
  assert.ok(Array.isArray(parsed.settings.siteOptions))
  assert.ok(parsed.settings.sourceList.length > 0)
})

test('设置路由 POST 写回配置并归一化', async () => {
  const host = makeHost()
  apply(host.ctx)
  const route = host.routes.get('/gw-inki-dsh/settings')

  let status = 0
  let body = ''
  const res = { writeHead(code) { status = code }, end(payload) { body = payload } }
  const payload = JSON.stringify({ searchPaths: ['  a  ', 'a'], officialSites: ['https://GOV.CN/'] })
  await route.handler({ method: 'POST', url: '/', async *[Symbol.asyncIterator]() { yield Buffer.from(payload) } }, res)

  assert.equal(status, 200)
  const parsed = JSON.parse(body)
  assert.equal(parsed.ok, true)
  assert.deepEqual(parsed.settings.searchPaths, ['a'])
  assert.deepEqual(parsed.settings.officialSites, ['gov.cn'])
  assert.equal(host.edited.length, 1)
})

test('设置路由 action=scan 列出范本', async () => {
  const host = makeHost()
  apply(host.ctx)
  const route = host.routes.get('/gw-inki-dsh/settings')

  let status = 0
  let body = ''
  const res = { writeHead(code) { status = code }, end(payload) { body = payload } }
  await route.handler({ method: 'GET', url: `/?action=scan&root=${encodeURIComponent(SAMPLES)}` }, res)

  assert.equal(status, 200)
  const parsed = JSON.parse(body)
  assert.equal(parsed.ok, true)
  assert.ok(parsed.count >= 2, `应扫到示例范本，实际 ${parsed.count}`)
  const names = parsed.files.map((f) => f.relPath).join(' ')
  assert.ok(names.includes('工作总结'))
})

test('设置路由 action=analyze 给出四维分析', async () => {
  const host = makeHost()
  apply(host.ctx)
  const route = host.routes.get('/gw-inki-dsh/settings')

  let status = 0
  let body = ''
  const res = { writeHead(code) { status = code }, end(payload) { body = payload } }
  const url = `/?action=analyze&root=${encodeURIComponent(SAMPLES)}&path=${encodeURIComponent('市局2024年度工作总结.txt')}`
  await route.handler({ method: 'GET', url }, res)

  assert.equal(status, 200)
  const parsed = JSON.parse(body)
  assert.equal(parsed.ok, true)
  assert.ok(parsed.analysis.register.avgSentenceLength > 0)
  assert.ok(parsed.analysis.structure.levelCounts[1] >= 3)
  assert.ok(parsed.analysis.summarization.numberFigureCount > 0)
  assert.ok(parsed.analysis.metaphor.metaphorCount >= 0)
  assert.ok(parsed.analysis.genre.best.name.length > 0)
})

test('设置路由 action=official 返回检索结果', async () => {
  const host = makeHost({
    web: {
      async search() {
        return {
          sources: [
            { url: 'https://www.gov.cn/a.htm', title: '国务院文件' },
            { url: 'https://wenku.baidu.com/x', title: '文库' },
          ],
        }
      },
      async fetch() { return { body: { content: '<div class="TRS_Editor"><p>正文内容</p></div>' } } },
    },
  })
  apply(host.ctx)
  const route = host.routes.get('/gw-inki-dsh/settings')

  let status = 0
  let body = ''
  const res = { writeHead(code) { status = code }, end(payload) { body = payload } }
  await route.handler({ method: 'GET', url: '/?action=official&topic=营商环境&docType=工作总结' }, res)

  assert.equal(status, 200)
  const parsed = JSON.parse(body)
  assert.equal(parsed.ok, true)
  assert.equal(parsed.count, 1, '非权威域名应被剔除')
  assert.equal(parsed.results[0].sourceName, '中国政府网')
})

test('设置路由对缺参返回 400 而非崩溃', async () => {
  const host = makeHost()
  apply(host.ctx)
  const route = host.routes.get('/gw-inki-dsh/settings')

  for (const url of ['/?action=scan', '/?action=analyze&root=x', '/?action=official']) {
    let status = 0
    const res = { writeHead(code) { status = code }, end() {} }
    await route.handler({ method: 'GET', url }, res)
    assert.equal(status, 400, `url=${url}`)
  }
})

test('fanben_scan 在未指定目录时按配置的搜索范围扫描', async () => {
  // 配置里的相对路径按"工作目录"解析；测试把 fixtures 当工作目录，
  // 于是 'templates' 正好指向随包的样本目录。
  const host = makeHost({ config: { searchPaths: ['templates'] } })
  apply(host.ctx)
  const tool = host.tools.get('fanben_scan')
  const result = await tool.execute({}, { signal: new AbortController().signal })
  assert.ok(result.matchedCount >= 2, `应按配置扫到示例范本，实际 ${result.matchedCount}`)
  assert.deepEqual(result.roots.length, 1)
})

test('fanben_fetch_official 缺 topic 报明确错误', async () => {
  const host = makeHost()
  apply(host.ctx)
  const tool = host.tools.get('fanben_fetch_official')
  await assert.rejects(
    () => tool.execute({}, { signal: new AbortController().signal }),
    /topic/u,
  )
})
