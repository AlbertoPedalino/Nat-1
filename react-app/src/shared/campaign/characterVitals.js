// What campaign characters' stored sheets derive: base maximum hit points and
// Armor Class.
//
// Neither is stored on a sheet: max HP is derived from hit dice, Constitution,
// level, class and species features, feats and items; AC from armour, shield,
// abilities and the same features. Character digests carry everything else a
// table needs and a hash of these inputs (`hpBasis`, which leaves out only the
// vitals and trackers that feed neither); this derives both from the full
// sheet: runtime adapters first, then the rules. The base maximum (before
// `maxHPBonus`) is also what a health command starts from
// (`commandCharacterVitals`), which reads a sheet only when its caller does
// not have one.
//
// The heavy imports are dynamic on purpose: `shared/` is imported by node tests
// and by pages that must not pull the adapter barrel into their bundle. Nothing
// is loaded until a consumer actually needs a maximum.

async function deriveFromSheets(rows, withArmorClass) {
  const out = new Map();
  const list = (rows || []).filter((row) => row?.id && row.data && typeof row.data === 'object');
  if (!list.length) return out;
  const [{ ensureSheetRuntimeAdapters }, { computeMaxHp }, armor] = await Promise.all([
    import('../character/sheet/sheetRuntimeAdapters.js'),
    import('../character/combat/hp.js'),
    withArmorClass ? import('../character/combat/ac.js') : null,
  ]);
  await ensureSheetRuntimeAdapters(list.map((row) => row.data));
  for (const row of list) {
    out.set(String(row.id), {
      baseMax: derive(() => Math.max(1, Math.round(computeMaxHp(row.data)))),
      armorClass: armor ? derive(() => armor.sheetArmorClass(row.data).value) : null,
    });
  }
  return out;
}

// A sheet the rules cannot read keeps its figure hidden rather than wrong.
function derive(compute) {
  try {
    const value = Number(compute());
    return Number.isFinite(value) ? value : null;
  } catch (_) {
    return null;
  }
}

// Base max HP per character id; a sheet the rules cannot read is left out.
export async function readBaseMaxHp(rows) {
  const out = new Map();
  for (const [id, { baseMax }] of await deriveFromSheets(rows, false)) {
    if (baseMax != null) out.set(id, baseMax);
  }
  return out;
}

// `{ baseMax, armorClass }` per character id, either null when the rules
// cannot read it.
export function readSheetCombatStats(rows) {
  return deriveFromSheets(rows, true);
}
