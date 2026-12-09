/**
 * 范本机械分析：对抽出的纯文本做确定性统计，产出可供模型做语义归纳的事实。
 *
 * 本模块只回答「文本长什么样」，不回答「文本好不好」。四类分析各自独立：
 * - 文体：句长分布、语气标记、四字格密度，判断是通知体还是报告体。
 * - 结构：层级序号模式（"一、" / "（一）" / "1."）、标题层级、段落角色。
 * - 要点归纳：分条的对称性、条目句式模板、动词起头的比例。
 * - 比喻：比喻信号词（"像""如同""好比""化作"等）与喻体的具体度。
 *
 * 所有函数是纯函数，无 IO、无状态。
 */

/**
 * 层级序号模式库：按层级深度从浅到深排列。
 *
 * `shape` 从匹配结果还原**实际**序号写法（"二、"而不是固定的"一、"），
 * 否则多级并列的稿子在大纲里会全显示成同一个序号。
 */
const HEADING_PATTERNS = [
  { level: 1, re: /^([一二三四五六七八九十百]+)、\s*(.*)$/u, shape: (m) => `${m[1]}、` },
  { level: 2, re: /^（([一二三四五六七八九十百]+)）\s*(.*)$/u, shape: (m) => `（${m[1]}）` },
  { level: 3, re: /^\(([一二三四五六七八九十百]+)\)\s*(.*)$/u, shape: (m) => `（${m[1]}）` },
  { level: 3, re: /^(\d+)[、.．]\s*(.*)$/u, shape: (m) => `${m[1]}.` },
  { level: 4, re: /^（(\d+)）\s*(.*)$/u, shape: (m) => `（${m[1]}）` },
  { level: 4, re: /^(\d+)\.\s+(.*)$/u, shape: (m) => `${m[1]}. ` },
  { level: 5, re: /^[•·▪]\s*(.*)$/u, shape: () => '•' },
]

/** 四字格词表：政府文风的高频成语单元，用于度量文体凝练度。 */
const SIZI_TERMS = [
  '高度重视', '深入贯彻', '认真落实', '持续加强', '全面推进', '扎实推进', '广泛开展',
  '切实提高', '有效保障', '积极推动', '全面落实', '严格落实', '认真抓好', '坚决贯彻',
  '统筹推进', '协同发力', '一体推进', '压实责任', '狠抓落实', '提速增效', '提质增效',
  '开拓进取', '真抓实干', '埋头苦干', '攻坚克难', '稳中求进', '行稳致远', '提标扩面',
  '靶向发力', '精准施策', '闭环管理', '挂图作战', '对标对表', '标本兼治',
]

/** 语气标记：政务文书中表明行文方向与语气的固定表达。 */
const TONE_MARKERS = {
  forward: ['今后', '下一步', '将要', '拟', '计划', '力争', '努力做到', '切实加强'],
  report: ['现将', '今年以来', '通过', '截至', '已完成', '实现了', '取得', '截止'],
  request: ['请', '恳请', '望', '盼', '特此报告', '妥否', '当否'],
  notify: ['现将', '通知如下', '请遵照执行', '特此通知', '认真贯彻执行', '自印发之日起'],
  praise: ['通报表扬', '予以', '荣获', '点赞', '可喜', '值得肯定', '优异成绩'],
}

/**
 * 动词表：分条标题里的动作词。用于判断"要点是否落在动作上"。
 */
const ACTION_VERBS = [
  '推动', '推进', '加强', '提升', '加快', '深化', '完善', '健全', '抓好', '落实',
  '优化', '规范', '强化', '保障', '统筹', '聚焦', '压实', '开展', '坚持', '探索',
  '创新', '谋划', '实施', '整治', '化解', '服务', '监管', '打击', '整治', '防范',
  '统筹', '协调', '引导', '支持', '帮助', '简化', '精简', '优化', '拓展', '延伸',
  '贯通', '打通', '闭环', '下沉', '赋能', '激活', '激发', '扩大', '提高', '降低',
  '化解', '防范', '化解', '整改', '查处', '整治', '规范', '统一', '清理', '整治',
]

/**
 * 判断一个分条标题是否为动宾结构（"做什么"式）。
 *
 * 判定规则：标题中前段（到第一个逗号/顿号为止）含有一个动作词。
 * 这样 "突出重点，扎实抓好政务服务提质增效"（动词在逗号后）
 * 与 "大力推动政务服务事项下沉"（动词紧随助动词后）都能识别。
 *
 * @param {string} title - 分条标题。
 * @returns {boolean} 是动宾结构返回 true。
 */
