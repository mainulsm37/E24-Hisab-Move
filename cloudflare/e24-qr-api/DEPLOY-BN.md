# E24 Hisab QR API — Firebase Storage সেটআপ (বাংলা)

এই নির্দেশনা শুধু নতুন `e24-qr-api` Worker-এর জন্য। বিদ্যমান Admin, OTP, SMS Wallet বা Payment Worker-এ কোনো পরিবর্তন করবেন না।

## ১. Firebase Storage প্রস্তুত করুন (যখন নিজের Firebase bucket সেট করবেন)

1. Firebase Console-এ সঠিক E24 Firebase Project খুলুন।
2. Build → Storage থেকে Storage চালু করুন এবং একটি bucket নির্বাচন/তৈরি করুন।
3. Bucket-এর সঠিক নাম কপি করুন। সাধারণত `PROJECT_ID.firebasestorage.app` অথবা `PROJECT_ID.appspot.com` ফরম্যাট হয়।
4. মনে রাখবেন: Cloud Storage for Firebase ব্যবহারের জন্য Firebase-এর বর্তমান billing policy অনুযায়ী Blaze plan/billing account লাগতে পারে। শুধু Spark free plan রাখলে Storage আপলোড চালু নাও হতে পারে।
5. এই repository-র root-এর `storage.rules` Firebase Storage Rules হিসেবে deploy করুন। এতে browser/Android client থেকে সরাসরি সব read/write বন্ধ থাকবে। QR ছবি শুধু authenticated Worker route দিয়ে পরিবেশন হবে।

## ২. Service Account-এর অনুমতি

Firebase Project-এর Worker Service Account-কে:
- Firestore metadata access-এর জন্য প্রয়োজনীয় Firestore permission দিন।
- Firebase Storage bucket-এ bucket-level `Storage Object Admin` permission দিন (অথবা object create/read/update metadata/delete-সমর্থ custom role)।

Service Account JSON বা Private Key কাউকে পাঠাবেন না এবং GitHub-এ commit করবেন না।

## ৩. Cloudflare Worker variables ও Secret

প্রজেক্টের root folder-এ PowerShell খুলুন। `cloudflare/e24-qr-api/wrangler.toml`-এ `FIREBASE_STORAGE_BUCKET`-এর comment খুলে আপনার bucket-এর সঠিক নাম বসান, অথবা Cloudflare Worker Settings → Variables-এ একই নামের variable যোগ করুন।

তারপর encrypted secret দিন:

```powershell
npx wrangler login
npx wrangler secret put FIREBASE_SERVICE_ACCOUNT --config cloudflare/e24-qr-api/wrangler.toml
```

Wrangler prompt এলে Service Account JSON-এর সম্পূর্ণ content দিন। এটি encrypted Worker secret হিসেবে থাকবে; GitHub-এ রাখবেন না।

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

Response-এ `firebaseApiKey`, `firebaseProjectId`, `serviceAccount`, `firebaseStorageBucket` — চারটি flag-ই `true` হতে হবে।

## ৬. নিরাপত্তা ও পরীক্ষা

- Storage bucket public করবেন না।
- NID-এর পূর্ণ নম্বর Firestore-এ রাখা হয় না; শুধু শেষ ৪টি সংখ্যা থাকে।
- NID front/back, selfie ও business photo Firebase Storage-এ private object হিসেবে থাকবে।
- Owner নিজের আবেদন-সংক্রান্ত ডকুমেন্ট দেখতে পারবেন; Main Admin ও Full Admin review-এর প্রয়োজনে দেখতে পারবেন। Limited Admin পারবেন না।
- Service Account-এর permission এবং Worker secret সুরক্ষিত রাখুন।
- ছবি রাখার মেয়াদ/মুছে ফেলার policy নির্ধারণ করুন।
- প্রথমে test account দিয়ে আবেদন submit, নিজের document access এবং Main Admin review পরীক্ষা করুন।

Approve করলে শুধু internal application reference তৈরি হয়; এটি বাস্তব payment QR নয়। বাস্তব payment গ্রহণ/settlement-এর জন্য acquiring partner-এর API/চুক্তি আলাদা প্রয়োজন।
