# Phase 11: In-Store Reliability, Planned-Week Default, Meal Ratings (2026-12-29)

Trigger: user report after shopping as a couple. The bottom tab bar drifts up over the list in the installed iPhone app; check-offs reach the other phone late or never; Plan and Grocery open on the old week when shopping on Saturday; no way to rate meals.

Two PRs: **11A** in-store fixes and week default, **11B** ratings.

Relation to the 2026-11 product audit: 11A delivers audit steps 5.1, 5.2 (without a stored offline copy of the list), the toast part of 5.3, and 6.2. Batch 4 (regenerate as sync) and the rest of 5.3 and 6 stay with the audit plan.

## Decisions
| # | Topic | Decision |
|---|---|---|
| 1 | Rating style | 1-5 stars |
| 2 | Whose rating | One per person; cards and filters use the household average |
| 3 | Default week | Next week once it has a meal planned; a week picked by hand is remembered on that device for 12 hours |

## Root causes
| Symptom | Cause | Status |
|---|---|---|
| Bar drifts up over the list | The bar is `position: fixed; bottom: 0`. In an installed iOS app the viewport can stay about 59px short after the keyboard closes ([write-up](https://dev.to/cederhook/fixing-the-ios-standalone-pwa-keyboard-bug-that-shrinks-your-viewport-for-good-63d), related: [WebKit 313800](https://bugs.webkit.org/show_bug.cgi?id=313800)), so the bar is laid out too high and covers rows. `100dvh` shrinks as well | Likely; not reproduced (no simulator on the dev machine). Needs an on-device check |
| Partner's checks never appear | After a dropped socket the app resubscribed but did not re-read the list; Realtime does not replay missed events | Confirmed in code |
| Checks arrive late | Phone -> Vercel -> Postgres -> change feed -> phone; a dead socket is only noticed by a periodic heartbeat | Confirmed in code |
| A tick undoes itself | One failed PATCH reverted it, with no retry or message | Confirmed in code |
| A tick is lost on resume | The resume refetch replaced all items, including ones still being saved | Confirmed in code |
| Grocery opens on the old week | `getSmartWeekStart` looked only at "this week's list is completed" | Confirmed in code |

## 11A design

### Bottom bar
- Grocery on phones is an app shell (`.app-shell`): a full-height column whose middle scrolls, with the tab bar as a normal row below it. The bar cannot overlap the list whatever the viewport does.
- `useViewportRecovery` (after the keyboard closes): scroll the document back to 0 and force one re-layout of the shell so iOS re-measures the screen. Keeps the list's scroll position.
- Grocery only. Other pages depend on the browser restoring document scroll on back-navigation.

### Sync
- **Queue** (`src/lib/grocerySync.ts`): each check or dismissal is a pending op, sent with retry (1s, 3s, 10s, then every 30s, and on reconnect), one in flight per item and field, last value wins. Stored in `localStorage` for up to 24 hours. A 4xx other than 401/408/425/429 is a rejection (including 404, when the item was replaced by a regenerate): the change is undone with a message. Sending starts on whichever page the app opens on.
- **Merge rule**: pending ops always win over server data for their field. Otherwise the newest knowledge wins: a list snapshot is ignored for a field that changed after the snapshot was requested.
- **Broadcast** (`grocery-live:<listId>`, private channel): the tap is sent phone to phone immediately. The database stays the source of truth; if the channel is unavailable the change feed still delivers.
- **Catch-up reads** go straight from the browser to Supabase under RLS: on every (re)subscribe, on resume, on `online`, and every 10 seconds in visible Shop mode.
- Migration 019: RLS on `realtime.messages` limits `grocery-live:<listId>` to members of the list's household.
- Conflict rule: if both people change the same item, the last save wins. When the two phones report different values, the list is read again to settle it.
- Not supported: opening the app with no connection at all.

### Week default
Order: remembered pick (cookie, 12h) -> next week if this week's list is completed -> next week if it has a planned meal -> this week. The server owns "this week" (America/New_York) and passes it down. Week parameters must be a real Sunday (400 otherwise).

## 11B design
- Migration 020 `recipe_ratings`: primary key (recipe_id, user_id), rating 1-5. Members read their household's; each person writes only their own. Tied to household membership: leaving removes your ratings, so averages count current members only.
- `PUT` / `DELETE /api/recipes/[id]/rating`.
- Recipe page: rate, tap the current rating to clear, partner's rating shown. Library and plan picker: average stars, rating filter; library also sorts by rating. State in the URL.
- Not copied on share. Not used by suggestions yet.

## On-device checklist
- [ ] Installed app: edit or add an item (keyboard opens), tap Ready to Shop, scroll to the end. Bar stays at the bottom
- [ ] Two phones in Shop mode: a check on one appears on the other almost at once, both ways
- [ ] Airplane mode: check three items, see "3 changes waiting to sync", reconnect, both phones agree
- [ ] Plan next week on Saturday, open Grocery: it opens on next week
