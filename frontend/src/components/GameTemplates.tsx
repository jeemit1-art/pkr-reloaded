'use client';
import {useState} from 'react';
import {parseTemplate,parseTemplates,type GameSetup,type GameTemplate} from '@/lib/smart-host';
import {useDeviceRecord} from '@/components/useDeviceRecord';
import CloudPlanningSync from '@/components/CloudPlanningSync';
const empty:GameTemplate[]=[];
export default function GameTemplates({userId,roomId,setup,arrivalTimes,onApply}:{
 userId:string;roomId:string;setup:GameSetup;arrivalTimes:string[];onApply:(t:GameTemplate)=>void;
}){
 const saved=useDeviceRecord(userId,roomId,'templates',empty,parseTemplates);
 const [name,setName]=useState(''),[selected,setSelected]=useState(''),[notice,setNotice]=useState('');
 const item=saved.data.find(t=>t.id===selected);
 function save(){
  setNotice('');
  const match=saved.data.find(t=>t.name.toLowerCase()===name.trim().toLowerCase());
  if(match){setNotice('A template with that name exists. Use a different name or remove the old template.');return;}
  const next=parseTemplate({id:crypto.randomUUID(),name,setup,arrivalTimes});
  if(!next){setNotice('Check the template name, game configuration and RSVP times.');return;}
  if(saved.save([...saved.data,next])){setSelected(next.id);setName('');setNotice('Template saved on this device.');}
 }
 return <section className="pkr-smart pkr-smart-template" aria-label="Reusable game templates">
  <div className="pkr-smart-heading"><div><span className="pkr-smart-kicker">SMART HOST</span><h3>Game templates</h3><p>Reuse the format, venue, notes, seats, tournament starting chips and arrival options. Dates, repeat schedules and passwords are never saved.</p></div></div>
  <p className="pkr-smart-muted">Saved on this device; use Cloud sync to share your templates across your signed-in devices. Avoid sensitive information in template notes.</p>
  <div className="pkr-smart-fields">
   <label>Saved template<select value={selected} onChange={e=>{setSelected(e.target.value);setNotice('')}} disabled={!saved.ready}><option value="">Choose a template</option>{saved.data.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
   <div className="pkr-smart-actions"><button type="button" className="pkr-smart-button" disabled={!item} onClick={()=>{if(item){onApply(item);setNotice('Template loaded. Review the settings and choose a date. Nothing scheduled yet.')}}}>Apply</button>
   <button type="button" className="pkr-smart-button" disabled={!item||!saved.ready} onClick={()=>{if(item&&saved.save(saved.data.filter(t=>t.id!==item.id))){setSelected('');setNotice('Template removed.')}}}>Remove</button></div>
   <label>Save current settings as<input maxLength={60} value={name} onChange={e=>setName(e.target.value)} placeholder="e.g. Friday cash game"/></label>
   <button type="button" className="pkr-smart-button" disabled={!saved.ready||!name.trim()||saved.data.length>=30} onClick={save}>Save template</button>
  </div>
  <CloudPlanningSync key={userId+':'+roomId+':templates'} roomId={roomId} kind="templates" ready={saved.ready} data={saved.data} validate={parseTemplates} saveLocal={saved.save} summary={v=>v.length?v.length+' templates · '+v.map(t=>t.name).join(', '):'No templates'}/>
  {saved.error&&<p role="alert">{saved.error}</p>}{notice&&<p role="status">{notice}</p>}
 </section>;
}
