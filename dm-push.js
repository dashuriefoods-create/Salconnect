const admin=require('firebase-admin');
exports.handler=async e=>{
 if(e.httpMethod!=='POST')return{statusCode:405,body:''};
 try{
  if(!admin.apps.length)admin.initializeApp({credential:admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT))});
  const u=await admin.auth().verifyIdToken((e.headers.authorization||'').replace(/^Bearer /,''));
  const{cid,text}=JSON.parse(e.body||'{}'),db=admin.firestore();
  const c=await db.collection('nc_dms').doc(String(cid)).get();
  if(!c.exists)return{statusCode:404,body:''};
  const d=c.data();
  if(!d.pt.includes(u.uid))return{statusCode:403,body:''};
  const to=d.pt.find(x=>x!==u.uid),t=await db.collection('nc_tokens').doc(to).get(),tokens=(t.exists&&t.data().tokens)||[];
  if(!tokens.length||((t.data().prefs||{}).off||[]).includes('messages'))return{statusCode:200,body:'{"sent":0}'};
  const g=await db.collection('nc_groups').doc(d.code).get();
  const r=await admin.messaging().sendEachForMulticast({tokens,data:{title:((d.names||{})[u.uid]||'New message')+(g.exists?' · '+g.data().name:''),body:String(text||'').slice(0,100),url:'/'},webpush:{headers:{Urgency:'high'}}});
  const dead=tokens.filter((_,i)=>!r.responses[i].success&&/not-registered|invalid-registration/.test((r.responses[i].error||{}).code||''));
  if(dead.length)await t.ref.update({tokens:admin.firestore.FieldValue.arrayRemove(...dead)});
  return{statusCode:200,body:JSON.stringify({sent:r.successCount})};
 }catch(err){console.error(err);return{statusCode:500,body:JSON.stringify({error:String(err.message||err).slice(0,160)})}}};
