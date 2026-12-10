import json
d=json.load(open('scripts/legacy-import/source-analysis.json'))
rows=d['rows']; valid=set(d['valid_rows']); held=set(d['held_rows'])
def agg(sel):
    g={'n':0,'P':0,'I':0,'T':0,'paid':0,'bal':0,'daily':0}
    for r in rows:
        if r['row'] not in sel: continue
        g['n']+=1
        for k,src in (('P','principal'),('I','interest'),('T','total'),('paid','paid'),('bal','balance'),('daily','daily')):
            v=r[src]
            if v is not None: g[k]+=v
    return g
def show(label,g):
    print(f"{label}")
    print(f"  rows/loans .................. {g['n']}")
    print(f"  total original principal .... UGX {g['P']:,}")
    print(f"  total agreed interest ....... UGX {g['I']:,}")
    print(f"  total contractual repayment . UGX {g['T']:,}")
    print(f"  total historical repayments .. UGX {g['paid']:,}")
    print(f"  total outstanding balance ... UGX {g['bal']:,}")
    print(f"  sum of daily repayments ..... UGX {g['daily']:,}")
    print()
show('ALL 49 ROWS AS RECORDED (includes the corrupt figures, so these do not reconcile)', agg(set(r['row'] for r in rows)))
show('VALID — ready for import (27 rows)', agg(valid))
show('HELD — awaiting the Secretary (22 rows)', agg(held))
g=agg(valid)
print('Reconciliation check on the valid set:')
print('  principal + interest = %s ; total recorded = %s ; %s' % (f"{g['P']+g['I']:,}", f"{g['T']:,}", 'MATCH' if g['P']+g['I']==g['T'] else 'MISMATCH'))
print('  total - paid         = %s ; balance recorded = %s ; %s' % (f"{g['T']-g['paid']:,}", f"{g['bal']:,}", 'MATCH' if g['T']-g['paid']==g['bal'] else 'MISMATCH'))
# distinct client names across valid set
names=[r['name'] for r in rows if r['row'] in valid]
print('  distinct client names in the valid set:', len(set(names)))
