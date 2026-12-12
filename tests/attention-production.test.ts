import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Dashboard, Contract, HistoryPoint } from '../shared/types.ts';
import { metric } from '../server/calculations.ts';
import { demoPlayer, makeBackup, makeCoop } from '../server/demo.ts';
import { normalize, contractIdentity } from '../server/normalize.ts';
import { attentionItems } from '../src/attention.ts';
import { productionTracks, productionLines, productionShares } from '../src/contract-production.ts';
import { populationTracks, populationLines } from '../src/contract-population.ts';
import { trendData } from '../src/chart-data.ts';
import { Store } from '../server/store.ts';
const now=1800000000000;
const context={now,interval:60,paused:false,connected:true};
function dashboard():Dashboard {
 const backup=makeBackup(now),raw=makeCoop(now);backup.farms.forEach((farm:any)=>farm.lastStepTime=now/1000);
 const segment=contractIdentity(backup.contracts.contracts[0]).segment;
 return {status:{configured:true,maskedEid:null,interval:60,paused:false,collecting:false,lastAttempt:now,lastSuccess:now,nextPoll:now+60000,error:null,demo:true},snapshot:normalize(backup,new Map([[segment,{raw,checkedAt:now}]]),new Map(),{},demoPlayer(0),now)};
}
function shipping(c:Contract,member=0,at:number|null=now){c.members[member]!.metrics.laying=metric('Laying',20,'eggs/s','calculated',at);c.members[member]!.metrics.shipping=metric('Shipping',10,'eggs/s','reported',at);}
test('attention reuses exact pace thresholds, prioritizes risks and retains contract run targets',()=>{
 const d=dashboard(),c=d.snapshot!.contracts[0]!;
 d.snapshot!.home!.metrics.laying!.value=1;d.snapshot!.home!.metrics.shipping!.value=2;
 c.metrics.goal!.value=1000;c.goals=[1000];c.metrics.delivered!.value=0;c.metrics.rate!.value=1;c.endsAt=now+1000000;
 assert.equal(attentionItems(d,true,now)[0]?.severity,'warning');
 c.metrics.goal!.value=1000.001;
 const item=attentionItems(d,true,now)[0]!;assert.equal(item.severity,'critical');assert.equal(item.action.run,c.segment);
 c.metrics.delivered!.value=1000.001;assert.ok(!attentionItems(d,true,now).some(item=>item.action.run===c.segment));
});
test('attention flags own shipping only and never treats full habitats or unknown capacity as a problem',()=>{
 const d=dashboard(),c=d.snapshot!.contracts[0]!;
 shipping(c,1);assert.ok(!attentionItems(d,true,now).some(item=>item.id.endsWith(':shipping')));
 shipping(c,0);let item=attentionItems(d,true,now).find(item=>item.id.endsWith(':shipping'))!;
 assert.equal(item.action.section,'production');assert.equal(item.action.run,c.segment);
 c.members[0]!.metrics.population!.value=c.members[0]!.metrics.capacity!.value;
 assert.ok(attentionItems(d,true,now).every(item=>!item.title.includes('Habs full')));
 c.members[0]!.metrics.laying!.value=null;assert.ok(!attentionItems(d,true,now).some(item=>item.id.endsWith(':shipping')));
 shipping(c,0,null);item=attentionItems(d,true,now).find(item=>item.id.endsWith(':shipping'))!;
 assert.equal(item.severity,'info');assert.match(item.detail,/timestamp is unavailable/);
});
test('paused and disconnected states collapse duplicate stale advice and never show a live pace warning',()=>{
 for(const kind of ['paused','disconnected','error'] as const){
  const d=dashboard(),c=d.snapshot!.contracts[0]!;c.metrics.rate!.value=0;shipping(c);
  if(kind==='paused')d.status.paused=true;if(kind==='error')d.status.error='Collection failed';
  const items=attentionItems(d,kind!=='disconnected',now);
  assert.equal(items[0]?.id,'collection');assert.equal(items.filter(i=>i.id==='collection').length,1);
  assert.ok(!items.some(item=>item.id.endsWith(':pace')||item.id.endsWith(':shipping')||item.id==='home-sync'));
 }
});
test('home data age is separate from a successful check, with the same five-minute/two-interval threshold',()=>{
 const d=dashboard();d.snapshot!.home!.at=now-300001;
 assert.ok(attentionItems(d,true,now).some(item=>item.id==='home-sync'));
 d.status.interval=300;assert.ok(!attentionItems(d,true,now).some(item=>item.id==='home-sync'));
 d.snapshot!.home!.at=null;assert.equal(attentionItems(d,true,now).find(item=>item.id==='home-sync')?.severity,'info');
});
test('failed co-ops do not hide healthy risks, and removed/replayed runs cannot retain old actions',()=>{
 const d=dashboard(),a=d.snapshot!.contracts[0]!,b=structuredClone(a);b.id='second';b.segment='second:run';b.name='Second';b.metrics.rate!.value=0;a.error='Temporary co-op failure';
 d.snapshot!.contracts.push(b);
 const items=attentionItems(d,true,now);assert.ok(items.some(i=>i.action.run===a.segment&&i.id.endsWith(':data')));assert.ok(items.some(i=>i.action.run===b.segment&&i.id.endsWith(':pace')));
 d.snapshot!.contracts=[{...b,segment:'second:replay'}];assert.ok(attentionItems(d,true,now).every(i=>i.action.run!==b.segment));
 d.status.configured=false;assert.deepEqual(attentionItems(d,true,now),[]);
});
test('production tracks retain blue/red identity and never use backup populations or laying capacity',()=>{
 const c=dashboard().snapshot!.contracts[0]!,tracks=productionTracks(c,c.members[1]!.id);
 assert.equal(tracks[0]!.color,'#79b7ff');assert.equal(tracks[1]!.color,'#f38d93');assert.equal(tracks[0]!.metric?.value,c.members[0]!.metrics.rate!.value);
 assert.ok(tracks.every(t=>!t.backup));
 c.members.reverse();assert.equal(productionTracks(c,tracks[1]!.entity.split(':').at(-1)!)[0]!.entity,tracks[0]!.entity);
 assert.deepEqual(productionTracks({...c,members:[],coop:null},''),[]);
});
test('rate conversion preserves gaps, clocks, zeros and run isolation without mutating saved values',()=>{
 const c=dashboard().snapshot!.contracts[0]!,tracks=productionTracks(c,c.members[1]!.id),entity=tracks[0]!.entity;
 const point=(time:number,value:number|null,segment=c.segment,gap=false):HistoryPoint=>({time,collectedAt:time+100,value,segment,gap,source:'reported',timeBasis:'checked'});
 const points=[point(now-10000,2),point(now-5000,0,c.segment,true),point(now-2000,null),point(now-15000,999,'previous-run')];
 const original=structuredClone(points);
 const lines=productionLines(tracks,{[entity]:points},now-20000,now);
 assert.deepEqual(lines[0]!.points.map(p=>p.value),[7200,0,null]);assert.equal(lines[0]!.points[1]!.gap,true);assert.equal(lines[0]!.points[0]!.collectedAt,now-9900);
 assert.equal(lines[0]!.points[0]!.timeBasis,'checked');assert.deepEqual(points,original);
 assert.equal(trendData(lines[0]!.points,'rate')[1]!.gapBefore,true);
 const replay=productionTracks({...c,segment:'replay'},c.members[1]!.id);replay[0]!.metric=undefined;replay[0]!.checkedAt=null;
 assert.equal(productionLines(replay,{[entity]:points},0,now)[0]!.points.length,0);
});
test('switching between population and rate calculations never changes either metric or its units',()=>{
 const c=dashboard().snapshot!.contracts[0]!,partner=c.members[1]!.id;
 const pop=populationLines(populationTracks(c,undefined,partner),{},0,now);
 const rate=productionLines(productionTracks(c,partner),{},0,now);
 assert.equal(pop[0]!.points[0]!.value,c.members[0]!.metrics.population!.value);
 assert.equal(rate[0]!.points[0]!.value,Number(c.members[0]!.metrics.rate!.value)*3600);
 assert.equal(c.members[0]!.metrics.rate!.unit,'eggs/s');
 assert.deepEqual(populationLines(populationTracks(c,undefined,partner),{},0,now),pop);
});
test('shares include all members; missing rates and zero totals are not invented shares',()=>{
 const c=dashboard().snapshot!.contracts[0]!;c.members.forEach((m,i)=>m.metrics.rate!.value=[2,3,5][i]!);
 const shares=productionShares(c,context);assert.equal(shares.total,36000);assert.deepEqual(shares.rows.map(r=>r.share),[50,30,20]);
 c.members[0]!.metrics.rate!.value=null;assert.equal(productionShares(c,context).total,null);assert.ok(productionShares(c,context).rows.every(r=>r.share==null));
 c.members.forEach(m=>m.metrics.rate!.value=0);assert.equal(productionShares(c,context).total,0);assert.ok(productionShares(c,context).rows.every(r=>r.share==null));
 c.members[0]!.metrics.rate!.value=1e308;assert.equal(productionShares(c,context).total,null);assert.ok(productionShares(c,context).rows.every(r=>r.hourlyRate==null||Number.isFinite(r.hourlyRate)));
});
test('shares retain reported values when stale, paused, disconnected or independently failed',()=>{
 const c=dashboard().snapshot!.contracts[0]!,expected=productionShares(c,context).rows;
 for(const extra of [{now:now+300001},{paused:true},{connected:false},{collectionError:true}]){
  const result=productionShares(c,{...context,...extra});assert.ok(result.staleReason);assert.deepEqual(result.rows,expected);
 }
 c.error='Failed';assert.equal(productionShares(c,context).staleReason,'Co-op request failed');
});
test('previously recorded member rates render through the existing history API without rewriting saved data',()=>{
 const store=new Store(':memory:'),d=dashboard(),c=d.snapshot!.contracts[0]!;
 try {store.save(d.snapshot!,60);const entity=`member:${c.id}:${c.members[0]!.id}`;
  const result=store.history(entity,'rate',0,now);assert.equal(result.points.length,1);
  const lines=productionLines(productionTracks(c,c.members[1]!.id),{[entity]:result.points},0,now);
  assert.equal(lines[0]!.points[0]!.value,Number(result.points[0]!.value)*3600);
  assert.equal(store.history(entity,'rate',0,now).points[0]!.value,result.points[0]!.value);
 }finally{store.close();}
});