function isVerbLedTitle(title) {
  // 只看前段：动宾结构的动作词不会出现在标题末尾的宾语部分。
  const head = title.split(/[，,、]/u)[0] ?? title
  return ACTION_VERBS.some((verb) => head.includes(verb))
}
/** 比喻信号词：出现即提示该句可能含比喻或比拟。 */
const METAPHOR_SIGNALS = [
  // 明喻信号
  '就像', '好比', '如同', '犹如', '宛如', '恰似', '赛如',
  // 隐喻与转喻信号
  '化作', '化为', '变成', '成为', '铺就', '绘就', '描绘', '勾勒',
  // 政务工具比喻的喻体
  '引擎', '抓手', '杠杆', '基石', '纽带', '桥梁', '载体', '平台',
  '推动器', '加速器', '助推器', '发动机', '黏合剂', '催化剂', '组合拳', '合力',
  '蓝图', '路线图', '施工图', '任务书', '时间表', '总开关',
  '压舱石', '奠基石', '先行者', '探路石', '试验田', '样板', '护路石',
  '动力源', '主引擎', '总牵引', '主抓手',
  // 成语化的比喻惯用语
  '钉钉子精神', '钉钉子', '一盘棋', '一竿子插到底', '三级跳',
  '最后一公里', '最后一公里问题', '放管服', '加减乘除',
  // 景物意象的喻体
  '号角', '号角已经吹响', '春潮', '春潮澎湃', '千帆竞发', '破浪',
  '扬帆', '画卷', '引擎轰鸣',
]

// 政务工具比喻的喻体：用于判定比喻的倾向。
const OFFICIAL_METAPHOR_PATTERN =
  /抓手|引擎|杠杆|基石|纽带|桥梁|载体|平台|推动器|加速器|助推器|发动机|黏合剂|催化剂|组合拳|合力|蓝图|路线图|施工图|任务书|时间表|总开关|压舱石|奠基石|先行者|探路石|试验田|样板|护路石|动力源|总牵引|一盘棋|钉钉子|一竿子插到底|最后一公里/

// 景物意象的喻体：用于判定比喻的倾向。
const SCENIC_METAPHOR_PATTERN =
  /山|水|河|海|风|雨|云|花|草|树|鸟|舟|帆|路|桥|春|秋|晨|暮|号角|春潮|千帆|破浪|扬帆|画卷|浪潮|航程|号角声/

/** 比喻句式模板：中文里"把/将 X 喻为/比作 Y"的典型结构。 */
const METAPHOR_TEMPLATES = [
  /[^。！？\n]{0,30}(?:把|将)[^。！？\n]{2,40}(?:喻为|比作|比作|称之为|称为|形容为)[^。！？\n]{2,30}[。！？]/gu,
  /[^。！？\n]{0,30}(?:像|如同|犹如|好比|宛如)[^。！？\n]{3,40}[。！？]/gu,
]

/**
 * 把文本切成段落，保留非空行。
 * @param {string} text - 纯文本。
 * @returns {string[]} 段落数组。
 */
export function splitParagraphs(text) {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
}

/**
 * 把文本切成句子。
 * @param {string} text - 纯文本。
 * @returns {string[]} 句子数组。
 */
export function splitSentences(text) {
  return text
    .split(/(?<=[。！？；])/u)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
}

/**
 * 识别段落的层级序号。
 *
 * 标题行与正文常在同一行（"（一）大力推动…下沉。聚焦基层…"）。
 * 这里只取序号后的**首句**作为标题，剩余部分留给正文统计——
 * 否则标题会吞掉整段，篇幅比例就全错了。
 *
 * @param {string} paragraph - 段落文本。
 * @returns {{ level: number, label: string, title: string, body: string } | null} 命中则返回层级信息。
 */
export function detectHeading(paragraph) {
  for (const pattern of HEADING_PATTERNS) {
    const match = pattern.re.exec(paragraph)
    if (match !== null) {
      const rest = (match[2] ?? '').trim()
      const { title, body } = splitHeadingTitle(rest)
      // 用实际匹配到的序号（"二、"而不是固定的"一、"），否则大纲里各条会显示成同一个序号。
      const label = typeof pattern.shape === 'function' ? pattern.shape(match) : ''
      return { level: pattern.level, label, title, body }
    }
  }
  return null
}

