/**
 * 端到端验证：用真实的插件入口注册工具，用一个模拟的 host ctx 跑通
 * scan / analyze / official 三条路径（official 用假 web 服务，不发真实请求）。
 *
 * 运行：node test/integration.test.mjs
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { apply, parseSkill } from '../index.js'

/**
 * 示例范本目录：随包分发的 `test/fixtures/templates`。
 *
 * 早先指向工作区里的 `示例范本/`，那目录不进包，换台设备跑测试就会红。
 * 现在样本随包走，测试自足。
 */
const SAMPLES = fileURLToPath(new URL('./fixtures/templates/', import.meta.url))

/**
 * 造一个最小的 host ctx：注册工具、拿到定义、执行。
 * @param {object} [overrides] - 覆盖的服务。
 * @returns {object} 测试夹具。
 */
function makeHost(overrides = {}) {
  /** @type {Map<string, object>} */
  const tools = new Map()
  /** @type {Array<{ provider: object }>} */
  const skillProviders = []

  const ctx = {
    skills: {
      registerProvider(fn) { skillProviders.push({ provider: fn() }) },
    },
    tools: {
      register(definition) { tools.set(definition.name, definition); return () => tools.delete(definition.name) },
    },
    web: overrides.web ?? {
      async search() { return { sources: [], truncated: false } },
      async fetch() { return { url: '', statusCode: 200, body: { kind: 'html', content: '' }, truncated: false } },
    },
    get(name) {
      if (name === 'workingDirectory') return { defaultDirectory: SAMPLES }
      return undefined
    },
    inject(deps, callback) {
      // 本插件只在 webServer 可用时注册 HTTP 路由；测试里没有它，直接跳过。
      if (Array.isArray(deps) && deps.includes('webServer')) return
    },
    effect(fn) { fn(); return () => {} },
  }
  return { ctx, tools, skillProviders }
}

test('插件注册 skill provider 与三个工具', () => {
  const { ctx, tools, skillProviders } = makeHost()
  apply(ctx)

  assert.equal(skillProviders.length, 1)
  assert.equal(skillProviders[0].provider.name, 'gw-inki-dsh')
  assert.deepEqual(
    [...tools.keys()].sort(),
    ['fanben_analyze', 'fanben_fetch_official', 'fanben_scan'],
  )
})

test('skill provider 的 list/get 返回可用的技能定义', async () => {
  const { ctx, skillProviders } = makeHost()
  apply(ctx)
  const provider = skillProviders[0].provider

  const candidates = await provider.list({})
  assert.equal(candidates.length, 1)
  assert.equal(candidates[0].name, 'gw-inki-dsh')
  assert.ok(candidates[0].description.length > 20)

  const definition = await provider.get(candidates[0], {})
  assert.ok(definition.content.includes('范本仿写'))
  assert.ok(definition.content.includes('fanben_analyze'))
})

test('parseSkill 拒绝缺少 frontmatter 或 description 的文件', () => {
  assert.throws(() => parseSkill('no frontmatter', 'x.md'), /frontmatter/u)
  assert.throws(() => parseSkill('---\nname: x\n---\nbody', 'x.md'), /description/u)
  assert.throws(() => parseSkill('---\ndescription: ""\n---\nbody', 'x.md'), /empty description/u)
})

test('fanben_scan 扫到示例范本并给出文种初判', async () => {
  const { ctx, tools } = makeHost()
  apply(ctx)
  const tool = tools.get('fanben_scan')

  const result = await tool.execute({}, { signal: new AbortController().signal })
  assert.equal(result.matchedCount, 2)
  assert.equal(result.files.length, 2)

  const zongjie = result.files.find((f) => f.relPath.includes('工作总结'))
  assert.ok(zongjie.readable)
  assert.ok(zongjie.charCount > 500)
  assert.ok(['zongjie', 'baogao'].includes(zongjie.genre.best.id), `实际 ${zongjie.genre.best.id}`)

  const yaodian = result.files.find((f) => f.relPath.includes('工作要点'))
  assert.ok(['yaodian', 'tongzhi'].includes(yaodian.genre.best.id), `实际 ${yaodian.genre.best.id}`)
})

test('fanben_scan 的 keyword 过滤生效', async () => {
  const { ctx, tools } = makeHost()
  apply(ctx)
  const tool = tools.get('fanben_scan')

  const result = await tool.execute({ keyword: '工作要点' }, { signal: new AbortController().signal })
  assert.equal(result.files.length, 1)
  assert.ok(result.files[0].relPath.includes('工作要点'))
})

test('fanben_analyze 产出四维统计', async () => {
  const { ctx, tools } = makeHost()
  apply(ctx)
  const tool = tools.get('fanben_analyze')

  const result = await tool.execute({ directory: SAMPLES, path: '市局2024年度工作总结.txt' }, { signal: new AbortController().signal })
  assert.ok(!result.error)
  assert.ok(result.register.avgSentenceLength > 0)
  assert.equal(result.structure.levelCounts[1], 3)
  assert.equal(result.structure.levelCounts[2], 3)
  assert.ok(result.structure.heaviestSections[0].title.includes('突出重点'))
  assert.ok(result.summarization.numberFigureCount > 10)
  assert.ok(result.summarization.comparativeCount >= 1)
  assert.ok(result.metaphor.metaphorCount >= 1)
  assert.ok(result.metaphor.metaphorTendency.includes('政务工具'))
})

