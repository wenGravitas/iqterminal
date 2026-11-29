import json,subprocess,pathlib,time,urllib.request,sys
root=pathlib.Path.home()/'.local/share/iq-personal-release1';root.mkdir(mode=0o700,exist_ok=True)
sha='8a13e9da93b895f8f6dc94cb8cd44d09485d2b73';image='iqterminal-personal:8a13e9d'
compose=['docker','compose','-f','/opt/iqterminal/compose.yaml','-f','/opt/iqterminal/compose.staging-order-book.yaml']
services=[('iqterminal-spot-server','spot-collector',18785,'spot-checkpoint.json'),('iqterminal-server','collector',18784,'checkpoint.json'),('iqterminal-history-api','app',18780,None)]
def run(args):return subprocess.check_output(args,stderr=subprocess.STDOUT,text=True)
def health(port,path='/v1/health'):return json.load(urllib.request.urlopen(f'http://127.0.0.1:{port}'+path+('?market=spot' if port==18785 else ''),timeout=5))
report={'source':sha,'image':image,'services':[],'retentionChanged':False,'prototypeFlagsEnabled':False}
planned=json.loads(run(compose+['config','--format','json']))['services']
for name,service,port,checkpoint in services:
 d=json.loads(run(['docker','inspect',name]))[0];env=dict(v.split('=',1) for v in d['Config']['Env']);p=planned[service].get('environment',{})
 assert all(str(env.get(k))==str(p.get(k)) for k in set(env)|set(p) if k not in ['PATH','NODE_VERSION','YARN_VERSION'])
 assert not any(k.startswith(('IQ_STORAGE','IQ_EXECUTION')) and v not in ['0',''] for k,v in env.items())
 if checkpoint:assert not (pathlib.Path('/opt/iqterminal/state')/(checkpoint+'.execution-journal')).exists()
 before=health(port);oldimage=d['Image'];override=root/(service+'-image.yaml');rollback=root/(service+'-rollback.yaml')
 assert not override.exists(),'Preserve existing release records'
 override.write_text(f'services:\n  {service}:\n    image: {image}\n    environment:\n      IQ_BUILD_COMMIT: {sha}\n')
 rollback.write_text(f'services:\n  {service}:\n    image: {oldimage}\n')
 record={'name':name,'oldImage':oldimage,'beforeWatermark':before.get('watermark'),'oldStartedAt':d['State']['StartedAt']};report['services'].append(record)
 try:
  run(['docker','stop','--time','30',name])
  if checkpoint:
   run(['docker','cp',name+':/state/'+checkpoint,str(root/(checkpoint+'.before'))]);(root/(checkpoint+'.before')).chmod(0o600)
  run(compose+['-f',str(override),'up','-d','--no-deps','--no-build',service])
  valid=False
  for attempt in range(45):
   try:
    after=health(port)
    if checkpoint:valid=after['collector']['state']=='live' and after['watermark']['id']>before['watermark']['id'] and after['metrics']['ingestionLagMs']<15000 and not after['disk']['paused'] and after['executionJournal']['enabled']==False
    else:valid=health(port,'/v2/history/health')['build']==sha
    if valid:break
   except Exception:pass
   time.sleep(2)
  assert valid,'Service did not recover within bounded admission window'
  assert run(['docker','exec',name,'node','-p','require("ws/package.json").version']).strip()=='8.21.3'
  now=json.loads(run(['docker','inspect',name]))[0];assert now['HostConfig']['Memory']==d['HostConfig']['Memory'];assert now['HostConfig']['NanoCpus']==d['HostConfig']['NanoCpus'];assert now['Mounts']==d['Mounts']
  record.update(passed=True,afterWatermark=after.get('watermark'),collector=after.get('collector'),ws='8.21.3',memory=now['HostConfig']['Memory'],imageId=now['Image'])
  print(json.dumps(record),flush=True)
 except Exception as e:
  record.update(passed=False,error=type(e).__name__);run(compose+['-f',str(rollback),'up','-d','--no-deps','--no-build',service]);record['rolledBack']=True;(root/'deployment.json').write_text(json.dumps(report,indent=2));raise
 (root/'deployment.json').write_text(json.dumps(report,indent=2))
report['passed']=True;(root/'deployment.json').write_text(json.dumps(report,indent=2))
