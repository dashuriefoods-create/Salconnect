/* Sends push notifications for in-app activity. The client only says WHAT happened (type + ids);
   the server re-checks it in Firestore and works out who should be told, so it cannot be used to spam. */
const admin=require('firebase-admin');
exports.handler=async e=>{
 if(e.httpMethod!=='POST')return{statusCode:405,body:''};
 try{
  if(!admin.apps.length)admin.initializeApp({credential:admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT))});
  const u=await admin.auth().verifyIdToken((e.headers.authorization||'').replace(/^Bearer /,''));
  const b=JSON.parse(e.body||'{}'),db=admin.firestore(),me=u.uid,T=String(b.type||'');
  const get=async(c,id)=>{const d=await db.collection(c).doc(String(id||'-')).get();return d.exists?{...d.data(),id:d.id}:null};
  const fresh=at=>Date.now()-(at||0)<180000,bad=()=>{throw new Error('not allowed')};
  let g,ms,caller;
  const load=async code=>{g=await get('nc_groups',code);if(!g)bad();
   ms=(await db.collection('nc_members').where('code','==',code).get()).docs.map(d=>{const x=d.data();return{id:d.id,uid:x.uid||d.id.split('_')[0],name:x.name||'Member',st:x.st||'ok'}});
   caller=ms.find(m=>m.uid===me);if(!caller)bad();if(T!=='join'&&caller.st!=='ok'&&g.admin!==me)bad()};
  const active=()=>ms.filter(m=>m.st==='ok'&&m.uid!==me).map(m=>m.uid),staff=()=>[g.admin,...(g.mods||[])];
  const gs=()=>g.name?' · '+g.name:'',who=()=>caller.name||'Someone',cut=(s,n)=>String(s||'').slice(0,n);
  let uids=[],title,body;
  if(T==='post'){const p=await get('nc_posts',b.pid);if(!p||p.uid!==me||!fresh(p.at))bad();await load(p.code);uids=active();title=who()+gs();body=p.mile?'🎉 Shared a big moment':cut(p.text,100)||'Shared something new'}
  else if(T==='like'){const p=await get('nc_posts',b.pid);if(!p||!(p.likes||[]).includes(me))bad();await load(p.code);uids=[p.uid];title=who()+gs();body='❤️ Liked your post'}
  else if(T==='comment'){const p=await get('nc_posts',b.pid);if(!p)bad();const cs=p.comments||[],l=cs.reduce((a,c)=>(!a||c.at>a.at)?c:a,null);if(!l||l.uid!==me||!fresh(l.at))bad();await load(p.code);uids=[p.uid,...cs.map(c=>c.uid)];title=who()+gs();body='💬 '+cut(l.text,90)}
  else if(T==='event'){const v=await get('nc_events',b.eid);if(!v||v.uid!==me||!fresh(v.at))bad();await load(v.code);uids=active();title=who()+gs();body='📅 New event: '+cut(v.title,80)}
  else if(T==='going'){const v=await get('nc_events',b.eid);if(!v||!(v.going||[]).includes(me))bad();await load(v.code);uids=[v.uid];title=who()+gs();body='✅ Is going to '+cut(v.title,80)}
  else if(T==='join'){await load(String(b.code||''));uids=staff();title=who()+gs();body=caller.st==='ok'?'👋 Joined the group':'🔔 Wants to join the group'}
  else if(T==='approved'){await load(String(b.code||''));if(!staff().includes(me))bad();const t=ms.find(m=>m.id===b.mid);if(!t||t.st!=='ok')bad();uids=[t.uid];title=g.name||'Stay Connected';body='✅ Your request was approved. Welcome!'}
  else if(T==='live'){const l=await get('nc_live',b.lid);if(!l||l.uid!==me||l.status!=='live'||!fresh(l.at))bad();await load(l.code);uids=active();title='🔴 '+who()+' is live'+gs();body=cut(l.title,90)||'Tap to watch'}
  else if(T==='notice'){await load(String(b.code||''));if(!staff().includes(me)||!g.pin)bad();uids=active();title='📌 '+(g.name||'Notice');body=cut(g.pin,100)}
  else if(T==='test'){uids=[me];title='Stay Connected';body='🔔 Test alert. If you can see this, alerts are working.'}
  else bad();
  uids=[...new Set(uids)].filter(x=>x&&(T==='test'||x!==me));
  if(!uids.length)return{statusCode:200,body:'{"sent":0,"tokens":0}'};
  const snaps=await db.getAll(...uids.map(id=>db.collection('nc_tokens').doc(id))),list=[];
  const cat={post:'posts',notice:'posts',like:'reactions',comment:'reactions',going:'reactions',event:'events',live:'live',join:'admin'}[T];
  snaps.forEach(s=>{if(!s.exists)return;const d=s.data();if(T!=='test'&&cat&&((d.prefs||{}).off||[]).includes(cat))return;(d.tokens||[]).forEach(t=>list.push({uid:s.id,t}))});
  let sent=0;
  for(let i=0;i<list.length;i+=500){
   const part=list.slice(i,i+500),r=await admin.messaging().sendEachForMulticast({tokens:part.map(x=>x.t),data:{title:cut(title,80),body:cut(body,120),url:'/'},webpush:{headers:{Urgency:'high'}}});
   sent+=r.successCount;
   const dead={};r.responses.forEach((x,j)=>{if(!x.success&&/not-registered|invalid-registration/.test((x.error||{}).code||''))(dead[part[j].uid]=dead[part[j].uid]||[]).push(part[j].t)});
   for(const [id,a] of Object.entries(dead))await db.collection('nc_tokens').doc(id).update({tokens:admin.firestore.FieldValue.arrayRemove(...a)})}
  return{statusCode:200,body:JSON.stringify({sent,tokens:list.length})};
 }catch(err){console.error(err);return{statusCode:500,body:JSON.stringify({error:String(err.message||err).slice(0,160)})}}};
