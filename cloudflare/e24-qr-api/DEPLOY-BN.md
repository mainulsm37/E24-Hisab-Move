# E24 Hisab QR API — Firestore-এ ছবি সংরক্ষণ (বাংলা)

QR KYC-এর NID সামনে-পেছন, সেলফি ও ব্যবসার ছবি Firebase Storage Bucket-এ নয়; আগের `profilePhotoData`-এর মতো Firestore-এ data URL হিসেবে রাখা হবে। প্রতিটি ছবি আলাদা `qrApplicationDocuments` ডকুমেন্টে থাকবে, আর আবেদন ও অন্যান্য তথ্য থাকবে `qrApplications`-এ।

## যা লাগবে

1. আগের E24 Hisab Firebase Project `e24-hisab` ব্যবহার হবে।
2. Firebase Storage চালু করা, Bucket তৈরি করা বা Storage billing setup করা লাগবে না।
3. QR API Worker-এর `FIREBASE_SERVICE_ACCOUNT` secret ঠিকভাবে সেট থাকতে হবে এবং service account-এর Firestore data access থাকতে হবে।
4. `FIREBASE_API_KEY`, `FIREBASE_PROJECT_ID`, `ALLOWED_ORIGINS` আগের মতো Worker config-এ থাকবে।

## ছবি সংরক্ষণের নিয়ম

- চারটি ছবি আলাদা Firestore document-এ data URL হিসেবে রাখা হবে।
- Firestore-এর প্রতিটি document-এর 1 MiB সীমা আছে; তাই একটি ছবির data URL সর্বোচ্চ 600,000 character এবং decoded image সর্বোচ্চ 450 KiB রাখা হয়েছে।
- ছবি application list বা সাধারণ status response-এ ফেরত যাবে না।
- মালিক নিজের ছবি দেখতে পারবেন; Main Admin ও Full Admin review-এর প্রয়োজনে দেখতে পারবেন। Limited Admin পারবেন না।
- পূর্ণ NID নম্বর Firestore-এ রাখা হবে না; শুধু শেষ ৪টি সংখ্যা metadata-তে থাকবে।

## শুধু QR Worker Deploy

Repository root থেকে PowerShell-এ:

```powershell
npx wrangler login
npx wrangler secret put FIREBASE_SERVICE_ACCOUNT --config cloudflare/e24-qr-api/wrangler.toml
npx wrangler deploy --config cloudflare/e24-qr-api/wrangler.toml
```

Worker URL: `https://e24-qr-api.ah0788767.workers.dev`

Health পরীক্ষা:

```powershell
curl.exe https://e24-qr-api.ah0788767.workers.dev/health
```

এটি শুধু QR API Worker-এর নির্দেশনা। বিদ্যমান Admin, OTP, SMS Wallet বা Payment Worker পরিবর্তন/Deploy করবেন না।

## গুরুত্বপূর্ণ

Firestore-এর 1 MiB document limit-এর কারণে বড় ছবি reject হবে। KYC ছবি সংবেদনশীল; Firestore access সীমিত রাখুন, ছবি log করবেন না এবং প্রয়োজন শেষে মুছে ফেলার policy রাখুন। Worker deploy ও end-to-end test না হওয়া পর্যন্ত live system হিসেবে ধরে নেবেন না।
