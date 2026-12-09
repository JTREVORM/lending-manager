"""Build the Secretary's exception report for the held rows, as CSV and Excel.

Reads `source-analysis.json` (produced by validate-source.py) and writes both
the working CSV and the formatted workbook the Secretary actually fills in.

    python3 -I scripts/legacy-import/generate-exception-report.py

Neither output is committed: both carry the held borrowers' names against their
loan figures, and this repository is public. They are produced on demand and
handed to the Secretary directly. See README.md in this directory.

Outputs (both gitignored):
    docs/legacy-import-exceptions.csv
    docs/Polytos-Legacy-Import-Exception-Report.xlsx
"""

import csv
import json
import os
import sys

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

ANALYSIS = 'scripts/legacy-import/source-analysis.json'
CSV_OUT = 'docs/legacy-import-exceptions.csv'
XLSX_OUT = 'docs/Polytos-Legacy-Import-Exception-Report.xlsx'

if not os.path.exists(ANALYSIS):
    sys.exit(
        f"error: {ANALYSIS} is missing.\n"
        "       Run: python3 -I scripts/legacy-import/validate-source.py\n"
        "       See scripts/legacy-import/README.md."
    )

data = json.load(open(ANALYSIS))
rows_by_number = {r['row']: r for r in data['rows']}
issues = {int(k): v for k, v in data['issues'].items()}
held = sorted(data['held_rows'])

# A client appearing on two rows is recorded against both, so the Secretary
# sees it from either row rather than only from the second.
dupe_rows = {}
for _key, rowlist in data['dupes'].items():
    for rn in rowlist:
        dupe_rows[rn] = [x for x in rowlist if x != rn]


def faults(rn):
    out = [f"{i['kind']}: {i['detail']}" for i in issues.get(rn, [])]
    if rn in dupe_rows:
        others = ' and '.join(str(x) for x in dupe_rows[rn])
        out.append(
            'duplicate client: the same client is also recorded on row '
            f'{others}. Only one loan can be active, so the Owner must say '
            'which agreement stands.'
        )
    return out


# ---------------------------------------------------------------------------
# CSV — the plain working copy
# ---------------------------------------------------------------------------
FIELDS = [
    'excel_row', 'client_name', 'loan_date',
    'recorded_principal', 'recorded_interest', 'recorded_total',
    'recorded_daily', 'recorded_paid', 'recorded_balance',
    'severity', 'discrepancies',
    'CONFIRMED_principal', 'CONFIRMED_interest', 'CONFIRMED_total',
    'CONFIRMED_daily', 'CONFIRMED_paid', 'CONFIRMED_balance',
    'secretary_note',
]

os.makedirs('docs', exist_ok=True)
with open(CSV_OUT, 'w', newline='') as fh:
    w = csv.DictWriter(fh, fieldnames=FIELDS)
    w.writeheader()
    for rn in held:
        r = rows_by_number[rn]
        w.writerow({
            'excel_row': rn,
            'client_name': r['name'] or '',
            'loan_date': r['date'] or '',
            'recorded_principal': r['principal'] if r['principal'] is not None else '',
            'recorded_interest': r['interest'] if r['interest'] is not None else '',
            'recorded_total': r['total'] if r['total'] is not None else '',
            'recorded_daily': r['daily'] if r['daily'] is not None else '',
            'recorded_paid': r['paid'] if r['paid'] is not None else '',
            'recorded_balance': r['balance'] if r['balance'] is not None else '',
            'severity': 'HOLD',
            'discrepancies': ' | '.join(faults(rn)),
            'CONFIRMED_principal': '', 'CONFIRMED_interest': '',
            'CONFIRMED_total': '', 'CONFIRMED_daily': '',
            'CONFIRMED_paid': '', 'CONFIRMED_balance': '',
            'secretary_note': '',
        })

