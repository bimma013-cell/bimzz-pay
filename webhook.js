/* Webhook BuatQris (payment.success dll). Isi Callback URL di dashboard BuatQris = https://DOMAIN/api/webhook
   Polling dari halaman Up Role tetap jalan sebagai cadangan kalau webhook telat. */
const crypto = require('crypto');
const { db, settle } = require('./_lib');

const raw = (req) => new Promise((ok, no) => {
  const c = [];
  req.on('data', (x) => c.push(x));
  req.on('end', () => ok(Buffer.concat(c)));
  req.on('error', no);
});

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).end();
  try {
    const body = await raw(req);
    const secret = process.env.BUATQRIS_SIGNING_SECRET || '';
    const sig = String(req.headers['x-buatqris-signature'] || '');
    const calc = 'sha256=' + crypto.createHmac('sha256', secret).update(body).digest('hex');
    const a = Buffer.from(calc), b = Buffer.from(sig);
    if (!secret || a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.status(401).end();

    const ev = JSON.parse(body.toString('utf8'));
    const qs = await db.collection('orders').where('trxId', '==', String(ev.transaction_id || '')).limit(1).get();
    if (qs.empty) return res.status(200).end();            // bukan order Up Role, abaikan
    const ref = qs.docs[0].ref, o = qs.docs[0].data();

    if (ev.event === 'payment.success') {
      /* nominal & mode test harus cocok dengan order kita */
      if (Number(ev.amount) !== o.amount || Boolean(ev.is_test) !== Boolean(o.test)) return res.status(200).end();
      await settle(ref);
    } else if ((ev.event === 'payment.expired' || ev.event === 'payment.failed') && o.status === 'pending') {
      await ref.update({ status: ev.event === 'payment.expired' ? 'expired' : 'failed' });
    }
    res.status(200).end();
  } catch (e) {
    console.error(e);
    res.status(500).end();   // BuatQris akan mencoba kirim ulang
  }
};

/* harus setelah module.exports di atas, kalau tidak tertimpa */
module.exports.config = { api: { bodyParser: false } };
