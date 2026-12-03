const { db, FV, ROLES, priceFor, HttpError, authUid, bq, handler } = require('./_lib');

const pub = (id, o) => ({
  orderId: id, amount: o.amount, total: o.total, fromRole: o.fromRole, toRole: o.toRole,
  qrUrl: o.qrUrl, paymentUrl: o.paymentUrl, expiresAtMs: o.expiresAtMs, status: o.status,
});

module.exports = handler(async (req, res) => {
  const uid = await authUid(req);
  const us = await db.collection('users').doc(uid).get();
  if (!us.exists) throw new HttpError(404, 'Akun tidak ditemukan');
  const u = us.data();
  if (u.blocked) throw new HttpError(403, 'Akun diblokir');

  const idx = ROLES.indexOf(u.role);
  if (idx < 0) throw new HttpError(400, 'Role kamu tidak bisa di-upgrade');
  if (idx >= ROLES.length - 1) throw new HttpError(400, 'Kamu sudah di role tertinggi (Owner)');
  const to = ROLES[idx + 1];           // wajib berurutan: selalu 1 tingkat di atas role sekarang
  const price = priceFor(idx);

  /* pakai ulang QRIS yang masih berlaku supaya tidak menumpuk order */
  const now = Date.now();
  const ex = await db.collection('orders').where('uid', '==', uid).where('status', '==', 'pending').get();
  for (const d of ex.docs) {
    const o = d.data();
    if (o.expiresAtMs > now && o.fromRole === u.role && o.toRole === to) {
      return res.json({ ok: true, ...pub(d.id, o) });
    }
    await d.ref.update({ status: o.expiresAtMs > now ? 'cancelled' : 'expired' });
  }

  const test = process.env.BUATQRIS_TEST === '1';
  const d = await bq({
    action: 'api_create_qris',
    amount: price,
    description: 'Up Role ' + to + ' - ' + (u.username || uid.slice(0, 6)),
    qris_method: process.env.BUATQRIS_METHOD || 'qris_two',
    umkm_name: process.env.BUATQRIS_UMKM_NAME,
    callback_url: process.env.PUBLIC_URL ? process.env.PUBLIC_URL.replace(/\/$/, '') + '/api/webhook' : undefined,
    test: test ? '1' : undefined,
  });
  if (!d.transaction_id) throw new HttpError(502, 'BuatQris tidak mengembalikan transaction_id');

  const ref = db.collection('orders').doc();
  const o = {
    uid, username: u.username || '', fromRole: u.role, toRole: to,
    amount: price, total: Number(d.total_amount || price),
    trxId: String(d.transaction_id), qrUrl: d.qr_url || d.qris_image || '', paymentUrl: d.payment_url || '',
    status: 'pending', test, createdAt: FV.serverTimestamp(), expiresAtMs: now + 15 * 60 * 1000,
  };
  await ref.set(o);
  res.json({ ok: true, ...pub(ref.id, o) });
});
