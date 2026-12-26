import os,sys,pathlib,subprocess,time,statistics,json,random
# Usage from the Inox checkout: python3 compare.py SCRATCH_ROOT [PROFILE ...]
# SCRATCH_ROOT/fixed/{fast,normal}: matching native executables.
# SCRATCH_ROOT/compile/packages/root: optional extracted Ubuntu Lua/Ruby packages.
# Node and Python are resolved through PATH; Ruby gems disabled.
root=pathlib.Path(sys.argv[1]).resolve(); work=root/'compile'; pkg=work/'packages/root'; work.mkdir(parents=True,exist_ok=True)
baseenv=dict(os.environ,INOX_FULL='0',INOX_L9='0',INOX_SMOKE='0',INOX_TEST='0',INOX_NATIVE_HOST_EVENTS='0')
sizes=[0,100,1000,5000,10000]
for n in sizes:
 for lang in ['nox','js','py','lua','rb']:
  rows=[]
  for i in range(n):
   name=f'f{i:05d}'
   rows.append({'nox':f'to {name} 1 + .','js':f'function {name}(x){{return x+1;}}','py':f'def {name}(x): return x+1','lua':f'function {name}(x) return x+1 end','rb':f'def {name}(x); x+1; end'}[lang])
  last=f'f{n-1:05d}'
  rows.append({'nox':f'41 {last} out' if n else '42 out','js':f'process.stdout.write(String({last}(41)))' if n else 'process.stdout.write("42")','py':f'print({last}(41),end="")' if n else 'print(42,end="")','lua':f'io.write({last}(41))' if n else 'io.write(42)','rb':f'print {last}(41)' if n else 'print 42'}[lang])
  (work/f'{n}.{lang}').write_text('\n'.join(rows)+'\n')
profiles=[
 ('fast-minimal',[str(root/'fixed/fast')],'nox','0'),
 ('fast-L9',[str(root/'fixed/fast')],'nox','1'),
 ('normal-minimal',[str(root/'fixed/normal')],'nox','0'),
 ('TS-minimal',['node','bin/inox.js'],'nox','0'),
 ('TS-L9',['node','bin/inox.js'],'nox','1'),
 ('Lua 5.4.6',[str(pkg/'usr/bin/lua5.4')],'lua','0'),
 ('Ruby 3.2.3',[str(pkg/'usr/bin/ruby3.2'),'--disable-gems'],'rb','0'),
 ('Node 26.13.1',['node'],'js','0'),
 ('Python 3.12.3',['python3'],'py','0')]
for label,cmd,lang,l9 in profiles:
 if len(sys.argv)>2 and label not in sys.argv[2:]:continue
 result={}
 ns=sizes if not label.startswith('TS') else sizes[:-1]
 for n in ns:
  p=work/f'{n}.{lang}'
  result[n]={'bytes':p.stat().st_size,'samples_ms':[]}
 rng=random.Random(137)
 order=ns*5
 for i in range(0,len(order),len(ns)):
  a=order[i:i+len(ns)];rng.shuffle(a);order[i:i+len(ns)]=a
 failed=set()
 for n in order:
  if n in failed:continue
  p=work/f'{n}.{lang}'
  env=dict(baseenv,INOX_WITH_L9=l9)
  if lang=='rb':env['LD_LIBRARY_PATH']=str(pkg/'usr/lib/aarch64-linux-gnu')
  t=time.perf_counter()
  try:r=subprocess.run(['taskset','-c','1',*cmd,str(p)],env=env,capture_output=True,text=True,timeout=25)
  except subprocess.TimeoutExpired:
   result[n]['error']='timeout >25s';failed.add(n);continue
  ms=(time.perf_counter()-t)*1000
  if r.returncode or r.stdout not in ['42','cli-stdlib.nox (basic old-school) loaded42']:
   result[n]['error']={'status':r.returncode,'stdout':r.stdout[-300:],'stderr':r.stderr[-300:]};failed.add(n);continue
  result[n]['samples_ms'].append(round(ms,3))
 for n,d in result.items():
  if d['samples_ms']:d['median_ms']=round(statistics.median(d['samples_ms']),3)
 base=result[0].get('median_ms')
 if base is not None:
  for n,d in result.items():
   if 'median_ms' in d:d['increment_ms']=round(d['median_ms']-base,3)
 (work/(label.replace(' ','-')+'.json')).write_text(json.dumps(result,indent=2)+'\n')
 print(label,{n:(d.get('median_ms'),d.get('increment_ms'),d.get('error')) for n,d in result.items()},flush=True)
