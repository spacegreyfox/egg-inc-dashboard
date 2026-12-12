import type { Dashboard, Metric, Value } from '../shared/types.ts';
import { contractPace, freshnessReason, type EstimateContext } from './contract-progress.ts';
import { duration } from './format.ts';

export interface AttentionItem {
  id: string; severity: 'critical' | 'warning' | 'info'; title: string; detail: string;
  at: number | null; deadline: number | null;
  action: { label: string; page: 'settings' | 'home' | 'contracts'; run?: string; section?: 'production' };
}
const number=(v:Value|undefined)=>v==null||v===''||!Number.isFinite(Number(v))||Number(v)<0?null:Number(v);
const validTime=(v:number|null|undefined)=>v!=null&&Number.isFinite(v)&&v>0?v:null;
function shippingLimit(laying:Metric|undefined,shipping:Metric|undefined) {
  const l=number(laying?.value),s=number(shipping?.value);
  return l!=null && s!=null && l>0 && s<l;
}
export function attentionItems(dashboard:Dashboard|null,connected:boolean,now:number):AttentionItem[] {
  if(!dashboard?.status.configured)return [];
  const {status,snapshot}=dashboard;
  const context:EstimateContext={now,interval:status.interval,paused:status.paused,connected,collectionError:!!status.error,lastSuccess:status.lastSuccess};
  const items:AttentionItem[]=[];
  const collection=freshnessReason(validTime(status.lastSuccess),context);
  if(collection)items.push({id:'collection',severity:'warning',title:collection==='Reading is stale'?'Collection needs attention':collection,
    detail:status.error??'Saved readings remain visible. Resume collection or check the local server before relying on current pace.',at:status.lastSuccess,deadline:null,
    action:{label:'Check collection',page:'settings'}});
  if(!snapshot)return items;
  const home=snapshot.home,homeAt=validTime(home?.at);
  if(home && !collection) {
    if(homeAt==null || freshnessReason(homeAt,context))items.push({id:'home-sync',severity:homeAt==null?'info':'warning',title:'Home farm needs a newer sync',
      detail:homeAt==null?'The uploaded farm timestamp is unavailable.':'Open the game and allow it to upload a newer farm reading. Refreshing here cannot force a game sync.',at:homeAt,deadline:null,action:{label:'View home farm',page:'home'}});
    else if(shippingLimit(home.metrics.laying,home.metrics.shipping))items.push({id:'home-shipping',severity:'warning',title:'Your home farm is shipping limited',
      detail:'Calculated laying exceeds shipping capacity in the saved farm. Review your transport and equipment setup.',at:homeAt,deadline:null,action:{label:'Review home farm',page:'home'}});
  }
  for(const contract of snapshot.contracts) {
    const pace=contractPace(contract,context),base={at:pace.observedAt,deadline:contract.endsAt};
    if(pace.state==='complete')continue;
    const action={label:'Review contract',page:'contracts' as const,run:contract.segment};
    if(pace.state==='behind')items.push({...base,id:contract.segment+':pace',severity:'critical',title:contract.name+' is behind pace',
      detail:pace.currentRate===0?'No progress at the reported delivery rate.':'The final goal is estimated after the deadline at the last reported rate.',action});
    else if(pace.state==='little-margin')items.push({...base,id:contract.segment+':pace',severity:'warning',title:contract.name+' has little margin',
      detail:pace.marginSeconds!=null?`The final estimate is only ${duration(Math.max(0,pace.marginSeconds))} before the deadline, assuming the last rate holds.`:'Review the final-goal estimate.',action});
    else if(pace.state==='expired')items.push({...base,id:contract.segment+':deadline',severity:'critical',title:contract.name+' deadline passed',
      detail:'The last reported totals have not reached the final goal. Check the game for the latest result.',action});
    else if(!collection && (pace.state==='unknown'||pace.state==='awaiting'))items.push({...base,id:contract.segment+':data',severity:contract.error?'warning':'info',title:contract.name+' needs an updated reading',
      detail:contract.error??pace.reason??pace.label,action});
    const me=contract.members.find(member=>member.me);
    if(!me || collection || contract.error || !shippingLimit(me.metrics.laying,me.metrics.shipping))continue;
    const at=validTime(me.metrics.laying?.at),checked=validTime(contract.checkedAt);
    if(at!=null && freshnessReason(at,context))continue;
    if(at==null && (checked==null||freshnessReason(checked,context)))continue;
    items.push({id:contract.segment+':shipping',severity:at==null?'info':'warning',title:'Your farm in '+contract.name+' reports a shipping limit',
      detail:at==null?'Reported laying exceeds shipping capacity; the farm timestamp is unavailable, so confirm the setup in game.':'Reported laying exceeds shipping capacity. Review your transport and equipment setup.',
      at,deadline:contract.endsAt,action:{label:'Review production',page:'contracts',run:contract.segment,section:'production'}});
  }
  const order={critical:0,warning:1,info:2};
  return items.sort((a,b)=>a.id==='collection'?-1:b.id==='collection'?1:order[a.severity]-order[b.severity]||(a.deadline??Infinity)-(b.deadline??Infinity)||a.id.localeCompare(b.id));
}
