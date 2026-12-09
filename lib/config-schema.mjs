/**
 * 插件配置的 schema 定义。
 *
 * 单独成文件，让 `index.js` 与单元测试都能引用同一份定义。
 * schemastery 的定位与回退见 `lib/schema.mjs`。
 */

import { DEFAULT_OFFICIAL_SITES, DEFAULT_SEARCH_PATHS } from './config.mjs'
import { live, resolveSchema, SITE_OPTIONS } from './schema.mjs'

const { Schema } = resolveSchema()

/** 各字段的定义。 */
const FIELDS = {
  searchPaths: () => live(Schema.array(Schema.string()).default([...DEFAULT_SEARCH_PATHS])
    .role('checkbox')
    .description('扫描范本时搜索哪些目录（相对工作区或绝对路径）。')),
  officialSites: () => live(Schema.array(Schema.union(SITE_OPTIONS)).default([...DEFAULT_OFFICIAL_SITES])
    .role('checkbox')
    .description('联网检索权威公文时限定哪些政务站点。')),
  maxResults: () => live(Schema.natural().min(1).max(8).default(4)
    .description('每次联网检索最多返回几条原文。')),
  maxDepth: () => live(Schema.natural().min(1).max(12).default(6)
    .description('扫描范本时的目录递归深度。')),
  defaultYear: () => live(Schema.string().default('')
    .description('联网检索时默认的年份；留空表示不限年份。')),
}

/**
 * 构造配置 schema。
 *
 * schemastery 与最小实现都接受"字段表 → object schema"，产物可调用并给出默认值。
 *
 * @returns {object} 配置 schema。
 */
function buildConfig() {
  const built = Object.fromEntries(
    Object.entries(FIELDS).map(([key, make]) => [key, make()]),
  )
  return Schema.object(built)
}

/**
 * 插件配置。
 *
 * `live()` 字段能在设置页直接改；其余字段只能在 cordis.patch.yml 里改。
 */
export const Config = buildConfig()
