# Cloud sync (Supabase) — setup

Lets players save their sheet to the cloud so the GM can see it. **Optional**: without
the env vars the app runs 100% local (localStorage), exactly like before.

## 1. Create the Supabase project (free)
1. Go to https://supabase.com → sign up → **New project**.
2. Pick a name + a database password (save it). Region close to you.
3. Wait ~2 min for it to provision.

## 2. Create the tables
Open **SQL Editor** → **New query**, paste the entire contents of each file
below and **Run**, one query per file, **in the order of their number prefix**,
then the routines (2b). Every file is safe to re-run; when a file changes, run
it again on existing projects. `tests/logic/shared/cloud/schema-order.sql.test.js`
applies the whole sequence — numbered scripts, then routines — twice to a local
Postgres and fails on a missing or repeated number, or on a script missing from
this file.

The numbered scripts hold what a database keeps and who may reach it, one
subject each: every table once, with all its columns, indexes, policies and the
helpers those policies call, as it is now. A change to a table is made in its
script, not in a new one.

| # | File | What it holds |
|---|------|---------------|
| 1 | [`01_accounts.sql`](supabase/01_accounts.sql) | `profiles` (role: player or GM); `is_gm`, `uuid_or_null`, `folder_id` (an id out of a storage path), `apply_owner_only_access` (the owner-only policies of one person's documents) |
| 2 | [`02_tool_saves.sql`](supabase/02_tool_saves.sql) | GM Board, Encounter Builder and DM Screen saves: one list of their tables (`tool_save_tables`), one shape, owner-only, with their linked-tool group and `version` |
| 3 | [`03_campaigns.sql`](supabase/03_campaigns.sql) | Campaigns (with their tool group, hexcrawl board and dungeon builder), members; `user_campaign_ids`, `is_campaign_gm`, `shares_campaign_with`; the GM's private roll channel (`runs_gm_rolls_channel`) — see [`rolls.md`](supabase/rolls.md) |
| 4 | [`04_characters.sql`](supabase/04_characters.sql) | Character sheets with their revisions, `character_digests`, `character_sheet_revisions`; `can_read_character`, `can_edit_character`, `owns_character`; the private `character-art` portrait bucket — see [`character_vitals.md`](supabase/character_vitals.md) |
| 5 | [`05_fights.sql`](supabase/05_fights.sql) | `encounter_fights`: one row per fight, owner-only, with its `vitals_revision` |
| 6 | [`06_battle_map.sql`](supabase/06_battle_map.sql) | The battle map: scenes, pieces, GM-only secrets, drawings, the fight a scene shows, the live scene of each campaign, dungeons; `map_scene_campaign`, `map_scene_is_live`, `map_token_in_play`, `map_token_campaign`, and the three every map policy is written in: `runs_scene`, `plays_live_scene`, `player_sees_piece`; the private `map-images` bucket |
| 7 | [`07_hexcrawl.sql`](supabase/07_hexcrawl.sql) | The hexcrawl: the campaign clock and log, the hexes of a scene |
| 8 | [`08_realtime.sql`](supabase/08_realtime.sql) | What streams: the one list of tables in the `supabase_realtime` publication (any other is taken out — `characters` above all) and those replicating their whole old row |

### 2b. The routines

After the numbered scripts, run each file of `supabase/routines/` the same
way, in the order of their number prefix. The routines hold what a database
does: every command, trigger and projection, by subject. A routine holds the
current version of each of them, so running it is also how an existing project
takes a change to any of them — and running it again never puts back an older
version.

| File | What it does |
|------|--------------|
| [`routines/01_fights.sql`](supabase/routines/01_fights.sql) | The rules of fights: enemy vitals (the combatant is the only source; `commit_fight_combatant_vitals`; marks forwarded from the map; the public HP projection), the turn (`commit_fight_turn`, the turn guard, the projection onto pieces; a dead monster is passed over, a character never), creatures joining from the map (`join_fight_combatants`, with the encounter's card) and pieces taken off the map when their combatant or fight is gone. One home for the piece link (`fight_piece_ref`) and the "a fight counts only on its GM's scenes" check (`fight_owner_runs_scene`). Without it the map shows no initiative and cannot change enemy health, and adding a creature to a fight fails with a message naming this file |
| [`routines/02_characters.sql`](supabase/routines/02_characters.sql) | The rules of character sheets: runtime fields never stored, health written only through `commit_character_vitals` (guarded by `vitals_revision`), the digest the map and the builder read, and the sheet revision an open sheet follows |
| [`routines/03_accounts_and_campaigns.sql`](supabase/routines/03_accounts_and_campaigns.sql) | A profile for every new account, `create_campaign` / `join_campaign`, and the scene each campaign shows live (`set_live_scene`, `clear_live_scene`, the projection into `campaign_live_scenes`) |
| [`routines/04_battle_map.sql`](supabase/routines/04_battle_map.sql) | The battle map's own rules: `updated_at` set by the database, and marks put on a piece by anyone at the table (`set_token_conditions`, `set_token_effects`, both through `mark_token`) |
| [`routines/05_tool_saves.sql`](supabase/routines/05_tool_saves.sql) | The `version` of GM Board, Encounter Builder and DM Screen saves, set only by the database |
| [`routines/06_sync.sql`](supabase/routines/06_sync.sql) | `sync_digest(keys)`: one read answering, for everything a client has open, a revision or a hash of a list's revisions — the 30-second recovery asks once and reads in full only what moved. Stores nothing; runs under the caller's RLS |

Run the scripts and the routines **before** deploying a frontend that needs
them: the app changes health and turns only through their RPCs, reads the
columns they add, and syncs tool saves against `version` (without it every
data sync fails safely: nothing is overwritten). `routines/06_sync.sql` may come
before or after the frontend: until it is run, the recovery falls back to one
read per open view on every trigger.

**A project set up with earlier scripts** (numbered `01_schema.sql` …
`25_player_token_images.sql`): run
[`maintenance/upgrade_earlier_database.sql`](supabase/maintenance/upgrade_earlier_database.sql)
once, **before** the numbered scripts. It adds the columns a table created by
an older script may lack, renames or drops the retired ones (the scene-wide
`weather` and `atmosphere`, the dungeon's floor plan), drops retired functions,
triggers and policies, and moves the hit points older pieces kept on their
public row. Then run the numbered scripts and the routines as above. It is safe
to re-run and does nothing on a project already up to date.

One-off data maintenance lives in [`supabase/maintenance/`](supabase/maintenance/) and is
**not** part of this sequence. `remove_optional_feature_entries.sql` deletes the
optional-feature catalog (`optionalFeatureEntries`, ~31 KB per sheet) that older frontends
saved into `characters.data`. Order: deploy the frontend that no longer saves it → re-run
`routines/02_characters.sql` (the key is ignored by `hpBasis` and stripped on every write) →
run the maintenance script once → check that no row still carries the key.

## 3. Turn OFF email confirmation
Players log in with username only (mapped to a synthetic email), so there is no inbox.
- **Authentication → Sign In / Providers → Email** → disable **Confirm email** → Save.

## 4. Get your keys
- **Project Settings → API**:
  - `Project URL`  → `VITE_SUPABASE_URL`
  - `anon` `public` key → `VITE_SUPABASE_ANON_KEY`  (safe to ship; RLS protects data)
  - ⚠️ Never use the `service_role` key in the frontend.

## 5. Configure the app
Create `react-app/.env` (copy from `.env.example`):

```
VITE_SUPABASE_URL=https://xxxx.supabase.co
VITE_SUPABASE_ANON_KEY=eyJ...
VITE_AUTH_EMAIL_DOMAIN=players.gmboard.local
```

`.env` is git-ignored. For **GitHub Pages** the build is static, so the values get baked
into the bundle at build time. If you build in GitHub Actions, add the two `VITE_*` as
repository **secrets** and pass them as env to `npm run build`.

## 6. Make yourself the GM
1. Run the app, open the cloud menu (top-right), **Registrati** with your name+password.
2. In Supabase **SQL Editor** run:
   ```sql
   update public.profiles set role = 'gm' where username = 'YOUR_NAME';
   ```
3. Reload. The cloud menu now shows **Schede giocatori** → `/library/characters`.

## How it works
- **Players**: press **Cloud** → *Accedi / Registrati* once. After that sync is **always on**:
  every edit (builder or sheet) is pushed to the cloud automatically (debounced ~1s). The Cloud
  button shows a green dot when everything is saved. No buttons to press.
- **GM**: cloud menu → *Schede giocatori* (`/library/characters`) lists every player's latest sheet.
  *Apri* opens it in the normal sheet view; *JSON* downloads the raw data.
- Logged out = pure local, nothing leaves the browser. The cloud stores only: users
  (login + role) and the full sheet JSON. Local save always works offline and is never removed.
- **Campaigns** (login menu → *Campaigns*): create a campaign (you get an invite code) or
  join one with a code. Attach your characters to a campaign; everyone in that campaign can
  **view** each other's sheets read-only (only the owner can edit).
- **Character health** (HP, temp HP, death saves, conditions) is changed only through
  `commit_character_vitals` (`routines/02_characters.sql`): one command per edit against the
  character digest's revision and max-HP basis, answered with vitals only; ordinary sheet
  saves cannot change it. `public.characters` is REST/RPC only: it is not in the
  `supabase_realtime` publication (`08_realtime.sql` keeps it out) and no client
  subscribes to it; `tests/logic/shared/cloud/realtime-subscriptions.test.js` keeps it that
  way. Every open sheet, the battle map and the encounter builder
  follow `character_digests` (`04_characters.sql`): roster facts, vitals and a hash of
  the max-HP inputs, rewritten only when those change. An open sheet also follows its row in
  `character_sheet_revisions` (`04_characters.sql`) to know when its content
  changed elsewhere, and downloads itself only then; full saves are conditional on that
  revision.
- **Live scene**: `routines/03_accounts_and_campaigns.sql` keeps `campaign_live_scenes`, one row per campaign
  naming the scene it shows; players and the projector follow that row to switch scenes and
  the scene row itself for everything drawn on it.
- **Enemy health** lives in the fight row (`encounter_fights`) and is changed only through
  `commit_fight_combatant_vitals`. Standalone map pieces keep real HP in the GM-only
  `map_token_secrets`. `map_tokens` carries HP only while the GM shows the bar
  (`routines/01_fights.sql`), so hidden HP never reach players.
