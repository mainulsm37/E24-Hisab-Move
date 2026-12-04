# E24 Hisab QR — Multi-Provider Integration Matrix

This project will support multiple payment providers behind one server-side payment lifecycle. The current Demo remains the default and is not replaced.

## Provider coverage

| Provider | Integration type | Current implementation status | Required onboarding material |
|---|---|---|---|
| bKash | Direct Tokenized Checkout API | Not implemented; adapter required | Merchant PGW credentials, current official API version/spec, sandbox access, callback/return rules |
| Nagad | Direct merchant PGW API | Not implemented; adapter required | Merchant credentials, official current API specification, sandbox access, signature/encryption and verification requirements |
| SSLCommerz | Hosted gateway / aggregator | Not implemented; adapter required | Sandbox Store ID/password, merchant profile, IPN configuration, approved transaction and settlement rules |
| Dutch-Bangla Bank (DBBL) | DBBL Nexus Payment Gateway and/or DBBL-approved merchant QR acquiring (Bangla QR / NexusPay); exact product must be confirmed | Adapter slot only; no DBBL API integration implemented | DBBL merchant onboarding approval, selected product/API specification, sandbox/UAT credentials, merchant ID, callback/IPN and transaction verification rules, settlement terms |

## DBBL-specific integration track

DBBL publicly describes an Internet Payment Gateway for e-commerce merchants that accepts DBBL Nexus, Visa and Mastercard, with 3-D Secure facilities. DBBL also describes NexusPay QR merchant payments and Rocket merchant payments. These are distinct products and must not be treated as one interchangeable API.

For E24 Hisab's merchant-presented QR goal, ask DBBL to confirm whether it will onboard E24 merchants for **Bangla QR merchant acquiring** and provide a merchant-level dynamic QR / payment status API. If the available agreement is only the DBBL e-commerce gateway, that can be integrated as a hosted checkout/card gateway, but it does not by itself prove that E24-generated merchant QR codes can receive interoperable Bangla QR payments.

DBBL onboarding questions:
1. Can DBBL onboard E24 Hisab as a platform/aggregator or technical service provider for multiple sub-merchants, or must each shop contract directly with DBBL?
2. Does DBBL provide Bangla QR merchant acquiring with dynamic amount/order reference and an API to query payment status?
3. If only Nexus Payment Gateway is available, what are the hosted checkout, server-to-server verification, IPN/callback, refund and sandbox specifications?
4. Are Rocket merchant payments available through an API for E24 sub-merchants, or only through DBBL's existing merchant process?
5. What are the merchant KYC, settlement, fee, reserve, dispute and reconciliation requirements?

Do not build against guessed endpoints or undocumented request/signature formats. Select the DBBL adapter subtype only after DBBL supplies the official merchant integration package.

## Important distinction

bKash, Nagad, SSLCommerz and a bank acquirer do not share one API protocol. A single configuration selector can choose an already implemented adapter, but credentials alone cannot make an unknown provider compatible.

SSLCommerz may expose multiple payment channels through its hosted gateway, subject to the merchant's enabled channels. This is separate from a direct bKash or direct Nagad integration. It does not mean every MFS/bank channel is automatically available.

## Shared application contract

All adapters must preserve the same E24 QR payment intent, checkout return experience, merchant Payment History and receipt. Each adapter must provide:
- server-side payment initiation;
- server-side status verification;
- authenticated IPN/webhook or documented callback reconciliation;
- normalized payment statuses;
- exact amount/currency/order/merchant matching;
- idempotent, atomic finalization;
- audit and reconciliation data.

The customer browser redirect never marks a payment successful by itself.

## Rollout sequence

1. Keep DEMO as default and test it independently.
2. Obtain each provider's official merchant package and sandbox access.
3. Implement and sandbox-test each adapter separately, without changing the merchant-facing UI.
4. Add a provider configuration selector that only allows adapters marked ready.
5. Keep LIVE mode fail-closed if credentials, provider contract, verification, or webhook/IPN configuration is incomplete.
6. Perform duplicate, forged callback, replay, amount mismatch, currency mismatch, timeout and reconciliation tests before enabling live traffic.

## Required details to complete all live adapters

- bKash: official PGW merchant sandbox credentials and current API specification from the merchant integration portal.
- Nagad: official merchant PGW integration package and sandbox credentials.
- SSLCommerz: sandbox Store ID/password and the enabled channel list.
- DBBL: written confirmation of the selected acquiring product (Bangla QR merchant acquiring, Nexus Payment Gateway, and/or Rocket merchant payment), platform/sub-merchant onboarding rules, official API specification, sandbox/UAT credentials and settlement agreement.

Never paste production passwords, private keys, app secrets or API secrets into chat or commit them to Git. Configure them as Cloudflare Worker secrets after each adapter is tested. Use sandbox credentials first.

## Official documentation references

- bKash developer portal: https://developer.bka.sh/docs/checkout-process-overview
- bKash PGW information: https://www.bkash.com/en/page/tokenized_checkout
- SSLCommerz v4 integration documentation: https://developer.sslcommerz.com/doc/v4/
- SSLCommerz integration document: https://sslcommerz.com/integration-document/
- DBBL Internet Payment Gateway: https://www.dutchbanglabank.com/electronic-banking/internet-payment-gateway.html
- DBBL NexusPay: https://www.dutchbanglabank.com/nexuspay/nexusPay-home.html
- DBBL Rocket Merchant Payment: https://www.dutchbanglabank.com/rocket/merchant-payment.html
- Bangladesh Bank Bangla QR guidelines: https://www.bb.org.bd/mediaroom/circulars/psd/jan062021psd01.pdf

Nagad and bank/acquirer API specifications are merchant/onboarding dependent. Use the current official package supplied to the merchant rather than an unofficial or guessed API contract.
