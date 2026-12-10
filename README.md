# gw-inki-dsh · 范本仿写

DeepSeek Harness 插件：学习指定文件夹里公文范本的**文体、结构、要点归纳方式、比喻用法**，到互联网上检索**国务院、**日报、各级gov公开的总结、计划、专报**作比对样本，然后按学到的那一套写法起草新文稿。

## 安装

**Plugins → Add plugin → 选择本目录**（本地目录安装），或：

```
dsh plugin add <本目录绝对路径>
```

安装后即在 agent 的 skill 目录中出现 `gw-inki-dsh`，可用 `/gw-inki-dsh` 直接调用，也可由模型按描述自动触发。

## 组成

```
index.js                插件入口：注册 skill provider 与三个工具
client.js               客户端半：设置页（settings.section）+ 侧栏面板（sidebar.right.pane.tab）
SKILL.md                指令体（工作流、硬规则、输出契约）
lib/
  extract.mjs           范本抽取：.docx（自解 ZIP+OOXML，无三方依赖）/.txt/.md
  analyze.mjs           机械分析：文体 / 结构 / 要点归纳 / 比喻
  genre.mjs             文种判定（标题词 + 版头特征 + 结构词，带置信度与依据）
  sources.mjs           权威来源白名单、检索式构造、网页正文提取
  config.mjs            配置归一化与优先级（参数 > 配置 > 默认）
  config-schema.mjs     配置 schema 定义（宿主可识别）
  schema.mjs            schemastery 定位（宿主提供，随符号链接安装也能找到）
references/
  genre-handbook.md     文种手册：各类材料的结构骨架与口径要点
  style-dimensions.md   仿写四维度的判定标准与常见误判
  metaphor-library.md   比喻分类库（政务工具 / 景物意象 / 政策比喻）
  authoritative-sources.md  权威来源清单与检索方法
  negative-checklist.md 负面清单：抄写腔、结构漂移、比喻失度、事实风险
docs/DETAIL.md          插件详情页
locale/                 zh.json / en.json 显示元数据
icon.svg                插件图标
test/                   分析引擎、.docx 抽取、配置路由、端到端与真实网络的单元测试
```

## 两个界面

**设置页**（Settings → 范本仿写）

- 参考文档搜索范围：增删目录，相对路径按会话工作区解析，绝对路径直接用
- 联网检索站点：勾选限定 11 个权威站点——XX政府网、XX日报/人民网、XX华网、XX财政部、XX发改委、XX统计局、XX国家税务总局、国家税务总局XX省税务局、国家税务总局XX省XX市税务局、XX省人民政府、XX市人民政府。选中即硬过滤，结果只落在所选站点内（内容均为网站公开信息，不抓取任何涉密内容）
- 每次最多返回几条原文、目录递归深度、默认年份
- 「预览搜索结果」按钮当场扫一遍当前范围，列出能扫到的范本及其文种初判

**侧栏面板**（会话右侧「范本」标签）

- 列出当前范围内的范本，可按路径或文种过滤
- 点一份即出四维分析：文种、文体、结构、要点归纳、比喻
- 内嵌权威公文检索：填主题词与文种，直出 gov.cn 等站点的原文链接与字数

两个界面读写的是同一份配置（Host 侧的 `/gw-inki-dsh/settings` 路由），改一处两边都生效。

## 设计原则

**工具给事实，模型下判断。**

`fanben_analyze` 只做确定性统计：句长分布、层级序号、篇幅占比、数字密度、比喻信号词命中。它不回答"这份材料好不好"。判断——"这是通知体还是报告体""要点归纳落在动作上吗""比喻该用政务型还是景物型"——由模型依据 `references/style-dimensions.md` 的映射表完成。

这样分工的好处：统计结果可复现、不随模型抖动；语义归纳保持灵活。

**学机制不抄句子。**

从范本提取的是结构骨架、归纳动作、句式模板、比喻用法。范本原句只作证据，不作料。抄写腔是仿写失败的头号原因，因此 `references/negative-checklist.md` 把"直接搬用范本原句"列为 P1 首要检查项。

**事实不杜撰。**

材料里没有的数字、文号、人名、日期一律 `【待补：…】`；起草者代拟的设计性内容用 `【示意·待核】`，两者不混用。联网检索到的权威公文只作写法参照，逐条标 URL 与站点名，绝不当作用户单位的数据。

**工具给事实，界面给入口。**

设置页与侧栏面板共用 Host 侧 `/gw-inki-dsh/settings` 路由读写配置，改一处两边生效。配置优先级：调用参数 > 设置里的值 > 内置默认。

## 开发

```bash
node test/engine.test.mjs      # 分析引擎
node test/docx.test.mjs        # .docx 抽取
node test/integration.test.mjs  # 端到端
node test/config.test.mjs      # 配置与 Host 路由
node test/sites.test.mjs       # 站点目录、嵌套去冗余、硬过滤、跳转壳
node test/live.test.mjs        # 真实网络（gov.cn）
node scripts/smoke-route.mjs   # 对活着的 Host 路由做冒烟（需先启动 DSH）
```

**站点抓取体检**（想知道某个站点还能不能抓时跑它）：

```bash
node scripts/check-sites.mjs                  # 逐个站点：首页可达性 + 正文抽取质量
node scripts/probe-site.mjs <列表页地址>       # 单站点深挖：抽几条真实正文页测容器命中率
```

`check-sites.mjs` 用 Node 原生 fetch 直连，不经过 DSH 的 web 服务，所以它测的是"站点本身可不可达、正文能不能抽干净"，与检索服务无关。

测试无需构建步骤。`.docx` 解析用 Node 内置 `zlib` 解 ZIP，不依赖 `python-docx` 等三方库——所以插件可以无构建脚本安装。

`schemastery` 由宿主提供（peerDependency）。插件被安装成 profile 里的符号链接时，Node 的模块解析走不到宿主目录，`lib/schema.mjs` 会退回从 `DSH_INSTALL_DIR` 定位它。

`scripts/make_fixture.py` 用 `python-docx` 生成测试用的 `.docx` 样本（仅开发时需要，运行插件不需要 Python）。

## 许可

MIT
