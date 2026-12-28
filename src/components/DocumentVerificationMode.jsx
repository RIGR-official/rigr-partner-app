import {useEffect,useState} from 'react';
export default function DocumentVerificationMode(){
 const [enabled,setEnabled]=useState(false);
 useEffect(()=>{const controller=new AbortController();fetch('/api/document-verification-mode',{cache:'no-store',signal:controller.signal}).then(r=>r.ok?r.json():null).then(data=>{if(!controller.signal.aborted)setEnabled(data?.simulated===true);}).catch(()=>{});return()=>controller.abort();},[]);
 return enabled?<aside role="status" style={{background:'#fff1c2',color:'#673c00',padding:'8px 16px',borderBottom:'2px solid #c77d00',fontSize:'14px',fontWeight:600,textAlign:'center'}}>Testing mode · Document checks are simulated. Use dummy documents only.</aside>:null;
}
