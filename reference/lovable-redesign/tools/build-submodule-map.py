#!/usr/bin/env python3
"""Derive independent submodule identities from the unchanged original sidebar and Agency sections."""
import json,os,re
root=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
import subprocess
nav=json.loads(subprocess.check_output(['bun', 'tools/export-navigation.ts'],cwd=root,text=True))
rm=json.load(open(root+'/tools/route-map.json'))
from urllib.parse import urlsplit,parse_qsl
items=[]
for m in nav['modules']:
 def walk(g):
  for i in g.get('items',[]): items.append(dict(i,module=m['label'],moduleId=m['id']))
  for g2 in g.get('groups',[]): walk(g2)
 walk(m)
for key,sections in nav['agency'].items():
 for s in sections:
  items.append(dict(s,module='Agency',moduleId='agency',group='Agent Banking' if key=='banking' else 'Mobile Money'))
unique={}
for i in items:
 u=urlsplit(i['href']); params=dict(parse_qsl(u.query))
 if not params: continue
 key=u.path+'?'+ '&'.join(k+'='+v for k,v in sorted(params.items()))
 if key in unique: continue
 base=u.path
 if base=='/audit': suffix={'client':'clients','membership':'membership','savings':'savings','benefit_claim':'benefits','loan':'loans'}.get(params.get('entity'),params.get('entity'))+'-history'
 elif base=='/finance': suffix='branch-cash-position'
 elif base=='/settings': suffix=params['section']
 elif base=='/payments/summary': suffix='by-'+params['section']
 elif base=='/member-loans': suffix='qualified-members' if 'qualified' in params else ('loans' if params['tab']=='loans' else 'eligible-members')
 elif base.startswith('/agency'):
  branch='banking' if params.get('module')=='banking' else 'mobile-money'
  # preserve original static banking/money overview destinations; isolate modules below /agency/workspaces
  suffix=None
  path='/agency/workspaces/'+branch+'/'+base.removeprefix('/agency/').strip('/')
  if params.get('section'): path+='/'+params['section']
 elif base=='/reports': suffix=params['group']
 else: suffix=params.get('stage') or params.get('status') or params.get('view') or ('today' if params.get('period')=='today' else None)
 if suffix: path=base+'/'+suffix.replace('_','-')
 source=next((r['source'] for r in rm if r['kind']=='page' and r['route']==base),None)
 if not source: raise Exception((i,base))
 unique[key]={**i,'path':path,'base':base,'fixed':params,'source':source}
entries=list(unique.values())
os.makedirs(root+'/src/architecture',exist_ok=True)
json.dump(entries,open(root+'/tools/submodule-map.json','w'),indent=2)
# all static nav entries as well, for complete hierarchy
json.dump(nav,open(root+'/tools/original-navigation.json','w'),indent=2)
print(len(entries),'dedicated pages')
