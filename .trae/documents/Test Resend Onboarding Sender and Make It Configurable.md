## Goal
Allow sending daily report emails using Resend’s default onboarding sender, verify delivery, and make the choice configurable.

## Current Behavior
- The daily-report function falls back to `onboarding@resend.dev` if the custom sender domain is not verified.
- The function returns 200 with `{ sent, resend_id, status | error }`. The Configuration page shows success/error toasts based on the payload.

## Test (No Code Changes)
1. Ensure a recipient is set in the app (Configuration → Recipient Email) or via the secret `REPORT_EMAIL_TO`.
2. Temporarily set the sender secret to the onboarding address:
   - `REPORT_EMAIL_FROM=onboarding@resend.dev`
3. Trigger a report:
   - From the app: click “Send Today’s Report”.
   - Or via HTTP:
     - `POST https://<project-id>.functions.supabase.co/daily-report` with header `apikey: <anon-key>` and body `{ "date": "YYYY-MM-DD" }`.
4. Verify the response includes `resend_id` and check the Resend dashboard for that ID.

## Implementation (After Approval)
1. Add a toggle in Configuration: “Use onboarding sender (Resend)”
   - Store in `app_settings`: `use_onboarding_sender: boolean`.
2. Update daily-report to:
   - Read `use_onboarding_sender`; when true, use `onboarding@resend.dev` as sender.
   - Keep current fallback for unverified domains.
3. Improve diagnostics:
   - Include `resend_id`, `status`, and any `error` in the function response.
   - Show detailed error messages in the UI toast if sending fails.

## Verification
- Send test report from Configuration.
- Confirm `email_logs` row is created.
- Confirm message appears in Resend logs (using `resend_id`).

## Rollback / Safety
- If onboarding sender is not desired, disable the toggle or set `REPORT_EMAIL_FROM` back to your verified domain once available.
