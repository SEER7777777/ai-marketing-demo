# -*- coding: utf-8 -*-
"""把 _prd_v2.md 渲染成排版好的 docx。

标记约定：
  [COVER] ... [DOCMETA]        封面区
  [META] / [/META]             表格块（首行为表头，| 分隔）
  [PAGEBREAK]                  分页
  # / ## / ###                 三级标题
  > 标题|正文                  强调块
  ``` ```                      代码块
  - 开头                       无序列表
  空行分隔                     正文段落
  其他连续行                   同一段落
"""

import re
import sys

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_LINE_SPACING
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

SRC = r"D:\ai_marketing_demo\prd\_prd_v2.md"
OUT = r"D:\ai_marketing_demo\prd\AI商家营销诊断demo_PRD_v2.0_对齐最新实现.docx"

CN = "微软雅黑"
MONO = "Consolas"
INK = RGBColor(0x1E, 0x29, 0x3B)
BODY = RGBColor(0x33, 0x3D, 0x4A)
SUB = RGBColor(0x2F, 0x3B, 0x4D)
MUTE = RGBColor(0x5A, 0x69, 0x7C)
ACCENT = RGBColor(0xB4, 0x23, 0x2A)
CODE_INK = RGBColor(0x7C, 0x2D, 0x12)
BODY_PT = 10.0
TABLE_PT = 8.5
CONTENT_W = 16.6  # cm


# ============================ 基础工具 ============================

def set_font(run, name=CN, size=BODY_PT, bold=None, italic=None, color=None):
    run.font.name = name
    run.font.size = Pt(size)
    rPr = run._element.get_or_add_rPr()
    rFonts = rPr.find(qn("w:rFonts"))
    if rFonts is None:
        rFonts = OxmlElement("w:rFonts")
        rPr.append(rFonts)
    for attr in ("w:ascii", "w:hAnsi", "w:eastAsia", "w:cs"):
        rFonts.set(qn(attr), name)
    if bold is not None:
        run.font.bold = bold
    if italic is not None:
        run.font.italic = italic
    if color is not None:
        run.font.color.rgb = color
    return run


def shaded(el, fill):
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), fill)
    el.append(shd)


def cell_margins(cell, top=58, bottom=58, left=105, right=80):
    tcPr = cell._tc.get_or_add_tcPr()
    mar = OxmlElement("w:tcMar")
    for side, w in (("top", top), ("bottom", bottom), ("left", left), ("right", right)):
        el = OxmlElement(f"w:{side}")
        el.set(qn("w:w"), str(w))
        el.set(qn("w:type"), "dxa")
        mar.append(el)
    tcPr.append(mar)


def _outline(pPr, level):
    el = OxmlElement("w:outlineLvl")
    el.set(qn("w:val"), str(level))
    pPr.append(el)


def no_borders(tbl):
    tblPr = tbl._tbl.tblPr
    borders = OxmlElement("w:tblBorders")
    for side in ("top", "left", "bottom", "right", "insideH", "insideV"):
        el = OxmlElement(f"w:{side}")
        el.set(qn("w:val"), "none")
        el.set(qn("w:sz"), "0")
        borders.append(el)
    tblPr.append(borders)


def light_borders(tbl, color="CBD5E1"):
    tblPr = tbl._tbl.tblPr
    borders = OxmlElement("w:tblBorders")
    for side in ("top", "left", "bottom", "right", "insideH", "insideV"):
        el = OxmlElement(f"w:{side}")
        el.set(qn("w:val"), "single")
        el.set(qn("w:sz"), "4")
        el.set(qn("w:space"), "0")
        el.set(qn("w:color"), color)
        borders.append(el)
    tblPr.append(borders)


INLINE = re.compile(r"(\*\*[^*]+\*\*|`[^`]+`)")


