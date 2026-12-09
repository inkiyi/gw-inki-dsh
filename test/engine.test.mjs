/**
 * 分析引擎自测：造一份典型的政府工作总结，验证四项分析都能产出有意义的结论。
 * 运行：node test/engine.test.mjs
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { analyzeTemplate, detectHeading, extractOutline } from '../lib/analyze.mjs'
import { detectGenre, extractTitle } from '../lib/genre.mjs'
import { buildQuerySet, extractArticle, filterAuthoritative, isAuthoritativeUrl } from '../lib/sources.mjs'

const SAMPLE = `XX市人民政府办公室关于2024年度工作总结的报告
    〔2025〕12号

市人民政府：

今年以来，市政府办公室围绕全市中心工作，统筹推进政务服务提质增效，重点抓好政务服务事项下沉、数据共享、督查调度三项工作，各项工作取得阶段性成效。

一、突出重点，扎实抓好政务服务提质增效

（一）大力推动政务服务事项下沉。聚焦基层"一网通办"覆盖率偏低问题，深入推进事项下沉工作，累计下放事项1256项，基层可办率达到98.6%，同比提高12.4个百分点。

（二）全力打通部门数据共享壁垒。针对部门间数据重复采集问题，建立市级数据共享目录，新增共享事项87项，精简材料32份，办事材料平均压减率达46.2%。

（三）持续强化督查调度力度。构建"周调度、月通报"工作机制，全年开展督查18轮次，通报问题23项，办结率100%，有力推动了重点任务落地见效。

二、存在的不足

一是部分基层政务服务力量薄弱，专职工作人员配备不足。二是数据共享仍存在"不愿共享"现象，机制约束还需加强。三是督办跟踪还不够深入，个别问题整改跟踪问效不够到位。

三、下一步工作打算

下一步，市政府办公室将聚焦突出问题，重点抓好三件事：一是配齐配强基层政务服务力量；二是健全数据共享激励机制；三是深化督查问效闭环管理，以钉钉子精神推动各项任务落地见效。`

test('结构分析识别出三级层级与正确的大纲', () => {
  const outline = extractOutline(SAMPLE)
  assert.equal(outline.length, 6)
  assert.equal(outline[0].level, 1)
  assert.equal(outline[0].title, '突出重点，扎实抓好政务服务提质增效')
  assert.equal(outline[1].level, 2)
  assert.equal(outline[1].title, '大力推动政务服务事项下沉')
  assert.ok(outline[2].title.startsWith('全力打通'))
})

test('层级识别区分一级与二级序号', () => {
  assert.equal(detectHeading('一、总体情况')?.level, 1)
  assert.equal(detectHeading('（一）具体做法')?.level, 2)
  assert.equal(detectHeading('1. 具体任务')?.level, 3)
  assert.equal(detectHeading('这是一段普通正文，没有序号。')?.level, undefined)
  assert.equal(detectHeading('这是一段普通正文，没有序号。'), null)
})

test('标题序号反映实际数字，不是固定占位（回归）', () => {
  const text = ['一、总体情况', '（一）第一项', '（二）第二项', '（三）第三项', '二、下一步'].join('\n')
  const labels = extractOutline(text).map((o) => o.label)
  assert.deepEqual(labels, ['一、', '（一）', '（二）', '（三）', '二、'])
  // 相邻二级标题的序号必须不同，否则大纲会全显示成同一个
  assert.notEqual(labels[1], labels[2])
})

test('文体分析给出句长、语气与四字格统计', () => {
  const { register } = analyzeTemplate(SAMPLE)
  assert.ok(register.charCount > 500)
  assert.ok(register.avgSentenceLength > 0)
  assert.ok(register.siziTermCount > 0, '应识别出四字格词组')
  assert.ok(['report', 'forward', 'notify', 'request'].includes(register.dominantTone))
})

test('结构分析给出篇幅比例与动宾标题占比', () => {
  const { structure } = analyzeTemplate(SAMPLE)
  assert.equal(structure.maxLevel, 2)
  assert.equal(structure.levelCounts[1], 3)
  assert.equal(structure.levelCounts[2], 3)
  assert.equal(structure.heaviestSections.length, 3)
  // 主体部分（一、突出重点…）篇幅最重
  const heaviest = structure.heaviestSections[0]
  assert.ok(/突出重点/.test(heaviest.title), `主体应为最重部分，实际 ${heaviest.title}`)
  assert.ok(heaviest.ratio > 0.4, `主体篇幅应过半，实际 ${heaviest.ratio}`)
  // 各一级部分篇幅占比之和为 1
  const ratioSum = structure.sectionLengths.reduce((sum, s) => sum + s.ratio, 0)
  assert.ok(ratioSum > 0.9 && ratioSum < 1.1, `篇幅占比之和应为 1，实际 ${ratioSum}`)
  // 标题只取首句，不吞掉正文
  const titles = structure.outline.map((o) => o.title)
  assert.ok(titles.every((t) => t.length <= 24), `标题应短，实际 ${JSON.stringify(titles)}`)
  assert.ok(titles.includes('大力推动政务服务事项下沉'))
})

test('二级标题计入动词占比，话题式标题不计入', () => {
  const { structure } = analyzeTemplate(SAMPLE)
  // "大力推动…""全力打通…""持续强化…"是动宾；"存在的不足""下一步工作打算"是话题式。
  assert.equal(structure.verbLedTitles.length, 3)
  assert.ok(structure.verbLedRatio > 0.4 && structure.verbLedRatio < 0.6)
  assert.ok(!structure.verbLedTitles.some((t) => t.includes('存在的不足')))
})

test('要点归纳分析捕捉到数据密度、比较基准与举措句式', () => {
  const { summarization } = analyzeTemplate(SAMPLE)
  assert.ok(summarization.numberFigureCount > 10, '应捕捉到多个数字')
  assert.ok(summarization.percentFigureCount >= 3, '应捕捉到百分比')
  assert.ok(summarization.comparativeCount >= 1, '应捕捉到同比类比较')
  assert.ok(summarization.problemMarkerCount > 0, '应捕捉到问题表述')
  assert.ok(summarization.measureMarkerCount > 0, '应捕捉到举措表述')
  assert.ok(summarization.paragraphLeadSamples.length > 0)
})

test('比喻分析识别政务工具比喻', () => {
  const { metaphor } = analyzeTemplate(SAMPLE)
  assert.ok(metaphor.metaphorCount > 0, '应捕捉到"钉钉子精神"等比喻')
  assert.ok(metaphor.samples.length > 0)
  assert.ok(typeof metaphor.metaphorTendency === 'string')
})

test('文种判定为报告/总结且置信度足够', () => {
  const genre = detectGenre(SAMPLE, 'XX市人民政府办公室关于2024年度工作总结的报告')
  assert.ok(['baogao', 'zongjie'].includes(genre.best.id), `实际判定 ${genre.best.id}`)
  assert.notEqual(genre.confidence, 'low')
  assert.ok(genre.candidates.length >= 1)
  assert.ok(genre.candidates[0].evidence.length > 0, '应给出判定依据')
})

test('标题提取跳过发文字号行', () => {
  const title = extractTitle(SAMPLE)
  assert.ok(!title.includes('〔2025〕12号'))
  assert.ok(title.includes('工作总结'))
})

test('印发通知识别内层文体，而非一律判成通知（回归）', () => {
  // 用户拿"关于印发工作要点的通知"来学写作，要学的是工作要点，不是通知。
  const yaodian = detectGenre('', 'XX市人民政府办公室关于印发2025年工作要点的通知')
  assert.equal(yaodian.best.name, '工作要点')
  assert.equal(yaodian.confidence, 'high')
  assert.ok(yaodian.issued?.innerTitle.includes('工作要点'))

  const fangan = detectGenre('', '关于印发《XX市深化放管服改革实施方案》的通知')
  assert.equal(fangan.best.name, '工作计划/方案')
  assert.ok(fangan.issued?.innerTitle.includes('实施方案'))

  // 普通通知不该被误认成别的文种
  const plain = detectGenre('', '关于进一步加强安全生产工作的通知')
  assert.equal(plain.best.name, '通知')
  assert.equal(plain.issued, undefined)
})

test('权威域名判定正确', () => {
  assert.equal(isAuthoritativeUrl('https://www.gov.cn/zhengce/content/2025/x.htm'), true)
  assert.equal(isAuthoritativeUrl('https://www.people.com.cn/n1/2025/x.html'), true)
  assert.equal(isAuthoritativeUrl('https://www.ndrc.gov.cn/xxgk/x.htm'), true)
  assert.equal(isAuthoritativeUrl('https://wenku.baidu.com/view/abc'), false)
  assert.equal(isAuthoritativeUrl('https://zhuanlan.zhihu.com/p/123'), false)
  assert.equal(isAuthoritativeUrl('not-a-url'), false)
})

test('搜索结果过滤剔除非权威来源', () => {
  const filtered = filterAuthoritative([
    { url: 'https://www.gov.cn/a.htm', title: '国务院文件' },
    { url: 'https://wenku.baidu.com/view/b', title: '文库' },
    { url: 'https://www.people.com.cn/n1/c.html', title: '人民日报' },
    { url: 'https://blog.csdn.net/x/y', title: '博客' },
  ])
  assert.equal(filtered.length, 2)
})

test('检索式构造包含站点限定、文种与年份', () => {
  const queries = buildQuerySet({
    topic: '优化营商环境',
    docType: '工作总结',
    year: '2025',
    sites: ['gov.cn'],
  })
  assert.ok(queries.length >= 2)
  assert.ok(queries[0].query.includes('site:gov.cn'))
  assert.ok(queries[0].query.includes('"工作总结"'))
  assert.ok(queries[0].query.includes('优化营商环境'))
  assert.ok(queries[0].query.includes('2025'))
})

test('HTML 正文提取优先命中政务站点正文容器', () => {
  const html = `<html><head><style>x{}</style><script>y()</script></head><body>
    <div class="other">导航 菜单 广告</div>
    <div class="TRS_Editor"><p>今年以来，全市上下齐心协力，奋力推动经济社会高质量发展。</p><p>各项工作取得明显成效。</p></div>
  </body></html>`
  const { text, container } = extractArticle(html)
  assert.equal(container, 'TRS_Editor')
  assert.ok(text.includes('齐心协力'))
  assert.ok(!text.includes('导航'))
  assert.ok(!text.includes('y()'))
})

test('HTML 容器名含下划线时仍能命中（TRS_Editor 回归）', () => {
  const html = `<div class="TRS_Editor">${'正文内容'.repeat(60)}</div>`
  const { container, text } = extractArticle(html)
  assert.equal(container, 'TRS_Editor')
  assert.ok(text.includes('正文内容'))
})

test('容器名须整体匹配，避免 TRS 误命中 TRS_Editor', () => {
  const html = `<div class="TRS"><p>${'内容'.repeat(150)}</p></div>`
  const { container } = extractArticle(html)
  assert.notEqual(container, 'TRS')
})

test('比喻分析识别成语化惯用语（钉钉子精神、一盘棋）', () => {
  const text = '下一步，将以钉钉子精神推动任务落实，形成一盘棋的工作格局。'
  const { metaphor } = analyzeTemplate(text)
  assert.ok(metaphor.metaphorCount > 0, '应捕捉到成语化比喻')
  assert.ok(metaphor.topSignals.length > 0)
})

test('比喻倾向能区分政务比喻与景物比喻', () => {
  const official = analyzeTemplate('坚持以创新为抓手，以改革为动力，推动高质量发展。').metaphor
  assert.ok(official.officialMetaphorCount > 0)

  const scenic = analyzeTemplate('春风化雨，号角已经吹响，展开了新的画卷。').metaphor
  assert.ok(scenic.scenicMetaphorCount > 0)
  assert.equal(scenic.metaphorTendency, '景物意象比喻为主')
})
