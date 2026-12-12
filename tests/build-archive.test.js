const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createRequire } = require("node:module");

test("builder tar archives support file extraction and filtered node-gyp streams", async t => {
  const builder = createRequire(require.resolve("app-builder-lib/package.json"))("tar");
  const gyp = createRequire(require.resolve("node-gyp/package.json"))("tar");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cv-build-archive-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = path.join(root, "source");
  const file = path.join(root, "headers.tar.gz");
  fs.mkdirSync(source);
  fs.writeFileSync(path.join(source, "node.h"), "fixture");
  fs.writeFileSync(path.join(source, "other.txt"), "other");
  await builder.create({ cwd: source, file, prefix: "headers", portable: true, gzip: true }, ["."]);

  const out = path.join(root, "full");
  const filtered = path.join(root, "filtered");
  fs.mkdirSync(out);
  fs.mkdirSync(filtered);
  await builder.extract({ file, cwd: out, strip: 1 });
  await gyp.extract({
    input: fs.createReadStream(file),
    cwd: filtered, strip: 1, filter: name => name.endsWith(".h")
  });
  assert.deepEqual(fs.readdirSync(out).sort(), ["node.h", "other.txt"]);
  assert.deepEqual(fs.readdirSync(filtered), ["node.h"]);
  assert.equal(fs.readFileSync(path.join(filtered, "node.h"), "utf8"), "fixture");
});
