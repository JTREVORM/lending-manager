"""Validate the legacy source register, row by row, into source-analysis.json.

The register and everything derived from it carry 49 borrowers' names against
their loan amounts, repayment history and outstanding debts. This repository is
public, so none of it is committed: the register is supplied out of band and
its derivatives are produced here and gitignored.

    python3 -I scripts/legacy-import/validate-source.py [path-to-register.xlsx]

With no argument it looks for the path in LEGACY_SOURCE_REGISTER, then at
scripts/legacy-import/source-register.xlsx (gitignored). See the README in
this directory.
"""

import openpyxl, json, re, unicodedata, os, sys
from datetime import date

DEFAULT_SRC = 'scripts/legacy-import/source-register.xlsx'
SRC = (sys.argv[1] if len(sys.argv) > 1
       else os.environ.get('LEGACY_SOURCE_REGISTER') or DEFAULT_SRC)

if not os.path.exists(SRC):
    sys.exit(
        f"error: the source register is not at {SRC}.\n"
        "       It is deliberately not committed: it holds client personal and\n"
        "       financial data and this repository is public. Put the file there,\n"
        "       pass its path as an argument, or set LEGACY_SOURCE_REGISTER.\n"
        "       See scripts/legacy-import/README.md."
    )

wb=openpyxl.load_workbook(SRC, data_only=True)
ws=wb['Sheet1']

def num(v):
    """Return (value_or_None, raw_text, problem) for a money cell."""
    if v is None: return None, '', 'blank'
    if isinstance(v,(int,float)):
        if float(v)!=int(v): return None, repr(v), 'not a whole number'
        return int(v), str(int(v)), None
    s=str(v).strip()
    if s=='': return None, '', 'blank'
    if re.fullmatch(r'\?+', s): return None, s, 'placeholder "%s"' % s
    # letter-O / letter-l digit confusion
    cleaned=s.replace(',','').replace(' ','')
    if re.fullmatch(r'[0-9OolI]+', cleaned) and re.search(r'[OolI]', cleaned):
        guess=cleaned.replace('O','0').replace('o','0').replace('l','1').replace('I','1')
        return None, s, 'non-numeric characters (reads as "%s"; digits intended are probably %s)' % (s, guess)
    if re.fullmatch(r'-?[0-9]+', cleaned): return int(cleaned), s, None
    return None, s, 'not a number'

rows=[]
for r in range(2, ws.max_row+1):
    c=[ws.cell(row=r,column=i).value for i in range(1,9)]
    if all(x is None or str(x).strip()=='' for x in c): continue
    d=c[0]
    if hasattr(d,'date'): d=d.date()
    name=(str(c[1]).strip() if c[1] is not None else '')
    rec={'row':r,'date':d,'name':name}
    for key,idx in (('principal',2),('interest',3),('total',4),('daily',5),('paid',6),('balance',7)):
        val,raw,prob=num(c[idx])
        rec[key]=val; rec[key+'_raw']=raw; rec[key+'_prob']=prob
    rows.append(rec)

# duplicate-name detection on a normalised key
def norm(n):
    n=unicodedata.normalize('NFKD',n).encode('ascii','ignore').decode()
    n=re.sub(r'[^a-z ]','',n.lower())
    return ' '.join(sorted(n.split()))
from collections import defaultdict
bykey=defaultdict(list)
for rec in rows: bykey[norm(rec['name'])].append(rec['row'])
dupes={k:v for k,v in bykey.items() if len(v)>1}

issues=defaultdict(list)   # row -> list of issue dicts

