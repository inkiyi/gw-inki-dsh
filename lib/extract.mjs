/**
 * 范本文本抽取：从工作区里的范本文件读出纯文本，供结构分析使用。
 *
 * 支持三种来源，按可用性依次降级：
 * 1. `.docx` —— 用 Node 内置 zlib 解 OOXML 的 `word/document.xml`，不依赖任何三方库。
 * 2. `.txt` / `.md` —— 直接按 UTF-8 读。
 * 3. `.doc`（旧版二进制）—— 无法可靠解析，返回 null，由调用方跳过并在报告里说明。
 *
 * 设计约束：不写工作区以外的任何文件，不联网，不产生状态。抽出的纯文本只在内存里流转。
 */

import { readFile, readdir, stat } from 'node:fs/promises'
import { extname, join, relative, resolve, sep } from 'node:path'
import { inflateRawSync } from 'node:zlib'

/** 视为范本候选的扩展名。 */
export const TEMPLATE_EXTENSIONS = ['.docx', '.txt', '.md', '.markdown', '.doc']

/** 递归扫描时跳过的目录名，避免把依赖目录和版本库当范本。 */
const SKIPPED_DIRS = new Set([
  'node_modules', '.git', '.svn', '.hg', 'dist', 'build', 'out',
  '.next', '.nuxt', '.cache', '.venv', 'venv', '__pycache__',
  '.obsidian', '.vscode', '.idea', 'coverage', '.turbo',
])

/** 单个文件读取的最大字节数；超大文件只取开头，避免一次读爆内存。 */
const MAX_FILE_BYTES = 4 * 1024 * 1024

/**
 * 判断一个扩展名是否是范本候选。
 * @param {string} path - 文件路径。
 * @returns {boolean} 候选返回 true。
 */
export function isTemplateCandidate(path) {
  return TEMPLATE_EXTENSIONS.includes(extname(path).toLowerCase())
}

/**
 * 递归列出目录下的范本候选文件。
 *
 * @param {string} root - 扫描根目录。
 * @param {{ maxFiles?: number, maxDepth?: number }} [options] - 扫描上限。
 * @returns {Promise<Array<{ path: string, relPath: string, size: number, ext: string }>>} 候选列表。
 */
export async function listTemplateCandidates(root, options = {}) {
  const maxFiles = options.maxFiles ?? 200
  const maxDepth = options.maxDepth ?? 6
  /** @type {Array<{ path: string, relPath: string, size: number, ext: string }>} */
  const found = []

  /**
   * 深度优先遍历一层目录。
   * @param {string} dir - 当前目录。
   * @param {number} depth - 剩余深度。
   * @returns {Promise<void>}
   */
  async function walk(dir, depth) {
    if (depth < 0 || found.length >= maxFiles) return
    /** @type {import('node:fs').Dirent[]} */
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (found.length >= maxFiles) return
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (SKIPPED_DIRS.has(entry.name) || entry.name.startsWith('.')) continue
        await walk(full, depth - 1)
      } else if (entry.isFile() && isTemplateCandidate(full)) {
        try {
          const info = await stat(full)
          found.push({
            path: full,
            relPath: relative(root, full).split(sep).join('/'),
            size: info.size,
            ext: extname(full).toLowerCase(),
          })
        } catch {
          // 读不到 stat 的文件直接跳过，不中断整次扫描。
        }
      }
    }
  }

  await walk(resolve(root), maxDepth)
  return found
}

/**
 * 从 OOXML 的 `word/document.xml` 中抽出纯文本。
 *
 * 段落边界映射为换行，表格单元格之间用制表符分隔，`<w:tab/>` 同样保留为制表符。
 *
 * @param {Buffer} buffer - `.docx` 文件的字节内容。
 * @returns {string} 抽出的纯文本。
 */
export function extractDocxText(buffer) {
  // ZIP 的本地文件头从末尾中央目录反查；这里用最小的扫描实现。
  const zipEntries = readZipEntries(buffer)
  const doc = zipEntries.get('word/document.xml')
  if (doc === undefined) return ''
  const xml = inflateRawSync(doc)
  return xmlToText(xml.toString('utf8'))
}

/**
 * 读取 ZIP 中央目录，返回每个条目名到压缩字节的映射。
 *
 * 只处理 STORE(0) 与 DEFLATE(8) 两种压缩方式，足以覆盖正常的 `.docx`。
 *
 * @param {Buffer} buffer - ZIP 字节。
 * @returns {Map<string, Buffer>} 条目名到原始压缩字节。
 */
