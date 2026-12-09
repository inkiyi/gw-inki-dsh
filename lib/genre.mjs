/**
 * 文种判定：根据标题与正文特征判断范本属于哪类公文/事务材料。
 *
 * 判定依据按可靠性加权：标题里的文种词最可靠，其次是版头特征（发文字号、主送机关），
 * 最后是正文结构特征。每条规则都带权重，最终给出排序后的候选与置信度，
 * 并把判定依据原样返回，供模型复核——文种判错，后面全错。
 */

/** 文种定义表。 */
const GENRES = [
  {
    id: 'zhengfu-gongzuo-baogao',
    name: '政府工作报告',
    titleWords: ['政府工作报告'],
    bodyWords: ['我代表国务院', '向大会报告政府工作', '请予审议', '主要预期目标', '经济社会发展总体要求', '政府工作任务', '全国人民代表大会', '国务院总理'],
    structureWords: ['工作回顾', '总体要求', '政府工作任务', '主要预期目标'],
    weight: 1,
  },
  {
    id: 'zongjie',
    name: '工作总结',
    titleWords: ['工作总结', '总结', '年度总结', '专项总结', '阶段总结', '工作回顾'],
    bodyWords: ['今年以来', '全年', '主要做法', '取得的成效', '存在的问题', '下一步工作', '回顾'],
    structureWords: ['主要做法', '工作成效', '存在问题', '下一步'],
    weight: 1,
  },
  {
    id: 'yaodian',
    name: '工作要点',
    titleWords: ['工作要点', '要点', '年度要点', '工作提纲', '工作安排', '主要任务'],
    bodyWords: ['总体要求', '指导思想', '主要目标', '重点工作', '牵头单位', '完成时限'],
    structureWords: ['一、', '二、', '三、'],
    weight: 1,
  },
  {
    id: 'jihua',
    name: '工作计划/方案',
    titleWords: ['工作计划', '工作方案', '实施方案', '行动方案', '总体方案', '工作规划'],
    bodyWords: ['指导思想', '工作目标', '主要任务', '实施步骤', '保障措施', '组织实施', '责任分工'],
    structureWords: ['指导思想', '工作目标', '主要任务', '实施步骤', '保障措施'],
    weight: 1,
  },
  {
    id: 'zhibao',
    name: '专报/专题报告',
    titleWords: ['专报', '专题报告', '报告', '情况报告', '专题汇报', '调研报告', '呈报'],
    bodyWords: '现将',
    structureWords: ['基本情况', '主要做法', '存在问题', '下一步打算', '需支持事项'],
    weight: 1,
  },
  {
    id: 'huibao',
    name: '汇报材料',
    titleWords: ['汇报', '汇报材料', '工作汇报', '情况汇报'],
    bodyWords: ['汇报如下', '现汇报', '基本情况', '主要成效'],
    structureWords: ['基本情况', '主要做法', '存在的困难', '下一步打算'],
    weight: 1,
  },
  {
    id: 'tongzhi',
    name: '通知',
    titleWords: ['通知', '关于印发', '关于转发', '关于批转', '关于调整', '关于开展', '关于做好'],
    bodyWords: ['现将', '通知如下', '请遵照执行', '自印发之日起'],
    structureWords: ['一、', '二、', '三、'],
    weight: 1,
  },
  {
    id: 'qingshi',
    name: '请示',
    titleWords: ['请示', '关于申请', '关于请示', '关于请求'],
    bodyWords: ['妥否', '当否', '请予审批', '特此请示', '以上请示'],
    structureWords: ['一、', '二、'],
    weight: 1,
  },
  {
    id: 'baogao',
    name: '报告（上行文）',
    titleWords: ['报告', '关于报送', '关于呈报'],
    bodyWords: ['特此报告', '专此报告', '以上报告', '现将有关情况报告如下'],
    structureWords: ['基本情况', '主要做法', '下一步'],
    weight: 1,
  },
  {
    id: 'pifu',
    name: '批复',
    titleWords: ['批复', '关于同意', '关于批准'],
    bodyWords: ['同意', '批复如下', '请你局', '特此批复'],
    structureWords: ['一、'],
    weight: 1,
  },
  {
    id: 'han',
    name: '函',
    titleWords: ['函', '复函', '商洽函', '答复函'],
    bodyWords: ['函告', '特此函复', '请予支持', '研究函告'],
    structureWords: [],
    weight: 1,
  },
  {
    id: 'yijian',
    name: '意见',
    titleWords: ['意见', '实施意见', '指导意见', '若干意见'],
    bodyWords: ['总体要求', '基本原则', '主要任务', '保障措施', '组织实施'],
    structureWords: ['总体要求', '基本原则', '主要任务', '保障措施'],
    weight: 1,
  },
  {
    id: 'tongbao',
    name: '通报',
    titleWords: ['通报', '情况通报', '表彰通报'],
    bodyWords: ['现将有关情况通报如下', '特此通报', '予以通报表扬'],
    structureWords: ['一、', '二、'],
    weight: 1,
  },
  {
    id: 'huiyao',
    name: '会议纪要',
    titleWords: ['纪要', '会议纪要', '座谈会纪要', '专题会议纪要'],
    bodyWords: ['会议认为', '会议指出', '会议强调', '会议要求', '与会人员'],
    structureWords: ['一、', '二、'],
    weight: 1,
  },
  {
    id: 'jianghua',
    name: '讲话稿/发言',
    titleWords: ['讲话', '讲话稿', '发言', '交流发言', '表态发言', '在…上的讲话'],
    bodyWords: ['下面，我讲', '下面讲几点意见', '我讲三点意见', '请同志们'],
    structureWords: ['一、', '二、', '三、'],
    weight: 1,
  },
  {
    id: 'zhengwu',
    name: '政务信息/简报',
    titleWords: ['信息', '简报', '政务信息', '工作信息'],
    bodyWords: ['近日', '日前', '讯：'],
    structureWords: [],
    weight: 1,
  },
  {
    id: 'diaoyan',
    name: '调研报告',
    titleWords: ['调研报告', '调查报告', '调研'],
    bodyWords: ['调研背景', '调查发现', '对策建议', '通过调研'],
    structureWords: ['调研方法', '现状', '问题', '对策建议'],
    weight: 1,
  },
  {
    id: 'shuzhi',
    name: '述职报告',
    titleWords: ['述职', '述职报告'],
    bodyWords: ['履职情况', '廉洁自律', '本人任职', '现将本人'],
    structureWords: ['一、', '二、', '三、'],
    weight: 1,
  },
  {
    id: 'shuoming',
    name: '情况说明',
    titleWords: ['情况说明', '说明'],
    bodyWords: ['现将有关情况说明如下', '说明如下', '就有关事项'],
    structureWords: ['一、', '二、'],
    weight: 1,
  },
  {
    id: 'fangan',
    name: '方案/办法类',
    titleWords: ['办法', '规则', '细则', '规定'],
    bodyWords: ['本办法', '自发布之日起施行', '特此制定'],
    structureWords: ['第一章', '总则', '附则'],
    weight: 1,
  },
]

