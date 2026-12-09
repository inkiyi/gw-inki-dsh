/**
 * .docx 抽取路径测试：用一个真实的 Word 文件验证 ZIP 解压与 XML 抽文本。
 * 运行：node test/docx.test.mjs
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

import { analyzeTemplate } from '../lib/analyze.mjs'
import { detectGenre } from '../lib/genre.mjs'
import { listTemplateCandidates, readTemplateText } from '../lib/extract.mjs'

const FIXTURES = fileURLToPath(new URL('./fixtures/', import.meta.url))
const DOCX = join(FIXTURES, 'sample-summary.docx')

test('扫描目录能找到 .docx 候选', async () => {
  const candidates = await listTemplateCandidates(FIXTURES)
  assert.ok(candidates.length >= 1)
  assert.ok(candidates.some((c) => c.ext === '.docx'))
})

test('从真实 .docx 中抽出完整正文', async () => {
  const read = await readTemplateText(DOCX)
  assert.equal(read.ok, true, read.reason)
  assert.ok(read.text.includes('XX市人民政府办公室关于2024年度工作总结的报告'))
  assert.ok(read.text.includes('一、突出重点，扎实抓好政务服务提质增效'))
  assert.ok(read.text.includes('基层可办率达到98.6%'))
  assert.ok(read.text.includes('以钉钉子精神抓好三件事'))
  // XML 标记不应残留在正文里
  assert.ok(!read.text.includes('<w:p>'))
  assert.ok(!read.text.includes('</w:'))
})

test('对 .docx 抽出的正文做出有意义的分析', async () => {
  const read = await readTemplateText(DOCX)
  const analysis = analyzeTemplate(read.text)
  const genre = detectGenre(read.text, 'sample-summary.docx')

  assert.equal(genre.best.name, '工作总结')
  assert.notEqual(genre.confidence, 'low')

  assert.equal(analysis.structure.levelCounts[1], 3)
  assert.ok(analysis.structure.verbLedRatio > 0)
  assert.ok(analysis.summarization.numberFigureCount >= 5)
  assert.ok(analysis.summarization.percentFigureCount >= 1)
  assert.ok(analysis.summarization.comparativeCount >= 1)
  assert.ok(analysis.metaphor.metaphorCount >= 1)
  assert.ok(analysis.metaphor.topSignals.some((s) => s.includes('钉钉子')))
})

test('不存在的文件返回可读失败原因而非抛错', async () => {
  const read = await readTemplateText(join(FIXTURES, 'not-there.docx'))
  assert.equal(read.ok, false)
  assert.ok(typeof read.reason === 'string' && read.reason.length > 0)
})

test('带 UTF-8 BOM 的 .txt 可读，BOM 被剥掉', async () => {
  const { writeFile, mkdtemp } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const dir = await mkdtemp(join(tmpdir(), 'fanben-'))
  const file = join(dir, 'bom-sample.txt')
  await writeFile(file, Buffer.concat([
    Buffer.from([0xef, 0xbb, 0xbf]),
    Buffer.from('一、突出重点，扎实抓好工作\n正文内容。', 'utf8'),
  ]))

  const read = await readTemplateText(file)
  assert.equal(read.ok, true, read.reason)
  assert.equal(read.text.charCodeAt(0), 0x4e00, 'BOM 应被剥掉，首字应是「一」')
  assert.ok(read.text.includes('突出重点'))
})

test('GBK 编码的 .txt 被判为不可读并给出原因', async () => {
  const { writeFile, mkdtemp } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const dir = await mkdtemp(join(tmpdir(), 'fanben-'))
  const file = join(dir, 'gbk-sample.txt')
  // "工作" 的 GBK 编码
  await writeFile(file, Buffer.from([0xb9, 0xa4, 0xd7, 0xf7, 0x0a, 0xd6, 0xd0, 0xce, 0xc4]))

  const read = await readTemplateText(file)
  assert.equal(read.ok, false)
  assert.ok(read.reason.includes('UTF-8'))
})
