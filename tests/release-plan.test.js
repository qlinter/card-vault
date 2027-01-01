const assert = require("node:assert/strict"), test = require("node:test"), fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { releasePlan, windowsReleasePaths, describeArtifacts, formatChecksums, verifyInstalledDependencies, verifiedQualityRun } = require("../scripts/release-plan");
test("release defaults to all checks; package-only always keeps build and artifact verification", () => {
  assert.equal(releasePlan([]).checks, "required");
  assert.deepEqual(releasePlan(["--package-only", "--plan"]), { mode: "package-only", checks: "skipped", build: "required", runtimeTests: "skipped", artifactVerification: "required" });
  assert.deepEqual(releasePlan(["--from-quality"]), {
    mode: "from-quality", checks: "github", build: "required", runtimeTests: "required", artifactVerification: "required"
  });
  assert.throws(() => releasePlan(["--from-quality", "--package-only"]), /one Windows release mode/);
  assert.throws(() => releasePlan(["--skip-everything"]), /Unknown release option/);
});
test("only completed, successful Quality runs for the exact commit qualify for packaging", () => {
  const job = { name: "release-check", status: "completed", conclusion: "success" };
  const run = { jobs: [job], headSha: "current", url: "https://example.invalid/run", status: "completed", conclusion: "success" };
  for (const other of [undefined, { ...run, headSha: "previous" }, { ...run, status: "in_progress" },
    { ...run, conclusion: "failure" }, { ...run, conclusion: "cancelled" }]) {
    assert.throws(() => verifiedQualityRun("current", other), /GitHub Quality/);
  }
  for (const jobs of [undefined, [], [{ ...job, name: "unrelated" }], [{ ...job, conclusion: "skipped" }],
    [{ ...job, status: "in_progress" }], [{ ...job, conclusion: "failure" }]]) {
    assert.throws(() => verifiedQualityRun("current", { ...run, jobs }), /release-check/);
  }
  assert.deepEqual(verifiedQualityRun("current", run), {
    headSha: "current", url: run.url, conclusion: "success"
  });
});

test("Windows installers and portable archives share versioned filenames and SHA-256 records", t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "card-vault-artifacts-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const { distDir, setupPath, zipPath, manifestPath } = windowsReleasePaths(root, "1.2.3");
  assert.equal(manifestPath, path.join(root, "dist", "release-1.2.3.json"));
  fs.mkdirSync(distDir);
  fs.writeFileSync(setupPath, "abc");
  fs.writeFileSync(zipPath, "test");
  const artifacts = describeArtifacts([setupPath, zipPath]);
  assert.deepEqual(artifacts.map(a => a.bytes), [3, 4]);
  assert.equal(formatChecksums(artifacts),
    "BA7816BF8F01CFEA414140DE5DAE2223B00361A396177A9CB410FF61F20015AD  card-vault-1.2.3-setup.exe\n" +
    "9F86D081884C7D659A2FEAA0C55AD015A3BF4F1B2B0B822CD15D6C15B0F00A08  card-vault-1.2.3-portable.zip\n");
});

test("packaging rejects installed dependencies that do not match the lockfile", t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "card-vault-release-plan-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ dependencies: { example: "1.0.0" } }));
  fs.writeFileSync(path.join(root, "package-lock.json"), JSON.stringify({ packages: { "node_modules/example": { version: "1.0.0" } } }));
  assert.throws(() => verifyInstalledDependencies(root), /npm ci/);
  fs.mkdirSync(path.join(root, "node_modules", "example"), { recursive: true });
  fs.writeFileSync(path.join(root, "node_modules", "example", "package.json"), '{"version":"1.0.0"}');
  assert.deepEqual(verifyInstalledDependencies(root), { example: "1.0.0" });
  fs.writeFileSync(path.join(root, "node_modules", "example", "package.json"), '{"version":"2.0.0"}');
  assert.throws(() => verifyInstalledDependencies(root), /differs from lockfile/);
});
