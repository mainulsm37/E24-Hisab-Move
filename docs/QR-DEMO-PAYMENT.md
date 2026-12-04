# E24 Hisab QR Demo Payment

## বর্তমান API-বিহীন Test Simulator

- Worker-এর `PAYMENT_MODE` না থাকলে ডিফল্ট `DEMO`; এই মোডই API ছাড়াই পূর্ণ QR payment flow পরীক্ষা করার নিরাপদ simulator।
- Customer checkout-এ Test payment method (bKash/Nagad/Bank) এবং ফলাফল SUCCESS, FAILED বা PENDING বেছে নিয়ে পরীক্ষা করা যায়।
- Payment তৈরি হলেই PENDING record Merchant Payment History-তে দেখা যায়। SUCCESS/FAILED ফলাফল একই record আপডেট করে; PENDING সফল পেমেন্ট বা Demo Balance হিসেবে গণনা হয় না।
- প্রতিটি Test intent-এ provider key `E24_TEST_SIMULATOR`, integer poisha `amountMinor`, immutable `paymentId` এবং `idempotencyKey` রাখা হয়। Future provider adapter-ও একই normalized payment record shape ব্যবহার করবে।
- একই QR checkout URL, Payment History, receipt এবং merchant balance interface বজায় থাকবে। ভবিষ্যতে official provider adapter যুক্ত হলে browser/UI contract বদলানোর প্রয়োজন হবে না; শুধু Worker-এর provider adapter ও verified webhook/status integration যোগ হবে।
- Test Simulator কোনো real provider API call করে না, বাস্তব টাকা কাটে না বা গ্রহণ করে না এবং LIVE ledger/withdrawal-এ কোনো credit দেয় না।

## বর্তমান Demo Mode

- Worker-এর `PAYMENT_MODE` না থাকলে ডিফল্ট `DEMO`.
- Demo Checkout URL: `/qr-checkout.html?ref=E24APP-...`
- QR-এ এখন ব্যবসার পরিচয় lookup URL নয়, Customer Checkout URL থাকবে।
- Customer amount এবং Demo method নির্বাচন করে Demo Pay করতে পারবেন।
- Demo payment status server-side-এ `PENDING` থেকে `SUCCESS` অথবা `FAILED` হবে।
- Merchant নিজের লগইন করা account থেকে `/merchant/transactions` দিয়ে নিজের Demo transaction history দেখতে পারবেন।
- Merchant Dashboard-এর `/merchant/balance` endpoint সফল Demo transaction-এর server-side Firestore aggregation করে Demo Balance দেখায়; এটি বাস্তব টাকা বা উত্তোলনযোগ্য balance নয়।
- Demo balance query-এর জন্য `qrPaymentTransactions` composite index-এ `ownerUid ASC`, `status ASC`, `amount ASC` প্রয়োজন; index READY না হওয়া পর্যন্ত balance API কাজ করবে না।
- History newest-first, প্রতি request-এ সর্বোচ্চ 100টি record; `limit` (1–100) এবং opaque `cursor` দিয়ে পরের page আনা যায়। Response-এ `hasMore` ও `nextCursor` থাকে।
- History query-এর জন্য root-এর `firestore.indexes.json`-এ `qrPaymentTransactions` composite index সংজ্ঞায়িত আছে। Worker deploy-এর আগে Firebase project `e24-hisab`-এ এই index deploy/READY করতে হবে।
- Demo data `qrPaymentIntents` এবং `qrPaymentTransactions` collection-এ থাকে। সফল Demo Payment Demo Merchant Balance-এ গণনা হয়; তবে SMS Wallet, recharge balance, বা ব্যবসার বাস্তব/উত্তোলনযোগ্য balance-এ কোনো credit/debit হয় না।

## প্রয়োজনীয় Worker configuration

Demo চালাতে বিদ্যমান QR Worker configuration-ই যথেষ্ট:

- `FIREBASE_API_KEY`
- `FIREBASE_PROJECT_ID`
- `FIREBASE_SERVICE_ACCOUNT`
- `ALLOWED_ORIGINS`-এ Pages origin

`PAYMENT_MODE` optional; না দিলে `DEMO` ধরা হবে। Live চালুর আগে এটি `LIVE` করা যাবে, তবে বর্তমান Worker ইচ্ছাকৃতভাবে `LIVE_PAYMENT_PROVIDER_NOT_CONFIGURED` দিয়ে payment বন্ধ রাখবে।

## Payment History API

প্রথম পৃষ্ঠা: `GET /merchant/transactions?limit=50`

পরের পৃষ্ঠা: `GET /merchant/transactions?limit=50&cursor=<nextCursor>`

Response-এর `transactions` array-এ শুধু লগইন করা merchant-এর record থাকে। `nextCursor`-কে অপরিবর্তিতভাবে পরের request-এ পাঠাতে হবে; cursor-এ Firestore document path ও timestamp থাকে, কোনো secret বা credential নয়। Invalid cursor/limit হলে API স্পষ্ট 400 error দেয়।

Firestore query `ownerUid ASC, createdAt DESC, __name__ DESC` অনুযায়ী সাজানো। Index READY না থাকলে Firestore query error দেবে; তাই index deploy ও READY হওয়া নিশ্চিত না করে Worker deploy করবেন না।

## ভবিষ্যৎ Live Acquirer সংযোগ

শুধু API key বসালেই যেকোনো Acquirer-এর Live payment কাজ করবে না। Provider-এর নির্দিষ্ট API endpoint, authentication/signature পদ্ধতি, payment create/verify flow, webhook signature validation, refund/settlement নিয়ম এবং status mapping জানতে হবে। সেই তথ্য দিয়ে server-side provider adapter যোগ করতে হবে। Secret কখনো frontend JavaScript বা GitHub source-এ রাখা যাবে না; Cloudflare Worker Secrets-এ রাখতে হবে।

Checkout UI এবং transaction record shape একই রাখার উদ্দেশ্যে Demo flow তৈরি করা হয়েছে, যাতে Live adapter যুক্ত হলে customer-facing checkout নতুন করে লিখতে না হয়।

## Deploy সতর্কতা

GitHub Pages workflow main branch push-এ স্বয়ংক্রিয়ভাবে চালু হয়। QR Worker আলাদা Cloudflare Worker; GitHub commit করলেই Worker deploy হয় না। Worker deploy করার আগে code review ও syntax/build test করতে হবে।


## Demo Merchant Balance API

Authenticated merchant request: `GET /merchant/balance`। API শুধু APPROVED QR account-এর জন্য সফল `qrPaymentTransactions` record-এর `amount` server-side aggregate করে। Response-এ `mode: "DEMO"`, `withdrawableAmount: 0` এবং `DEMO_ONLY_NO_REAL_MONEY` notice থাকে।

এটি কেবল UI-তে Demo Balance দেখানোর জন্য। Demo withdrawal form কোনো টাকা ছাড় করে না। বাস্তব balance চালুর আগে Provider webhook/signature verification, idempotent settlement ledger এবং reconciliation আবশ্যক।
