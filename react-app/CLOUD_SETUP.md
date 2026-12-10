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
it again on existing projects. A new script takes the next number and a row in
this table: `tests/logic/shared/cloud/schema-order.sql.test.js` applies the
whole sequence — migrations, then routines — twice to a local Postgres and
fails on a missing or repeated number, or on a script missing from this file.

The numbered migrations hold what a database keeps (tables, columns,
policies, realtime); the routines hold the rules over them.

| # | File | What it adds |
|---|------|--------------|
| 1 | [`01_schema.sql`](supabase/01_schema.sql) | Profiles, characters, `is_gm` |
| 2 | [`02_sections.sql`](supabase/02_sections.sql) | GM Board, Encounter Builder and DM Screen saves (owner-only), linked-tool groups |
| 3 | [`03_campaigns.sql`](supabase/03_campaigns.sql) | Campaigns, members, invite codes; the characters' read/update policies with the campaign |
| 4 | [`04_characters_realtime.sql`](supabase/04_characters_realtime.sql) | Keeps `characters` out of Realtime (REST/RPC only; removes it from an existing publication) and drops the retired `patch_character_data` |
| 5 | [`05_character_art.sql`](supabase/05_character_art.sql) | Private `character-art` portrait bucket |
| 6 | [`06_vtt.sql`](supabase/06_vtt.sql) | Battle map: scenes, tokens, secrets, drawings, `map-images` bucket |
| 7 | [`07_atmosphere.sql`](supabase/07_atmosphere.sql) | Scene atmosphere column |
| 8 | [`08_encounter_fights.sql`](supabase/08_encounter_fights.sql) | One cloud row per encounter fight |
| 9 | [`09_dungeon.sql`](supabase/09_dungeon.sql) | Dungeon rooms on scenes |
| 10 | [`10_hexcrawl.sql`](supabase/10_hexcrawl.sql) | Hexcrawl cells, campaign clock and log |
| 11 | [`11_campaign_tools.sql`](supabase/11_campaign_tools.sql) | Independent campaign tool links (migrates existing links once; rerunning keeps later unlinks) and the dungeon Encounter Builder selection |
| 12 | [`12_rolls.sql`](supabase/12_rolls.sql) | Private realtime channels for shared rolls — see [`rolls.md`](supabase/rolls.md) |
| 13 | [`13_character_vitals.sql`](supabase/13_character_vitals.sql) | The revisions on every sheet that character health is guarded by (the rules: `routines/02_characters.sql`) — see [`character_vitals.md`](supabase/character_vitals.md) |
| 14 | [`14_token_vitals.sql`](supabase/14_token_vitals.sql) | Where token health is kept: the fight's `vitals_revision`, GM-only token HP in `map_token_secrets` (the rules: `routines/01_fights.sql`) |
| 15 | [`15_live_scenes.sql`](supabase/15_live_scenes.sql) | `campaign_live_scenes`: which scene each campaign shows, for players and projectors to follow (kept by `routines/03_accounts_and_campaigns.sql`) |
| 16 | [`16_character_digests.sql`](supabase/16_character_digests.sql) | `character_digests`: roster/vitals projection of each sheet (plus a max-HP input hash) for the battle map and encounter builder (kept by `routines/02_characters.sql`) |
| 17 | [`17_character_sheet_revisions.sql`](supabase/17_character_sheet_revisions.sql) | `character_sheet_revisions`: one row per character carrying only `sheet_revision`, the signal an open sheet follows to know its content changed elsewhere (kept by `routines/02_characters.sql`) |
| 18 | [`18_section_versions.sql`](supabase/18_section_versions.sql) | `version` on `boards`, `encounters`, `dm_screens`: the revision tool-instance sync updates against (`where version = N`), set only by the database (`routines/05_tool_saves.sql`) |
| 19 | [`19_character_art_editors.sql`](supabase/19_character_art_editors.sql) | Portrait insert/delete also for a GM who may edit the character, so a portrait stays in its owner's folder whoever uploads it |
| 20 | [`20_scene_turns.sql`](supabase/20_scene_turns.sql) | Initiative on the battle map: `map_scene_turns` (which fight a scene shows) and the player-visible `map_tokens.turn_order / turn_active` columns (the rules: `routines/01_fights.sql`) |
| 21 | [`21_token_hp_modifiers.sql`](supabase/21_token_hp_modifiers.sql) | `map_token_secrets.hp_temp / hp_max_bonus`: temporary hit points and the maximum's stepped bonus of pieces without an encounter, GM-only beside their private HP |
| 22 | [`22_scene_backgrounds.sql`](supabase/22_scene_backgrounds.sql) | `map_scenes.backgrounds`: every background uploaded to a scene, so the GM can switch between them; `background_path` stays the one shown |
| 23 | [`23_scene_image_filters.sql`](supabase/23_scene_image_filters.sql) | `map_scenes.image_filters`: a light filter (dawn, dusk, night…) per scene picture, keyed by its storage path |
| 24 | [`24_scene_image_atmospheres.sql`](supabase/24_scene_image_atmospheres.sql) | `map_scenes.image_atmospheres`: the atmosphere (rain, fog, snow…) per scene picture, keyed by its storage path; the old scene-wide `atmosphere` column is no longer read |
| 25 | [`25_player_token_images.sql`](supabase/25_player_token_images.sql) | Players may upload a picture for their own token pieces (live scene of their campaign only) and delete the pictures they uploaded; replaces the `map-images` insert/delete policies of 06 |

