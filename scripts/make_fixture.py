"""生成一个真实的 .docx 测试件，验证插件的 ZIP/XML 文本抽取路径。"""

from docx import Document

doc = Document()
doc.add_paragraph("XX市人民政府办公室关于2024年度工作总结的报告")
doc.add_paragraph("〔2025〕12号")
doc.add_paragraph("市人民政府：")
doc.add_paragraph("今年以来，市政府办公室围绕全市中心工作，统筹推进政务服务提质增效，各项工作取得阶段性成效。")
doc.add_paragraph("一、突出重点，扎实抓好政务服务提质增效")
doc.add_paragraph("（一）大力推动政务服务事项下沉。聚焦基层“一网通办”覆盖率偏低问题，累计下放事项1256项，基层可办率达到98.6%，同比提高12.4个百分点。")
doc.add_paragraph("二、存在的不足")
doc.add_paragraph("一是部分基层政务服务力量薄弱，专职工作人员配备不足。")
doc.add_paragraph("三、下一步工作打算")
doc.add_paragraph("下一步，市政府办公室将聚焦突出问题，以钉钉子精神抓好三件事：一是配齐配强基层力量；二是健全共享机制；三是深化督查问效闭环管理。")

doc.save("test/fixtures/sample-summary.docx")
print("written test/fixtures/sample-summary.docx")