def add_inline(p, text, size=BODY_PT, color=BODY, base_bold=False):
    for tok in INLINE.split(text):
        if not tok:
            continue
        if tok.startswith("**") and tok.endswith("**") and len(tok) > 4:
            set_font(p.add_run(tok[2:-2]), size=size, bold=True, color=INK)
        elif tok.startswith("`") and tok.endswith("`") and len(tok) > 2:
            set_font(p.add_run(tok[1:-1]), name=MONO, size=size - 0.5, color=CODE_INK,
                     bold=base_bold)
        else:
            set_font(p.add_run(tok), size=size, color=color, bold=base_bold or None)


# ============================ 文档骨架 ============================

doc = Document()
sec = doc.sections[0]
sec.page_width, sec.page_height = Cm(21.0), Cm(29.7)
sec.left_margin = sec.right_margin = Cm(2.2)
sec.top_margin = Cm(2.1)
sec.bottom_margin = Cm(1.9)

normal = doc.styles["Normal"]
normal.font.name = CN
normal.font.size = Pt(BODY_PT)
normal.element.rPr.rFonts.set(qn("w:eastAsia"), CN)
pf = normal.paragraph_format
pf.line_spacing_rule = WD_LINE_SPACING.MULTIPLE
pf.line_spacing = 1.30
pf.space_after = Pt(4)
pf.space_before = Pt(0)


def add_page_footer():
    p = sec.footer.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    set_font(p.add_run("AI 商家营销诊断 Copilot · PRD v2.0 · 第 "), size=8, color=MUTE)
    run = p.add_run()
    begin = OxmlElement("w:fldChar")
    begin.set(qn("w:fldCharType"), "begin")
    instr = OxmlElement("w:instrText")
    instr.set(qn("xml:space"), "preserve")
    instr.text = " PAGE "
    end = OxmlElement("w:fldChar")
    end.set(qn("w:fldCharType"), "end")
    run._r.append(begin)
    run._r.append(instr)
    run._r.append(end)
    set_font(run, size=8, color=MUTE)
    set_font(p.add_run(" 页"), size=8, color=MUTE)


add_page_footer()

# ============================ 各类块渲染 ============================

def h1(num, title):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(15)
    p.paragraph_format.space_after = Pt(7)
    p.paragraph_format.keep_with_next = True
    pPr = p._p.get_or_add_pPr()
    pbdr = OxmlElement("w:pBdr")
    bottom = OxmlElement("w:bottom")
    bottom.set(qn("w:val"), "single")
    bottom.set(qn("w:sz"), "8")
    bottom.set(qn("w:space"), "5")
    bottom.set(qn("w:color"), "9AA7B8")
    pbdr.append(bottom)
    pPr.append(pbdr)
    _outline(pPr, 0)
    set_font(p.add_run(f"{num}  "), size=14.5, bold=True, color=ACCENT)
    set_font(p.add_run(title), size=14.5, bold=True, color=INK)


def h2(text):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(10)
    p.paragraph_format.space_after = Pt(3)
    p.paragraph_format.keep_with_next = True
    _outline(p._p.get_or_add_pPr(), 1)
    set_font(p.add_run(text), size=11.5, bold=True, color=SUB)


def h3(text):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(7)
    p.paragraph_format.space_after = Pt(2)
    p.paragraph_format.keep_with_next = True
    _outline(p._p.get_or_add_pPr(), 2)
    set_font(p.add_run(text), size=BODY_PT, bold=True, color=INK)


def para(text):
    p = doc.add_paragraph()
    p.paragraph_format.space_after = Pt(4)
    add_inline(p, text)


def bullet(text):
    p = doc.add_paragraph()
    p.paragraph_format.left_indent = Pt(16)
    p.paragraph_format.first_line_indent = Pt(-11)
    p.paragraph_format.space_after = Pt(2)
    p.paragraph_format.line_spacing = 1.38
    set_font(p.add_run("· "), size=BODY_PT, bold=True, color=ACCENT)
    add_inline(p, text)


def _keep_together(row):
    trPr = row._tr.get_or_add_trPr()
    el = OxmlElement("w:cantSplit")
    trPr.append(el)