### 2b. The routines

After the numbered migrations, run each file of `supabase/routines/` the same
way, in the order of their number prefix. The migrations hold what a database
keeps and who may reach it: tables, columns, policies, realtime, and the
functions the policies call (`is_gm`, `user_campaign_ids`, `is_campaign_gm`,
`uuid_or_null`, `map_scene_campaign`…). The routines hold what it does: every
command, trigger and projection, by subject. A routine holds the current
version of each of them, so running it is also how an existing project takes
a change to any of them — and running it again never puts back an older
version.

| File | What it does |
|------|--------------|
| [`routines/01_fights.sql`](supabase/routines/01_fights.sql) | The rules of fights: enemy vitals (the combatant is the only source; `commit_fight_combatant_vitals`; marks forwarded from the map; the public HP projection), the turn (`commit_fight_turn`, the turn guard, the projection onto pieces; a dead monster is passed over, a character never), creatures joining from the map (`join_fight_combatants`, with the encounter's card) and pieces taken off the map when their combatant or fight is gone. One home for the piece link (`fight_piece_ref`) and the "a fight counts only on its GM's scenes" check (`fight_owner_runs_scene`). Without it the map shows no initiative and cannot change enemy health, and adding a creature to a fight fails with a message naming this file |
| [`routines/02_characters.sql`](supabase/routines/02_characters.sql) | The rules of character sheets: runtime fields never stored, health written only through `commit_character_vitals` (guarded by `vitals_revision`), the digest the map and the builder read, and the sheet revision an open sheet follows |
| [`routines/03_accounts_and_campaigns.sql`](supabase/routines/03_accounts_and_campaigns.sql) | A profile for every new account, `create_campaign` / `join_campaign`, and the scene each campaign shows live (`set_live_scene`, `clear_live_scene`, the projection into `campaign_live_scenes`) |
| [`routines/04_battle_map.sql`](supabase/routines/04_battle_map.sql) | The battle map's own rules: `updated_at` set by the database, and marks put on a piece by anyone at the table (`set_token_conditions`, `set_token_effects`) |
| [`routines/05_tool_saves.sql`](supabase/routines/05_tool_saves.sql) | The `version` of GM Board, Encounter Builder and DM Screen saves, set only by the database |
| [`routines/06_sync.sql`](supabase/routines/06_sync.sql) | `sync_digest(keys)`: one read answering, for everything a client has open, a revision or a hash of a list's revisions — the 30-second recovery asks once and reads in full only what moved. Stores nothing; runs under the caller's RLS |

Run 13, 14 and the routines **before** deploying a frontend that needs them: the app sends
health changes only through their RPCs.

Run 20 (and `routines/01_fights.sql`) **before** deploying a frontend that shows initiative on the battle map: the
map reads `map_tokens.turn_order / turn_active`, and without them no piece loads.

`routines/06_sync.sql` may come before or after the frontend: until it is run, the recovery falls back to one read per open view on every trigger, as before.

Run 18 (and `routines/05_tool_saves.sql`) **before** deploying a frontend that syncs GM Board, Encounter Builder or
DM Screen instances by `version`: without the column every data sync fails safely
(nothing is overwritten) until it is applied.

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
  `commit_character_vitals` (`13_character_vitals.sql`): one command per edit against the
  character digest's revision and max-HP basis, answered with vitals only; ordinary sheet
  saves cannot change it. `public.characters` is REST/RPC only: it is not in the
  `supabase_realtime` publication (`04_characters_realtime.sql` removes it) and no client
  subscribes to it; `tests/logic/shared/cloud/realtime-subscriptions.test.js` keeps it that
  way. Every open sheet, the battle map and the encounter builder
  follow `character_digests` (`16_character_digests.sql`): roster facts, vitals and a hash of
  the max-HP inputs, rewritten only when those change. An open sheet also follows its row in
  `character_sheet_revisions` (`17_character_sheet_revisions.sql`) to know when its content
  changed elsewhere, and downloads itself only then; full saves are conditional on that
  revision.
- **Live scene**: `15_live_scenes.sql` keeps `campaign_live_scenes`, one row per campaign
  naming the scene it shows; players and the projector follow that row to switch scenes and
  the scene row itself for everything drawn on it.
- **Enemy health** lives in the fight row (`encounter_fights`) and is changed only through
  `commit_fight_combatant_vitals`. Standalone map pieces keep real HP in the GM-only
  `map_token_secrets`. `map_tokens` carries HP only while the GM shows the bar
  (`routines/01_fights.sql`), so hidden HP never reach players.
