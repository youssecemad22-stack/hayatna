import fs from 'node:fs';
import webpush from 'web-push';

const PUB = process.env.VAPID_PUBLIC || '';
const PRIV = process.env.VAPID_PRIVATE || '';
const SUBJECT = process.env.VAPID_SUBJECT || 'mailto:youssecemad22@gmail.com';
const KV = process.env.KV_BASE || 'https://textdb.dev/api/data/';
const PFX = process.env.KV_PREFIX || '';
const USERS = (process.env.PUSH_USERS || 'youssef,arwa').split(',').map(s => s.trim()).filter(Boolean);
const STATE_PATH = new URL('./state.json', import.meta.url);

const GRACE = 8 * 60 * 1000;
const WINDOW = 6 * 60 * 60 * 1000;

if (!PUB || !PRIV) { console.error('missing vapid keys'); process.exit(1); }
webpush.setVapidDetails(SUBJECT, PUB, PRIV);

import { prayerTimes, dayKey } from './prayer.mjs';

async function kvGet(key) {
  try {
    const res = await fetch(KV + key, { cache: 'no-store' });
    if (!res.ok) return null;
    const txt = (await res.text()).replace(/=+\s*$/, '');
    if (!txt) return null;
    return JSON.parse(txt);
  } catch (err) { return null; }
}
function loadState() {
  try { return JSON.parse(fs.readFileSync(STATE_PATH, 'utf8')); } catch { return { sent: {}, events: [] }; }
}
function saveState(s) {
  const cutoff = Date.now() - 4 * 86400000;
  for (const k of Object.keys(s.sent)) if (s.sent[k] < cutoff) delete s.sent[k];
  s.events = (s.events || []).slice(-500);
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
  const subs = {};
  for (const u of USERS) {
    const sub = await kvGet(PFX + 'sub-' + u);
    if (sub && sub.endpoint && sub.p256dh && sub.auth) {
      subs[u] = { user_id: u, name: sub.name || u, endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth };
    }
  }
  console.log('subscribers', Object.keys(subs).join(',') || 'none');
  console.log('day', dayKey(new Date()), 'now', new Date().toISOString());

  const now = new Date();
  const key = dayKey(now);
  const times = prayerTimes(now);
  console.log('prayer times', times.fajr, times.asr, times.isha);
  const plan = [];
  if (times.fajr) plan.push(['morning', new Date(times.fajr.getTime() + GRACE), MORNING]);
  if (times.asr) plan.push(['evening', new Date(times.asr.getTime() + GRACE), EVENING]);
  if (times.isha) plan.push(['wird', new Date(times.isha.getTime() + GRACE), WIRD]);

  if (process.env.PUSH_TEST === '1') {
    for (const id of Object.keys(subs)) {
      await send(subs[id], { title: 'حياتنا · تجربة', body: 'لو وصلتك دي، التنبيهات شغالة.', tag: 'test', url: './' });
    }
  }

  for (const [type, due, payload] of plan) {
    const late = now - due;
    if (late < 0 || late > WINDOW) continue;
    for (const id of Object.keys(subs)) {
      const k = id + ':' + key + ':' + type;
      if (state.sent[k]) continue;
      if (await send(subs[id], payload)) state.sent[k] = Date.now();
    }
  }

  const yesterday = dayKey(new Date(now.getTime() - 86400000));
  for (const u of USERS) {
    for (const d of [key, yesterday]) {
      const ekey = PFX + 'ev-' + d + '-' + u;
      const ev = await kvGet(ekey);
      if (!ev || !ev.to) continue;
      if ((state.events || []).includes(ekey)) continue;
      const target = subs[ev.to];
      if (!target) { continue; }
      const who = (subs[u] && subs[u].name) || 'الطرف التاني';
      const payload = ev.type === 'wird'
        ? { title: who + ' خلّص ورده 🤍', body: 'خلّص صفحتين النهاردة. لحقها.', tag: 'partner-wird', url: './' }
        : { title: who + ' خلّص يومه 🤍', body: 'خلّص صلواته وأذكاره النهاردة.', tag: 'partner-day', url: './' };
      if (await send(target, payload)) state.events.push(ekey);
    }
  }
  saveState(state);
})().catch(err => { console.error(err); process.exit(1); });