/** 版头特征：出现即强烈提示法定公文。 */
const HEADER_PATTERNS = [
  { re: /^[（(]?\s*[\u4e00-\u9fa5]{2,20}\s*[）)]\s*〔\s*\d{4}\s*〕\s*\d+\s*号\s*$/mu, label: '发文字号' },
  { re: /^[一二三四五六七八九十]+、/mu, label: '一级标题' },
  { re: /^(主送|报送|报送单位|呈报)[:：]/mu, label: '主送栏' },
  { re: /^(签发人|签发|审核|校对)[:：]/mu, label: '签发人' },
  { re: /^[　\s]*\d{4}\s*年\s*\d{1,2}\s*月\s*\d{1,2}\s*日\s*$/mu, label: '成文日期' },
]

/**
 * 判定范本文种。
 *
 * @param {string} text - 纯文本。
 * @param {string} [titleHint] - 文件名或文档标题提示。
 * @returns {object} 判定结果：候选列表（按得分排序）、最佳候选、置信度、判定依据。
 */
export function detectGenre(text, titleHint = '') {
  const title = extractTitle(text) || titleHint
  const head = text.slice(0, 600)

  const headerHits = HEADER_PATTERNS.filter((p) => p.re.test(text)).map((p) => p.label)

  // "关于印发《X》的通知"这类**印发/转发通知**：外层文种是通知，
  // 但用户要学的往往是 X 的写法（工作要点、方案、办法…）。
  // 因此标题分两层：外层按原样判，内层用书名号里（或"印发"之后）的标题判。
  const issued = unwrapIssuedTitle(title)

  /**
   * 给一组标题打分。
   * @param {string} target - 要匹配的标题。
   * @returns {Array<{ id: string, name: string, score: number, evidence: string[] }>} 打分结果。
   */
  const scoreTitle = (target) => {
    /** @type {Array<{ id: string, name: string, score: number, evidence: string[] }>} */
    const out = []
    for (const genre of GENRES) {
      let score = 0
      /** @type {string[]} */
      const evidence = []
      for (const word of genre.titleWords) {
        if (target.includes(word)) {
          score += 10
          evidence.push(`标题含「${word}」`)
        }
      }
      if (score > 0) out.push({ id: genre.id, name: genre.name, score, evidence })
    }
    return out
  }

  /** @type {Map<string, { id: string, name: string, score: number, evidence: string[] }>} */
  const merged = new Map()

  for (const genre of GENRES) {
    let score = 0
    /** @type {string[]} */
    const evidence = []

    // 外层标题（整条标题，含"关于印发…的通知"）
    const outer = scoreTitle(title).find((g) => g.id === genre.id)
    if (outer !== undefined) {
      score += outer.score
      evidence.push(...outer.evidence)
    }
    // 内层标题（书名号内的被印发件）
    if (issued.inner.length > 0) {
      const inner = scoreTitle(issued.inner).find((g) => g.id === genre.id)
      if (inner !== undefined) {
        // 内层命中权重要高：它才是用户真正要学的文体。
        score += inner.score * 2
        evidence.push(`被印发件标题含「${genre.titleWords.find((w) => issued.inner.includes(w))}」`)
      }
    }

    for (const word of genre.bodyWords) {
      const count = countIn(text, word)
      if (count > 0) {
        score += Math.min(count, 3) * 2
        evidence.push(`正文出现「${word}」×${count}`)
      }
    }
    for (const word of genre.structureWords) {
      if (word.length > 0 && text.includes(word)) {
        score += 1
        evidence.push(`含结构词「${word}」`)
      }
    }

    merged.set(genre.id, { id: genre.id, name: genre.name, score, evidence: evidence.slice(0, 6) })
  }

  const scored = [...merged.values()].filter((g) => g.score > 0).sort((a, b) => b.score - a.score)

  const best = scored[0]
  const second = scored[1]
  const total = scored.reduce((sum, g) => sum + g.score, 0)

  // 置信度：看绝对分数、与第二名的差距，以及领先幅度。
  //
  // 只用"占总分比例"会失真：一份材料往往同时命中多个文种的特征词
  // （《政府工作报告》里也有"总结""要点"的字样），谁都到不了 50%。
  // 因此以"领先幅度"为主、占比为辅。
  let confidence = 'low'
  if (best !== undefined && best.score > 0) {
    const share = total > 0 ? best.score / total : 0
    const margin = second === undefined ? Infinity : best.score - second.score
    const ratio = second === undefined ? Infinity : best.score / Math.max(second.score, 1)
    if (best.score >= 10 && (margin >= 6 || ratio >= 1.8) && share >= 0.28) {
      confidence = 'high'
    } else if (best.score >= 6 && (margin >= 2 || ratio >= 1.25)) {
      confidence = 'medium'
    }
  }

  return {
    title,
    best: best ?? { id: 'unknown', name: '未识别', score: 0, evidence: [] },
    confidence,
    candidates: scored.slice(0, 5),
    headerFeatures: headerHits,
    isLegalDocument: headerHits.includes('发文字号') || headerHits.includes('成文日期'),
    // 印发/转发件：外层是通知，内层才是要学的文体。
    issued: issued.inner.length > 0 ? { innerTitle: issued.inner, verb: issued.verb } : undefined,
  }
}

