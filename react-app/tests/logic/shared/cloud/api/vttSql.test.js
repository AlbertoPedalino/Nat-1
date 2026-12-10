import test from 'node:test';
import assert from 'node:assert/strict';
import { UPGRADE_SCRIPT, readSupabaseText } from '../supabaseScripts.js';

// The VTT security model lives entirely in SQL, and nothing in CI runs Postgres.
// These assertions are the cheap guard against the file drifting away from the
// guarantees the client assumes — above all that the GM layer is filtered by the
// database, not by the UI.
// The battle map's tables and access (06, with the helpers of 03 and 04 its
// policies call, and what streams in 08), then its rules (the live scene,
// updated_at, marks).
const sql = readSupabaseText(
  '03_campaigns.sql', '04_characters.sql', '06_battle_map.sql', '08_realtime.sql',
  'routines/03_accounts_and_campaigns.sql', 'routines/04_battle_map.sql',
).toLowerCase();
const upgradeSql = readSupabaseText(UPGRADE_SCRIPT).toLowerCase();
// The tables routines/04_battle_map.sql gives a `<table>_touch` trigger.
const touchedTables = sql.slice(sql.indexOf("foreach t in array array["), sql.indexOf('] loop', sql.indexOf("foreach t in array array[")));
const statement = (start) => sql.slice(start, sql.indexOf(';', start));
const policyText = (name) => statement(sql.indexOf(`create policy ${name} on`));
const functionText = (name) => {
  const start = sql.indexOf(`create or replace function public.${name}(`);
  return start < 0 ? '' : sql.slice(start, sql.indexOf('$$;', start));
};

// Every policy of the map is written in three helpers; what each one checks is
// pinned here once, and the policies below are checked for the helper they use.
test('the map\'s access helpers check exactly the GM, the live scene and what a player is sent', () => {
  assert.match(functionText('runs_scene'), /public\.is_campaign_gm\(public\.map_scene_campaign\(p_scene\)\)/);
  const plays = functionText('plays_live_scene');
  assert.ok(plays.includes('public.map_scene_is_live(p_scene)'), 'a player only at the live scene');
  assert.ok(plays.includes('in (select public.user_campaign_ids())'), 'of a campaign they belong to');
  const sees = functionText('player_sees_piece');
  assert.ok(sees.includes("p_layer <> 'gm'"), 'never the GM layer');
  assert.ok(sees.includes('not p_hidden'), 'never a hidden piece');
  assert.ok(sees.includes('public.plays_live_scene(p_scene)'));
  assert.ok(sees.includes('public.map_token_in_play(p_scene, p_x, p_y)'), 'never a staged piece');
  for (const fn of ['runs_scene', 'plays_live_scene', 'player_sees_piece']) {
    assert.ok(functionText(fn).includes('security definer'), `${fn} must be security definer`);
    assert.ok(functionText(fn).includes('set search_path = public'), `${fn} must pin search_path`);
  }
});

