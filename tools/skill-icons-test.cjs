const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
global.wx = {};
const RZ = require('../miniprogram/engine/rz-bundle.js');
const MPUI = require('../miniprogram/utils/mp-ui.js');
const expected = new Set();
let total = 0;
for (const [i, char] of RZ.ROSTER.entries()) {
  const selection = MPUI.buildSel(RZ, i, 1);
  const skills = char.skills.concat([char.ult]);
  assert.equal(skills.length, 4);
  for (let n = 0; n < skills.length; n++) {
    const name = 'skill_' + skills[n].id + '.webp';
    const rel = 'assets/' + name;
    assert(!expected.has(name), 'duplicate skill ID: ' + name);
    expected.add(name);
    assert.equal(selection.skills[n].iconPath, '/' + rel);
    const web = fs.readFileSync(path.join(root, rel));
    const mp = fs.readFileSync(path.join(root, 'miniprogram', rel));
    assert(web.equals(mp), 'Web and WeChat differ: ' + name);
    assert.equal(web.toString('ascii', 0, 4), 'RIFF');
    assert.equal(web.toString('ascii', 8, 12), 'WEBP');
    total += web.length;
  }
}
assert.equal(expected.size, 32);
assert(total <= 115 * 1024, 'Skill icons exceed WeChat budget: ' + total);
console.log('PASS: 32 skill IDs, Web/WeChat bytes and UI paths; ' + (total / 1024).toFixed(1) + ' KiB');