# ---------------------------------------------------------------------------
# Excel — what the Secretary is actually given
# ---------------------------------------------------------------------------
FONT = 'Arial'
NAVY, LBLUE, YELLOW = '1F3864', 'D9E2F3', 'FFFF00'
GREY, RED, GREEN = 'F2F2F2', 'C00000', '006100'
THIN = Side(style='thin', color='BFBFBF')
MED = Side(style='medium', color=NAVY)
BOX = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)


def body(sz=10, bold=False, color='000000', italic=False):
    return Font(name=FONT, size=sz, bold=bold, color=color, italic=italic)


wb = Workbook()

# --- Instructions ----------------------------------------------------------
ws = wb.active
ws.title = 'Instructions'
ws.sheet_view.showGridLines = False
for col, width in (('A', 3), ('B', 26), ('C', 96)):
    ws.column_dimensions[col].width = width

ws['B2'] = 'Polytos Management System — Legacy Loan Import'
ws['B2'].font = Font(name=FONT, size=16, bold=True, color=NAVY)
ws['B3'] = f'Exception report: {len(held)} records held for Secretary correction'
ws['B3'].font = Font(name=FONT, size=12, color='404040')

r = 5


def para(label, text, rr):
    ws[f'B{rr}'] = label
    ws[f'B{rr}'].font = body(10, bold=True, color=NAVY)
    ws[f'B{rr}'].alignment = Alignment(vertical='top')
    ws[f'C{rr}'] = text
    ws[f'C{rr}'].font = body(10)
    ws[f'C{rr}'].alignment = Alignment(wrap_text=True, vertical='top')
    ws.row_dimensions[rr].height = max(15, 13 * (len(text) // 92 + 1))
    return rr + 1


r = para('What this is',
         'The business is moving onto the Polytos Management System carrying 49 loans already '
         'written on paper. 27 of those records reconcile exactly and are ready to import. The '
         f'{len(held)} records in this workbook do not reconcile and have been HELD. Nothing about '
         'them has been entered into the system, and nothing will be until the figures below are '
         'confirmed.', r)
r = para('Why each was held',
         'Every held record failed one or more arithmetic checks: the principal plus the interest '
         'did not equal the recorded total; the total less the amount paid did not equal the '
         'recorded balance; more was recorded as repaid than was ever owed; a figure was blank, was '
         'a "????" placeholder, or was typed with a letter in place of a digit; or the daily '
         'collection figure could not be right for the size of the loan. The exact fault for each '
         'record is spelled out in its own column.', r)
r = para('What the Secretary does',
         'Open the "Held Records" sheet. For each row, check the original paper register and the '
         "client's loan agreement, then type the correct figures into the six yellow CONFIRMED "
         'columns. Add a short note saying what was wrong and what you checked against. Leave the '
         'grey columns alone: they are the figures as they were recorded, and they are the audit '
         'trail.', r)
r = para('Checks that help you',
         'Two columns to the right of your entries check your arithmetic as you type. "Totals '
         'check" confirms principal + interest = total. "Balance check" confirms total - paid = '
         'balance. Both must read OK before a record can be imported. They stay blank until you '
         'have filled in the figures they need.', r)
r = para('Figures you cannot find',
         'If the paper register does not answer a figure, leave it blank and say so in the note. Do '
         'not estimate and do not copy a figure from a similar loan. An invented figure is worse '
         'than a blank one: a blank record stays held, an invented one becomes a loan balance a '
         'borrower is held to.', r)
if dupe_rows:
    pairs = sorted({tuple(sorted([rn] + dupe_rows[rn])) for rn in dupe_rows})
    joined = '; '.join(' and '.join(str(x) for x in p) for p in pairs)
    r = para('A client recorded twice',
             f'Rows {joined} record the same client more than once. The business allows one active '
             'loan per client, so if both records are corrected only one can be imported, and the '
             'Owner must decide which agreement stands. Say in the note which is the live loan.', r)
r = para('When you are finished',
         'Save the workbook and return it. Each corrected record is re-checked by the import before '
         'anything is written, and a record whose figures still do not reconcile is refused again '
         'rather than imported with a balance that does not add up.', r)

r += 1
ws[f'B{r}'] = 'LEGEND'
ws[f'B{r}'].font = body(11, bold=True, color=NAVY)
r += 1
for fill, name, meaning in (
    (YELLOW, 'Yellow', 'Type here. These are the six confirmed figures and your note.'),
    (GREY, 'Grey', 'The figure as recorded in the paper register. Do not change.'),
    (LBLUE, 'Blue', 'Calculated for you. Do not type over it.'),
):
    ws[f'B{r}'] = name
    ws[f'B{r}'].fill = PatternFill('solid', fgColor=fill)
    ws[f'B{r}'].font = body(10, bold=True)
    ws[f'B{r}'].border = BOX
    ws[f'C{r}'] = meaning
    ws[f'C{r}'].font = body(10)
    r += 1

r += 1
ws[f'B{r}'] = 'EXAMPLE'
ws[f'B{r}'].font = body(11, bold=True, color=NAVY)
r += 1
ws[f'C{r}'] = ('The figures below show the expected format only. They are not a real client and '
               'must not be copied into the Held Records sheet.')
ws[f'C{r}'].font = body(9, italic=True, color=RED)
ws[f'C{r}'].alignment = Alignment(wrap_text=True, vertical='top')
ws.row_dimensions[r].height = 28
r += 1

for label, value in (
    ('CONFIRMED principal', 300000),
    ('CONFIRMED interest', 90000),
    ('CONFIRMED total', 390000),
    ('CONFIRMED daily', 6500),
    ('CONFIRMED paid', 180000),
    ('CONFIRMED balance', 210000),
    ('Secretary note', 'Total was mis-added in the register. Checked against the signed agreement.'),
):
    ws[f'B{r}'] = label
    ws[f'B{r}'].font = body(9, bold=True)
    ws[f'B{r}'].alignment = Alignment(horizontal='right')
    c = ws[f'C{r}']
    c.value = value
    c.font = body(10)
    c.fill = PatternFill('solid', fgColor=YELLOW)
    c.border = BOX
    if isinstance(value, int):
        c.number_format = '#,##0'
        c.alignment = Alignment(horizontal='left')
    else:
        c.alignment = Alignment(wrap_text=True, vertical='top')
    r += 1

r += 1
ws[f'B{r}'] = 'Source'
ws[f'B{r}'].font = body(9, bold=True, color='808080')
ws[f'C{r}'] = ('Every figure in the Held Records sheet is reproduced exactly from the supplied '
               'register, sheet Sheet1, rows 2-50. The validation rules and the per-row fault text '
               'are generated by scripts/legacy-import/validate-source.py. Nothing in this workbook '
               'has been estimated or invented.')
ws[f'C{r}'].font = body(9, color='808080')
ws[f'C{r}'].alignment = Alignment(wrap_text=True, vertical='top')
ws.row_dimensions[r].height = 40

# --- Held Records ----------------------------------------------------------
hs = wb.create_sheet('Held Records')
hs.sheet_view.showGridLines = False

COLS = [
    ('Register\nrow', 7, 'grey', 'int'),
    ('Client name', 24, 'grey', 'text'),
    ('Loan date', 12, 'grey', 'date'),
    ('Principal', 13, 'grey', 'money'),
    ('Interest', 13, 'grey', 'money'),
    ('Total\nrepayable', 14, 'grey', 'money'),
    ('Daily\ncollection', 12, 'grey', 'money'),
    ('Paid\nto date', 13, 'grey', 'money'),
    ('Outstanding\nbalance', 14, 'grey', 'money'),
    ('Status', 8, 'grey', 'text'),
    ('What is wrong with this record', 62, 'grey', 'wrap'),
    ('CONFIRMED\nprincipal', 13, 'fill', 'money'),
    ('CONFIRMED\ninterest', 13, 'fill', 'money'),
    ('CONFIRMED\ntotal', 13, 'fill', 'money'),
    ('CONFIRMED\ndaily', 12, 'fill', 'money'),
    ('CONFIRMED\npaid', 13, 'fill', 'money'),
    ('CONFIRMED\nbalance', 14, 'fill', 'money'),
    ('Totals\ncheck', 11, 'calc', 'text'),
    ('Balance\ncheck', 11, 'calc', 'text'),
    ('Secretary note - what was wrong and what you checked', 46, 'fill', 'wrap'),
    ('Checked by', 16, 'fill', 'text'),
    ('Date checked', 13, 'fill', 'date'),
]
FILLS = {'grey': GREY, 'fill': YELLOW, 'calc': LBLUE}

hs['A1'] = f'HELD RECORDS - {len(held)} legacy loans awaiting Secretary correction'
hs['A1'].font = Font(name=FONT, size=13, bold=True, color=NAVY)
hs['A2'] = ('Grey columns are the register as supplied and are the audit trail - do not change them. '
            'Type only in the yellow columns. The two blue check columns verify your arithmetic as '
            'you type.')
hs['A2'].font = body(9, italic=True, color='595959')
hs.merge_cells(start_row=2, start_column=1, end_row=2, end_column=len(COLS))

HEAD = 4
for i, (title, width, kind, fmt) in enumerate(COLS, start=1):
    hs.column_dimensions[get_column_letter(i)].width = width
    c = hs.cell(row=HEAD, column=i, value=title)
    c.font = Font(name=FONT, size=9, bold=True, color='FFFFFF')
    c.fill = PatternFill('solid', fgColor=NAVY)
    c.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)
    c.border = Border(left=THIN, right=THIN, top=MED, bottom=MED)
hs.row_dimensions[HEAD].height = 32

for n, rn in enumerate(held):
    rr = HEAD + 1 + n
    rec = rows_by_number[rn]
    fault = faults(rn)
    fault_text = ('• ' + '\n• '.join(fault)) if len(fault) > 1 else (fault[0] if fault else '')

    vals = [
        rn, rec['name'] or '', rec['date'] or None,
        rec['principal'], rec['interest'], rec['total'],
        rec['daily'], rec['paid'], rec['balance'],
        'HOLD', fault_text,
        None, None, None, None, None, None,
        None, None, None, None, None,
    ]

    for i, (title, width, kind, fmt) in enumerate(COLS, start=1):
        c = hs.cell(row=rr, column=i)
        v = vals[i - 1]
        if v is not None:
            c.value = v
        c.font = body(9)
        c.fill = PatternFill('solid', fgColor=FILLS[kind])
        c.border = BOX
        if fmt == 'money':
            c.number_format = '#,##0;(#,##0);-'
            c.alignment = Alignment(horizontal='right', vertical='top')
        elif fmt == 'int':
            c.number_format = '0'
            c.alignment = Alignment(horizontal='center', vertical='top')
        elif fmt == 'date':
            c.number_format = 'yyyy-mm-dd'
            c.alignment = Alignment(horizontal='center', vertical='top')
        elif fmt == 'wrap':
            c.alignment = Alignment(wrap_text=True, vertical='top')
        else:
            c.alignment = Alignment(vertical='top', wrap_text=(i == 2))

    # A figure that could not be read is marked where it sits, so a gap is
    # never mistaken for a zero.
    for col, key in ((4, 'principal'), (5, 'interest'), (6, 'total'),
                     (7, 'daily'), (8, 'paid'), (9, 'balance')):
        if rec[key] is None:
            c = hs.cell(row=rr, column=col)
            raw = (rec.get(f'{key}_raw') or '').strip()
            c.value = f'"{raw}"' if raw else 'not recorded'
            c.font = body(8, italic=True, color=RED)
            c.number_format = 'General'
            c.alignment = Alignment(horizontal='right', vertical='top')

    hs.cell(row=rr, column=18).value = (
        f'=IF(COUNT(L{rr}:N{rr})<3,"",IF(L{rr}+M{rr}=N{rr},"OK",'
        f'"off by "&TEXT(L{rr}+M{rr}-N{rr},"#,##0")))'
    )
    hs.cell(row=rr, column=19).value = (
        f'=IF(COUNT(N{rr},P{rr},Q{rr})<3,"",IF(N{rr}-P{rr}=Q{rr},"OK",'
        f'"off by "&TEXT(N{rr}-P{rr}-Q{rr},"#,##0")))'
    )
    for col in (18, 19):
        c = hs.cell(row=rr, column=col)
        c.font = body(9, bold=True)
        c.alignment = Alignment(horizontal='center', vertical='top')

    hs.row_dimensions[rr].height = 46

LAST = HEAD + len(held)

tr = LAST + 2
hs.cell(row=tr, column=2, value='Held records as supplied').font = body(10, bold=True, color=NAVY)
c = hs.cell(row=tr, column=1, value=f'=COUNT(A{HEAD + 1}:A{LAST})')
c.font = body(10, bold=True)
c.alignment = Alignment(horizontal='center')
for col in (4, 5, 6, 8, 9):
    L = get_column_letter(col)
    c = hs.cell(row=tr, column=col, value=f'=SUM({L}{HEAD + 1}:{L}{LAST})')
    c.font = body(10, bold=True)
    c.number_format = '#,##0;(#,##0);-'
    c.border = Border(top=MED, bottom=MED)
    c.alignment = Alignment(horizontal='right')

note = hs.cell(row=tr + 1, column=2,
               value=('These totals sum only the figures that were legible, so they do not '
                      'reconcile - that is why these records are held.'))
note.font = body(8, italic=True, color='808080')
hs.merge_cells(start_row=tr + 1, start_column=2, end_row=tr + 1, end_column=11)
note.alignment = Alignment(wrap_text=True, vertical='top')

tr2 = tr + 3
hs.cell(row=tr2, column=2, value='Confirmed by the Secretary').font = body(10, bold=True, color=GREEN)
for col in (12, 13, 14, 16, 17):
    L = get_column_letter(col)
    c = hs.cell(row=tr2, column=col, value=f'=SUM({L}{HEAD + 1}:{L}{LAST})')
    c.font = body(10, bold=True, color=GREEN)
    c.number_format = '#,##0;(#,##0);-'
    c.border = Border(top=MED, bottom=MED)
    c.alignment = Alignment(horizontal='right')
for col, letter in ((18, 'R'), (19, 'S')):
    c = hs.cell(row=tr2, column=col,
                value=f'=COUNTIF({letter}{HEAD + 1}:{letter}{LAST},"OK")&" of {len(held)} OK"')
    c.font = body(9, bold=True, color=GREEN)
    c.alignment = Alignment(horizontal='center')

hs.freeze_panes = f'D{HEAD + 1}'
hs.auto_filter.ref = f'A{HEAD}:V{LAST}'
dv = DataValidation(type='whole', operator='greaterThanOrEqual', formula1='0', allow_blank=True,
                    showErrorMessage=True, errorTitle='Whole shillings only',
                    error='Enter a whole number of shillings, with no letters, spaces or decimal point.')
hs.add_data_validation(dv)
dv.add(f'L{HEAD + 1}:Q{LAST}')
hs.print_title_rows = f'{HEAD}:{HEAD}'
hs.page_setup.orientation = 'landscape'
hs.page_setup.fitToWidth = 1
hs.sheet_properties.pageSetUpPr.fitToPage = True

# --- Fault Summary ---------------------------------------------------------
ss = wb.create_sheet('Fault Summary')
ss.sheet_view.showGridLines = False
for col, width in (('A', 3), ('B', 40), ('C', 9), ('D', 62)):
    ss.column_dimensions[col].width = width

ss['B2'] = f'Why the {len(held)} records were held'
ss['B2'].font = Font(name=FONT, size=13, bold=True, color=NAVY)

CATS = [
    ('Balance does not reconcile', 'balance does not reconcile',
     'Total less the amount paid does not equal the balance written down.'),
    ('Totals do not add up', 'totals do not add up',
     'Principal plus interest does not equal the total repayable.'),
    ('Figure blank or a placeholder', 'missing/malformed',
     'A cell was empty, held "????", or was typed with a letter in place of a digit.'),
    ('Daily collection cannot be right', 'unusual daily repayment',
     'The daily figure is so large against the total that the loan would clear in a day or two.'),
    ('Client recorded twice', 'duplicate client',
     'The same client appears on two rows. Only one loan can be active.'),
]

hr = 4
for i, h in enumerate(('Fault', 'Records', 'What it means'), start=2):
    c = ss.cell(row=hr, column=i, value=h)
    c.font = Font(name=FONT, size=10, bold=True, color='FFFFFF')
    c.fill = PatternFill('solid', fgColor=NAVY)
    c.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)
    c.border = BOX

