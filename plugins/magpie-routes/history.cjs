'use strict';
// Magpie history.go: per-day JSONL/gzip files including numbered rotations, latest 2000 routes.
// Read-only and projected before crossing the backend/renderer boundary.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { createHash } = require('node:crypto');
const { route } = require('./gateway.cjs');
const validDay = day => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day+'T12:00:00Z')) && new Date(day+'T12:00:00Z').toISOString().slice(0,10) === day;
const byTime=(a,b)=>Date.parse(a.time)-Date.parse(b.time)||a.id-b.id;
function createHistory(directory,signal,clock=()=>new Date()) {
  const cache=new Map();
  const reusable=(old,stat,keep,tally)=>old && old.ino===stat.ino && old.size===stat.size &&
    old.mtime===stat.mtimeMs && old.ctime===stat.ctimeMs && (!keep||old.rows) && (!tally||old.tallies);
  async function read(file, stat, keep, tally, pair) {
    const old=cache.get(file);
    if(pair?.cached || (!pair && !old?.pairId && reusable(old,stat,keep,tally)))return old;
    const compressed=file.endsWith('.gz'), incremental=!compressed&&!pair&&old&&!old.pairId&&old.ino===stat.ino&&!old.tail&&stat.size>old.size&&(!keep||old.rows)&&(!tally||old.tallies);
    const offset=incremental?old.offset:0,tallies=tally&&incremental?new Map([...old.tallies].map(([key,a])=>[key,{...a,fails:{...a.fails},models:[...a.models]}])):new Map();
    let count=incremental?old.count:0,rows=keep&&incremental?[...old.rows]:[],pending='',consumed=offset;
    const input=fs.createReadStream(file,{start:offset,signal}),stream=compressed?input.pipe(zlib.createGunzip()):input;
    // Forward source errors through the decompressor as async iteration only
    // listens on its output; always close both handles after a read or failure.
    if(compressed)input.on('error',error=>stream.destroy(error));
    stream.setEncoding('utf8');
    function append(line,parsed){
      if(!line.trim())return;
      if(Buffer.byteLength(line)>8*1024*1024)throw new Error('Magpie history record exceeds the display limit.');
      if(pair){
        const key=createHash('sha256').update(line.trim()).digest('hex').slice(0,32);
        if(compressed){if(pair.keys.has(key))return;}
        else pair.keys.add(key);
      }
      count++;
      if(keep||tally){
        let row;try{
          const raw=parsed===undefined?JSON.parse(line):parsed;raw.order ||= [];raw.tries ||= [];
          // Magpie usage.CanceledBy: ordinary 499s and Magpie timeouts stay failed.
          raw.canceled=raw.canceled===true||(raw.status===499&&raw.error==='the agent canceled the request');
          row=route(raw);
        }catch{return;}
        if(keep){rows.push(row);if(rows.length>2200){rows.sort(byTime);rows.splice(0,rows.length-2000);}}
        if(tally){
          const key=w=>w.kind==='account'&&w.who?JSON.stringify(w.plan&&String(w.plan).trim()?[w.provider,w.who.trim().toLowerCase(),String(w.plan).trim().toLowerCase()]:[w.provider,w.who.trim().toLowerCase()]):w.id;
          for(const w of row.order){const k=key(w);if(!tallies.has(k))tallies.set(k,{key:k,candidate:w,at:Date.parse(row.time)||0,tried:0,ok:0,failed:0,fails:{},last:0,authAt:0,models:[]});const a=tallies.get(k);if((Date.parse(row.time)||0)>=a.at){a.candidate=w;a.at=Date.parse(row.time)||0;}}
          for(const tr of row.tries){if(!tr.done||tr.fail==='canceled')continue;const w=row.order.find(w=>w.id===tr.id&&w.model===tr.model)||row.order.find(w=>w.id===tr.id);if(!w)continue;const a=tallies.get(key(w));a.tried++;const end=(Date.parse(tr.start)||0)+(tr.ms||0);if(tr.status<400&&!tr.fail){a.ok++;a.last=Math.max(a.last,end);if(!a.models.includes(tr.model||w.model))a.models.push(tr.model||w.model);}else{a.failed++;if(tr.fail==='auth')a.authAt=Math.max(a.authAt,end);const why=tr.fail==='quota'&&tr.rest?.rate?'rate':tr.fail||'other';a.fails[why]=(a.fails[why]||0)+1;}}
        }
      }
    }
    let tail=false;
    try {
      for await(const chunk of stream){
        pending+=chunk;
        let end;
        while((end=pending.indexOf('\n'))>=0){
          const line=pending.slice(0,end);pending=pending.slice(end+1);consumed+=Buffer.byteLength(line+'\n');append(line);
        }
        if(Buffer.byteLength(pending)>8*1024*1024)throw new Error('Magpie history record exceeds the display limit.');
      }
      let parsed;try{parsed=JSON.parse(pending);tail=true;}catch{}
      if(tail)append(pending,parsed);
    } finally {stream.destroy();input.destroy();}
    // A counted EOF row has no committed newline. Reread after an append so
    // completing that line cannot count its route or account tally twice.
    const result={ino:stat.ino,ctime:stat.ctimeMs,pairId:pair?.id,size:stat.size,mtime:stat.mtimeMs,offset:consumed,count,tail,rows:keep?rows:undefined,tallies:tally?tallies:undefined};
    cache.set(file,result);return result;
  }
  return async function history(day='') {
    if(signal?.aborted)throw signal.reason;
    if(typeof day!=='string'||day&&!validDay(day))throw new Error('Invalid routing history day.');
    let names;
    try{names=await fs.promises.readdir(directory);}catch(error){if(error.code==='ENOENT')return {days:[],routes:[],cut:false,tallies:[]};throw error;}
    const files=names.filter(name=>/^\d{4}-\d{2}-\d{2}(?:\.[1-9]\d*)?\.jsonl(?:\.gz)?$/.test(name)&&validDay(name.slice(0,10))).sort();
    for(const[file,entry]of cache)if(path.basename(file).slice(0,10)!==day)delete entry.rows;
    const todayDate=clock(),today=todayDate.getFullYear()+'-'+String(todayDate.getMonth()+1).padStart(2,'0')+'-'+String(todayDate.getDate()).padStart(2,'0');
    const days=new Map(),routes=[],tallies=new Map(),unavailableDays=new Set();let total=0;
    // gzipFile atomically replaces a .gz before unlinking its plain
    // source. Both may survive a restart; the plain file may also hold
    // genuinely new late writes. Compare only adjacent pairs, by trimmed
    // line as upstream does, never retaining the unprojected records.
    const inputs=[];
    for (const name of files){
      const file=path.join(directory,name);
      let stat;try{stat=await fs.promises.lstat(file);}catch(error){if(error.code==='ENOENT')continue;throw error;}
      if(stat.isFile()&&!stat.isSymbolicLink())inputs.push({file,stat,date:name.slice(0,10)});
    }
    let pair;
    for(const [i,{file,stat,date}] of inputs.entries()){
      const keep=date===day,tally=date===today,peer=inputs[i+1];
      if(peer?.file===file+'.gz'){
        // Reuse a pair only as a unit. A late write, a replaced archive or
        // a previously failed read invalidates both projections. Don't
        // keep the comparison hashes in the cache between refreshes.
        const a=cache.get(file),b=cache.get(peer.file);
        const cached=a?.pairId && a.pairId===b?.pairId && reusable(a,stat,keep,tally) && reusable(b,peer.stat,keep,tally);
        pair={target:peer.file,id:Symbol(),keys:new Set(),cached};
      }else if(pair?.target!==file)pair=null;
      let got;try{got=await read(file,stat,keep,tally,pair);}catch(error){
        if(error.code==='ENOENT')continue;
        if(!signal?.aborted&&['Z_DATA_ERROR','Z_BUF_ERROR'].includes(error.code)){cache.delete(file);unavailableDays.add(date);if(!days.has(date))days.set(date,null);continue;}
        throw error;
      }
      if(date===today)for(const[k,a]of got.tallies){if(!tallies.has(k))tallies.set(k,{...a,fails:{...a.fails},models:[...a.models]});else{const prev=tallies.get(k);prev.tried+=a.tried;prev.ok+=a.ok;prev.failed+=a.failed;prev.last=Math.max(prev.last||0,a.last||0);prev.authAt=Math.max(prev.authAt||0,a.authAt||0);for(const[why,n]of Object.entries(a.fails||{}))prev.fails[why]=(prev.fails[why]||0)+n;if(a.at>=prev.at){prev.candidate=a.candidate;prev.at=a.at;}prev.models=[...new Set([...prev.models,...a.models])];}}
      days.set(date,(days.get(date)||0)+got.count);
      if(date===day){routes.push(...got.rows);total+=got.count;}
    }
    for(const file of cache.keys())if(!files.includes(path.basename(file)))cache.delete(file);
    const unique=new Map();for(const row of routes)unique.set(row.id+'\0'+row.time,row);
    const sorted=[...unique.values()].sort(byTime);
    return {days:[...days].sort(([a],[b])=>b.localeCompare(a)).map(([day,requests])=>({day,requests})),routes:sorted.slice(-2000),cut:total>2000,tallies:[...tallies.values()],unavailableDays:[...unavailableDays].sort()};
  };
}
module.exports={createHistory,validDay};
