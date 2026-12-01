# THE HUMAN CODE — by Ayna Jaffri

A mobile-friendly, bilingual (English / Roman Urdu) reflective behavior exploration.

## Current first-version features
- 10-question self-reflection assessment loaded from Supabase
- English and Roman Urdu interface and question prompts
- Optional, explicit consent for de-identified research use
- Anonymous assessment session; answers are saved through the Supabase Edge Function
- Individual Behavioral Snapshot with reflective prompts
- Responsive static frontend suitable for Netlify or another static host

## Important scope and limitations
This is a non-clinical reflection experience, not a diagnosis, validated psychometric instrument, or professional assessment. The current result is descriptive reflection, not a scientifically validated score or fixed personality type.

Premium reports, paid 20-minute sessions, PKR/USD checkout, owner-only admin dashboard, account login, and PDF export are not enabled in this first version. Do not accept payments until a payment provider, webhook verification, refund terms, and admin access controls have been implemented and tested.

## Deployment
Publish the repository root as a static site. The frontend calls the Supabase Edge Function at:
`https://ebygvxayxgugnbplqbnt.supabase.co/functions/v1/human-code-api`

The browser contains only the Supabase publishable key. Never put a Supabase service-role or secret key in frontend files.

## Backend
Supabase project: THE HUMAN CODE
- Edge Function: `human-code-api`
- Assessment slug: `personality-hidden-behavioral-patterns`
- Tables: assessments, assessment_questions, scans, scan_answers, scan_results

The Edge Function uses a server-side service-role key and JWT verification. The anonymous session token is required for subsequent answer, completion, and result operations.

## Privacy
See [Privacy Notice](privacy.html). Research consent is optional. Avoid collecting names, contact details, or sensitive personal data in free-text fields.


## Privacy and staff access

- Reflection records are owner-only in the private dashboard.
- Staff accounts cannot view participant reflection records or manage staff accounts.
- Research export is restricted to completed reflections with explicit optional research consent and excludes participant identifiers and exact timestamps.
