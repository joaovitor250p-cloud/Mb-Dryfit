import { lazy, Suspense, useContext, useState } from 'react';
import type { User } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import type { Model } from './lib/catalog';
import { ListTodo, Scissors, Send } from 'lucide-react';
import { AddSampleDialog,requestedOcs,SampleRequestQueue,SendSampleRequest,useSampleRequests,type PickedSample } from './SampleRequests';
import { PageActiveContext,readPageMemory,usePageMemory } from './lib/pageMemory';
const SampleWorkflow=lazy(()=>import('./SampleWorkflow'));
type Key='samples'|'send'|'cuts';
type Props={db:Firestore;user:User;models:Model[];isAdmin:boolean;canViewSamples:boolean;canViewCuts:boolean;canEditSamples:boolean;canEditCuts:boolean;canReadOrders:boolean;hideTailor:boolean};
export default function SamplesAndCuts({db,user,models,isAdmin,canViewSamples,canViewCuts,canEditSamples,canEditCuts,canReadOrders,hideTailor}:Props){
  const available:Key[]=[...(canViewSamples?['samples' as Key]:[]),...(canEditSamples?['send' as Key]:[]),...(canViewCuts?['cuts' as Key]:[])];
  const outerActive=useContext(PageActiveContext);
  const key=`mb-referencias:${user.uid}:samples-combined`;
  const [initial]=useState(()=>readPageMemory(key,{tab:available[0]||'samples'}));
  const [tab,setTab]=useState<Key>(available.includes(initial.tab as Key)?initial.tab as Key:available[0]||'samples');
  const [visited,setVisited]=useState<Key[]>([tab]);
  usePageMemory(key,{tab});
  const requests=useSampleRequests(db,canViewSamples);
  const waiting=requests.items.filter(x=>x.status==='pending').length;
  const [picked,setPicked]=useState<PickedSample|null>(null);
  const open=(next:Key)=>{setTab(next);setVisited(old=>old.includes(next)?old:[...old,next])};
  return <div className="combined-work-area"><div className="combined-work-tabs" aria-label="Amostras e cortes">
    {canViewSamples&&<button className={tab==='samples'?'active':''} onClick={()=>{setTab('samples');setVisited(old=>old.includes('samples')?old:[...old,'samples'])}}><ListTodo size={17}/> A fazer{waiting>0&&<span className="request-badge">{waiting}</span>}</button>}
    {canEditSamples&&<button className={tab==='send'?'active':''} onClick={()=>open('send')}><Send size={17}/> Enviar modelo</button>}
    {canViewCuts&&<button className={tab==='cuts'?'active':''} onClick={()=>{setTab('cuts');setVisited(old=>old.includes('cuts')?old:[...old,'cuts'])}}><Scissors size={17}/> Cortes e fotos</button>}
  </div>{visited.filter(x=>available.includes(x)).map(item=><div key={item} hidden={item!==tab} className="combined-work-content"><PageActiveContext.Provider value={outerActive&&item===tab}>{item==='send'?<SendSampleRequest db={db} user={user} onSent={()=>open('samples')}/>:<>{item==='samples'&&<SampleRequestQueue db={db} user={user} canEdit={canEditSamples} isAdmin={isAdmin} {...requests}/>}<Suspense fallback={<div className="empty-state">Carregando...</div>}><SampleWorkflow view={item} db={db} user={user} models={models} isAdmin={isAdmin} canReadOrders={canReadOrders} hideTailor={hideTailor} canEdit={item==='samples'?canEditSamples:canEditCuts} onRequest={item==='samples'&&canEditSamples?setPicked:undefined} requested={requestedOcs(requests.items)}/></Suspense></>}</PageActiveContext.Provider></div>)}{picked&&outerActive&&tab==='samples'&&<AddSampleDialog db={db} user={user} sample={picked} onClose={()=>setPicked(null)}/>}</div>;
}
