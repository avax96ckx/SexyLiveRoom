# SEXY LIVE ROOM — Payment Operations

This project has two separate payment paths. Do not mix their webhook or approval steps.

## 1. Manual bank and mobile-money proof review

This is the current user-facing flow for bank transfers and manual Mobile Money transfers.

- The user selects Bank or Mobile Money, sees the recipient details, enters the sender account, name, provider, and optional transaction reference, then uploads a receipt image.
- `create_manual_payment_request` creates a pending transaction. The client must not insert a payment transaction directly.
- Admin reviews the sender details and receipt, then approves/rejects through `approve_manual_payment` or `reject_manual_payment`.
- Approval locks the transaction row and applies the balance/service change in the same database transaction. Repeated approval cannot credit twice.
- Receipts use the private `payment-proofs` bucket and support JPG, PNG, WEBP, HEIC and HEIF up to 8 MB.

### Applying database migrations

The browser app does not apply SQL migrations automatically. Apply repository migrations to the linked Supabase project before deploying the matching app version. To fix `Could not find the function public.create_manual_payment_request(...) in the schema cache` and enable receipt uploads, apply `supabase/migrations/20261210230000_manual_payment_receipt_upload.sql` in the Supabase SQL Editor, or link the project and run `supabase db push`. The migration recreates the RPC with the receipt path, validates that the private image belongs to the signed-in user, grants execution to authenticated users, removes stale overloads, and reloads PostgREST's schema cache.

### Admin recipient setup

Open Admin → Mipangilio ya Malipo and configure:
- Mobile Money recipient network, phone number and recipient name. These three fields are required before customers can use Mobile Money.
- Bank recipient name, account number, account holder and optional branch.
- Customer selectable mobile networks and banks, as comma-separated values.
- Optional payment instructions.

Initial bank defaults are NMB Bank, account `22450004636`, account holder `IVANY LAURENTI RICHARD`. The Mobile Money recipient number/name are intentionally not prefilled; Admin must enter the correct receiving account.

## 2. Automatic PayIn mobile-money collection (optional)

The automatic USSD collection path is separate from manual proof review.

### Edge Functions

Deploy:
- `initiate-mobile-money-payment` with JWT verification enabled.
- `reconcile-mobile-money-payment` with JWT verification enabled.
- `payin-webhook` with JWT verification disabled; it validates the provider HMAC signature itself.

The `malipopay-webhook` endpoint is retired and returns HTTP 410. Do not configure it.

### Supabase Edge Function secrets

Set these server-side only:
- `PAYIN_API_KEY`
- `PAYIN_API_SECRET`
- `PAYIN_WEBHOOK_SECRET`
- `PAYIN_BASE_URL` only when overriding the default sandbox endpoint.
- Supabase service-role credentials are read server-side by the functions; never expose them in browser/Vite variables.

### PayIn webhook

Configure the provider callback URL as:

`https://<SUPABASE_PROJECT_REF>.supabase.co/functions/v1/payin-webhook`

The webhook expects `X-Payin-Timestamp` and `X-Payin-Signature`, and processes `payin.completed` and `payin.failed` events. Use the exact webhook secret issued for the PayIn merchant account. The completion function checks provider, transaction reference, TZS currency and exact amount before unlocking the service or crediting balance.

### Go-live checklist

1. Confirm the PayIn merchant account is active and production credentials are issued.
2. Configure the production API base URL and webhook signing secret.
3. Deploy all three Edge Functions and verify their JWT settings.
4. Register the exact webhook URL with PayIn.
5. Test a small transaction and verify that the signed webhook marks the transaction approved exactly once.
6. Do not treat a pending response as a successful payment. Never manually approve a PayIn transaction from Admin.

## Security notes

- The browser uses only the Supabase anon/publishable key.
- The service-role key and payment-provider secrets must remain in Edge Function secrets.
- Manual proof requests and PayIn requests use different markers and different approval paths.
- Admin approval actions are available only for manual proof transactions. PayIn transactions are completed by the provider webhook or authenticated reconciliation flow.
