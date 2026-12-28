"""Read an Excel workbook (.xlsx) as the text of a CSV, with nothing to install.

An .xlsx file is a zip of XML. Only values are read: no formulas, links or macros are ever run.
"""
import csv
import io
import re
import zipfile
import zlib
from datetime import datetime, timedelta
from decimal import Decimal
from posixpath import join, normpath
from xml.etree import ElementTree

MAX_UNPACKED = 600_000_000  # a small zip can hide a huge file
MAX_COLUMNS = 300
DATE_STYLES = {14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47}
RELATION = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id'


class ExcelError(ValueError):
    """A workbook that cannot be read, in words the person can act on."""


def name_of(element):
    return element.tag.rpartition('}')[2]


def parts_of(book, path, *wanted):
    """Elements of one XML part as they close, so a large sheet never sits in memory whole."""
    with book.open(path) as source:
        if re.search(rb'<!(DOCTYPE|ENTITY)', source.read(4096).replace(b'\0', b''), re.I):
            raise ExcelError('This workbook is not a normal Excel file, so it was not opened')
    with book.open(path) as source:
        root = None
        for event, element in ElementTree.iterparse(source, ('start', 'end')):
            root = element if root is None else root
            if event == 'end' and name_of(element) in wanted:
                yield element
                element.clear()
                if name_of(element) == 'row':
                    for parent in root:
                        if name_of(parent) == 'sheetData':
                            parent.clear()


def written(element):
    """Text of a cell, without the reading aids Excel keeps for some languages."""
    return ''.join((written(child) if name_of(child) == 'r' else child.text or '') for child in element if name_of(child) in ('t', 'r'))


def date_styles(book, files):
    """Which cell styles show a number as a date."""
    if 'xl/styles.xml' not in files:
        return set()
    custom, found = {}, set()
    for part in parts_of(book, 'xl/styles.xml', 'numFmts', 'cellXfs'):
        if name_of(part) == 'numFmts':
            for f in part:
                shown = re.sub(r'"[^"]*"|\\.|\[[^\]]*\]|_.|\*.', '', f.get('formatCode') or '').lower()  # 0" Nos" is a number, whatever its words
                custom[f.get('numFmtId')] = bool(re.search(r'[dyh]|mm|ss', shown))
        else:
            found = {str(i) for i, x in enumerate(part) if custom.get(x.get('numFmtId'), int(x.get('numFmtId') or 0) in DATE_STYLES)}
    return found


def number(text, is_date, start):
    try:
        value = float(text)
    except ValueError:
        return text
    if is_date and 0 < value < 2_958_466:
        moment = start + timedelta(seconds=round(value * 86400))
        return f'{moment:%Y-%m-%d}' if moment.time() == datetime.min.time() else f'{moment:%Y-%m-%d %H:%M:%S}'
    return format(Decimal(f'{value:.15g}'), 'f')  # 9.8111E+9 as 9811100011, and 1499.9999999999998 as 1500


def column(reference):
    place = 0
    for letter in re.match(r'[A-Z]*', reference or '')[0]:
        place = place * 26 + ord(letter) - 64
    return place - 1


def sheets(book, files):
    """(name, path) of the visible sheets in order, and whether dates count from 1904."""
    if 'xl/workbook.xml' not in files or 'xl/_rels/workbook.xml.rels' not in files:
        raise ExcelError('This is not an Excel workbook. Save the list as .xlsx or CSV and choose it again')
    targets = {r.get('Id'): normpath(join('/xl', r.get('Target') or '')).lstrip('/') for r in parts_of(book, 'xl/_rels/workbook.xml.rels', 'Relationship')}
    found, late = [], False
    for part in parts_of(book, 'xl/workbook.xml', 'workbookPr', 'sheet'):
        if name_of(part) == 'workbookPr':
            late = part.get('date1904') in ('1', 'true')
        elif part.get('state', 'visible') == 'visible' and targets.get(part.get(RELATION)) in files:
            found.append((part.get('name') or 'Sheet', targets[part.get(RELATION)]))
    return found, late


def read_sheet(book, path, texts, dates, start):
    out = io.StringIO()
    writer, last, filled = csv.writer(out, lineterminator='\n'), 0, False
    for row in parts_of(book, path, 'row'):
        line = int(row.get('r') or last + 1)
        if not last < line <= 1_048_576:  # Excel's own last row
            raise ExcelError('This workbook is not a normal Excel file, so it was not opened')
        out.write('\n' * max(0, line - last - 1))  # keep Excel's own row numbers, so a problem on line 12 is on row 12
        last, cells, place = line, [], -1
        for cell in row:
            if name_of(cell) != 'c':
                continue
            place = column(cell.get('r')) if cell.get('r') else place + 1
            if not 0 <= place < MAX_COLUMNS:
                continue
            kind, value = cell.get('t'), next((x.text or '' for x in cell if name_of(x) == 'v'), '')
            if kind == 's':
                value = texts[int(value)] if value.isdigit() and int(value) < len(texts) else ''
            elif kind == 'inlineStr':
                value = next((written(x) for x in cell if name_of(x) == 'is'), '')
            elif kind == 'e':
                value = ''  # an error such as #REF! is not a value
            elif kind in (None, 'n') and value:
                value = number(value, cell.get('s') in dates, start)
            cells += [''] * (place - len(cells)) + [value]
        filled = filled or any(x.strip() for x in cells)
        writer.writerow(cells) if cells else out.write('\n')
    return out.getvalue() if filled else ''


def read_workbook(raw):
    """(text, sheet, other sheets with something in them) of the first sheet that is not empty."""
    try:
        with zipfile.ZipFile(io.BytesIO(raw)) as book:
            files = {i.filename: i for i in book.infolist()}
            if sum(i.file_size for i in files.values()) > MAX_UNPACKED:
                raise ExcelError('This workbook is too large to open. Save the sheet as CSV and choose that file')
            listed, late = sheets(book, files)
            texts = [written(x) for x in parts_of(book, 'xl/sharedStrings.xml', 'si')] if 'xl/sharedStrings.xml' in files else []
            dates, start = date_styles(book, files), datetime(1904, 1, 1) if late else datetime(1899, 12, 30)
            for n, (sheet, path) in enumerate(listed):
                text = read_sheet(book, path, texts, dates, start)
                if text:
                    others = [name for name, other in listed[n + 1:] if any(len(row) for row in parts_of(book, other, 'row'))]
                    return text, sheet, others
    except ExcelError:
        raise
    except (zipfile.BadZipFile, zlib.error, ElementTree.ParseError, KeyError, ValueError, RuntimeError, NotImplementedError, EOFError) as problem:
        raise ExcelError('This workbook is damaged or protected, so it could not be read. Open it in Excel, save it again and retry') from problem
    raise ExcelError('This workbook is empty')
