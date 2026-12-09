// 活着的 Host 路由冒烟测试：确认设置页要用的三个动作都能用。
const base = 'http://127.0.0.1:62136/gw-inki-dsh/settings'
const root = 'C:\\Users\\HP\\Documents\\deepseek-harness\\default-workspace\\示例范本'

const settings = await (await fetch(base)).json()
console.log('settings ok:', settings.ok, '| paths:', JSON.stringify(settings.settings.searchPaths))

const scan = await (await fetch(`${base}?action=scan&root=${encodeURIComponent(root)}`)).json()
console.log('scan ok:', scan.ok, '| count:', scan.count)
for (const f of scan.files ?? []) {
  console.log(`  · ${f.relPath} [${f.genreName}/${f.genreConfidence}] ${f.charCount}字`)
}

const an = await (await fetch(`${base}?action=analyze&root=${encodeURIComponent(root)}&path=${encodeURIComponent('市局2024年度工作总结.txt')}`)).json()
console.log('analyze ok:', an.ok, '| err:', an.error ?? '')
if (an.ok) {
  console.log('  genre:', an.analysis.genre.best.name, an.analysis.genre.confidence)
  console.log('  register avgSentence:', an.analysis.register.avgSentenceLength)
  console.log('  structure levels:', JSON.stringify(an.analysis.structure.levelCounts))
  console.log('  metaphor:', an.analysis.metaphor.metaphorCount, an.analysis.metaphor.metaphorTendency)
}