/**
 * 把"标题 + 可能的正文"拆开。
 *
 * 标题以句号、句号前的分号，或固定字数上限为界。政务材料的分条标题
 * 一般不超过 20 字，超过就说明后面跟的是正文。
 *
 * @param {string} rest - 序号之后的文本。
 * @returns {{ title: string, body: string }} 标题与剩余正文。
 */
function splitHeadingTitle(rest) {
  const MAX_HEADING_CHARS = 24
  const stop = rest.search(/[。！？；]/u)
  if (stop !== -1 && stop <= MAX_HEADING_CHARS) {
    return { title: rest.slice(0, stop).trim(), body: rest.slice(stop).trim() }
  }
  if (rest.length <= MAX_HEADING_CHARS) {
    return { title: rest, body: '' }
  }
  // 超长且无句号：按逗号找第一个自然断点，仍超长则按字数硬切。
  const comma = rest.indexOf('，')
  if (comma !== -1 && comma <= MAX_HEADING_CHARS) {
    return { title: rest.slice(0, comma).trim(), body: rest.slice(comma).trim() }
  }
  return { title: rest.slice(0, MAX_HEADING_CHARS).trim(), body: rest.slice(MAX_HEADING_CHARS).trim() }
}

/**
 * 析出正文里的层级大纲。
 * @param {string} text - 纯文本。
 * @returns {Array<{ level: number, label: string, title: string, body: string, index: number }>} 大纲条目。
 */
export function extractOutline(text) {
  const outline = []
  for (const paragraph of splitParagraphs(text)) {
    const heading = detectHeading(paragraph)
    if (heading !== null) {
      outline.push({ ...heading, index: outline.length })
    }
  }
  return outline
}

/**
 * 分析文体：句长、凝练度、语气标记、段长分布。
 * @param {string} text - 纯文本。
 * @returns {object} 文体统计。
 */
export function analyzeRegister(text) {
  const sentences = splitSentences(text)
  const paragraphs = splitParagraphs(text)
  const lengths = sentences.map((s) => s.length)
  const avg = lengths.length > 0 ? lengths.reduce((a, b) => a + b, 0) / lengths.length : 0
  const sorted = [...lengths].sort((a, b) => a - b)
  const median = sorted.length > 0 ? sorted[Math.floor(sorted.length / 2)] : 0

  const siziCount = countOccurrences(text, SIZI_TERMS)
  const paragraphLengths = paragraphs.map((p) => p.length)
  const paraAvg = paragraphLengths.length > 0
    ? paragraphLengths.reduce((a, b) => a + b, 0) / paragraphLengths.length
    : 0

  /** @type {Record<string, number>} */
  const tone = {}
  for (const [key, markers] of Object.entries(TONE_MARKERS)) {
    tone[key] = countOccurrences(text, markers)
  }

  const dominantTone = Object.entries(tone).sort((a, b) => b[1] - a[1])[0]
  const siziDensity = text.length > 0 ? (siziCount * 4) / text.length : 0

  return {
    charCount: text.length,
    paragraphCount: paragraphs.length,
    sentenceCount: sentences.length,
    avgSentenceLength: round(avg, 1),
    medianSentenceLength: median,
    longestSentence: lengths.length > 0 ? Math.max(...lengths) : 0,
    avgParagraphLength: round(paraAvg, 1),
    siziTermCount: siziCount,
    siziDensity: round(siziDensity, 4),
    toneMarkers: tone,
    dominantTone: dominantTone && dominantTone[1] > 0 ? dominantTone[0] : 'none',
    longestSentenceSample: sentences.length > 0
      ? sentences.reduce((a, b) => (b.length > a.length ? b : a), '').slice(0, 120)
      : '',
  }
}

/**
 * 分析结构：层级、章节配比、条目对称性。
 *
 * 篇幅配比按**一级章节**计算（读者感知的是"哪部分最重要"），
 * 二级条目的正文归入它所属的一级章节。
 *
 * @param {string} text - 纯文本。
 * @returns {object} 结构统计。
 */