def callout(title, body):
    t = doc.add_table(rows=1, cols=1)
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    t.autofit = False
    no_borders(t)
    cell = t.cell(0, 0)
    cell.width = Cm(CONTENT_W)
    _keep_together(t.rows[0])
    shaded(cell._tc.get_or_add_tcPr(), "FDF3EE")
    cell_margins(cell, 95, 95, 150, 130)

    p0 = cell.paragraphs[0]
    p0.paragraph_format.space_after = Pt(2)
    p0.paragraph_format.line_spacing = 1.3
    set_font(p0.add_run(title), size=9.3, bold=True, color=RGBColor(0x8A, 0x2A, 0x1B))

    p1 = cell.add_paragraph()
    p1.paragraph_format.space_after = Pt(0)
    p1.paragraph_format.line_spacing = 1.35
    add_inline(p1, body, size=9.3, color=RGBColor(0x4A, 0x38, 0x2C))

    spacer = doc.add_paragraph()
    spacer.paragraph_format.space_after = Pt(3)
    spacer.paragraph_format.line_spacing = 0.6


def code_block(lines):
    t = doc.add_table(rows=1, cols=1)
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    t.autofit = False
    no_borders(t)
    cell = t.cell(0, 0)
    cell.width = Cm(CONTENT_W)
    _keep_together(t.rows[0])
    shaded(cell._tc.get_or_add_tcPr(), "F5F7FA")
    cell_margins(cell, 105, 105, 150, 110)
    first = True
    for line in lines:
        p = cell.paragraphs[0] if first else cell.add_paragraph()
        first = False
        p.paragraph_format.space_after = Pt(0)
        p.paragraph_format.line_spacing = 1.1
        set_font(p.add_run(line if line.strip() else " "), name=MONO, size=8,
                 color=RGBColor(0x30, 0x3A, 0x48))
    spacer = doc.add_paragraph()
    spacer.paragraph_format.space_after = Pt(3)
    spacer.paragraph_format.line_spacing = 0.6


def _display_width(text):
    """粗略显示宽度：中日韩字符算 2，半角算 1。"""
    return sum(2 if ord(ch) > 0x2E7F else 1 for ch in text)


def _longest_token(text):
    """最长不可断片段：英文单词 / 数字 / 文件名不能被硬折，所以要给它留够宽度。"""
    best = 0
    cur = 0
    for ch in text:
        if ch in " /\\|，。；：、（）()[]{}<>「」\"'\u201c\u201d-":
            best = max(best, cur)
            cur = 0
        else:
            cur += 2 if ord(ch) > 0x2E7F else 1
    return max(best, cur)


def _col_widths(rows, ncol):
    """两段式：先保证每列能放下它最长的不可断词，再把剩余宽度按内容体量分配。"""
    half_cm = TABLE_PT * 0.0176   # 8.5pt 下，半角字符约 0.15cm
    pad = 0.42                    # 单元格左右内边距合计

    mins, weights = [], []
    for c in range(ncol):
        col = [r[c] for r in rows if c < len(r) and r[c]]
        longest = max((_longest_token(v) for v in col), default=4)
        mins.append(min(longest, 26) * half_cm + pad)
        body = col[1:] if len(col) > 1 else col
        avg = sum(_display_width(v) for v in body) / max(1, len(body))
        weights.append(max(4.0, min(avg, 54.0)))

    total_min = sum(mins)
    if total_min >= CONTENT_W:
        # 塞不下就等比分摊（此时只能靠字体大小兜底，调用方会降字号）
        scale = CONTENT_W / total_min
        return [m * scale for m in mins]

    rest = CONTENT_W - total_min
    wsum = sum(weights)
    return [mins[i] + rest * weights[i] / wsum for i in range(ncol)]


