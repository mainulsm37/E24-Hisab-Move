# E24 Hisab QR API — Firestore-এ ছবি সংরক্ষণ (বাংলা)

এই নির্দেশনা শুধু নতুন `e24-qr-api` Worker-এর জন্য। বিদ্যমান Admin, OTP, SMS Wallet বা Payment Worker-এ কোনো পরিবর্তন করবেন না।

## ১. Bucket তৈরি করতে হবে না

QR KYC-এর NID সামনে-পেছন, লাইভ সেলফি ও ব্যবসার ছবি আগের profile photo-র মতো Firestore-এ data URL হিসেবে রাখা হবে। প্রতিটি ছবি আলাদা `qrApplicationDocuments` document-এ থাকবে; আবেদন ও অন্যান্য তথ্য থাকবে `qrApplications` collection-এ।

**Cloudflare R2 bucket বা Firebase Storage bucket—কোনোটিই লাগবে না। কার্ড/বিলিং সেটআপও লাগবে না।**

## ২. Firebase Service Account

Firebase Console → Project settings → Service accounts থেকে E24 Firebase Project-এর Service Account ব্যবহার করুন। সংশ্লিষ্ট Service Account-কে প্রয়োজনীয় Firestore data access দিন (যেমন Cloud Datastore User / `roles/datastore.user`) এবং Firestore API চালু আছে নিশ্চিত করুন।

**Service Account JSON বা Private Key কাউকে পাঠাবেন না এবং GitHub-এ commit করবেন না।**

## ৩. Wrangler Secret সেট

Repository root folder-এ PowerShell খুলুন:

```powershell
npx wrangler login
npx wrangler secret put FIREBASE_SERVICE_ACCOUNT --config cloudflare/e24-qr-api/wrangler.toml
```

Wrangler prompt এলে Service Account JSON-এর সম্পূর্ণ content দিন। এটি encrypted Worker secret হিসেবে সংরক্ষিত হবে।

## ৪. শুধু QR Worker Deploy

```powershell
npx wrangler deploy --config cloudflare/e24-qr-api/wrangler.toml
```

Worker name `e24-qr-api`; endpoint:

`https://e24-qr-api.ah0788767.workers.dev`

## ৫. Health পরীক্ষা

```powershell
curl.exe https://e24-qr-api.ah0788767.workers.dev/health
```

Response-এ `firebaseApiKey`, `firebaseProjectId`, `serviceAccount`, `firestoreImageStorage` — চারটি flag-ই `true` হতে হবে।

## ৬. ছবি ও নিরাপত্তা

- প্রতিটি ছবি আলাদা Firestore document-এ রাখা হয়, কারণ Firestore-এর প্রতি document-এর সর্বোচ্চ সীমা 1 MiB।
- একটি ছবির data URL সর্বোচ্চ 600,000 character এবং decoded image সর্বোচ্চ 450 KiB; Android ও Pages upload-এর আগে ছবি compress করে।
- ব্যবহারকারীকে Firebase-এ লগইন করা এবং email verified হতে হবে।
- পূর্ণ NID নম্বর Firestore application metadata-তে রাখা হয় না; শুধু শেষ ৪টি সংখ্যা রাখা হয়।
- NID, selfie ও ব্যবসার ছবি application list/status response-এ পাঠানো হয় না; মালিক বা অনুমোদিত Main/Full Admin Worker route দিয়ে দেখতে পারবেন। Limited Admin পারবেন না।
- ছবি log করবেন না; Firestore access সীমিত রাখুন এবং data retention/deletion policy ঠিক করুন।
- Worker deploy না হওয়া পর্যন্ত API-নির্ভর submission/review live হবে না। Deploy-এর পর প্রথমে `/health`, তারপর test account দিয়ে আবেদন ও Main Admin review পরীক্ষা করুন।

Approve করলে ব্যবসার পরিচয় QR Account ও QR Code তৈরি হবে। QR স্ক্যান করলে অনুমোদিত ব্যবসার নাম, ধরন ও রেফারেন্স দেখাবে। এটি বাস্তব Payment QR নয়; বাস্তব payment গ্রহণ ও settlement-এর জন্য acquiring partner-এর API/চুক্তি আলাদা প্রয়োজন।
