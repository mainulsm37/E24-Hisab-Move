# E24 Hisab QR API — Cloudflare সেটআপ (বাংলা)

এই নির্দেশনা শুধু নতুন `e24-qr-api` Worker-এর জন্য। বিদ্যমান Admin, OTP, SMS Wallet বা Payment Worker-এ কোনো পরিবর্তন করবেন না।

## ১. Cloudflare R2 bucket তৈরি

Cloudflare Dashboard → R2 Object Storage → Create bucket:

- Bucket name: `e24-hisab-qr-kyc`
- Public access: **বন্ধ / Private**

অথবা PowerShell থেকে:

```powershell
npx wrangler r2 bucket create e24-hisab-qr-kyc
```

Bucket আগে থেকে থাকলে আবার তৈরি করবেন না।

## ২. Firebase Service Account প্রস্তুত

Firebase Console → Project settings → Service accounts থেকে `e24-hisab` প্রজেক্টের Service Account JSON তৈরি করুন। সংশ্লিষ্ট Service Account-কে শুধু প্রয়োজনীয় Firestore access দিন (Cloud Datastore User / `roles/datastore.user`) এবং Firestore API চালু আছে নিশ্চিত করুন।

**Service Account JSON বা Private Key কাউকে পাঠাবেন না এবং GitHub-এ commit করবেন না।**

## ৩. Wrangler-এ লগইন ও Secret সেট

প্রজেক্টের root folder-এ PowerShell খুলুন:

```powershell
npx wrangler login
npx wrangler secret put FIREBASE_SERVICE_ACCOUNT --config cloudflare/e24-qr-api/wrangler.toml
```

দ্বিতীয় কমান্ডে Wrangler prompt এলে Service Account JSON-এর সম্পূর্ণ content paste করে Enter দিন। এটি encrypted Worker secret হিসেবে সংরক্ষিত হবে।

## ৪. শুধু QR Worker Deploy

```powershell
npx wrangler deploy --config cloudflare/e24-qr-api/wrangler.toml
```

Worker name `e24-qr-api`; প্রত্যাশিত endpoint:

`https://e24-qr-api.ah0788767.workers.dev`

## ৫. Health পরীক্ষা

```powershell
curl.exe https://e24-qr-api.ah0788767.workers.dev/health
```

Response-এ `firebaseApiKey`, `firebaseProjectId`, `serviceAccount`, `r2Bucket` — চারটি flag-ই `true` এবং `success: true` হতে হবে।

## ৬. অ্যাপ পরীক্ষা

- Android ও GitHub Pages-এর QR form একই Worker URL ব্যবহার করে।
- ব্যবহারকারীকে Firebase-এ লগইন করা এবং email verified হতে হবে।
- NID নম্বর যাচাইয়ের জন্য request-এ পাঠানো হয়; Firestore-এ শুধু শেষ ৪টি সংখ্যা রাখা হয়।
- NID-এর সামনের/পেছনের ছবি, লাইভ সেলফি ও ব্যবসার ছবি private R2-তে থাকে; public URL চালু করবেন না।
- Main Admin / Full Admin আবেদন দেখতে, ডকুমেন্ট খুলতে এবং Approve/Reject করতে পারবেন।
- Limited Admin QR আবেদন review করতে পারবেন না।
- Approve করলে শুধু internal application reference তৈরি হয়; এটি বাস্তব payment QR নয়। বাস্তব payment গ্রহণ ও settlement-এর জন্য acquiring partner-এর API/চুক্তি আলাদা করে লাগবে।

## নিরাপত্তা

- NID, selfie, Service Account JSON বা private key chat-এ পাঠাবেন না।
- R2 bucket public করবেন না।
- Worker deploy না হওয়া পর্যন্ত API-নির্ভর submission/review live হবে না।
- Deploy করার পর প্রথমে `/health`, তারপর একটি test account দিয়ে application submit এবং Main Admin দিয়ে review পরীক্ষা করুন।
