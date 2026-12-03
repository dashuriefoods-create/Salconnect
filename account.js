/* One-time transfer codes: lets a person open their SAME account (groups, admin rights) on another phone or browser. */
const admin=require('firebase-admin'),crypto=require('crypto');
const H=c=>crypto.createHash('sha256').update(c).digest('hex'),A='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const out=(n,o)=>({statusCode:n,body:JSON.stringify(o)});
exports.handler=async e=>{
 if(e.httpMethod!=='POST')return{statusCode:405,body:''};
 try{
  if(!admin.apps.length)admin.initializeApp({credential:admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT))});
  const db=admin.firestore(),b=JSON.parse(e.body||'{}');
  if(b.action==='issue'){
   const u=await admin.auth().verifyIdToken((e.headers.authorization||'').replace(/^Bearer /,'')),
    code=Array.from(crypto.randomBytes(10),x=>A[x%32]).join('');
   await db.collection('nc_recovery').doc(H(code)).set({uid:u.uid,exp:Date.now()+15*60*1000});
   return out(200,{code:code.slice(0,5)+'-'+code.slice(5)});
  }
  if(b.action==='redeem'){
   const code=String(b.code||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
   if(code.length!==10)return out(400,{error:'That code is not valid'});
   const ref=db.collection('nc_recovery').doc(H(code)),d=await ref.get();
   if(!d.exists||d.data().exp<Date.now())return out(400,{error:'That code is wrong or has expired'});
   const uid=d.data().uid;await ref.delete();
   const codes=new Set();
   (await db.collection('nc_members').where('uid','==',uid).get()).forEach(m=>{const c=m.data().code;if(c)codes.add(c)});
   const legacy=await db.collection('nc_members').doc(uid).get();if(legacy.exists&&legacy.data().code)codes.add(legacy.data().code);
   const groups=[];for(const c of codes){const g=await db.collection('nc_groups').doc(c).get();if(g.exists)groups.push({code:c,name:g.data().name||c})}
   return out(200,{token:await admin.auth().createCustomToken(uid),groups});
  }
  return out(400,{error:'Unknown request'});
 }catch(err){console.error(err);return out(500,{error:String(err.message||err).slice(0,160)})}};
