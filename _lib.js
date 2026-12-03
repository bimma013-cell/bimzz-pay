const admin = require('firebase-admin');

/* kalau konfigurasi Firebase salah, jangan crash saat load: simpan errornya dan balas JSON yang jelas */
let INIT_ERR = null, db = null, FV = null;
try {
  if (!admin.apps.length) {
    admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)) });
  }
  db = admin.firestore();
  FV = admin.firestore.FieldValue;
} catch (e) { INIT_ERR = e; console.error('Init Firebase gagal:', e.message); }

/* urutan naik role. Developer tidak bisa dibeli */
const ROLES = ['free', 'member', 'premium', 'vip', 'owner'];
const STEP = Number(process.env.PRICE_STEP || 5000);
/* idx = index role sekarang. free(0)->5000, member(1)->10000, premium(2)->15000, vip(3)->20000 */
const priceFor = (idx) => STEP * (idx + 1);

class HttpError extends Error {
  constructor(code, msg) { super(msg); this.code = code; }
}

function cors(req, res) {
  res.setHeader('Access-Control-Allow-Origin', process.env.ALLOWED_ORIGIN || '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Vary', 'Origin');
  if (req.method === 'OPTIONS') { res.status(204).end(); return true; }
  return false;
}

async function authUid(req) {
  const h = req.headers.authorization || '';
  const m = h.match(/^Bearer (.+)$/);
  if (!m) throw new HttpError(401, 'Belum login');
  try { return (await admin.auth().verifyIdToken(m[1])).uid; }
  catch { throw new HttpError(401, 'Sesi login tidak valid, login ulang'); }
}

/* ---- BuatQris: https://buatqris.site (POST form-urlencoded, dibedakan lewat parameter action) ---- */
async function bq(params) {
  const body = new URLSearchParams();
  const all = { account_id: process.env.BUATQRIS_ACCOUNT_ID, secret_token: process.env.BUATQRIS_SECRET_TOKEN, ...params };
  Object.entries(all).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') body.set(k, String(v)); });
  const r = await fetch(process.env.BUATQRIS_URL || 'https://api.buatqris.site', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  let j = null;
  try { j = await r.json(); } catch { /* biarkan null */ }
  if (!j || j.success === false) throw new HttpError(502, 'BuatQris: ' + ((j && j.message) || 'respons tidak valid'));
  return j.data || j;
}

/* tandai order lunas dan naikkan role. Aman dipanggil berkali-kali (idempoten) */
async function settle(orderRef) {
  return db.runTransaction(async (tx) => {
    const os = await tx.get(orderRef);
    const o = os.data();
    if (!o) return 'missing';
    if (o.status === 'paid' || o.status === 'review') return o.status;

    const uref = db.collection('users').doc(o.uid);
    const us = await tx.get(uref);
    const review = (note) => { tx.update(orderRef, { status: 'review', note, paidAt: FV.serverTimestamp() }); return 'review'; };
    if (!us.exists) return review('user tidak ditemukan');
    const u = us.data();
    if (u.role !== o.fromRole) return review('role berubah sebelum lunas (sekarang: ' + u.role + ')');

    const days = Number(process.env.UPGRADE_EXPIRY_DAYS || 0);
    const expiresAt = days > 0 ? admin.firestore.Timestamp.fromMillis(Date.now() + days * 864e5) : null;
    tx.update(uref, { role: o.toRole, expiresAt, upgradedAt: FV.serverTimestamp() });
    tx.update(orderRef, { status: 'paid', paidAt: FV.serverTimestamp() });
    return 'paid';
  });
}

const handler = (fn) => async (req, res) => {
  if (cors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method tidak didukung' });
  if (INIT_ERR) return res.status(500).json({ ok: false, error: 'Konfigurasi server salah: cek variabel FIREBASE_SERVICE_ACCOUNT di Vercel (harus isi lengkap file JSON, satu blok).' });
  try { await fn(req, res); }
  catch (e) {
    if (!(e instanceof HttpError)) console.error(e);
    res.status(e.code || 500).json({ ok: false, error: e instanceof HttpError ? e.message : 'Kesalahan server' });
  }
};

module.exports = { admin, db, FV, ROLES, priceFor, HttpError, cors, authUid, bq, settle, handler };
