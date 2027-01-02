import { useRef, useState } from 'react';
import { db } from './db.js';
import { validateTechnicianAttachments } from '../../shared/technicianTracking.js';

export function useTechnicianAction(request, actor, onUpdated) {
  const [busy,setBusy]=useState(''),[error,setError]=useState(''),[canRetry,setCanRetry]=useState(true),[success,setSuccess]=useState(null);
  const saving=useRef(false),commands=useRef(new Map()),uploads=useRef(new Map()),last=useRef(null);
  const run=async(action,data={},files=[])=>{
    if(saving.current)return false;
    saving.current=true;setBusy(action);setError('');setCanRetry(true);last.current=()=>run(action,data,files);
    try{
      const invalid=validateTechnicianAttachments(files);if(invalid)throw Error(invalid);
      const attachments=[];
      for(const file of files){
        let saved=uploads.current.get(file);
        if(!saved){
          const ext={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','application/pdf':'pdf'}[file.type];
          const path=`${request.id}/${actor.id}/${crypto.randomUUID()}.${ext}`;
          await db.upload('technician-request-files',path,file,{upsert:false,minimumBytes:1,contentType:file.type});
          saved={path,name:file.name.slice(0,200),type:file.type,size:file.size};uploads.current.set(file,saved);
        }
        attachments.push(saved);
      }
      const payload=attachments.length?{...data,attachments}:data;
      const key=JSON.stringify([action,payload]);let command=commands.current.get(key);
      if(!command){command=crypto.randomUUID();commands.current.set(key,command);}
      const updated=await db.rpc('update_technician_request',{p_request_id:request.id,p_expected_version:request.tracking_version||0,p_action:action,p_data:payload,p_command_id:command});
      if(!updated?.id)throw Error('The server did not confirm this update. Retry safely.');
      commands.current.delete(key);for(const file of files)uploads.current.delete(file);last.current=null;onUpdated(updated);setSuccess({action,command});return true;
    }catch(cause){if(action==='schedule'&&/Choose a future visit window with a later end time/i.test(cause.message)){setCanRetry(false);last.current=null;}if(/request changed/i.test(cause.message)){setCanRetry(false);last.current=null;const latest=await db.from('technician_requests').select({eq:{id:request.id},limit:1}).catch(()=>[]);if(latest[0])onUpdated(latest[0]);}setError(/PGRST202|schema cache|does not exist/.test(cause.message)?'Technician tracking is not installed in this database yet. Apply the technician tracking migration.':cause.message||'Could not save this update. Retry.');return false;}
    finally{saving.current=false;setBusy('');}
  };
  return{run,busy,error,canRetry,success,retry:()=>last.current?.()};
}
