import json,subprocess,pathlib,hashlib,copy,http.client,socket,time,urllib.request,datetime
BE=pathlib.Path('/home/daz/workarea/iqterminal-server');rev=subprocess.check_output(['git','-C',str(BE),'rev-parse','HEAD'],text=True).strip();assert rev=='f95cafa16577733c2bebdb79c93699e9896f563d'
private=pathlib.Path('/home/daz/.local/share/iqterminal-g01/operational-rollback-20261211')
release=pathlib.Path('/home/daz/.local/share/iqterminal-g01')/('materializers-'+rev);release.mkdir(exist_ok=False)
bundle=(BE/'dist/footprint-materializer.mjs').read_bytes();sha=hashlib.sha256(bundle).hexdigest();(release/'footprint-materializer.mjs').write_bytes(bundle)
base=json.loads((private/'iqterminal-footprint-materializer.inspect.json').read_text())['Image'];subprocess.run(['docker','tag',base,'iqterminal-g01-runtime:25ed532'],check=True)
(release/'Dockerfile').write_text('FROM iqterminal-g01-runtime:25ed532\nCOPY footprint-materializer.mjs /app/dist/footprint-materializer.mjs\n')
image='iqterminal-g01-materializers:'+rev+'-'+sha
subprocess.run(['docker','build','--network','none','--pull=false','--label','org.opencontainers.image.revision='+rev,'--label','io.iqterminal.bundle-sha256='+sha,'-t',image,str(release)],check=True)
imageId=subprocess.check_output(['docker','image','inspect',image,'--format','{{.Id}}'],text=True).strip()
class Docker(http.client.HTTPConnection):
 def __init__(self):super().__init__('localhost')
 def connect(self):self.sock=socket.socket(socket.AF_UNIX,socket.SOCK_STREAM);self.sock.connect('/var/run/docker.sock')
def api(method,path,body=None):
 c=Docker();raw=None if body is None else json.dumps(body).encode();c.request(method,'/v1.54'+path,body=raw,headers={'Content-Type':'application/json'});r=c.getresponse();data=r.read();c.close()
 if r.status>=300:raise RuntimeError(f'Docker {method} {path}: {r.status} '+data.decode()[:500])
 return json.loads(data) if data else None
receipts=[]
for name,port,market in [('iqterminal-footprint-materializer',18788,'perpetual'),('iqterminal-spot-footprint-materializer',18789,'spot')]:
 old=json.loads((private/(name+'.inspect.json')).read_text());live=api('GET','/containers/'+name+'/json');assert live['Id']==old['Id'] and live['Image']==base
 cfg=copy.deepcopy(old['Config']);cfg['Image']=image;cfg['Env']=[e for e in cfg['Env'] if not e.startswith('IQ_BUILD_COMMIT=')]+['IQ_BUILD_COMMIT='+rev];cfg['Labels']=dict(cfg.get('Labels') or {});cfg['Labels']['org.opencontainers.image.revision']=rev;cfg['Labels']['io.iqterminal.g01']='candidate';cfg['HostConfig']=copy.deepcopy(old['HostConfig'])
 assert {k:v for k,v in (e.split('=',1) for e in cfg['Env']) if k!='IQ_BUILD_COMMIT'}=={k:v for k,v in (e.split('=',1) for e in old['Config']['Env']) if k!='IQ_BUILD_COMMIT'}
 backupName=name+'-g01-rollback-'+old['Id'][:12];created=False;renamed=False
 try:
  api('POST','/containers/'+name+'/stop?t=60')
  source=pathlib.Path('/opt/iqterminal/staging/features/perf-history/state')/('footprint-history-'+market)
  for filename in ['jobs.json']:
   if (source/filename).is_file():(private/(market+'-'+filename)).write_bytes((source/filename).read_bytes());(private/(market+'-'+filename)).chmod(0o600)
  api('POST','/containers/'+name+'/rename?name='+backupName);renamed=True
  new=api('POST','/containers/create?name='+name,cfg);created=True;api('POST','/containers/'+name+'/start')
  deadline=time.monotonic()+65
  while time.monotonic()<deadline:
   state=api('GET','/containers/'+name+'/json')['State']
   if state['Status'] in ['exited','dead']:raise RuntimeError('Candidate exited')
   try:
    h=json.load(urllib.request.urlopen(f'http://127.0.0.1:{port}/health',timeout=3));cap=json.load(urllib.request.urlopen(f'http://127.0.0.1:{port}/aggregation/capabilities?market={market}&capabilityVersion=2',timeout=3))
    if h.get('build')==rev and cap.get('version')==2 and 'session-vwap' in cap.get('details',[]) and state.get('Health',{}).get('Status')=='healthy':break
   except Exception:pass
   time.sleep(2)
  else:raise RuntimeError('Candidate health/capability deadline exceeded')
  receipt={'container':name,'containerId':new['Id'],'image':image,'imageId':imageId,'sourceRevision':rev,'bundleSha256':sha,'previousContainer':backupName,'previousContainerId':old['Id'],'previousImageId':old['Image'],'market':market,'port':port,'health':state.get('Health',{}).get('Status'),'capability':cap,'aggregation':h.get('aggregation'),'deployedAt':datetime.datetime.now(datetime.timezone.utc).isoformat()};receipts.append(receipt);(release/'deployment.json').write_text(json.dumps(receipts,indent=2)+'\n');print(json.dumps({k:receipt[k] for k in ['container','imageId','sourceRevision','health','previousContainer']}),flush=True)
 except BaseException:
  if created:
   try:api('POST','/containers/'+name+'/stop?t=60')
   except Exception:pass
   api('DELETE','/containers/'+name)
  if renamed:api('POST','/containers/'+backupName+'/rename?name='+name)
  current=api('GET','/containers/'+name+'/json')
  if current['State']['Status']!='running':api('POST','/containers/'+name+'/start')
  raise
print('Deployment receipt:',release/'deployment.json',flush=True)
