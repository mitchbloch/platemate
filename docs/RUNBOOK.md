# Runbook

How to ship database changes, recover data, and tell whether Platemate is working.

## Shipping a database change
1. Add the next numbered file in `supabase/migrations/`. Check open PRs for a number already taken.
2. Run it in the Supabase SQL Editor **before** merging, as long as the live code still works with it (new tables, columns and functions are fine).
3. Test every new or changed function on production with a real row, not only the case that finds nothing.
4. Merge, and check the live site.
5. Drop or rewrite old data in a later migration, once nothing uses it. Start a backup first (below) and wait for it to pass.

## Backups
Supabase's free plan has none, so a private repo, `mitchbloch/platemate-backups`, takes one every night: recipes, plans, grocery lists and accounts, encrypted, kept for 30 days. Each copy is restored into a temporary database and checked before it is saved. GitHub emails the owner when a run fails.

- **Take one now:** `gh workflow run backup.yml -R mitchbloch/platemate-backups`
- **Open or restore one:** see that repo's README. The key is in the owner's password manager.

## Rebuilding the database from scratch
The files in `supabase/migrations/` are history and don't all replay on an empty database. Start from `schema.sql` in the latest backup instead: it holds the current tables, functions and access rules, without data.

These live outside `schema.sql`, so a new Supabase project also needs:
- Migrations `013` (live updates for `grocery_list_items`) and `019` (phone-to-phone check-offs).
- Auth: "Confirm email" on, the Site URL set to the live site, and only its callback on the redirect list.
- Auth: the email setup below, and a minimum password length of 8.
- Auth: an asymmetric JWT signing key. The middleware checks sessions with `getClaims()`, which verifies them locally with that key.
- The new project's URL and anon key in Vercel.

## Account emails
Supabase's built-in email service only sends to members of the project's Supabase team, two an hour. Password resets for anyone else need a custom SMTP server (Authentication → Emails → SMTP Settings).

The app needs its own link in the "Reset password" template (Authentication → Emails → Templates), because the default one only works in the browser that asked for it:

```html
<h2>Set a new password</h2>
<p><a href="{{ .SiteURL }}/reset-password#token_hash={{ .TokenHash }}">Set a new password for Platemate</a></p>
<p>If you didn't ask for this, you can ignore this email.</p>
```

The Site URL (Authentication → URL Configuration) must be the live site, without a slash at the end.

If someone says no email came, look in Supabase's Auth logs: the app shows the same message whether or not it was sent.

## Health check
`GET /api/health` with the `x-health-key` header returns `{ ok, supabase, anthropic }`, with status 200 when both work and 503 when either fails. The backups repo calls it once a day, and GitHub emails the owner when it fails.

- **supabase:** the database answers a signed-out request.
- **anthropic:** the API key works and the import model still exists. This costs nothing.

It doesn't cover signing in, whether recipe sites still import (`npm run eval:import`), or a used-up Anthropic spending limit.

When it fails, look for `[health]` in the Vercel logs.