for rec in rows:
    r=rec['row']
    def add(kind,detail,sev='blocking'):
        issues[r].append({'kind':kind,'detail':detail,'severity':sev})

    # 1. missing / malformed figures
    for key,label in (('principal','Original principal'),('interest','Agreed interest'),
                      ('total','Total contractual repayment'),('daily','Daily repayment'),
                      ('paid','Total already paid'),('balance','Outstanding balance')):
        if rec[key+'_prob']:
            add('missing/malformed', '%s: %s' % (label, rec[key+'_prob']))

    P,I,T,D,PD,B = rec['principal'],rec['interest'],rec['total'],rec['daily'],rec['paid'],rec['balance']

    # 2. total must equal principal + interest
    if None not in (P,I,T) and P+I!=T:
        add('totals do not add up',
            'principal %s + interest %s = %s, but total recorded is %s (out by %s)'
            % (f'{P:,}',f'{I:,}',f'{P+I:,}',f'{T:,}',f'{T-(P+I):+,}'))

    # 3. balance must equal total - paid
    if None not in (T,PD,B) and T-PD!=B:
        add('balance does not reconcile',
            'total %s - paid %s = %s, but balance recorded is %s (out by %s)'
            % (f'{T:,}',f'{PD:,}',f'{T-PD:,}',f'{B:,}',f'{B-(T-PD):+,}'))

    # 4. paid cannot exceed the contractual total
    if None not in (T,PD) and PD>T:
        add('paid exceeds the contract',
            'already paid %s is more than the total repayable %s (by %s)'
            % (f'{PD:,}',f'{T:,}',f'{PD-T:,}'))

    # 5. balance cannot exceed the contractual total, nor be negative
    if None not in (T,B) and B>T:
        add('balance exceeds the contract',
            'balance %s is more than the total repayable %s' % (f'{B:,}',f'{T:,}'))
    if B is not None and B<0:
        add('negative balance','balance recorded as %s' % f'{B:,}')

    # 6. daily repayment sanity
    if None not in (T,D) and D>0:
        days=T/D
        if days<5:
            add('unusual daily repayment',
                'daily %s against a total of %s implies the whole loan clears in %.1f days'
                % (f'{D:,}',f'{T:,}',days))
        elif days>200:
            add('unusual daily repayment',
                'daily %s against a total of %s implies %.0f days (over 6 months)'
                % (f'{D:,}',f'{T:,}',days), 'review')
    if D is not None and PD is not None and D==PD and D>20000:
        add('unusual daily repayment',
            'daily repayment %s is identical to the total already paid — the daily figure looks like a copy of the paid column'
            % f'{D:,}')

    # 7. implausible principal relative to the interest on the same row
    if None not in (P,I,T) and P+I!=T and I>0:
        # does swapping in (T - I) give a round number close to a digit slip?
        implied=T-I
        if implied>0:
            issues[r].append({'kind':'note',
              'detail':'a principal of %s would make the row add up' % f'{implied:,}',
              'severity':'note'})

    # 8. duplicate client name
    k=norm(rec['name'])
    if len(bykey[k])>1:
        others=[x for x in bykey[k] if x!=r]
        add('possible duplicate client',
            'name also appears on row %s' % ', '.join(str(x) for x in others), 'review')
    if not rec['name']:
        add('missing name','no client name recorded')

VALID=[rec for rec in rows if not [i for i in issues[rec['row']] if i['severity']=='blocking']]
HELD=[rec for rec in rows if [i for i in issues[rec['row']] if i['severity']=='blocking']]

out={'rows':rows,'issues':{str(k):v for k,v in issues.items()},
     'dupes':dupes,
     'valid_rows':[r['row'] for r in VALID],'held_rows':[r['row'] for r in HELD]}
with open('scripts/legacy-import/source-analysis.json','w') as f:
    json.dump(out,f,default=str,indent=1)

print('total data rows:', len(rows))
print('valid:', len(VALID), 'held:', len(HELD))
print()
print('--- HELD / EXCEPTION ROWS ---')
for rec in rows:
    ii=issues[rec['row']]
    blocking=[i for i in ii if i['severity']=='blocking']
    review=[i for i in ii if i['severity']=='review']
    if not blocking and not review: continue
    print('Row %d  %s  (%s)' % (rec['row'], rec['name'], rec['date']))
    print('   recorded: principal=%s interest=%s total=%s daily=%s paid=%s balance=%s'
          % (rec['principal_raw'] or '(blank)', rec['interest_raw'] or '(blank)',
             rec['total_raw'] or '(blank)', rec['daily_raw'] or '(blank)',
             rec['paid_raw'] or '(blank)', rec['balance_raw'] or '(blank)'))
    for i in blocking: print('   [HOLD ]', i['kind'].upper()+':', i['detail'])
    for i in review:   print('   [REVIEW]', i['kind'].upper()+':', i['detail'])
    for i in ii:
        if i['severity']=='note': print('   (note )', i['detail'])
    print()

print('--- CLEAN ROWS ---')
for rec in VALID:
    rv=[i for i in issues[rec['row']] if i['severity']=='review']
    print('Row %2d  %-22s %s  P=%9s I=%8s T=%9s D=%7s paid=%8s bal=%9s%s'
      % (rec['row'], rec['name'], rec['date'], f"{rec['principal']:,}", f"{rec['interest']:,}",
         f"{rec['total']:,}", f"{rec['daily']:,}", f"{rec['paid']:,}", f"{rec['balance']:,}",
         '   <-- also flagged for review' if rv else ''))
