import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { renderDevPage } from '../server/dev.js';

const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');

test('development page identifies itself above navigation without changing the production page', () => {
  const dev = renderDevPage(html);
  assert.match(dev, /class="topbar dev-topbar"/);
  assert.match(dev, /class="dev-banner" role="note"/);
  assert.match(dev, /DEV SERVER/);
  assert.ok(dev.indexOf('dev-banner') < dev.indexOf('<nav'));
  assert.ok(dev.includes('<script type="module" src="/app.js"></script>'));
  assert.doesNotMatch(html, /dev-banner|DEV SERVER|dev-topbar/);
  assert.equal(fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8'), html);
});