export function analyzeStructure(text) {
  const paragraphs = splitParagraphs(text)
  const outline = extractOutline(text)
  const levels = {}
  for (const item of outline) {
    levels[item.level] = (levels[item.level] ?? 0) + 1
  }

  // 逐段扫描，记录每个标题的层级、标题文字与紧随其后的正文。
  /** @type {Array<{ level: number, title: string, bodyChars: number }>} */
  const sections = []
  let current = null

  for (const paragraph of paragraphs) {
    const heading = detectHeading(paragraph)
    if (heading !== null) {
      current = { level: heading.level, title: heading.title, bodyChars: heading.body.length }
      sections.push(current)
      continue
    }
    if (current !== null) {
      current.bodyChars += paragraph.length
    }
  }

  // 一级章节的篇幅：把二级条目的正文累加到所属的一级章节。
  /** @type {Array<{ title: string, length: number }>} */
  const topSections = []
  /** @type {{ level: number, title: string, length: number } | null} */
  let top = null
  for (const section of sections) {
    if (section.level === 1) {
      top = { level: 1, title: section.title, length: section.bodyChars }
      topSections.push(top)
    } else if (top !== null) {
      top.length += section.bodyChars
    }
  }

  const total = topSections.reduce((sum, s) => sum + s.length, 0)
  const ratios = topSections.map((s) => ({
    title: s.title,
    length: s.length,
    ratio: total > 0 ? round(s.length / total, 3) : 0,
  }))

  // 分条标题（所有层级）用于动作句式统计。
  const itemTitles = outline.filter((o) => o.level >= 1).map((o) => o.title)
  const verbLed = itemTitles.filter((t) => isVerbLedTitle(t))

  return {
    headingCount: outline.length,
    levelCounts: levels,
    maxLevel: outline.length > 0 ? Math.max(...outline.map((o) => o.level)) : 0,
    outline,
    sectionLengths: ratios,
    /** 篇幅最大的三个部分，用于判断重心所在。 */
    heaviestSections: [...ratios].sort((a, b) => b.length - a.length).slice(0, 3),
    itemTitleCount: itemTitles.length,
    /** 分条标题中动宾开头者的比例，衡量"要点归纳是否落在动作上"。 */
    verbLedRatio: itemTitles.length > 0 ? round(verbLed.length / itemTitles.length, 3) : 0,
    verbLedTitles: verbLed,
    /** 分条标题的平均字数，反映标题的凝练程度。 */
    avgItemTitleLength: itemTitles.length > 0
      ? round(itemTitles.reduce((sum, t) => sum + t.length, 0) / itemTitles.length, 1)
      : 0,
  }
}

/**
 * 分析要点归纳方式：数字、并列项、归因、举措句式。
 * @param {string} text - 纯文本。
 * @returns {object} 归纳方式统计。
 */
export function analyzeSummarization(text) {
  const sentences = splitSentences(text)
  const paragraphs = splitParagraphs(text)

  const numbers = text.match(/\d+(?:\.\d+)?\s*(?:%|％|亿|万|千|项|个|次|人|家|件|起|倍|百分点|万元|亿元)?/gu) ?? []
  const percentFigures = text.match(/\d+(?:\.\d+)?\s*(?:%|％|百分点)/gu) ?? []
  const comparative = text.match(/(?:同比|环比|较去年|较上年|比上年|增长|下降|提升|提高|减少)[^。！？\n]{0,10}\d+(?:\.\d+)?\s*(?:%|％|百分点|倍)?/gu) ?? []

  // 并列要点："一是…二是…"或"1. … 2. …"的并列连接词密度。
  const parallelMarkers = ['一是', '二是', '三是', '四是', '五是', '一是', '第一', '第二', '第三', '首先', '其次', '再次', '最后']
  const parallelCount = countOccurrences(text, parallelMarkers)

  // 归因与问题句式。
  const problemMarkers = ['存在', '问题', '不足', '薄弱', '差距', '不够', '有待', '仍然', '短板', '难']
  const causeMarkers = ['原因是', '由于', '主要在于', '根源', '究其原因', '根本在于', '因为']
  const measureMarkers = ['下步', '下一步', '今后', '将要', '拟', '计划', '切实加强', '着力', '持续']

  const sectionLeads = paragraphs
    .filter((p) => detectHeading(p) === null)
    .slice(0, 40)
    .map((p) => p.slice(0, 28))

  return {
    numberFigureCount: numbers.length,
    percentFigureCount: percentFigures.length,
    comparativeCount: comparative.length,
    /** 每个千字包含的数字个数，衡量"用数据说话"的密度。 */
    figureDensity: text.length > 0 ? round((numbers.length * 1000) / text.length, 2) : 0,
    parallelMarkerCount: parallelCount,
    problemMarkerCount: countOccurrences(text, problemMarkers),
    causeMarkerCount: countOccurrences(text, causeMarkers),
    measureMarkerCount: countOccurrences(text, measureMarkers),
    /** 段落起始句样本，展示"要点如何起头"。 */
    paragraphLeadSamples: sectionLeads,
    /** 数字出现最多的位置偏前还是偏后。 */
    dataPosition: numbers.length > 0
      ? round(text.indexOf(numbers[0]) / Math.max(text.length, 1), 3)
      : 0,
  }
}

