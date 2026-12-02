# E24 Hisab QR Demo Payment

## বর্তমান Demo Mode

- Worker-এর `PAYMENT_MODE` না থাকলে ডিফল্ট `DEMO`।
- Demo Checkout URL: `/qr-checkout.html?ref=E24APP-...`
- QR-এ এখন ব্যবসার পরিচয় lookup URL নয়, Customer Checkout URL থাকবে।
- Customer amount এবং Demo method নির্বাচন করে Demo Pay করতে পারবেন।
- Demo payment status server-side-এ `PENDING` থেকে `SUCCESS` অথবা `FAILED` হবে।
- Merchant নিজের লগইন করা account থেকে `/merchant/transactions` দিয়ে নিজের Demo transaction history দেখতে পারবেন।
- Demo data `qrPaymentIntents` এবং `qrPaymentTransactions` collection-এ থাকে। SMS Wallet, recharge balance, বা ব্যবসার বাস্তব balance-এ কোনো credit/debit হয় না।

## প্রয়োজনীয় Worker configuration

Demo চালাতে বিদ্যমান QR Worker configuration-ই যথেষ্ট:

- `FIREBASE_API_KEY`
- `FIREBASE_PROJECT_ID`
- `FIREBASE_SERVICE_ACCOUNT`
- `ALLOWED_ORIGINS`-এ Pages origin

`PAYMENT_MODE` optional; না দিলে `DEMO` ধরা হবে। Live চালুর আগে এটি `LIVE` করা যাবে, তবে বর্তমান Worker ইচ্ছাকৃতভাবে `LIVE_PAYMENT_PROVIDER_NOT_CONFIGURED` দিয়ে payment বন্ধ রাখবে।

## ভবিষ্যৎ Live Acquirer সংযোগ

শুধু API key বসালেই যেকোনো Acquirer-এর Live payment কাজ করবে না। Provider-এর নির্দিষ্ট API endpoint, authentication/signature পদ্ধতি, payment create/verify flow, webhook signature validation, refund/settlement নিয়ম এবং status mapping জানতে হবে। সেই তথ্য দিয়ে server-side provider adapter যোগ করতে হবে। Secret কখনো frontend JavaScript বা GitHub source-এ রাখা যাবে না; Cloudflare Worker Secrets-এ রাখতে হবে।

Checkout UI এবং transaction record shape একই রাখার উদ্দেশ্যে Demo flow তৈরি করা হয়েছে, যাতে Live adapter যুক্ত হলে customer-facing checkout নতুন করে লিখতে না হয়।

## Deploy সতর্কতা

GitHub Pages workflow main branch push-এ স্বয়ংক্রিয়ভাবে চালু হয়। QR Worker আলাদা Cloudflare Worker; GitHub commit করলেই Worker deploy হয় না। Worker deploy করার আগে code review ও syntax/build test করতে হবে।
