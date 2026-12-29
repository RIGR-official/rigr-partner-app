import fs from 'node:fs';
import {loadEnv} from 'vite';
if(!process.argv.includes('--live-readonly'))throw Error('Pass --live-readonly to measure GET/HEAD reads only.');
const env=loadEnv('development',process.cwd(),'');
if(!env.SUPABASE_URL||!env.SUPABASE_SERVICE_ROLE_KEY)throw Error('Server Supabase settings are required.');
const request=async(table,select,method='GET',filters={})=>{
 const url=new URL('/rest/v1/'+table,env.SUPABASE_URL);url.searchParams.set('select',select);url.searchParams.set('limit','500');for(const[key,value]of Object.entries(filters))url.searchParams.set(key,value);
 const start=performance.now();const response=await fetch(url,{method,headers:{apikey:env.SUPABASE_SERVICE_ROLE_KEY,...(method==='HEAD'?{Prefer:'count=exact'}:{})},signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw Error('Read benchmark failed with status '+response.status);
 const body=await response.arrayBuffer();return{milliseconds:Math.round(performance.now()-start),decodedResponseBytes:body.byteLength};
};
await request('profiles','id','HEAD');
const scenarios={profileLookup:{table:'profiles',before:'*',after:'id,business_name,mobile,contact_mobile'},machineLookup:{table:'equipment',before:'*',after:'id,make_model,type'},pendingCount:{table:'profiles',before:'id',after:'id',filters:{status:'eq.pending',role:'in.(owner,vendor)'},head:true}};
const report={mode:'Live read-only Supabase GET/HEAD measurements; no mutations',project:new URL(env.SUPABASE_URL).hostname.split('.')[0],rounds:3,results:{}};
for(const[name,scenario]of Object.entries(scenarios)){
 const samples={before:[],after:[]};for(let round=0;round<3;round++)for(const variant of round%2?['after','before']:['before','after'])samples[variant].push(await request(scenario.table,scenario[variant],scenario.head&&variant==='after'?'HEAD':'GET',scenario.filters));
 report.results[name]=Object.fromEntries(Object.entries(samples).map(([variant,values])=>[variant,{medianMs:values.map(value=>value.milliseconds).sort((a,b)=>a-b)[1],decodedResponseBytes:values[0].decodedResponseBytes}]));
}
const destination=process.argv.find(arg=>arg.endsWith('.json'));if(destination)fs.writeFileSync(destination,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));