/**
 * 分析比喻：信号词命中、句式匹配、喻体来源。
 * @param {string} text - 纯文本。
 * @returns {object} 比喻统计。
 */
export function analyzeMetaphor(text) {
  const sentences = splitSentences(text)
  const hits = []

  for (const sentence of sentences) {
    const matched = METAPHOR_SIGNALS.filter((signal) => sentence.includes(signal))
    const templateMatch = METAPHOR_TEMPLATES.some((re) => re.test(sentence))
    if (matched.length > 0 || templateMatch) {
      hits.push({
        sentence: sentence.slice(0, 160),
        signals: matched,
        template: templateMatch,
      })
    }
  }

  const bySignal = {}
  for (const hit of hits) {
    for (const signal of hit.signals) {
      bySignal[signal] = (bySignal[signal] ?? 0) + 1
    }
  }

  // 比喻句占全部句子的比例。
  const ratio = sentences.length > 0 ? round(hits.length / sentences.length, 3) : 0

  // 判断是"政务比喻"（用工作/政策作喻体）还是"文学比喻"（用意象）。
  const officialMetaphors = hits.filter((h) => OFFICIAL_METAPHOR_PATTERN.test(h.sentence))
  const scenicMetaphors = hits.filter((h) => SCENIC_METAPHOR_PATTERN.test(h.sentence))

  return {
    metaphorCount: hits.length,
    metaphorSentenceRatio: ratio,
    signalsUsed: Object.entries(bySignal).sort((a, b) => b[1] - a[1]).map(([signal, count]) => ({ signal, count })),
    /** 高频比喻信号词，供模型学习该文风的惯用喻体。 */
    topSignals: Object.entries(bySignal).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([s, c]) => `${s}×${c}`),
    officialMetaphorCount: officialMetaphors.length,
    scenicMetaphorCount: scenicMetaphors.length,
    /** 比喻的用法倾向：政务工具比喻 / 景物比喻 / 无明显偏好。 */
    metaphorTendency: officialMetaphors.length > scenicMetaphors.length * 2
      ? '政务工具比喻为主（抓手、引擎、纽带类）'
      : scenicMetaphors.length > officialMetaphors.length * 2
        ? '景物意象比喻为主'
        : officialMetaphors.length > 0 || scenicMetaphors.length > 0
          ? '两者兼用'
          : '未见明显比喻',
    samples: hits.slice(0, 8),
  }
}

/**
 * 对一份范本做完整的机械分析。
 * @param {string} text - 纯文本。
 * @param {string} [title] - 范本标题（文件名或文档标题）。
 * @returns {object} 完整分析结果。
 */
export function analyzeTemplate(text, title = '') {
  return {
    title,
    register: analyzeRegister(text),
    structure: analyzeStructure(text),
    summarization: analyzeSummarization(text),
    metaphor: analyzeMetaphor(text),
  }
}

/**
 * 统计一组字符串在文本中出现的总次数。
 * @param {string} text - 被搜索文本。
 * @param {string[]} needles - 搜索词。
 * @returns {number} 出现次数。
 */
function countOccurrences(text, needles) {
  let count = 0
  for (const needle of needles) {
    if (needle.length === 0) continue
    let index = text.indexOf(needle)
    while (index !== -1) {
      count++
      index = text.indexOf(needle, index + needle.length)
    }
  }
  return count
}

/**
 * 保留两位小数的四舍五入。
 * @param {number} value - 原值。
 * @param {number} [digits] - 小数位数。
 * @returns {number} 结果。
 */
function round(value, digits) {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}
