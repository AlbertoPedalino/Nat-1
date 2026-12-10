# Cloud sync (Supabase) — setup

Lets players save their sheet to the cloud so the GM can see it. **Optional**: without
the env vars the app runs 100% local (localStorage), exactly like before.

## 1. Create the Supabase project (free)
1. Go to https://supabase.com → sign up → **New project**.
2. Pick a name + a database password (save it). Region close to you.
3. Wait ~2 min for it to provision.

## 2. Create the tables
Open **SQL Editor** → **New query**, paste the entire contents of each file
below and **Run**, one query per file, **in the order of their number prefix**.
Every file is safe to re-run; when a file changes, run it again on existing
projects. A new script takes the next number and a row in this table:
`tests/logic/shared/cloud/schema-order.sql.test.js` applies the whole numbered
sequence twice to a local Postgres and fails on a missing or repeated number,
or on a script missing from this table.

| # | File | What it adds |
|---|------|--------------|
| 1 | [`01_schema.sql`](supabase/01_schema.sql) | Profiles, characters, auth trigger |
| 2 | [`02_sections.sql`](supabase/02_sections.sql) | GM Board, Encounter Builder and DM Screen saves (owner-only), linked-tool groups |
| 3 | [`03_campaigns.sql`](supabase/03_campaigns.sql) | Campaigns, members, invite codes |
| 4 | [`04_characters_realtime.sql`](supabase/04_characters_realtime.sql) | Keeps `characters` out of Realtime (REST/RPC only; removes it from an existing publication) and drops the retired `patch_character_data` |
| 5 | [`05_character_art.sql`](supabase/05_character_art.sql) | Private `character-art` portrait bucket |
| 6 | [`06_vtt.sql`](supabase/06_vtt.sql) | Battle map: scenes, tokens, secrets, drawings, `map-images` bucket |
| 7 | [`07_atmosphere.sql`](supabase/07_atmosphere.sql) | Scene atmosphere column |
| 8 | [`08_encounter_fights.sql`](supabase/08_encounter_fights.sql) | One cloud row per encounter fight |
| 9 | [`09_dungeon.sql`](supabase/09_dungeon.sql) | Dungeon rooms on scenes |
| 10 | [`10_hexcrawl.sql`](supabase/10_hexcrawl.sql) | Hexcrawl cells, campaign clock and log |
| 11 | [`11_campaign_tools.sql`](supabase/11_campaign_tools.sql) | Independent campaign tool links (migrates existing links once; rerunning keeps later unlinks) and the dungeon Encounter Builder selection |
| 12 | [`12_rolls.sql`](supabase/12_rolls.sql) | Private realtime channels for shared rolls — see [`rolls.md`](supabase/rolls.md) |
| 13 | [`13_character_vitals.sql`](supabase/13_character_vitals.sql) | Character health commands and revisions — see [`character_vitals.md`](supabase/character_vitals.md) |
| 14 | [`14_token_vitals.sql`](supabase/14_token_vitals.sql) | Enemy health authority in fights, GM-only token HP, public HP projection |
| 15 | [`15_live_scenes.sql`](supabase/15_live_scenes.sql) | `campaign_live_scenes`: which scene each campaign shows, kept by the database for players and projectors to follow |
| 16 | [`16_character_digests.sql`](supabase/16_character_digests.sql) | `character_digests`: roster/vitals projection of each sheet (plus a max-HP input hash) for the battle map and encounter builder |
| 17 | [`17_character_sheet_revisions.sql`](supabase/17_character_sheet_revisions.sql) | `character_sheet_revisions`: one row per character carrying only `sheet_revision`, the signal an open sheet follows to know its content changed elsewhere |
| 18 | [`18_section_versions.sql`](supabase/18_section_versions.sql) | `version` on `boards`, `encounters`, `dm_screens`: the database-maintained revision tool-instance sync updates against (`where version = N`); `updated_at` becomes a server-set timestamp only |
| 19 | [`19_character_art_editors.sql`](supabase/19_character_art_editors.sql) | Portrait insert/delete also for a GM who may edit the character, so a portrait stays in its owner's folder whoever uploads it |
| 20 | [`20_scene_turns.sql`](supabase/20_scene_turns.sql) | Initiative on the battle map: `commit_fight_turn` (the GM's next/previous turn, guarded by `turnRevision` in the fight), `map_scene_turns` (which fight a scene shows) and the player-visible `map_tokens.turn_order / turn_active` projection |
| 21 | [`21_token_hp_modifiers.sql`](supabase/21_token_hp_modifiers.sql) | `map_token_secrets.hp_temp / hp_max_bonus`: temporary hit points and the maximum's stepped bonus of pieces without an encounter, GM-only beside their private HP |
| 22 | [`22_scene_backgrounds.sql`](supabase/22_scene_backgrounds.sql) | `map_scenes.backgrounds`: every background uploaded to a scene, so the GM can switch between them; `background_path` stays the one shown |
| 23 | [`23_scene_image_filters.sql`](supabase/23_scene_image_filters.sql) | `map_scenes.image_filters`: a light filter (dawn, dusk, night…) per scene picture, keyed by its storage path |
| 24 | [`24_scene_image_atmospheres.sql`](supabase/24_scene_image_atmospheres.sql) | `map_scenes.image_atmospheres`: the atmosphere (rain, fog, snow…) per scene picture, keyed by its storage path; the old scene-wide `atmosphere` column is no longer read |
| 25 | [`25_player_token_images.sql`](supabase/25_player_token_images.sql) | Players may upload a picture for their own token pieces (live scene of their campaign only) and delete the pictures they uploaded; replaces the `map-images` insert/delete policies of 06 |
| 26 | [`26_sync_digest.sql`](supabase/26_sync_digest.sql) | `sync_digest(keys)`: one read answering, for everything a client has open, a revision or a hash of a list's revisions — the 30-second recovery asks once and reads in full only what moved. Stores nothing; runs under the caller's RLS |
| 27 | [`27_turn_skips_dead_monsters.sql`](supabase/27_turn_skips_dead_monsters.sql) | "Next turn" on the map passes over dead monsters only: a character keeps their turn dead or alive, as in the Encounter Builder. Replaces `fight_turn_step`; changes no table |
| 28 | [`28_fight_roster.sql`](supabase/28_fight_roster.sql) | Creatures placed on the battle map join the scene's fight and its encounter card: `join_fight_combatants` (atomic, guarded by `rosterRevision` in the fight, storing the updated card copy) and a trigger that puts back creatures, and the card copy, that a builder save from before they joined would drop. Replaces `protect_fight_turn` (same guard, on the shared combatant finder); changes no table. Without it, placing a creature on a map that already has a fight fails with a message naming this file |

Run 13 and 14 **before** deploying a frontend that needs them: the app sends
health changes only through their RPCs.

Run 20 **before** deploying a frontend that shows initiative on the battle map: the
map reads `map_tokens.turn_order / turn_active`, and without them no piece loads.

26 may come before or after the frontend: until it is run, the recovery falls back to one read per open view on every trigger, as before.

Run 18 **before** deploying a frontend that syncs GM Board, Encounter Builder or
DM Screen instances by `version`: without the column every data sync fails safely
(nothing is overwritten) until it is applied.

One-off data maintenance lives in [`supabase/maintenance/`](supabase/maintenance/) and is
**not** part of this sequence. `remove_optional_feature_entries.sql` deletes the
optional-feature catalog (`optionalFeatureEntries`, ~31 KB per sheet) that older frontends
saved into `characters.data`. Order: deploy the frontend that no longer saves it → re-run
16 (the key is ignored by `hpBasis`) and 13 (the database strips it on every write) →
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
  (`14_token_vitals.sql`), so hidden HP never reach players.
