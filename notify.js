const { init, json, authUser, sendTo, admin } = require('./_push');

const clip = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'POST only' });
  try {
    init();
    const user = await authUser(event);
    const me = user.uid;
    const b = JSON.parse(event.body || '{}');
    const db = admin.firestore();

    if (b.type === 'test') {
      const r = await sendTo([me], { title: 'Stay Connected', body: 'Test alert. Your phone is set up 🔔' });
      return json(200, r);
    }

    // Work out the group (code) for this event
    let code = b.code, post, ev, live;
    if (b.pid) { const d = await db.collection('nc_posts').doc(b.pid).get(); if (!d.exists) return json(404, { error: 'Post not found' }); post = d.data(); code = post.code; }
    if (b.eid) { const d = await db.collection('nc_events').doc(b.eid).get(); if (!d.exists) return json(404, { error: 'Event not found' }); ev = d.data(); code = ev.code; }
    if (b.lid) { const d = await db.collection('nc_live').doc(b.lid).get(); if (!d.exists) return json(404, { error: 'Live not found' }); live = d.data(); code = live.code; }
    if (!code) return json(400, { error: 'Missing group code' });

    const [gd, md] = await Promise.all([
      db.collection('nc_groups').doc(code).get(),
      db.collection('nc_members').doc(me + '_' + code).get()
    ]);
    if (!gd.exists) return json(404, { error: 'Group not found' });
    const g = gd.data();
    const mine = md.exists ? md.data() : null;
    const staff = g.admin === me || (g.mods || []).includes(me);
    if (!mine && g.admin !== me) return json(403, { error: 'You are not in this group' });
    const myName = (mine && mine.name) || 'Someone';

    const allMembers = async () => {
      const q = await db.collection('nc_members').where('code', '==', code).get();
      return q.docs.map(d => d.data()).filter(m => m.st !== 'pending').map(m => m.uid);
    };
    const others = async () => {
      const ids = new Set(await allMembers());
      try { (await db.collection('nc_tokens').where('codes', 'array-contains', code).get()).docs.forEach(d => ids.add(d.id)); } catch (e) { console.warn('codes lookup', e.message); }
      ids.delete(me);
      return [...ids];
    };
    const gname = g.name || 'your group';
    let uids = [], msg, pref;

    switch (b.type) {
      case 'post':
        uids = await others(); pref = 'posts';
        msg = { title: gname, body: myName + ' posted' + (post && post.text ? ': ' + clip(post.text, 80) : '') };
        break;
      case 'event':
        uids = await others(); pref = 'events';
        msg = { title: gname, body: myName + ' planned: ' + clip(ev && ev.title, 70) };
        break;
      case 'live':
        uids = await others(); pref = 'live';
        msg = { title: '🔴 Live now', body: myName + ' is live' + (live && live.title ? ': ' + clip(live.title, 70) : '') };
        break;
      case 'comment': {
        if (!post || post.uid === me) return json(200, { tokens: 0, sent: 0 });
        const last = (post.comments || []).slice(-1)[0];
        uids = [post.uid]; pref = 'reactions';
        msg = { title: gname, body: myName + ' commented on your post' + (last && last.text ? ': ' + clip(last.text, 70) : '') };
        break;
      }
      case 'like':
        if (!post || post.uid === me) return json(200, { tokens: 0, sent: 0 });
        uids = [post.uid]; pref = 'reactions';
        msg = { title: gname, body: myName + ' liked your post' };
        break;
      case 'going':
        if (!ev || ev.uid === me) return json(200, { tokens: 0, sent: 0 });
        uids = [ev.uid]; pref = 'reactions';
        msg = { title: gname, body: myName + ' is going to ' + clip(ev.title, 60) };
        break;
      case 'notice':
        if (!staff) return json(403, { error: 'Only admins and moderators can do that' });
        uids = await others(); pref = 'posts';
        msg = { title: gname, body: '📌 ' + clip(g.pin, 90) };
        break;
      case 'join':
        uids = [g.admin, ...(g.mods || [])].filter(u => u !== me); pref = 'admin';
        msg = { title: gname, body: myName + ' wants to join your group' };
        break;
      case 'approved': {
        if (!staff) return json(403, { error: 'Only admins and moderators can do that' });
        const t = await db.collection('nc_members').doc(String(b.mid || '')).get();
        if (!t.exists || t.data().code !== code) return json(404, { error: 'Member not found' });
        uids = [t.data().uid];
        msg = { title: gname, body: 'You have been approved. Welcome in 🎉' };
        break;
      }
      default:
        return json(400, { error: 'Unknown alert type' });
    }
    const r = await sendTo(uids, msg, pref);
    return json(200, r);
  } catch (e) {
    console.error(e);
    return json(e.status || 500, { error: e.message || 'Server error' });
  }
};
