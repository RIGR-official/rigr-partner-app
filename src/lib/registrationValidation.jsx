import { useState } from 'react';
import { registrationFieldErrors } from './registrationFieldValidation.js';
import { t } from './i18n.js';
export function focusRegistrationField(id) {
 requestAnimationFrame(()=>{const input=document.getElementById(id);input?.focus({preventScroll:true});(input?.closest('.auth-phone-wrap, .reg-check-box')||input)?.scrollIntoView({block:'center',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});});
}
export function useRegistrationValidation(values, prefix, options={}) {
 const [attempted,setAttempted]=useState(false);const [custom,setCustom]=useState({});const [touched,setTouched]=useState({});
 const live=registrationFieldErrors(values,options);const errors={};
 const suffix={business_name:prefix==='register'?'business-name':'business',business_type:'business-type',service_area_scope:'service-area',service_area_states:'service-area-states',representative_role:'representative-role',representative_name:'representative-name',pan:'pan',gstin:'gstin',mobile:'mobile',email:'email',code:'otp',consent:'consent'};
 const value=key=>key==='code'?options.code:key==='consent'?options.consent:values[key];
 for(const key of Object.keys(suffix)) {const override=custom[key];const message=override&&override.value===value(key)?override.message:(attempted||touched[key])?live[key]:null;if(message)errors[key]=message;}
 const id=key=>prefix+'-'+suffix[key];
 const mark=(key,message)=>{setTouched(c=>({...c,[key]:true}));setCustom(c=>({...c,[key]:{value:value(key),message}}));focusRegistrationField(id(key));};
 return {errors,id,validate(){setAttempted(true);const effective={...live};for(const [key,entry] of Object.entries(custom)){if(entry&&entry.value===value(key))effective[key]=entry.message;}const first=Object.keys(effective)[0];if(first)focusRegistrationField(id(first));return !first;},mark,clear(key){setCustom(c=>({...c,[key]:null}));},input(key){return{required:!['gstin','email'].includes(key)&&(key!=='consent'||!!options.consentRequired),'aria-required':!['gstin','email'].includes(key) && (key!=='consent'||options.consentRequired) ? 'true' : undefined,'aria-invalid':errors[key]?'true':undefined,'aria-describedby':errors[key]?id(key)+'-error':undefined};}};
}
export function RegistrationFieldError({ validation, name }) {return validation.errors[name]?<p id={validation.id(name)+'-error'} className="registration-field-error" role="alert">{t(validation.errors[name])}</p>:null;}
