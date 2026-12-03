const admin = require('firebase-admin');

let app;
function init() {
  if (app) return app;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT is not set in Netlify');
  let sa;
  try { sa = JSON.parse(raw); } catch (e) { sa = JSON.parse(Buffer.from(raw, 'base64').toString('utf8')); }
  if (sa.private_key) sa.private_key = sa.private_key.replace(/\\n/g, '\n');
  app = admin.apps.length ? admin.app() : admin.initializeApp({ credential: admin.credential.cert(sa) });
  return app;
}

const json = (status, obj) => ({
  statusCode: status,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(obj)
});

async function authUser(event) {
  const h = event.headers.authorization || event.headers.Authorization || '';
  const m = h.match(/^Bearer (.+)$/);
  if (!m) throw Object.assign(new Error('Not signed in'), { status: 401 });
  try { return await admin.auth().verifyIdToken(m[1]); }
  catch (e) { throw Object.assign(new Error('Sign-in expired. Reopen the app'), { status: 401 }); }
}

// Send a data-only push to every device of the given uids.
// pref: key from the app's alert settings; users who switched it off are skipped.
async function sendTo(uids, msg, pref) {
  const db = admin.firestore();
  const uniq = [...new Set(uids)].filter(Boolean);
  const docs = await Promise.all(uniq.map(u => db.collection('nc_tokens').doc(u).get()));
  const tokens = [], owner = {};
  docs.forEach((d, i) => {
    if (!d.exists) return;
    const x = d.data() || {};
    if (pref && ((x.prefs || {}).off || []).includes(pref)) return;
    (x.tokens || []).forEach(t => { tokens.push(t); owner[t] = uniq[i]; });
  });
  if (!tokens.length) return { users: uniq.length, tokens: 0, sent: 0 };
  let sent = 0; const errs = [];
  for (let i = 0; i < tokens.length; i += 500) {
    const chunk = tokens.slice(i, i + 500);
    const res = await admin.messaging().sendEachForMulticast({
      tokens: chunk,
      data: { title: String(msg.title || 'Stay Connected'), body: String(msg.body || ''), url: String(msg.url || './') },
      webpush: { headers: { Urgency: 'high', TTL: '86400' } },
      android: { priority: 'high' }
    });
    sent += res.successCount;
    const dead = {};
    res.responses.forEach((r, k) => {
      if (!r.success && r.error && /registration-token-not-registered|invalid-registration-token/.test(r.error.code || '')) {
        const t = chunk[k]; (dead[owner[t]] = dead[owner[t]] || []).push(t);
      } else if (!r.success) { errs.push(r.error && r.error.code); console.warn('push failed', r.error && r.error.code, r.error && r.error.message); }
    });
    await Promise.all(Object.entries(dead).map(([u, ts]) =>
      db.collection('nc_tokens').doc(u).set({ tokens: admin.firestore.FieldValue.arrayRemove(...ts) }, { merge: true }).catch(() => {})));
  }
  return { users: uniq.length, tokens: tokens.length, sent, errs: errs.slice(0, 3) };
}

module.exports = { init, json, authUser, sendTo, admin };
