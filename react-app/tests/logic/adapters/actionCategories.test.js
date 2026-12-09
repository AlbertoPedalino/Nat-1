import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { createAdapterRegistry, installAdapters } from '../../../src/adapters/registry.js';
import { ACTION_CATEGORIES } from '../../../src/shared/character/sheet/actionCategories.js';

// The sheet drops a card whose `cat` it does not know, with no error, so a
// typo in one adapter hides that feature. Every card must file under one of
// the shared categories.

const ADAPTERS = fileURLToPath(new URL('../../../src/adapters/', import.meta.url));

async function adapterFiles(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await adapterFiles(full));
    else if (entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}

test('every adapter action card files under a known category', async () => {
  const registry = createAdapterRegistry();
  const cards = [];
  Object.keys(registry).filter((name) => /^register\w*SheetActions$/.test(name)).forEach((name) => {
    const original = registry[name].bind(registry);
    registry[name] = (...args) => {
      args.filter(Array.isArray).flat().forEach((card) => { if (card) cards.push(card); });
      return original(...args);
    };
  });

  const files = [];
  for (const folder of ['classes', 'feats', 'species', 'items']) {
    files.push(...await adapterFiles(path.join(ADAPTERS, folder)));
  }
  const modules = await Promise.all(files.map((file) => import(pathToFileURL(file).href)));
  installAdapters(modules.map((mod) => mod.default).filter(Boolean), registry);

  assert.ok(cards.length > 100, 'the sweep found the adapter cards');
  const unknown = cards
    .filter((card) => !ACTION_CATEGORIES.includes(card.cat))
    .map((card) => `${card.name}: ${card.cat}`);
  assert.deepEqual(unknown, []);
});
