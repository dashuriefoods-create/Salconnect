const { init, json, authUser, sendTo, admin } = require('./_push');

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'POST only' });
  try {
    init();
    const user = await authUser(event);
    const { cid, text } = JSON.parse(event.body || '{}');
    if (!cid) return json(400, { error: 'Missing chat id' });
    const d = await admin.firestore().collection('nc_dms').doc(cid).get();
    if (!d.exists) return json(404, { error: 'Chat not found' });
    const c = d.data();
    if (!(c.pt || []).includes(user.uid)) return json(403, { error: 'Not your chat' });
    const other = c.pt.find(u => u !== user.uid);
    const name = (c.names || {})[user.uid] || 'Someone';
    const r = await sendTo([other], { title: '💬 ' + name, body: String(text || '').replace(/\s+/g, ' ').trim().slice(0, 100) || 'New message' }, 'messages');
    return json(200, r);
  } catch (e) {
    console.error(e);
    return json(e.status || 500, { error: e.message || 'Server error' });
  }
};