def table(rows):
    headers, body = rows[0], rows[1:]
    ncol = len(headers)
    t = doc.add_table(rows=1, cols=ncol)
    t.style = "Table Grid"
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    t.autofit = False
    light_borders(t)

    # 固定布局：让 Word 严格按我们给的列宽排，而不是按最长单词撑开
    tblPr = t._tbl.tblPr
    layout = OxmlElement("w:tblLayout")
    layout.set(qn("w:type"), "fixed")
    tblPr.append(layout)
    tblW = OxmlElement("w:tblW")
    tblW.set(qn("w:w"), str(int(CONTENT_W * 567)))
    tblW.set(qn("w:type"), "dxa")
    tblPr.append(tblW)

    widths = _col_widths(rows, ncol)
    grid = t._tbl.tblGrid
    for gc, w in zip(grid.findall(qn("w:gridCol")), widths):
        gc.set(qn("w:w"), str(int(w * 567)))

    def pin_row(row):
        trPr = row._tr.get_or_add_trPr()
        th = OxmlElement("w:tblHeader")
        th.set(qn("w:val"), "true")
        trPr.append(th)

    hdr = t.rows[0]
    pin_row(hdr)

    for cell, val, w in zip(hdr.cells, headers, widths):
        cell.width = Cm(w)
        shaded(cell._tc.get_or_add_tcPr(), "E9EEF5")
        cell_margins(cell)
        cell.text = ""
        p = cell.paragraphs[0]
        p.paragraph_format.space_after = Pt(0)
        p.paragraph_format.line_spacing = 1.12
        add_inline(p, val, size=TABLE_PT, color=INK, base_bold=True)

    for i, row in enumerate(body):
        cells = t.add_row().cells
        if i % 2 == 1:
            for cell in cells:
                shaded(cell._tc.get_or_add_tcPr(), "F7F9FC")
        pin_row(t.rows[-1])
        for cell, val, w in zip(cells, row, widths):
            cell.width = Cm(w)
            cell_margins(cell)
            cell.text = ""
            p = cell.paragraphs[0]
            p.paragraph_format.space_after = Pt(0)
            p.paragraph_format.line_spacing = 1.12
            add_inline(p, val, size=TABLE_PT)

    spacer = doc.add_paragraph()
    spacer.paragraph_format.space_after = Pt(4)
    spacer.paragraph_format.line_spacing = 0.6


# ============================ 解析 ============================

raw = open(SRC, encoding="utf-8").read()
lines = raw.split("\n")

# ---------- ASCII 双引号 → 中文弯引号 ----------
# 只在代码块之外的文本上替换。每个文本单元（段落 / 单元格）内引号数为偶数，
# 所以全局交替替换不会错配。目的：避免 Word 把直角引号当西文标点，中文里看着发虚。
_quote_open = True
_in_fence = False
for _k, _line in enumerate(lines):
    if _line.strip().startswith('```'):
        _in_fence = not _in_fence
        continue
    if _in_fence or chr(34) not in _line:
        continue
    _buf = []
    for _ch in _line:
        if _ch == chr(34):
            _buf.append(chr(0x201C) if _quote_open else chr(0x201D))
            _quote_open = not _quote_open
        else:
            _buf.append(_ch)
    lines[_k] = ''.join(_buf)

i = 0
n = len(lines)

# ---------- 封面 ----------
assert lines[0].strip() == "[COVER]"
i = 1
cover_lines = []
while lines[i].strip() != "[DOCMETA]":
    cover_lines.append(lines[i])
    i += 1
i += 1  # 跳过 [DOCMETA]

cover_lines = [x for x in cover_lines if x.strip()]
p = doc.add_paragraph()
p.paragraph_format.space_before = Pt(74)
set_font(p.add_run(cover_lines[0]), size=10.5, bold=True, color=ACCENT)

p = doc.add_paragraph()
p.paragraph_format.space_after = Pt(2)
set_font(p.add_run(cover_lines[1]), size=26, bold=True, color=INK)

p = doc.add_paragraph()
p.paragraph_format.space_after = Pt(14)
set_font(p.add_run(cover_lines[2]), size=14.5, bold=True, color=SUB)

