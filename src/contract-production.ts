import type { Contract, HistoryPoint, Value } from '../shared/types.ts';
import { populationLines, type PopulationTrack } from './contract-population.ts';
import { freshnessReason, type EstimateContext } from './contract-progress.ts';
import { sortedProduction } from './production.ts';
const number=(v:Value|undefined)=>v==null||v===''||!Number.isFinite(Number(v))||Number(v)<0?null:Number(v);
const hourly=(v:Value|undefined)=>{const n=number(v);return n!=null&&Number.isFinite(n*3600)?n*3600:null;};
export function productionTracks(contract:Contract,partnerId:string):PopulationTrack[] {
  const me=contract.members.find(member=>member.me),partner=contract.members.find(member=>!member.me&&member.id===partnerId);
  return [me,partner].flatMap((member,index)=>member?[{entity:`member:${contract.id}:${member.id}`,segment:contract.segment,label:member.name+(member.me?' (you)':''),color:index===0?'#79b7ff':'#f38d93',pointStyle:index===0?'circle' as const:'triangle' as const,metric:member.metrics.rate,checkedAt:contract.checkedAt}]:[]);
}
export function productionLines(tracks:PopulationTrack[],histories:Record<string,HistoryPoint[]>,from:number,to:number) {
  // Rate histories come only from co-op delivery reports, never local laying
  // capacity or the backup-population fallback. Conversion is display-only.
  return populationLines(tracks,histories,from,to).map(line=>({...line,points:line.points.map(point=>({...point,value:hourly(point.value)}))}));
}
export function productionShares(contract:Contract,context:EstimateContext) {
  const members=sortedProduction(contract.members,'rate',-1);
  const rates=members.map(member=>number(member.metrics.rate?.value));
  const sum=rates.length && rates.every(rate=>rate!=null)?rates.reduce((sum,rate)=>sum+rate!,0):null;
  const total=sum!=null&&Number.isFinite(sum*3600)?sum:null;
  return {total:total==null?null:total*3600,
    reason:!members.length?'Member delivery rates appear after joining a co-op.':total==null?'Team share is unavailable until every member has a reported delivery rate.':total===0?'No production at the reported rates.':null,
    staleReason:freshnessReason(contract.checkedAt,context,contract.error)??(contract.checkedAt==null?'Co-op check timestamp unavailable':null),
    rows:members.map((member,index)=>({...member,hourlyRate:hourly(rates[index]),share:total!=null&&total>0&&rates[index]!=null?rates[index]!/total*100:null}))};
}