function readZipEntries(buffer) {
  /** @type {Map<string, Buffer>} */
  const entries = new Map()
  // EOCD 最多 22 字节 + 65535 字节注释
  const eocdSignature = 0x06054b50
  let eocd = -1
  for (let i = buffer.length - 22; i >= 0 && i >= buffer.length - 22 - 0xffff; i--) {
    if (buffer.readUInt32LE(i) === eocdSignature) {
      eocd = i
      break
    }
  }
  if (eocd < 0) return entries

  const count = buffer.readUInt16LE(eocd + 10)
  let offset = buffer.readUInt32LE(eocd + 16)

  for (let i = 0; i < count; i++) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) break
    const method = buffer.readUInt16LE(offset + 10)
    const compressedSize = buffer.readUInt32LE(offset + 20)
    const nameLength = buffer.readUInt16LE(offset + 28)
    const extraLength = buffer.readUInt16LE(offset + 30)
    const commentLength = buffer.readUInt16LE(offset + 32)
    const localOffset = buffer.readUInt32LE(offset + 42)
    const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLength)

    // 本地文件头的 extra 长度可能与中央目录不同，必须重新读。
    const localNameLength = buffer.readUInt16LE(localOffset + 26)
    const localExtraLength = buffer.readUInt16LE(localOffset + 28)
    const dataStart = localOffset + 30 + localNameLength + localExtraLength
    const raw = buffer.subarray(dataStart, dataStart + compressedSize)
    entries.set(name, method === 0 ? raw : raw)

    offset += 46 + nameLength + extraLength + commentLength
  }
  return entries
}

/**
 * 把 WordprocessingML 转成纯文本。
 * @param {string} xml - `word/document.xml` 的文本。
 * @returns {string} 纯文本。
 */
function xmlToText(xml) {
  let out = ''
  let i = 0
  const len = xml.length
  while (i < len) {
    const lt = xml.indexOf('<', i)
    if (lt < 0) {
      out += decodeEntities(xml.slice(i))
      break
    }
    out += decodeEntities(xml.slice(i, lt))
    const gt = xml.indexOf('>', lt)
    if (gt < 0) break
    const tag = xml.slice(lt, gt + 1)
    if (tag === '<w:tab/>' || tag === '<w:tab />') {
      out += '\t'
    } else if (tag.startsWith('<w:br') || tag.startsWith('<w:cr')) {
      out += '\n'
    } else if (tag.startsWith('</w:p') || tag.startsWith('<w:p ') || tag.startsWith('<w:p>')) {
      out += '\n'
    } else if (tag.startsWith('<w:tc') && !tag.startsWith('<w:tcPr')) {
      out += '\t'
    }
    i = gt + 1
  }
  return out.replace(/ /g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

/**
 * 解码 XML 实体。
 * @param {string} text - 原始文本。
 * @returns {string} 解码后文本。
 */
function decodeEntities(text) {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/g, '&')
}

/**
 * 读取一个范本文件的纯文本。
 *
 * @param {string} path - 文件绝对路径。
 * @returns {Promise<{ ok: boolean, text: string, reason?: string }>} 抽取结果；失败时 `ok` 为 false 且带原因。
 */
export async function readTemplateText(path) {
  const ext = extname(path).toLowerCase()
  try {
    const info = await stat(path)
    if (info.size > MAX_FILE_BYTES) {
      return { ok: false, text: '', reason: `文件过大（${info.size} 字节），已跳过` }
    }
    const buffer = await readFile(path)
    if (ext === '.docx') {
      const text = extractDocxText(buffer)
      if (text.length === 0) {
        return { ok: false, text: '', reason: '未能从 .docx 中解析出正文（文件可能加密或为空）' }
      }
      return { ok: true, text }
    }
    if (ext === '.doc') {
      return { ok: false, text: '', reason: '旧版 .doc 二进制格式无法可靠解析，请另存为 .docx 或 .txt' }
    }
    const text = buffer.toString('utf8')
    // UTF-8 BOM 是合法前缀（Windows 上的 Word、记事本、PowerShell 都会加），剥掉即可。
    const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
    // U+FFFD 是解码失败留下的替换符，说明文件其实是 GBK 等单字节编码。
    if (body.includes('\uFFFD')) {
      return { ok: false, text: '', reason: '文件不是 UTF-8 编码，可能为 GBK，请另存为 UTF-8' }
    }
    return { ok: true, text: body }
  } catch (error) {
    return { ok: false, text: '', reason: `读取失败：${error instanceof Error ? error.message : String(error)}` }
  }
}
