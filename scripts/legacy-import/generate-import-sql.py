import json
d=json.load(open('scripts/legacy-import/source-analysis.json'))
rows=d['rows']; valid=set(d['valid_rows'])
out=[]
for r in rows:
    if r['row'] not in valid: continue
    name=r['name'].replace("'","''")
    out.append(
      "select * from public.import_legacy_loan("
      f"'xlsx:Sheet1:row{r['row']}', '{name}', '{r['date']}'::date, "
      f"{r['principal']}, {r['interest']}, {r['total']}, {r['daily']}, {r['paid']}, {r['balance']});"
    )
with open('scripts/legacy-import/import-27-valid-rows.sql','w') as f:
    f.write("\n".join(out)+"\n")
print(len(out),'statements')
