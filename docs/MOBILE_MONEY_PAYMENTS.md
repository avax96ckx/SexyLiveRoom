# Mobile-money payments for SEXY LIVE ROOM

This integration uses MALIPOPAY for Tanzania mobile-money USSD push collections.

## Before going live

1. Restore the Supabase project named **SEXY LIVE ROOM**.
2. Create and verify a MALIPOPAY merchant account. The provider's current onboarding FAQ says individual merchants may be asked for a national ID/passport, TIN certificate and proof of address. Confirm directly with MALIPOPAY that your personal NMB account can be used as the settlement account.
3. Complete MALIPOPAY go-live approval and add the allowed test recipients while in test mode.
4. In the MALIPOPAY dashboard, add this HTTPS webhook URL:
   `https://<SUPABASE_PROJECT_REF>.supabase.co/functions/v1/malipopay-webhook`
5. Copy the API key and webhook signing secret from the MALIPOPAY dashboard.

## Supabase Edge Function secrets

Set these in Supabase Dashboard → Edge Functions → Secrets:

- `MALIPOPAY_API_KEY` — MALIPOPAY project API key.
- `MALIPOPAY_WEBHOOK_SECRET` — webhook signing secret (not the API key).

Supabase's standard `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are read by the functions. The service-role key must remain server-side and must never be added to Vite/browser environment variables.

## Deploy

1. Apply migration `supabase/migrations/20261208000000_mobile_money_payments.sql`.
2. Deploy `initiate-mobile-money-payment` with JWT verification enabled.
3. Deploy `malipopay-webhook` with JWT verification disabled; the function verifies the HMAC signature itself.
4. Configure the MALIPOPAY webhook URL shown above.
5. Test with registered test-recipient numbers first. Do not use live customer funds until a successful webhook has been verified.

## Provider and NMB checks before sharing KYC

MALIPOPAY's own FAQ says individual merchants are asked for a national ID/passport, TIN certificate and proof of address, and states that it is licensed by the Bank of Tanzania. I could not independently match the MALIPOPAY or Lockwood name in the Bank of Tanzania's 2025 non-bank PSP annex. That does not prove it is unlicensed (a later approval or different legal entity name is possible), but ask MALIPOPAY for its exact licensed legal entity and licence number, then verify it with the Bank of Tanzania before uploading identity documents or routing customer money.

NMB also offers **Lipa Mkononi** and merchant QR/Lipa-number services that credit a merchant account directly. This is a safer direct-to-NMB alternative to consider if direct bank credit is more important than the USSD push experience. It is a customer-initiated QR/Lipa-number payment, not the same server-triggered push implemented here. See:
- https://www.nmbbank.co.tz/personal-banking/ways-to-bank/lipa-mkononi
- https://www.nmbbank.co.tz/business-banking/ways-to-bank/merchant-services

NMB's published merchant-services process asks applicants to contact a branch, complete merchant forms, provide bank statements and website/developer details. Ask the branch whether your existing personal account can be used or whether a merchant/business account is required.

## Flow

- The app creates a pending transaction using server-calculated pricing.
- The Edge Function sends a USSD push request to the customer's phone.
- MALIPOPAY calls the signed webhook after the final outcome.
- The webhook checks the raw-body HMAC signature and calls an idempotent database function.
- Only an exact, final successful payment unlocks VIP, Business, Blue Tick or the purchased service.
- Repeated webhook deliveries cannot approve the same transaction twice.
- While the checkout is open, the app checks the provider's payment record every 12 seconds as a fallback; it does not create a second charge.

MALIPOPAY collection fees shown in its published docs are 2.5% for mobile-money collections. Settlement timing and eligibility of a personal NMB account must be confirmed with the provider before production use.