/**
 * 拆出"印发/转发/批转"件的内层标题。
 *
 * 例如 "XX市人民政府办公室关于印发2025年工作要点的通知"
 *   → verb="印发"，inner="2025年工作要点的通知"
 * 若书名号内还有标题，优先取书名号内容。
 *
 * @param {string} title - 完整标题。
 * @returns {{ inner: string, verb: string }} 内层标题与印发动词；非印发件时 inner 为空串。
 */
function unwrapIssuedTitle(title) {
  const verbs = ['印发', '转发', '批转', '颁布', '发布']
  // 书名号形式："关于印发《XX工作要点》的通知"
  const quoted = /(印发|转发|批转|颁布|发布)\s*《([^》]{2,80})》/u.exec(title)
  if (quoted !== null) {
    return { inner: quoted[2].trim(), verb: quoted[1] }
  }
  // 无书名号形式："关于印发2025年工作要点的通知"
  for (const verb of verbs) {
    const at = title.indexOf(verb)
    if (at === -1) continue
    let inner = title.slice(at + verb.length).trim()
    // 去掉结尾的"的通知/的函/的决定"等外层壳，保留被印发件的文种词。
    inner = inner.replace(/(?:的)?(?:通知|函|决定|批复|命令)$/u, '').trim()
    if (inner.length >= 2) return { inner, verb }
  }
  return { inner: '', verb: '' }
}

/**
 * 从正文开头提取标题行。
 * @param {string} text - 纯文本。
 * @returns {string} 标题文本，未找到返回空串。
 */
export function extractTitle(text) {
  for (const paragraph of splitLines(text).slice(0, 12)) {
    if (paragraph.length >= 6 && paragraph.length <= 120 && !/^[（(]?\s*[\u4e00-\u9fa5]{2,20}\s*[）)]\s*〔/.test(paragraph)) {
      return paragraph.trim()
    }
  }
  return ''
}

/**
 * 按行切开文本。
 * @param {string} text - 纯文本。
 * @returns {string[]} 行数组。
 */
function splitLines(text) {
  return text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0)
}

/**
 * 统计子串出现次数。
 * @param {string} text - 文本。
 * @param {string} needle - 子串。
 * @returns {number} 次数。
 */
function countIn(text, needle) {
  if (needle.length === 0) return 0
  let count = 0
  let index = text.indexOf(needle)
  while (index !== -1) {
    count++
    index = text.indexOf(needle, index + needle.length)
  }
  return count
}
