/* District 6 pre-fire plans on GitHub Pages: a small stand-in for the Claude app runtime.
   Shared data lives in data/db.json in this GitHub repository.
   - Anyone with the link can view plans, use the map and make printable PDFs.
   - People who add an "editor key" (a GitHub token limited to this repository) save their
     changes to data/db.json, so everyone sees them after a refresh. They can also move plan
     status (Editing first draft -> Field checking -> Complete).
   - Without a key, quick edits and change requests are kept on that device only. */
(function(){
  'use strict';console.log('gh-store v4');
  // Which repository? Worked out from the web address: https://OWNER.github.io/REPO/
  const host=location.hostname, seg=location.pathname.split('/').filter(Boolean)[0]||'';
  const GH=window.GH_REPO||{owner:host.endsWith('.github.io')?host.split('.')[0]:'',repo:host.endsWith('.github.io')?(seg&&!/\.html?$/.test(seg)?seg:host):'',branch:'main',path:'db.json'};
  const API='https://api.github.com/repos/'+GH.owner+'/'+GH.repo+'/contents/'+GH.path;
  const LS={tok:'ghpoc_token',pend:'ghpoc_pending',local:'ghpoc_local'};
  const tok=()=>{try{return localStorage.getItem(LS.tok)||''}catch{return ''}};
  const ls=(k,v)=>{try{if(v===undefined)return JSON.parse(localStorage.getItem(k)||'null');if(v===null)localStorage.removeItem(k);else localStorage.setItem(k,JSON.stringify(v))}catch{return null}};

  const b64dec=s=>new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g,'')),c=>c.charCodeAt(0)));
  const b64enc=s=>{const b=new TextEncoder().encode(s);let r='';for(let i=0;i<b.length;i+=0x8000)r+=String.fromCharCode.apply(null,b.subarray(i,i+0x8000));return btoa(r)};
  const err=(code,message)=>{const e=new Error(message||code);e.code=code;return e};
  const clone=o=>o==null?o:JSON.parse(JSON.stringify(o));

  let base={},sha='',loaded=false,canWrite=false;
  // ops not yet in the shared file: [{c,id,op:'set'|'update'|'delete',d}]
  let pending=ls(LS.pend)||[];
  // device-only ops (no editor key)
  let local=ls(LS.local)||[];
  const listeners=[];

  function applyOps(db,ops){for(const o of ops){const col=db[o.c]||(db[o.c]={});
    if(o.op==='delete')delete col[o.id];else if(o.op==='set')col[o.id]=clone(o.d);else col[o.id]={...(col[o.id]||{}),...clone(o.d)}}return db}
  function view(){return applyOps(applyOps(clone(base)||{},pending),local)}
  function snap(name){const col=view()[name]||{};const docs=Object.keys(col).map(id=>({id,exists:true,data:()=>clone(col[id]),ref:{id}}));return{docs,empty:!docs.length,size:docs.length,metadata:{fromCache:!loaded},forEach:f=>docs.forEach(f)}}
  function notify(){for(const l of listeners){try{if(l.name==='requests'){if(canWrite)l.cb(snap('requests'))}else l.cb(snap(l.name))}catch(e){console.warn(e)}}}

  async function apiGet(){const t=tok();const r=await fetch(API+'?ref='+encodeURIComponent(GH.branch)+'&t='+Date.now(),{headers:{Accept:'application/vnd.github+json',...(t?{Authorization:'Bearer '+t}:{})},cache:'no-store'});
    if(!r.ok)throw err(r.status===401?'bad-key':r.status===403||r.status===429?'rate-limited':'read-failed','GitHub answered '+r.status);
    const j=await r.json();let txt;if(j.content&&j.encoding==='base64')txt=b64dec(j.content);else{const r2=await fetch(j.download_url,{cache:'no-store'});txt=await r2.text()}
    return{sha:j.sha,data:JSON.parse(txt)}}
  async function pagesGet(){const r=await fetch(GH.path+'?t='+Date.now(),{cache:'no-store'});if(!r.ok)throw err('read-failed');return{sha:'',data:await r.json()}}
  async function load(){let g;try{g=(GH.owner&&tok())?await apiGet():await pagesGet()}catch(e){if(tok()&&e.code==='bad-key')keyProblem();g=await pagesGet()}
    base=g.data||{};if(g.sha)sha=g.sha;loaded=true;notify()}

  let chain=Promise.resolve();
  function flush(){chain=chain.then(doFlush,doFlush);return chain}
  async function doFlush(){if(!pending.length||!tok())return;let last;
    for(let i=0;i<4;i++){const g=await apiGet();const ops=pending.slice();const next=applyOps(g.data||{},ops);
      const who=localStorage.getItem('d6fullname')||'editor';
      const r=await fetch(API,{method:'PUT',headers:{Accept:'application/vnd.github+json',Authorization:'Bearer '+tok(),'Content-Type':'application/json'},
        body:JSON.stringify({message:'Plan data: '+describe(ops)+' ('+who+')',content:b64enc(JSON.stringify(next,null,1)),sha:g.sha,branch:GH.branch})});
      if(r.ok){const j=await r.json();sha=j.content&&j.content.sha||'';base=next;pending=pending.slice(ops.length);ls(LS.pend,pending.length?pending:null);notify();return}
      last=r.status;if(r.status!==409&&r.status!==422)break}
    throw err(last===401?'bad-key':last===403||last===404?'no-permission':'not-saved','GitHub answered '+last)}
  function describe(ops){const s=[...new Set(ops.map(o=>o.c+'/'+o.id))];return s.slice(0,3).join(', ')+(s.length>3?' +'+(s.length-3):'')}

  async function write(c,id,op,d){
    // plans/ (status moves, new requests) and requests/ are for editors only, like the Claude app
    // Brady 12-30 sandbox: anyone may practice moving a plan between Field checking and Complete; without a key it stays on this device
    const stOnly=c==='plans'&&op==='update'&&d&&Object.keys(d).every(k=>/^(status|draftAt|completedAt|fieldCheckedAt|fieldCheckedByName|updatedAt|updatedBy)$/.test(k));
    if((c==='plans'||c==='removed'||c==='existing')&&!canWrite&&!stOnly)throw err('permission-denied','Only editors can change this. Add your editor key (top right).');
    if(op==='update'){const cur=(view()[c]||{})[id];if(!cur)throw err('not-found')}
    const o={c,id,op,d:d===undefined?undefined:clone(d)};
    if(!canWrite){local.push(o);ls(LS.local,local);notify();localNote();return}
    pending.push(o);ls(LS.pend,pending);notify();await flush()}

  function collection(name){return{
    onSnapshot(cb,onErr){if(name==='requests'||name==='auto'||name==='unplaced'){ready.then(()=>{if(name==='requests'&&!canWrite){onErr&&onErr(err('permission-denied'))}else{listeners.push({name,cb});if(loaded)cb(snap(name))}});return()=>{}}
      const l={name,cb};listeners.push(l);if(loaded)setTimeout(()=>cb(snap(name)),0);return()=>{const i=listeners.indexOf(l);if(i>=0)listeners.splice(i,1)}},
    async get(){await ready;await load().catch(()=>{});return snap(name)},
    async add(d){const id=Date.now().toString(36)+Math.random().toString(36).slice(2,8);await write(name,id,'set',d);return{id}},
    doc(id){id=String(id);return{id,
      async get(){const d=(view()[name]||{})[id];return{id,exists:!!d,data:()=>clone(d)}},
      set:(d)=>write(name,id,'set',d),update:(d)=>write(name,id,'update',d),delete:()=>write(name,id,'delete')}}}}

  // Is the editor key good for this repository?
  const ready=(async()=>{const t=tok();if(t&&GH.owner){try{const r=await fetch('https://api.github.com/repos/'+GH.owner+'/'+GH.repo,{headers:{Accept:'application/vnd.github+json',Authorization:'Bearer '+t}});
      if(r.ok){const j=await r.json();canWrite=!!(j.permissions&&(j.permissions.push||j.permissions.admin))}else if(r.status===401)keyProblem()}catch{}}
    try{await load()}catch(e){console.warn(e);loaded=true;notify();setTimeout(()=>{const b=document.getElementById('banner');if(b){b.hidden=false;b.textContent='Plan data (db.json) could not be loaded.'}},300)}
    if(canWrite&&pending.length)flush().catch(e=>console.warn(e));
    setInterval(()=>{if(document.visibilityState==='visible'&&!pending.length)load().catch(()=>{})},canWrite?60000:300000);
    keyButton()})();

  const db={collection};
  const user={id:async()=>localStorage.getItem('d6fullname')||'',profiles:async ids=>{const o={};(ids||[]).forEach(i=>o[i]={name:i});return o}};
  // PDF download: a normal browser download
  const downloads={save:async({filename,data})=>{const blob=data instanceof Blob?data:new Blob([data],{type:'application/pdf'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=filename||'plan.pdf';document.body.append(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},4000);return{status:'saved'}}};
  // Reading field photos needs Claude; here the crew types what the photo shows instead.
  const sample=async()=>{throw err('unavailable')};
  window.claude={use:async n=>n==='db'?(await ready,db):n==='user'?user:n==='downloads'?downloads:n==='sample'?sample:null};
  window.GH_POC={GH,canWrite:()=>canWrite,localCount:()=>local.length,pendingCount:()=>pending.length};

  /* ---------- editor key UI ---------- */
  let noted=false;
  function localNote(){if(noted)return;noted=true;const b=document.getElementById('banner');if(b){b.hidden=false;b.textContent='Saved on this device only. Add an editor key (top right) so everyone sees your edits.'}}
  function keyProblem(){setTimeout(()=>{const b=document.getElementById('banner');if(b){b.hidden=false;b.textContent='Your editor key isn’t working (it may have expired). Tap Editor key to replace it.'}},500)}
  function keyButton(){const h=document.querySelector('.hbtns');if(!h||document.getElementById('ghk'))return;const b=document.createElement('button');b.id='ghk';b.type='button';b.className='thm';b.style.marginRight='8px';b.textContent=canWrite?'Editor ✓':'Editor key';b.onclick=keyDialog;h.prepend(b);
    if(!canWrite&&local.length)localNote()}
  function keyDialog(){const d=document.getElementById('dlg');const t=tok();
    d.innerHTML='<div class="dlg" role="dialog" aria-modal="true" aria-labelledby="ghkt"><div class="card"><h2 id="ghkt">Editor key</h2>'+
      (canWrite?'<p>Editing is on for this device. Your changes save for everyone.</p>':'')+
      '<form id="ghkf"><label for="ghkn">Your first and last name</label><input id="ghkn" required autocomplete="name" style="width:100%;min-height:44px;padding:0 12px;border:1px solid var(--line);border-radius:8px">'+
      '<label for="ghkx" style="display:block;margin-top:10px">Editor key (GitHub token)</label><input id="ghkx" type="password" autocomplete="off" spellcheck="false" style="width:100%;min-height:44px;padding:0 12px;border:1px solid var(--line);border-radius:8px" placeholder="github_pat_…">'+
      '<p class="small mut" id="ghkm"></p><p class="acts"><button class="btn pri">Save</button>'+(t?'<button type="button" class="btn" id="ghko">Remove key</button>':'')+'<button type="button" class="btn" id="ghkc">Cancel</button></p></form></div></div>';
    const n=document.getElementById('ghkn');n.value=localStorage.getItem('d6fullname')||'';const x=document.getElementById('ghkx');x.value=t;
    const close=()=>d.innerHTML='';document.getElementById('ghkc').onclick=close;
    const o=document.getElementById('ghko');if(o)o.onclick=()=>{localStorage.removeItem(LS.tok);location.reload()};
    document.getElementById('ghkf').onsubmit=async e=>{e.preventDefault();const m=document.getElementById('ghkm');const k=x.value.trim();localStorage.setItem('d6fullname',n.value.trim());
      if(!k){localStorage.removeItem(LS.tok);location.reload();return}
      m.textContent='Checking the key…';try{const r=await fetch('https://api.github.com/repos/'+GH.owner+'/'+GH.repo,{headers:{Accept:'application/vnd.github+json',Authorization:'Bearer '+k}});const j=r.ok?await r.json():{};
        if(!(j.permissions&&(j.permissions.push||j.permissions.admin))){m.textContent=r.status===401?'GitHub didn’t accept that key.':'That key can’t save to '+GH.owner+'/'+GH.repo+'. Give it Contents: Read and write for this repository.';return}
        localStorage.setItem(LS.tok,k);
        // move device-only edits into the shared file
        if(local.length){pending=pending.concat(local);local=[];ls(LS.pend,pending);ls(LS.local,null)}
        location.reload()}catch{m.textContent='Couldn’t reach GitHub. Check the connection.'}}}
})();
