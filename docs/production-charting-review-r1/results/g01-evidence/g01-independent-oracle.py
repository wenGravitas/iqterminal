import json,urllib.request,urllib.parse,decimal,datetime
from decimal import Decimal as D
decimal.getcontext().prec=80;decimal.getcontext().rounding=decimal.ROUND_HALF_EVEN
browser=json.load(open('/tmp/g01-staging-browser.json'));frame=browser['vwapFrame']['body']['frame'];bars=frame['candles'];indices=[i for i,c in enumerate(bars) if c['closed'] and i>0][-3:]
receipt={'kind':'independent bounded genuine source candle/UTC/VWAP check; no incumbent reducer imported','source':'Binance perpetual BTCUSDT retained aggregate executions','frameIdentity':frame['identity'],'frameEpoch':frame['epoch'],'sourceCursor':frame['progress']['cursor'],'origin':frame['origin'],'precision':'80-digit half-even arithmetic; OHLCV/deltas exact; moment absolute tolerance 1e-60 for finite precision recurrence','samples':[],'rawRecords':0,'status':'running'}
try:
 for index in indices:
  c=bars[index];first=int(c['firstExecution'].split(':')[-1]);last=int(c['lastExecution'].split(':')[-1]);params={'market':'perpetual','from':c['openTimeMs'],'to':c['closeTimeMs']+1,'after':first-1,'watermark':last,'limit':1000}
  url='http://127.0.0.1:18784/v1/executions?'+urllib.parse.urlencode(params)
  value=json.load(urllib.request.urlopen(url,timeout=10));assert value['nextAfter'] is None
  raw=value['executions'];receipt['rawRecords']+=len(raw);assert receipt['rawRecords']<=3000 and raw and raw[0]['id']==first and raw[-1]['id']==last;assert len(raw)==c['trades'];assert all(raw[i]['id']<raw[i+1]['id'] for i in range(len(raw)-1))
  price=lambda r:D(r['priceDecimal']);qty=lambda r:D(r['quantityDecimal']);quote=lambda r:D(r['quoteDecimal'])
  totals={'open':price(raw[0]),'high':max(map(price,raw)),'low':min(map(price,raw)),'close':price(raw[-1]),'volume':sum(map(qty,raw),D(0)),'quoteVolume':sum(map(quote,raw),D(0)),'delta':sum((qty(r)*(1 if r['side']=='buy' else -1) for r in raw),D(0)),'quoteDelta':sum((quote(r)*(1 if r['side']=='buy' else -1) for r in raw),D(0))}
  for field,expected in totals.items():assert D(c[field])==expected,(field,c[field],str(expected))
  parts=[];moments=[]
  for day in sorted({r['timeMs']//86400000*86400000 for r in raw}):
   rows=[r for r in raw if r['timeMs']//86400000*86400000==day];hi=max(map(price,rows));lo=min(map(price,rows));hr=next(r for r in rows if price(r)==hi);lr=next(r for r in rows if price(r)==lo)
   fullid=lambda r:'binance:perpetual:BTCUSDT:agg:'+str(r['id'])
   expected={'day':day,'firstTimeMs':rows[0]['timeMs'],'lastTimeMs':rows[-1]['timeMs'],'firstExecution':fullid(rows[0]),'lastExecution':fullid(rows[-1]),'trades':len(rows),'open':str(price(rows[0])),'close':str(price(rows[-1])),'volume':str(sum(map(qty,rows),D(0))),'high':str(hi),'low':str(lo),'highTimeMs':hr['timeMs'],'lowTimeMs':lr['timeMs'],'highExecution':fullid(hr),'lowExecution':fullid(lr)}
   actual=next(p for p in c['utcDays'] if p['day']==day)
   for field,e in expected.items():assert (D(actual[field])==D(e) if field in ['open','close','volume','high','low'] else actual[field]==e),(field,actual[field],e)
   point=next(p for p in c['sessionVwap'] if p['segment']['part']['day']==day);assert point['segment']['part']==actual;assert point['segment']['candleId']==json.loads(c['id'])[2]
   prior=bars[index-1]['sessionVwap'][-1]['session'];assert prior['day']==day,'sample requires adjacent same-UTC-day endpoints';assert point['session']['trades']==prior['trades']+len(rows)
   for mode,p in [('close',price(rows[-1])),('hl2',(hi+lo)/D(2)),('hlc3',(hi+lo+price(rows[-1]))/D(3))]:
    before=prior['moments'][mode];w=D(before['weight']);v=D(expected['volume']);W=w+v;delta=p-D(before['mean']);mean=p if not w else D(before['mean'])+(v/W)*delta;m2=D(0) if not w else D(before['m2'])+v*delta*(p-mean);after=point['session']['moments'][mode]
    errors={'weight':abs(D(after['weight'])-W),'mean':abs(D(after['mean'])-mean),'m2':abs(D(after['m2'])-max(D(0),m2))};assert errors['weight']==0;assert all(e<=D('1e-60') for e in errors.values()),(mode,errors)
    moments.append({'source':mode,'independentPrice':str(p),'expected':{'weight':str(W),'mean':str(mean),'m2':str(max(D(0),m2))},'observed':after,'absoluteErrors':{k:str(v) for k,v in errors.items()},'prefix':'previous adjacent genuine endpoint; verifies incremental moments, not unobserved historical prefix'})
   parts.append(expected)
  receipt['samples'].append({'candleId':c['id'],'firstExecution':c['firstExecution'],'lastExecution':c['lastExecution'],'rawUrl':url,'rawExecutions':raw,'financialTotals':{k:str(v) for k,v in totals.items()},'utcParts':parts,'moments':moments})
 receipt['status']='passed';assert len(receipt['samples'])==3
except Exception as error:receipt['status']='failed';receipt['failure']=repr(error);raise
finally:receipt['finishedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();open('/tmp/g01-independent-oracle.json','w').write(json.dumps(receipt,indent=2)+'\n');print(json.dumps({'status':receipt['status'],'candles':len(receipt['samples']),'rawRecords':receipt['rawRecords'],'failure':receipt.get('failure')}))