test('VTT SQL creates both tables, their indexes, RLS and updated_at triggers', () => {
  for (const table of ['map_scenes', 'map_tokens', 'map_drawings', 'map_token_secrets', 'map_dungeons']) {
    assert.match(sql, new RegExp(`create table if not exists public\\.${table}\\s*\\(`));
    assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security`));
    assert.match(touchedTables, new RegExp(`'${table}'`), `${table} needs its updated_at trigger`);
  }
  assert.match(sql, /create index if not exists map_scenes_campaign_idx on public\.map_scenes\(campaign_id\)/);
  assert.match(sql, /create index if not exists map_tokens_scene_idx on public\.map_tokens\(scene_id\)/);
  assert.match(sql, /create index if not exists map_tokens_scene_layer_idx on public\.map_tokens\(scene_id, layer\)/);
  assert.match(sql, /create index if not exists map_tokens_scene_visibility_idx\s+on public\.map_tokens\(scene_id, hidden_from_players, layer\)/);
});

test('a token belongs to a scene, a scene to a campaign, and both cascade', () => {
  assert.match(sql, /campaign_id\s+uuid not null references public\.campaigns\(id\) on delete cascade/);
  assert.match(sql, /scene_id\s+uuid not null references public\.map_scenes\(id\) on delete cascade/);
  // A deleted sheet must not take the token with it, only unlink it.
  assert.match(sql, /character_id text references public\.characters\(id\) on delete set null/);
});

test('the layer column is constrained to the three known layers', () => {
  assert.match(sql, /check \(layer in \('map', 'tokens', 'gm'\)\)/);
  assert.match(sql, /hidden_from_players\s+boolean not null default false/);
});

test('vector map objects store a Lucide key and no image payload', () => {
  assert.match(sql, /icon_key\s+text/);
  assert.match(sql, /icon_stroke_width\s+double precision not null default 1\.8/);
  assert.match(sql, /rotation\s+double precision not null default 0/);
});

// A GM-only label is a secret, and RLS filters rows rather than columns: kept on
// the token row it would be delivered to the player and merely hidden by the
// client, exactly the mistake the hidden layer avoids.
test('secret labels live in their own GM-only table', () => {
  assert.match(sql, /create table if not exists public\.map_token_secrets\s*\(/);
  assert.match(sql, /token_id\s+uuid primary key references public\.map_tokens\(id\) on delete cascade/);
  assert.match(sql, /alter table public\.map_token_secrets enable row level security/);

  const start = sql.indexOf('create policy map_token_secrets_all on');
  assert.ok(start > -1, 'the secrets policy is missing');
  const body = sql.slice(start, start + 400);
  assert.ok(body.includes('for all using'), 'reads and writes are gated together');
  assert.equal((body.match(/is_campaign_gm/g) || []).length, 2, 'USING and WITH CHECK both gate on the GM');

  // Conditions are the opposite call: the party can see who is prone.
  assert.match(sql, /conditions\s+text\[\] not null default '\{\}'/);
});

// Fog lives on the scene, not in its own table: only the GM writes it, so there
// is no concurrent writer to lose.
test('fog is a scene column, not a table of its own', () => {
  assert.match(sql, /fog\s+jsonb/);
  assert.doesNotMatch(sql, /create table if not exists public\.map_fog/);
});

// Fog is drawn client-side over an image every member downloads. Saying so in
// the file is the point: a future reader must not mistake it for a boundary.
test('the file states that fog is presentation and not security', () => {
  assert.match(sql, /fog of war is not a security boundary/);
});

test('every policy is dropped before being created, so the file re-runs clean', () => {
  const created = [...sql.matchAll(/create policy (\w+) on/g)].map((match) => match[1]);
  assert.ok(created.length >= 12, `expected the full policy set, found ${created.length}`);
  for (const policy of created) {
    assert.match(sql, new RegExp(`drop policy if exists ${policy} on`), `${policy} is never dropped first`);
  }
});

// Scenes the GM is still preparing must not reach the players at all, which is
// the same rule as the hidden layer applied one level up.
test('a player only ever sees the live scene', () => {
  assert.match(sql, /is_live\s+boolean not null default false/);

  const start = sql.indexOf('create policy map_scenes_select on');
  const policy = sql.slice(start, sql.indexOf(';', start));
  assert.ok(policy.includes('is_campaign_gm'), 'the GM sees the whole campaign');
  assert.ok(policy.includes('is_live'), 'everyone else is limited to the live scene');

  assert.ok(policyText('map_tokens_select').includes('player_sees_piece'), 'tokens of a non-live scene stay hidden too');
});

// Two updates from the client would race: between clearing the old live scene
// and setting the new one, the unique index rejects the second write.
test('going live is one transactional RPC, guarded by a unique index', () => {
  assert.match(sql, /create unique index if not exists map_scenes_one_live_idx\s*\n?\s*on public\.map_scenes\(campaign_id\) where is_live/);
  assert.match(sql, /create or replace function public\.set_live_scene\(p_scene uuid\)/);
  assert.match(sql, /create or replace function public\.clear_live_scene\(p_campaign uuid\)/);

  // SECURITY DEFINER bypasses RLS, so the function has to check the caller
  // itself or any member could take over the projector.
  const start = sql.indexOf('create or replace function public.set_live_scene');
  const body = sql.slice(start, sql.indexOf('$$;', start));
  assert.ok(body.includes('security definer'));
  assert.ok(body.includes('is_campaign_gm'), 'set_live_scene must verify the caller is the GM');
  assert.ok(body.includes('raise exception'));

  const clearStart = sql.indexOf('create or replace function public.clear_live_scene');
  const clearBody = sql.slice(clearStart, sql.indexOf('$$;', clearStart));
  assert.ok(clearBody.includes('is_campaign_gm'), 'clear_live_scene must verify it too');
});

// Pieces staged off the edge of the map are as much a secret as the hidden
// layer, and are kept one the same way: by not sending them.
test('tokens outside the play area never reach a player', () => {
  assert.match(sql, /play_area\s+jsonb/);
  assert.match(sql, /create or replace function public\.map_token_in_play\(/);

  assert.ok(policyText('map_tokens_select').includes('player_sees_piece(scene_id, layer, hidden_from_players, x, y)'),
    'the select policy applies the play area and the hidden flag');

  // No area means the whole scene is in play; reading null as "outside" would
  // blank every scene that never set one.
  const helper = sql.slice(
    sql.indexOf('create or replace function public.map_token_in_play'),
    sql.indexOf('create or replace function public.map_token_campaign'),
  );
  assert.ok(helper.includes('when area is null then true'));
});

// Two pictures per scene, one shown at a time: a session flips between the
// battlemap and an establishing shot repeatedly, and re-uploading each time is
// not a workflow.
test('a scene holds a battlemap and a background, and remembers which is shown', () => {
  assert.match(sql, /background_path\s+text/);
  assert.match(sql, /shown_image\s+text not null default 'map' check \(shown_image in \('map', 'background'\)\)/);
});

// One row per stroke, and the reason is the opposite of fog's: undo is a delete,
// realtime carries only the new stroke, and nothing rewrites a payload that
// grows all session.
test('drawings are rows, and follow the same visibility rules as tokens', () => {
  assert.match(sql, /create table if not exists public\.map_drawings\s*\(/);
  assert.match(sql, /scene_id\s+uuid not null references public\.map_scenes\(id\) on delete cascade/);
  assert.doesNotMatch(sql, /drawings\s+jsonb/, 'strokes must not be a blob on the scene');
  assert.match(sql, /create index if not exists map_drawings_scene_idx/);

  const policy = policyText('map_drawings_select');
  assert.ok(policy.includes("layer <> 'gm'"), 'a GM-layer stroke is not sent to players');
  assert.ok(policy.includes('plays_live_scene'), 'nor is anything on a scene that is not live');

  // Everyone at the table draws, but only onto the live scene and stamped as
  // their own; the eraser is bounded the same way, or undo would become a way to
  // wipe the GM's annotations.
  const insertBody = policyText('map_drawings_insert');
  assert.ok(insertBody.includes('created_by = auth.uid()'));
  assert.ok(insertBody.includes("layer <> 'gm'"));
  assert.ok(insertBody.includes('plays_live_scene'));

  const deleteBody = policyText('map_drawings_delete');
  assert.ok(deleteBody.includes('created_by = auth.uid()'));
  assert.ok(deleteBody.includes('runs_scene'), 'the GM can still clear anything');
  assert.ok(deleteBody.includes('plays_live_scene'), 'players only erase on the live scene of their campaign');

  const updateBody = policyText('map_drawings_update');
  assert.equal((updateBody.match(/plays_live_scene/g) || []).length, 2, 'USING and WITH CHECK stay live-scene bounded');

  assert.match(sql, /'map_drawings'/, 'strokes stream like pieces');

  // A note is a stroke with words on it, in the same table: it inherits the
  // visibility rules, the realtime feed, undo and the eraser rather than
  // growing a second copy of all four.
  assert.match(sql, /\btext\s+text,/);
});

// Conditions are the one write a player may make on a piece that is not theirs.
// It is a function and not a policy on purpose: RLS grants whole rows, so a
// policy permissive enough to mark an enemy would also let them drag it away.
test('marking a token is an RPC that writes one column', () => {
  const body = functionText('mark_token');
  assert.ok(body, 'mark_token is missing');
  assert.ok(body.includes('security definer'));
  assert.ok(body.includes('set conditions ='), 'it writes conditions');
  assert.ok(body.includes('set effects ='), 'or effects');
  assert.doesNotMatch(body, /set (x|y|layer|character_id|hp_current) =/, 'and nothing else');
  assert.ok(body.includes('public.runs_scene(token.scene_id)'), 'the GM may mark anywhere in their campaign');
  assert.ok(
    body.includes('public.player_sees_piece(token.scene_id, token.layer, token.hidden_from_players, token.x, token.y)'),
    'a player only marks a piece they are sent',
  );
  assert.ok(body.includes('raise exception'));
  assert.match(sql, /revoke all on function public\.mark_token\(uuid, jsonb\) from public, anon, authenticated/);
});

test('each picture of a scene keeps its own atmosphere and light filter, the scene none', () => {
  assert.match(sql, /image_atmospheres\s+jsonb not null default '\{\}'::jsonb/);
  assert.match(sql, /image_filters\s+jsonb not null default '\{\}'::jsonb/);
  assert.doesNotMatch(sql, /\b(atmosphere|weather)\s+jsonb/);
});

test('the scene-wide weather and atmosphere of an earlier database are dropped, not migrated', () => {
  assert.match(upgradeSql, /alter table if exists public\.map_scenes drop column if exists weather;/);
  assert.match(upgradeSql, /alter table if exists public\.map_scenes drop column if exists atmosphere;/);
  assert.doesNotMatch(upgradeSql, /rename column (weather|atmosphere)\b/);
  assert.doesNotMatch(upgradeSql, /set image_atmospheres/);
  assert.match(upgradeSql, /notify pgrst, 'reload schema'/);
});

test('conditions and effects are marked through the same guard', () => {
  assert.ok(functionText('set_token_conditions').includes("public.mark_token(p_token, jsonb_build_object('activeconditions'"));
  assert.ok(functionText('set_token_effects').includes("public.mark_token(p_token, jsonb_build_object('activeeffects'"));
});

// A player places their own character and plain markers, and may move or remove
// what they placed. `created_by` is what makes that possible without handing
// them the board.
test('players may place and reclaim their own pieces, and nothing else', () => {
  assert.match(sql, /created_by\s+uuid default auth\.uid\(\)/);

  const insert = sql.slice(
    sql.indexOf('create policy map_tokens_insert on'),
    sql.indexOf('create policy map_tokens_delete on'),
  );
  assert.ok(insert.includes('created_by = auth.uid()'), 'a player can only stamp a piece as their own');
  assert.ok(insert.includes("layer <> 'gm'"), 'and never onto the GM layer');
  assert.ok(insert.includes('not hidden_from_players'), 'and never as an explicitly hidden piece');
  assert.ok(insert.includes('owns_character'), 'nor standing for somebody else’s sheet');
  assert.ok(insert.includes('plays_live_scene'), 'and only on the scene actually in play');

  const del = sql.slice(
    sql.indexOf('create policy map_tokens_delete on'),
    sql.indexOf('create policy map_tokens_update on'),
  );
  assert.ok(del.includes('created_by = auth.uid()'));
  assert.ok(del.includes('player_sees_piece'), 'only a piece they are sent');

  const update = policyText('map_tokens_update');
  assert.equal((update.match(/created_by = auth\.uid\(\)/g) || []).length, 2, 'USING and WITH CHECK both');
  assert.equal((update.match(/player_sees_piece/g) || []).length, 2);
});

test('the GM layer is filtered by RLS on select, not by the client', () => {
  const selectPolicy = sql.slice(
    sql.indexOf('create policy map_tokens_select on'),
    sql.indexOf('create policy map_tokens_insert on'),
  );
  assert.ok(selectPolicy.includes('player_sees_piece'), 'the select policy must exclude the GM layer');
  assert.ok(selectPolicy.includes('runs_scene'), '…unless the caller is the campaign GM');
});

test('a player can only update a non-GM token that stands for their own character', () => {
  const start = sql.indexOf('create policy map_tokens_update on');
  // Bounded by the end of the statement rather than by a section heading, so
  // renumbering the file cannot quietly widen this slice.
  const updatePolicy = sql.slice(start, sql.indexOf(';', start));
  // Both halves matter: USING gates the row read, WITH CHECK gates the row
  // written. Without the second, a player could promote a token to layer='gm'
  // or reassign it to another sheet.
  assert.ok(updatePolicy.includes('for update using ('), 'missing USING');
  assert.ok(updatePolicy.includes('with check ('), 'missing WITH CHECK');
  assert.equal((updatePolicy.match(/owns_character\(character_id\)/g) || []).length, 2);
  assert.equal((updatePolicy.match(/player_sees_piece\(scene_id, layer,/g) || []).length, 2);
});

test('only the campaign GM inserts or deletes tokens and scenes', () => {
  for (const policy of ['map_tokens_insert', 'map_tokens_delete', 'map_scenes_insert', 'map_scenes_delete', 'map_scenes_update']) {
    const body = policyText(policy);
    assert.ok(body, `${policy} is missing`);
    assert.ok(/is_campaign_gm\(campaign_id\)|runs_scene\(scene_id\)/.test(body), `${policy} must be GM-gated`);
  }
});

test('map images are a private bucket keyed by the campaign folder', () => {
  assert.match(sql, /insert into storage\.buckets \(id, name, public\)\s*values \('map-images', 'map-images', false\)/);
  for (const policy of ['map_images_select', 'map_images_insert', 'map_images_update', 'map_images_delete']) {
    const body = policyText(policy);
    assert.ok(body, `${policy} is missing`);
    assert.ok(body.includes("bucket_id = 'map-images'"), `${policy} must be scoped to the bucket`);
    // folder_id (01_accounts.sql) reads the folder through uuid_or_null: a raw
    // ::uuid cast on a malformed path would error the request instead of
    // failing the policy.
    assert.ok(body.includes('public.folder_id(name, 1)'), `${policy} must read the campaign folder`);
  }
  assert.ok(policyText('map_images_insert').includes('is_campaign_gm(public.folder_id(name, 1))'), 'the GM uploads maps');
  assert.match(readSupabaseText('01_accounts.sql'), /public\.uuid_or_null\(\(storage\.foldername\(p_name\)\)\[p_level\]\)/);
});

// Without FULL, Realtime has only the primary key of a deleted row, cannot
// evaluate RLS against it, and therefore delivers the delete to nobody: the
// piece disappeared for whoever removed it and stayed put for everyone else.
test('tables whose rows are deleted replicate the whole old row', () => {
  assert.match(sql, /alter table public\.map_tokens replica identity full/);
  assert.match(sql, /alter table public\.map_drawings replica identity full/);
});

test('token and scene changes are published to realtime idempotently', () => {
  for (const table of ['map_tokens', 'map_scenes', 'map_drawings', 'map_token_secrets', 'map_scene_turns', 'campaign_live_scenes']) {
    assert.match(sql, new RegExp(`'${table}'`));
  }
  assert.match(sql, /alter publication supabase_realtime add table public\.%i/);
  assert.match(sql, /if not exists \(\s*select 1 from pg_publication_tables/);
});

// This file is pasted into the SQL editor top to bottom, and a `language sql`
// body is parsed when the function is created. Defining map_scene_campaign
// before its table failed with 'relation "public.map_scenes" does not exist',
// which no amount of shape-checking would have caught.
test('functions that read the new tables are declared after them', () => {
  const table = sql.indexOf('create table if not exists public.map_scenes');
  const helper = sql.indexOf('create or replace function public.map_scene_campaign');
  assert.ok(table > -1 && helper > -1);
  assert.ok(helper > table, 'map_scene_campaign must come after the table it selects from');
  assert.ok(
    sql.indexOf('create or replace function public.map_token_campaign')
      > sql.indexOf('create table if not exists public.map_tokens'),
    'map_token_campaign must come after the tables it joins',
  );

  // Triggers need their function to exist first, for the same reason.
  assert.ok(
    sql.indexOf('create or replace function public.touch_updated_at')
      < sql.indexOf("foreach t in array array["),
    'touch_updated_at must be defined before the triggers that call it',
  );
});

test('policy helpers are security definer and search_path pinned', () => {
  for (const fn of ['is_campaign_gm', 'map_scene_campaign', 'owns_character']) {
    const start = sql.indexOf(`create or replace function public.${fn}(`);
    assert.ok(start > -1, `${fn} is missing`);
    const body = sql.slice(start, start + 400);
    assert.ok(body.includes('security definer'), `${fn} must be security definer`);
    assert.ok(body.includes('set search_path = public'), `${fn} must pin search_path`);
  }
});

test('a scene keeps a list of backgrounds beside the one on show', () => {
  assert.match(sql, /backgrounds\s+jsonb not null default '\[\]'::jsonb/);
});
