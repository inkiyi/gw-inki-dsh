/**
 * 对真实政务网页做一次端到端验证：抓取 → 正文提取 → 文种/结构分析。
 * 需要网络；网络不可用时跳过，不让测试套件变脆。
 * 运行：node test/live.test.mjs
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { analyzeTemplate } from '../lib/analyze.mjs'
import { detectGenre } from '../lib/genre.mjs'
import { buildQuerySet, extractArticle, filterAuthoritative, isAuthoritativeUrl } from '../lib/sources.mjs'

const LIVE_URL = 'https://www.gov.cn/yaowen/liebiao/202503/content_7013163.htm'

test('真实政务页：域名判定为权威来源', () => {
  assert.equal(isAuthoritativeUrl(LIVE_URL), true)
  assert.equal(filterAuthoritative([{ url: LIVE_URL }]).length, 1)
})

test('真实政务页：检索式带站点限定且命中 gov.cn', () => {
  const queries = buildQuerySet({
    topic: '政府工作报告 全文',
    docType: '政府工作报告',
    year: '2025',
    sites: ['gov.cn'],
  })
  assert.ok(queries.length >= 2)
  assert.ok(queries[0].query.includes('site:gov.cn'))
  assert.ok(queries[0].query.includes('"政府工作报告"'))
})

test('真实政务页：抓取并提取正文，结构分析给出可用的骨架', async (t) => {
  let html
  try {
    const response = await fetch(LIVE_URL, { signal: AbortSignal.timeout(30000) })
    if (!response.ok) {
      t.skip(`远端返回 ${response.status}`)
      return
    }
    html = await response.text()
  } catch (error) {
    t.skip(`网络不可用：${error instanceof Error ? error.message : String(error)}`)
    return
  }

  const { text, container } = extractArticle(html)
  assert.ok(text.length > 5000, `正文应足够长，实际 ${text.length}`)
  assert.ok(text.includes('政府工作报告'))
  assert.ok(text.includes('各位代表'))
  // 导航与页脚不应成为正文主体
  assert.ok(!text.includes('网站标识码bm01000001'), '页脚不应被当作正文')
  // container 可能命中 TRS_Editor，也可能退回整页——都接受，但要说明
  assert.ok(container === null || typeof container === 'string')

  // 文种判定：这份是典型的报告/总结混合体
  const genre = detectGenre(text, '政府工作报告')
  assert.ok(genre.best.name.length > 0)
  assert.notEqual(genre.confidence, 'low')

  // 结构分析：能识别出一级标题（"一、2024年工作回顾" 这类）
  const analysis = analyzeTemplate(text)
  assert.ok(analysis.structure.headingCount >= 3, `应识别到多个一级标题，实际 ${analysis.structure.headingCount}`)
  assert.ok(analysis.structure.levelCounts[1] >= 3)
  assert.ok(analysis.structure.maxLevel >= 2, '应识别到二级层级（（一）…）')

  // 要点归纳：这份报告数据密度极高（每千字 4 个以上数字，属数据支撑型）
  assert.ok(analysis.summarization.numberFigureCount > 50, `数字应很多，实际 ${analysis.summarization.numberFigureCount}`)
  assert.ok(analysis.summarization.figureDensity > 3, `每千字数字数应 >3，实际 ${analysis.summarization.figureDensity}`)
  assert.ok(analysis.summarization.percentFigureCount > 10)
  assert.ok(analysis.summarization.comparativeCount > 5)

  // 文体：长句为主，凝练度低（这是讲话/报告体，不是通知体）
  assert.ok(analysis.register.avgSentenceLength > 25)
  assert.ok(analysis.register.dominantTone === 'forward' || analysis.register.dominantTone === 'report')

  // 比喻：这份报告用了"经济航船必将乘风破浪"等意象
  assert.ok(analysis.metaphor.metaphorCount > 0, '应捕捉到比喻')
  assert.ok(analysis.metaphor.scenicMetaphorCount > 0 || analysis.metaphor.officialMetaphorCount > 0)
})
