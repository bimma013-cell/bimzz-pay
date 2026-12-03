const { db, HttpError, authUid, bq, settle, handler } = require('./_lib');

module.exports = handler(async (req, res) => {
  const uid = await authUid(req);
  const orderId = String((req.body && req.body.orderId) || '');
  if (!orderId) throw new HttpError(400, 'orderId kosong');

  const ref = db.collection('orders').doc(orderId);
  const os = await ref.get();
  if (!os.exists || os.data().uid !== uid) throw new HttpError(404, 'Order tidak ditemukan');
  let o = os.data();
  if (o.status !== 'pending') return res.json({ ok: true, status: o.status });

  const d = await bq({ action: 'api_check_status', transaction_id: o.trxId });
  const st = String(d.status || '').toLowerCase();

  if (st === 'success') {
    return res.json({ ok: true, status: await settle(ref) });
  }
  if (st === 'expired' || st === 'failed') {
    await ref.update({ status: st });
    return res.json({ ok: true, status: st });
  }
  res.json({ ok: true, status: 'pending' });
});