p = doc.add_paragraph()
p.paragraph_format.space_after = Pt(22)
p.paragraph_format.line_spacing = 1.5
add_inline(p, cover_lines[3], size=10, color=MUTE)

# ---------- 封面后的第一张表 + 分页 ----------
while i < n and not lines[i].startswith("[META]"):
    i += 1
i += 1
meta_rows = []
while i < n and lines[i].strip() != "[/META]":
    cur = lines[i].strip()
    if "|" in cur:
        meta_rows.append([c.strip() for c in cur.strip("|").split("|")])
    i += 1
i += 1
table(meta_rows)

while i < n and lines[i].strip() != "[PAGEBREAK]":
    i += 1
i += 1
doc.add_page_break()

# ---------- 正文 ----------
while i < n:
    line = lines[i]
    s = line.strip()

    if not s:
        i += 1
        continue

    if s == "[PAGEBREAK]":
        doc.add_page_break()
        i += 1
        continue

    if s.startswith("[META]"):
        i += 1
        rows = []
        while i < n and lines[i].strip() != "[/META]":
            cur = lines[i].strip()
            if "|" in cur:
                rows.append([c.strip() for c in cur.strip("|").split("|")])
            i += 1
        i += 1
        if rows:
            table(rows)
        continue

    if s.startswith("```"):
        i += 1
        block = []
        while i < n and not lines[i].strip().startswith("```"):
            block.append(lines[i].rstrip())
            i += 1
        i += 1
        code_block(block)
        continue

    if s.startswith("### "):
        h3(s[4:].strip())
        i += 1
        continue

    if s.startswith("## "):
        h2(s[3:].strip())
        i += 1
        continue

    if s.startswith("# "):
        title = s[2:].strip()
        annex = re.match(r"^(附录\s*[A-Z])[\s　]+(.*)$", title)
        if annex:
            h1(annex.group(1), annex.group(2))
            i += 1
            continue
        m = re.match(r"^(\S+)\s+(.*)$", title)
        if m and re.match(r"^[0-9]+$|^附录\s*[A-Z]$|^[A-Z]$", m.group(1)) is None:
            h1(m.group(1), m.group(2))
        elif m:
            h1(m.group(1), m.group(2))
        else:
            h1("", title)
        i += 1
        continue

    if s.startswith("> "):
        content = s[2:].strip()
        if "|" in content:
            title, body = content.split("|", 1)
            callout(title.strip(), body.strip())
        else:
            callout("重点", content)
        i += 1
        continue

    if s.startswith("- "):
        bullet(s[2:].strip())
        i += 1
        continue

    # 普通段落：把连续非空、非标记的行合并
    buf = [s]
    i += 1
    while i < n:
        nxt = lines[i].strip()
        if (not nxt or nxt.startswith(("[META]", "[/META]", "```", "#", "> ", "- ", "[PAGEBREAK]"))):
            break
        buf.append(nxt)
        i += 1
    para("".join(buf))

# ---------- 后处理：标题紧跟表格时取消 keepNext ----------
# Word 里「keepNext 段落 + 表格」会被整体推到下一页，留下大片空白。
# 只在标题后面接的是表格时去掉 keepNext；接正文时保留，避免标题落单。
from docx.oxml.ns import qn as _qn

body = doc.element.body
kids = list(body.iterchildren())
for idx, el in enumerate(kids):
    if el.tag != _qn("w:p"):
        continue
    pPr = el.find(_qn("w:pPr"))
    if pPr is None:
        continue
    keep = pPr.find(_qn("w:keepNext"))
    if keep is None:
        continue
    nxt = kids[idx + 1] if idx + 1 < len(kids) else None
    if nxt is not None and nxt.tag == _qn("w:tbl"):
        pPr.remove(keep)

doc.save(OUT)
print("saved:", OUT)
print("paragraphs:", len(doc.paragraphs), "tables:", len(doc.tables))