test('fanben_analyze 带 includeText 时返回正文', async () => {
  const { ctx, tools } = makeHost()
  apply(ctx)
  const tool = tools.get('fanben_analyze')

  const result = await tool.execute(
    { directory: SAMPLES, path: '市局2024年度工作总结.txt', includeText: true },
    { signal: new AbortController().signal },
  )
  assert.ok(typeof result.text === 'string')
  assert.ok(result.text.includes('市市场监督管理局'))
})

test('fanben_analyze 对不存在的文件返回可读错误而非抛错', async () => {
  const { ctx, tools } = makeHost()
  apply(ctx)
  const tool = tools.get('fanben_analyze')

  const result = await tool.execute({ directory: SAMPLES, path: 'nope.txt' }, { signal: new AbortController().signal })
  assert.ok(result.error)
})

test('fanben_fetch_official 走 web 服务、过滤权威域名并抓取正文', async () => {
  const searches = []
  const fetches = []
  const { ctx, tools } = makeHost({
    web: {
      async search(request) {
        searches.push(request.query)
        return {
          sources: [
            { url: 'https://www.gov.cn/zhengce/content/2025/a.htm', title: '国务院关于…的通知', snippet: 'snip' },
            { url: 'https://wenku.baidu.com/view/b', title: '文库' },
            { url: 'https://www.people.com.cn/n1/2025/c.html', title: '人民日报报道' },
          ],
          truncated: false,
        }
      },
      async fetch(request) {
        fetches.push(request.url)
        return {
          url: request.url,
          statusCode: 200,
          body: {
            kind: 'html',
            content: `<div class="TRS_Editor"><p>${'国务院有关负责人表示，要进一步深化改革，推动高质量发展。'.repeat(6)}</p></div>`,
          },
          truncated: false,
        }
      },
    },
  })
  apply(ctx)
  const tool = tools.get('fanben_fetch_official')

  const result = await tool.execute(
    { topic: '优化营商环境 工作总结', docType: '工作总结', year: '2025', sites: ['gov.cn'] },
    { signal: new AbortController().signal },
  )

  assert.ok(searches.length >= 1)
  assert.ok(searches[0].includes('site:gov.cn'))
  assert.ok(searches[0].includes('"工作总结"'))
  // 非权威域名被剔除；且这次只限定 gov.cn，people.com.cn 也不该出现——
  // 站点选择是硬过滤，不只是查询提示。
  assert.equal(result.results.length, 1)
  assert.ok(result.results.every((r) => !r.url.includes('baidu')))
  assert.ok(result.results.every((r) => r.url.includes('gov.cn')))
  assert.equal(result.results[0].sourceName, '中国政府网')
  // 正文被抓下来
  assert.ok(result.results[0].content.includes('国务院有关负责人'))
  assert.equal(result.results[0].container, 'TRS_Editor')
  assert.ok(fetches.length >= 1)
})

test('fanben_fetch_official 检索无果时如实报告', async () => {
  const { ctx, tools } = makeHost({
    web: {
      async search() { return { sources: [{ url: 'https://zhuanlan.zhihu.com/p/1', title: '知乎' }], truncated: false } },
      async fetch() { return { url: '', statusCode: 200, body: { kind: 'html', content: '' }, truncated: false } },
    },
  })
  apply(ctx)
  const tool = tools.get('fanben_fetch_official')

  const result = await tool.execute({ topic: '测试主题' }, { signal: new AbortController().signal })
  assert.equal(result.results.length, 0)
  assert.equal(result.authoritativeCount, 0)
  assert.ok(result.note.includes('不在权威政务域名内'))
})

test('工具的 output.render 产出可读文本', async () => {
  const { ctx, tools } = makeHost()
  apply(ctx)
  const scan = tools.get('fanben_scan')
  const analyze = tools.get('fanben_analyze')

  const scanResult = await scan.execute({}, { signal: new AbortController().signal })
  const scanText = scan.output.render({}, scanResult)[0].text
  assert.ok(scanText.includes('范本候选'))
  assert.ok(scanText.includes('文种初判'))

  const analyzeResult = await analyze.execute(
    { directory: SAMPLES, path: '市局2024年度工作总结.txt' },
    { signal: new AbortController().signal },
  )
  const analyzeText = analyze.output.render({}, analyzeResult)[0].text
  assert.ok(analyzeText.includes('【文体】'))
  assert.ok(analyzeText.includes('【结构】'))
  assert.ok(analyzeText.includes('【要点归纳】'))
  assert.ok(analyzeText.includes('【比喻】'))
})
