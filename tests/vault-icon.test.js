const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { renderIcons, sizes } = require("../scripts/make-icon");
const { build } = require("../package.json");

test("the app, desktop window and both NSIS entry points share a multiscale VaultMark", async () => {
  const rendered = await renderIcons();
  const icon = fs.readFileSync(path.join(__dirname, "..", build.win.icon));
  assert.equal(build.nsis.installerIcon, build.win.icon);
  assert.equal(build.nsis.uninstallerIcon, build.win.icon);
  assert.ok(icon.equals(rendered["icon.ico"]), "Regenerate the desktop icon using npm run make:icon");
  assert.ok(fs.readFileSync(path.join(__dirname, "../build/icon.png")).equals(rendered["icon.png"]));
  assert.equal(icon.readUInt16LE(4), sizes.length);
  for (const [i, size] of sizes.entries()) {
    const dir = 6 + i * 16;
    assert.equal(icon[dir] || 256, size);
    assert.equal(icon[dir + 1] || 256, size);
    assert.equal(icon.readUInt16LE(dir + 6), 32);
    const pixels = icon.readUInt32LE(dir + 12) + 40;
    assert.equal(icon[pixels + 3], 0);
    // ICO uses bottom-up BGRA. Sample the two strokes and the open counter of the C.
    const center = x => pixels + 4 * (size * Math.floor(size / 2) + Math.floor(size * x));
    assert.equal(icon.readUInt32LE(center(0.16)), 0xff13141d, "black C at " + size);
    assert.equal(icon.readUInt32LE(center(0.73)), 0xff2446f5, "blue V at " + size);
    assert.ok(icon[center(0.36) + 3] < 5, "transparent gap at " + size);
    for (let p = pixels; p < pixels + size * size * 4; p += 4) {
      if (icon[p + 3] > 32) assert.ok(icon[p + 2] < 128, "no white outline at " + size);
    }
  }
});