r = hr + 1
for label, needle, meaning in CATS:
    ss.cell(row=r, column=2, value=label).font = body(10)
    c = ss.cell(row=r, column=3,
                value=f'=COUNTIF(\'Held Records\'!$K${HEAD + 1}:$K${LAST},"*{needle}*")')
    c.font = body(10, bold=True)
    c.alignment = Alignment(horizontal='center')
    c.number_format = '0'
    ss.cell(row=r, column=4, value=meaning).font = body(10)
    ss.cell(row=r, column=4).alignment = Alignment(wrap_text=True, vertical='top')
    for col in (2, 3, 4):
        ss.cell(row=r, column=col).border = BOX
    ss.row_dimensions[r].height = 28
    r += 1

ss.cell(row=r, column=2, value='Records held').font = body(10, bold=True, color=NAVY)
c = ss.cell(row=r, column=3, value=f'=COUNTA(\'Held Records\'!$B${HEAD + 1}:$B${LAST})')
c.font = body(10, bold=True, color=NAVY)
c.alignment = Alignment(horizontal='center')
c.number_format = '0'
for col in (2, 3):
    ss.cell(row=r, column=col).border = Border(top=MED, bottom=MED)
r += 1
n = ss.cell(row=r, column=2,
            value=(f'A record can fail more than one check, so the counts above add to more than '
                   f'{len(held)}. The "Records held" figure counts rows, not faults.'))
n.font = body(8, italic=True, color='808080')
ss.merge_cells(start_row=r, start_column=2, end_row=r, end_column=4)
n.alignment = Alignment(wrap_text=True, vertical='top')

r += 2
ss.cell(row=r, column=2, value='The whole register').font = body(11, bold=True, color=NAVY)
r += 1
for label, value, meaning in (
    ('Rows supplied', len(data['rows']), 'Data rows 2-50 of sheet Sheet1.'),
    ('Ready to import', len(data['valid_rows']), 'Every figure reconciles to the shilling.'),
    ('Held for correction', len(held), 'Listed in the "Held Records" sheet.'),
):
    ss.cell(row=r, column=2, value=label).font = body(10)
    c = ss.cell(row=r, column=3, value=value)
    c.font = body(10, bold=True)
    c.alignment = Alignment(horizontal='center')
    c.number_format = '0'
    ss.cell(row=r, column=4, value=meaning).font = body(10)
    for col in (2, 3, 4):
        ss.cell(row=r, column=col).border = BOX
    r += 1

wb.save(XLSX_OUT)

print(f'{CSV_OUT}: {len(held)} held records')
print(f'{XLSX_OUT}: {len(held)} held records, 3 sheets')
print('Neither file is committed: both carry client names and figures.')
