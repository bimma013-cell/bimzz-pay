# Server Up Role (BuatQris + Firebase)

Fungsi: user klik **Up Role** di tools.html → server buat QRIS BuatQris → setelah lunas, role naik otomatis
(berurutan Free → Member → Premium → VIP → Owner, harga 5K, 10K, 15K, 20K).

## Deploy (Vercel, bisa dari HP lewat GitHub)
1. Upload folder `payment-server` ke repo GitHub, lalu Import di vercel.com.
2. Di Vercel > Settings > Environment Variables, isi semua variabel dari `.env.example`.
3. Setelah dapat URL (mis. `https://bimzz-pay.vercel.app`):
   - isi `PUBLIC_URL` dengan URL itu, lalu Redeploy
   - isi `PAY_API` di `tools.html` dengan URL itu
   - di dashboard BuatQris > Open API > Callback URL: `https://bimzz-pay.vercel.app/api/webhook`
4. Tes dulu dengan `BUATQRIS_TEST=1` (sandbox), baru ganti ke `0`.

## Catatan
- `secret_token` BuatQris hanya ada di server ini, tidak pernah ke browser.
- Order tersimpan di koleksi Firestore `orders`. Status `review` = uang masuk tapi role tidak bisa diproses otomatis
  (mis. role diubah admin saat user bayar). Cek dan atur manual dari Developer Panel.
