import fs from 'node:fs';
import webpush from 'web-push';

const PUB = process.env.VAPID_PUBLIC || '';
const PRIV = process.env.VAPID_PRIVATE || '';
const SUBJECT = process.env.VAPID_SUBJECT || 'mailto:youssecemad22@gmail.com';
const SB = process.env.SUPABASE_URL || 'https://pksyfwbklgrdtcxfnzyx.supabase.co';
const ANON = process.env.SUPABASE_ANON || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBrc3lmd2JrbGdyZHRjeGZuenl4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU2MDczMjIsImV4cCI6MjExMTE4MzMyMn0.IXDPDmqiamylRgeW2IMZT-K6mPLYS5aZEQC2JmlQ2xM';
const SECRET = process.env.PUSH_SECRET || '';
const ONLY = (process.env.PUSH_ONLY || '').trim();
const STATE_PATH = new URL('./state.json', import.meta.url);

const GRACE = 8 * 60 * 1000;
const WINDOW = 6 * 60 * 60 * 1000;

if (!PUB || !PRIV) { console.error('missing vapid keys'); process.exit(1); }
if (!SECRET) { console.error('missing push secret'); process.exit(1); }
webpush.setVapidDetails(SUBJECT, PUB, PRIV);

import { prayerTimes, dayKey } from './prayer.mjs';

/* one line about the other person, never about yourself */
const FEM = /أروى|arwa/i;
const PARTNER = {
  wird: {
    f: { title: '{n} خلّصت وردها 📖', body: 'قرأت ورد النهاردة. لحقها.' },
    m: { title: '{n} خلّص ورده 📖', body: 'قرأ ورد النهاردة. لحقه.' }
  },
  prayer_fajr: {
    f: { title: '{n} صلّت الفجر 🤍', body: 'قايمة قبلك النهاردة.' },
    m: { title: '{n} صلّى الفجر 🤍', body: 'قايم قبلك النهاردة.' }
  },
  prayer_dhuhr: {
    f: { title: '{n} صلّت الظهر 🤍', body: 'صلّي معاها.' },
    m: { title: '{n} صلّى الظهر 🤍', body: 'صلّي معاه.' }
  },
  prayer_asr: {
    f: { title: '{n} صلّت العصر 🤍', body: 'صلّي معاها.' },
    m: { title: '{n} صلّى العصر 🤍', body: 'صلّي معاه.' }
  },
  prayer_maghrib: {
    f: { title: '{n} صلّت المغرب 🤍', body: 'صلّي معاها.' },
    m: { title: '{n} صلّى المغرب 🤍', body: 'صلّي معاه.' }
  },
  prayer_isha: {
    f: { title: '{n} صلّت العشاء 🤍', body: 'صلّي معاها.' },
    m: { title: '{n} صلّى العشاء 🤍', body: 'صلّي معاه.' }
  },
  adhkar_morning: {
    f: { title: '{n} خلّصت أذكار الصباح ☀️', body: 'صباحها بقى أحلى. خلّص أذكارك كمان.' },
    m: { title: '{n} خلّص أذكار الصباح ☀️', body: 'صباحه بقى أحلى. خلّص أذكارك كمان.' }
  },
  adhkar_evening: {
    f: { title: '{n} خلّصت أذكار المساء 🌙', body: 'ليلتها تطيب. خلّص أذكارك كمان.' },
    m: { title: '{n} خلّص أذكار المساء 🌙', body: 'ليلته تطيب. خلّص أذكارك كمان.' }
  }
};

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
  const names = {};
  for (const p of (payload.people || [])) if (p && p.user_id) names[p.user_id] = p.name || '';
  const ids = Object.keys(subs).filter(i => !ONLY || i === ONLY);
  console.log('subscribers', ids.length ? ids.map(i => subs[i].name || i.slice(0, 8)).join(',') : 'none');

  const now = new Date();
  const key = dayKey(now);
  const times = prayerTimes(now);
  console.log('day', key, 'now', now.toISOString());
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

  /* what the other person finished today. never their own act back at them,
     never yesterday's news, one line per event per day (the database holds the
     one-a-day rule; this is the sender). */
  const sent = [];
  const drop = [];
  for (const ev of (payload.events || [])) {
    if (!ev || !ev.id) continue;
    if (ev.to_user === ev.user_id) { drop.push(ev.id); continue; }
    if (ev.day !== key) { drop.push(ev.id); continue; }
    const tpl = PARTNER[ev.type];
    if (!tpl) { drop.push(ev.id); continue; }
    const target = subs[ev.to_user];
    if (!target) continue;
    const name = (subs[ev.user_id] && subs[ev.user_id].name) || names[ev.user_id] || 'الطرف التاني';
    const g = FEM.test(name) ? 'f' : 'm';
    const msg = {
      title: tpl[g].title.replace('{n}', name),
      body: tpl[g].body,
      tag: ev.type + '-' + ev.day,
      url: './'
    };
    if (await send(target, msg)) sent.push(ev.id);
  }
  const marked = [...sent, ...drop];
  if (marked.length) {
    const res = await rpc('hayatna_mark_sent', { secret: SECRET, ids: marked });
    console.log('marked events sent', res, 'of', marked.length);
  }

  saveState(state);
})().catch(err => { console.error(err); process.exit(1); });
