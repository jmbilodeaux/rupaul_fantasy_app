# Build report — 2026-12-16

## Done
- Removed fake iPhone frame, prototype sidebar, "Viewing As" switcher; now a responsive app (desktop column / phone full-screen)
- No Admin tab; commissioner tools moved to Episodes (Enter / Edit scores) and the ⋮ menu
- Added Outlook tab (🔮): podium targets, gap, need/ep, max possible, seeded simulation (1st/2nd/3rd/top-3 %), bracket, queen needs
- Added read-only "Preview league" on join screen
- Tabs: Board, My Team, Teams, Episodes, Outlook, Chat
- New square PWA icons (192, 512, maskable, apple-touch); manifest updated
- Service worker: network-first, versioned cache (v10), forced reload loop removed
- Wrote `supabase/migrations/00005_security_hardening.sql` (not yet run)

## Round 2
- Outlook redesigned: SVG projected bracket (top 8, QF/semis/final/3rd place, head-to-head %) + podium needs merged into Your Queens (+N and ≈N/ep per queen for 1st/2nd/3rd)
- Chat now shares the main Supabase client (second client rotated refresh tokens and could log users out); persistSession/autoRefresh set explicitly; SW cache v11
- Added `.github/workflows/pages.yml` (deploys `demo/` to GitHub Pages on push to main); not pushed
- Open: scoresheet vs app totals differ for Jordan/Evan (208 vs 199), Mikayla (185 vs 176), Mere (180 vs 176)
- Open: repo is public (global standard says private); Pages on private needs paid plan

## Round 3
- Season setup wizard (commissioner): cast with autocomplete + paste, scoring rules prefilled from the template, review, create; edit-current-season; lock teams (migration 00007)
- Pick My Team: each player picks 5 queens + winner once via RPC, locked for non-admins, duplicate teams blocked, claim-your-name flow for seeded players (migration 00006)
- create_league / ensure_player wired to the 00005 RPCs; email sign-in now creates accounts for new friends
- Edge function `post-episode-scores` writes the player id into `entered_by`
- Menu: Pick My Team, Season Setup; My Team banner prompts picking; SW cache v12
- Owner steps: run 00006 then 00007; link own player row as admin; redeploy edge function; enable Pages; add Pages URL to Supabase Auth redirects

## Round 4
- Login-first flow: sign up / log in (email code) -> join league by CODE only (no password) -> Pick my team (one-time warning) -> full app; commissioners and league creators are not gated
- Preview mode and league password removed; league membership stored server-side (second device auto-enters after sign-in)
- Join code shown to owner/admin in League Info with Copy and after creating a league
- Co-commissioners are managed only in `supabase/commissioners.sql` (email list; auto-promotes at signup)
- Fixed: failed create-league entered a bogus empty league with no tab bar; tab bar now controlled by one phase function; empty-league state; stale localStorage handling
- Migration 00008 (membership, join_league, my_leagues, create_league without password, league_join_code, commissioner_emails)
- Owner steps: run 00008, edit and run commissioners.sql, then push client

## Bugs fixed
- `#screen-chat {display:flex}` overrode tab hiding and covered every screen (blank app)
- Debug title (`HAS SESSION`/`NO SESSION`), boot error screen, duplicate static join form
- Non-square logo declared as 512x512
- `state.currentPlayer` never set, so admin checks never matched
- Eliminate Queen wrote to nonexistent `queens` table
- Edit Past Scores read nonexistent fields / table
- `seasonal` vs `is_seasonal` field mismatch broke season-end bonus grouping
- Leave League left tab bar visible; `backToMain` read missing `state.activeTab`
- Queen initials dots clipped into ovals

## Security findings (Supabase)
- HIGH: anon could read `leagues.join_code` and `password_hash`
- HIGH: `create_league` stored plaintext password and violated an FK
- HIGH: `compute_episode_scores` callable by anon, missing `league_id`
- MED: nothing creates `players` rows; seed players have null `auth_id`
- MED: edge function writes auth UUID into `entered_by` (FK to players)
- MED: chat readable by anyone; weak policy checks

## Still open
- Run 00005 in the Supabase SQL editor, then set a league password and link your player row (`auth_id`, `is_admin`)
- After 00005: client must use RPCs `league_public`, `create_league`, `ensure_player` (supabase-client.js, meatball.js)
- Edge function `post-episode-scores`: set `entered_by` to the players row id; redeploy
- Chat hardcodes `season_id` 1; second Supabase client causes a GoTrue warning; realtime subscribes to `player_episode_scores`
- Untested: join with password, magic-link sign-in, real score posting, PWA install, true 390px phone width, offline fallback
- Hosting: not set up; pick a static host and domain, then add the URL to Supabase Auth redirect list
- All changes uncommitted

