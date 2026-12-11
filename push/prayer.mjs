const LAT = 30.0444, LON = 31.2357, TZ = 'Africa/Cairo';
function cairoOffsetMinutes(date) {
  const dtf = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const p = {};
  for (const part of dtf.formatToParts(date)) p[part.type] = part.value;
  const asUTC = Date.UTC(+p.year, +p.month - 1, +p.day, (+p.hour) % 24, +p.minute, +p.second);
  return Math.round((asUTC - date.getTime()) / 60000);
}
function cairoYMD(date) {
  const dtf = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
  const bits = dtf.format(date).split('-').map(Number);
  return { y: bits[0], m: bits[1], d: bits[2] };
}
const pad = n => String(n).padStart(2, '0');
const dayKey = date => { const p = cairoYMD(date); return p.y + '-' + pad(p.m) + '-' + pad(p.d); };

function sunPosition(date) {
  const jd = date.getTime() / 86400000 + 2440587.5;
  const d = jd - 2451545.0;
  const g = (357.529 + 0.98560028 * d) * Math.PI / 180;
  const q = ((280.459 + 0.98564736 * d) % 360 + 360) % 360;
  const L = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * Math.PI / 180;
  const e = (23.439 - 0.00000036 * d) * Math.PI / 180;
  const decl = Math.asin(Math.sin(e) * Math.sin(L));
  let ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)) * 180 / Math.PI;
  ra = ((ra % 360) + 360) % 360 / 15;
  return { decl: decl * 180 / Math.PI, eqt: q / 15 - ra };
}
function hourAngle(angle, decl, below) {
  const lat = LAT * Math.PI / 180, de = decl * Math.PI / 180, a = angle * Math.PI / 180;
  const num = (below ? -Math.sin(a) : Math.sin(a)) - Math.sin(lat) * Math.sin(de);
  const c = num / (Math.cos(lat) * Math.cos(de));
  if (c > 1 || c < -1) return null;
  return Math.acos(c) * 180 / Math.PI / 15;
}
function asrAngle(decl) {
  const diff = Math.abs(LAT - decl) * Math.PI / 180;
  return Math.atan(1 / (1 + Math.tan(diff))) * 180 / Math.PI;
}
function prayerTimes(date) {
  const { decl, eqt } = sunPosition(date);
  const ymd = cairoYMD(date);
  const off = cairoOffsetMinutes(date);
  const noonLocal = 12 + off / 60 - LON / 15 - eqt;
  const tFajr = hourAngle(19.5, decl, true), tIsha = hourAngle(17.5, decl, true), tAsr = hourAngle(asrAngle(decl), decl, false);
  const base = Date.UTC(ymd.y, ymd.m - 1, ymd.d);
  const mk = (h) => (h == null ? null : new Date(base + Math.round(h * 60) * 60000 - off * 60000));
  return { fajr: mk(noonLocal - tFajr), asr: mk(noonLocal + tAsr), isha: mk(noonLocal + tIsha) };
}


export { prayerTimes, dayKey, cairoYMD, cairoOffsetMinutes };
