import fs from 'node:fs';
import webpush from 'web-push';

const PUB = process.env.VAPID_PUBLIC || '';
const PRIV = process.env.VAPID_PRIVATE || '';
const SUBJECT = process.env.VAPID_SUBJECT || 'mailto:youssecemad22@gmail.com';
const SB = process.env.SUPABASE_URL || 'https://pksyfwbklgrdtcxfnzyx.supabase.co';
const ANON = process.env.SUPABASE_ANON || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBrc3lmd2JrbGdyZHRjeGZuenl4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU2MDczMjIsImV4cCI6MjExMTE4MzMyMn0.IXDPDmqiamylRgeW2IMZT-K6mPLYS5aZEQC2JmlQ2xM';
const SECRET = process.env.PUSH_SECRET || '';
const STATE_PATH = new URL('./state.json', import.meta.url);

const GRACE = 8 * 60 * 1000;
const WINDOW = 6 * 60 * 60 * 1000;

if (!PUB || !PRIV) { console.error('missing vapid keys'); process.exit(1); }
if (!SECRET) { console.error('missing push secret'); process.exit(1); }
webpush.setVapidDetails(SUBJECT, PUB, PRIV);

import { prayerTimes, dayKey } from './prayer.mjs';

async function rpc(fn, body) {
  const res = await fetch(SB + '/rest/v1/rpc/' + fn, {
    method: 'POST',
    headers: { apikey: ANON, Authorization: 'Bearer ' + ANON, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!res.ok) { console.error('rpc ' + fn + ' failed', res.status, (await res.text()).slice(0, 200)); return null; }
  const txt = await res.text();
  if (!txt.trim()) return null;
  try { return JSON.parse(txt); } catch { return null; }
}

function loadState() {
  try { return JSON.parse(fs.readFileSync(STATE_PATH, 'utf8')); } catch { return { sent: {}, events: [] }; }
}
function saveState(s) {
  const cutoff = Date.now() - 4 * 86400000;
  for (const k of Object.keys(s.sent)) if (s.sent[k] < cutoff) delete s.sent[k];
  s.events = (s.events || []).slice(-200);
  fs.writeFileSync(STATE_PATH, JSON.stringify(s, null, 1));
}

async function send(sub, payload) {
  try {
    await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      JSON.stringify(payload), { TTL: 3600, urgency: 'high' });
    console.log('sent', payload.tag, '->', sub.user_id);
    return true;
  } catch (err) {
    console.error('send failed', sub.user_id, err && err.statusCode, err && err.body);
    return false;
  }
}

const MORNING = { title: 'أذكار الصباح ☀️', body: 'صباح الخير. وقت أذكار الصباح.', tag: 'morning', url: './' };
const EVENING = { title: 'أذكار المساء 🌙', body: 'وقت أذكار المساء.', tag: 'evening', url: './' };
const WIRD = { title: 'وردك مستنيك 📖', body: 'صفحتين ورد النهاردة، تبدأ بيهم؟', tag: 'wird', url: './' };

(async () => {
  const state = loadState();
  const payload = await rpc('hayatna_push_payload', { secret: SECRET });
  if (!payload) { console.error('could not read the push store'); process.exit(1); }

  const subs = {};
  for (const s of (payload.subs || [])) {
    if (s && s.endpoint && s.p256dh && s.auth) {
      subs[s.user_id] = { user_id: s.user_id, name: s.name || '', endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth };
    }
  }
  const ids = Object.keys(subs);
  console.log('subscribers', ids.length ? ids.map(i => subs[i].name || i.slice(0, 8)).join(',') : 'none');

  const now = new Date();
  const key = dayKey(now);
  const times = prayerTimes(now);
  console.log('day', key, 'now', now.toISOString());
  console.log('prayer times', times.fajr, times.asr, times.isha);
  const plan = [];
  if (times.fajr) plan.push(['morning', new Date(times.fajr.getTime() + GRACE), MORNING]);
  if (times.asr) plan.push(['evening', new Date(times.asr.getTime() + GRACE), EVENING]);
  if (times.isha) plan.push(['wird', new Date(times.isha.getTime() + GRACE), WIRD]);

  if (process.env.PUSH_TEST === '1') {
    for (const id of ids) {
      await send(subs[id], { title: 'حياتنا · تجربة', body: 'لو وصلتك دي، التنبيهات شغالة.', tag: 'test', url: './' });
    }
  }

  for (const [type, due, msg] of plan) {
    const late = now - due;
    if (late < 0 || late > WINDOW) continue;
    for (const id of ids) {
      const k = id + ':' + key + ':' + type;
      if (state.sent[k]) continue;
      if (await send(subs[id], msg)) state.sent[k] = Date.now();
    }
  }

  const done = [];
  for (const ev of (payload.events || [])) {
    const target = subs[ev.to_user];
    if (!target) continue;
    const who = (subs[ev.user_id] && subs[ev.user_id].name) || 'الطرف التاني';
    const msg = ev.type === 'wird'
      ? { title: who + ' خلّص ورده 🤍', body: 'خلّص صفحتين النهاردة. لحقها.', tag: 'partner-wird', url: './' }
      : { title: who + ' خلّص يومه 🤍', body: 'خلّص صلواته وأذكاره النهاردة.', tag: 'partner-day', url: './' };
    if (await send(target, msg)) done.push(ev.id);
  }
  if (done.length) {
    const marked = await rpc('hayatna_mark_sent', { secret: SECRET, ids: done });
    console.log('marked events sent', marked);
  }

  saveState(state);
})().catch(err => { console.error(err); process.exit(1); });