## Pinned issue (resolved)
- Resolved with Resend custom SMTP on dragfantasy.com plus code-only email templates. Original report: friend cannot sign in: "email confirmation error" (Supabase message: Error sending confirmation email) with several emails. Likely default Supabase SMTP (team-members-only, very low hourly limit) or a broken email template. Check Dashboard > Authentication > Logs; fix with custom SMTP (Authentication > Emails > SMTP Settings).

## Round 5: join later, sample league, profile
- Join screen: "Join later" opens a read-only sample league (no Supabase writes, not saved between visits)
- Sample league: the existing 20-player season-in-progress data, with scoring, team picking, chat, commissioner tools and episode entry locked
- Banner with "Join a league" shown on every sample screen; Join a league, Scoring Rules, Create a League stay in the menu
- New Profile tab: per-player stats, best queen, season cards with placement, points, top queen and team
- Sample history: Seasons 12 to 14 with real queen names; points and league placements are generated (seeded, stable per player)
- Live leagues: Profile shows the current season now; past seasons appear as seasons are completed
- Service worker cache bumped to v17

## Round 6: name at sign-up
- Sign-up / Log in tabs; sign-up asks for first name, last name and email, log in asks for email only
- Name is stored with the account and becomes the player name automatically (00010_signup_name.sql: ensure_my_player)
- Joining a league links the person to an unclaimed player of the same full name (or the same first name if that player has no last name) that already has a team there; otherwise a new player is created
- Log in with an unknown email says to sign up instead of creating an account
- Account page: players can edit their display name (saved to their player row and account)
- Account page: change email with a code sent to the new address (needs the Change Email Address template to use the code, and Secure email change off in Supabase)
- Outlook tab removed (tab, screen, script, styles and projections file); the R model and its weekly workflow are still in the repo
- Weekly model workflow removed; the R model code stays in model/ for later
- Drag name: optional, shown as the league name with first name and last initial small underneath; blank means first name and last initial (00011_drag_name.sql)
- Names are now escaped wherever they render, since players can type their own
- Create a League now sets up everything at once: league name and code, cast, episodes, scoring, review (00012_create_league_with_season.sql, one all-or-nothing database call)
- Each new league gets its own season instead of sharing the current one
- Episode count defaults to 16; commissioners and league creators can add episodes one at a time from the Episodes tab (add_episode in 00012)
- Season 19 queen headshots: 14 cropped round-ready photos (160px, about 6 KB each) shown wherever a queen has a colored dot; queens without a photo keep initials
- Menu: added Join a League (opens the code screen) next to Create a League
- Profile shows only your own profile (no player dropdown); after picking a team, My Team switches to your own team
- Profile past seasons: new RPC my_season_history (migration 00013) returns the signed-in player's finished seasons in other leagues (points, placement, team); Profile lists them under the current season. Empty until a season finishes
- Tapping the My Team tab always returns to your own team
- Pick-my-team banner shows only on the My Team tab, and only while you have no team
- My Team shows only a Pick my team prompt (no other player's team) until you have picked in that league
- Season 18 import: supabase/season_18_import.sql loads the full code tally for episodes 1-16 into league 1, finishes the season (winner Myki Meeks), sets winner picks from the sheet, and stores each player's final results (bought queens marked with an asterisk)
- Migration 00014: season_results and player_links tables; join_league links (does not merge or rename) when a season is finished; claim step lists unclaimed names, accessible from the menu and prompted after joining; my_season_history reads stored results
- Profile season cards show winner pick, bonus, bought-queen asterisks, season winner and Miss Congeniality; finished seasons skip the team gate
- Chat stickers: migration 00015 adds my_stickers (private tray, 50 max) and chat_messages.sticker; Chat has a sticker button opening a tray (create with crop/shape/outline/caption, import many, paste, favorite, delete); sent stickers show large without a bubble
- App asks the browser to keep its storage (navigator.storage.persist) to help the sign-in last
- Sign-in opens the league with the newest season. A remembered league is only reused if no newer season exists among your leagues
- Fixed a white band under the tab bar on iPhone: the app now fills the full screen on phones and the page background is dark
- Chat: touch and hold a sticker or photo to add it to your stickers; camera button (and pasting) sends a photo or meme, shrunk to fit (migration 00016)
- Teams tab: tap a player to expand their five queens with points, eliminations and winner pick; Full breakdown opens My Team
- Chat sticker button uses a sticker icon instead of a smiley
- Chat keeps working if the optional sticker or image columns are not in the database yet (migrations 00015 and 00016); it just leaves those out
