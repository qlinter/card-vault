const fs = require("node:fs"), path = require("node:path");
const { spawnSync } = require("node:child_process");
const { sha256File } = require("../lib/file-hash");
const { createHash } = require("node:crypto");
const { sourceDirectories, rootModules } = require("./project-sources");

function releasePlan(args) {
  const allowed = new Set(["--package-only", "--from-quality", "--plan"]);
  for (const arg of args) if (!allowed.has(arg)) throw new Error(`Unknown release option: ${arg}`);
  const packageOnly = args.includes("--package-only");
  const fromQuality = args.includes("--from-quality");
  if (packageOnly && fromQuality) throw new Error("Choose one Windows release mode.");
  return {
    mode: packageOnly ? "package-only" : fromQuality ? "from-quality" : "full",
    checks: packageOnly ? "skipped" : fromQuality ? "github" : "required",
    build: "required",
    runtimeTests: packageOnly ? "skipped" : "required",
    artifactVerification: "required"
  };
}

function windowsReleasePaths(root, version) {
  const distDir = path.join(root, "dist");
  return {
    distDir,
    setupPath: path.join(distDir, `card-vault-${version}-setup.exe`),
    zipPath: path.join(distDir, `card-vault-${version}-portable.zip`),
    unpackedDir: path.join(distDir, "win-unpacked"),
    checksumPath: path.join(distDir, "SHA256SUMS.txt"),
    manifestPath: path.join(distDir, `release-${version}.json`)
  };
}

function describeArtifacts(files) {
  return files.map(file => ({
    name: path.basename(file),
    bytes: fs.statSync(file).size,
    sha256: sha256File(file).toUpperCase()
  }));
}

function formatChecksums(artifacts) {
  return artifacts.map(({ sha256, name }) => `${sha256}  ${name}\n`).join("");
}

function verifyInstalledDependencies(root) {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const lock = JSON.parse(fs.readFileSync(path.join(root, "package-lock.json"), "utf8"));
  const versions = {};
  for (const name of Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })) {
    const expected = lock.packages[`node_modules/${name}`]?.version;
    const installedPath = path.join(root, "node_modules", name, "package.json");
    const actual = fs.existsSync(installedPath) ? JSON.parse(fs.readFileSync(installedPath, "utf8")).version : null;
    if (!expected || actual !== expected) throw new Error(`Installed ${name} ${actual || "missing"} differs from lockfile ${expected || "missing"}. Run npm ci before packaging.`);
    versions[name] = actual;
  }
  return versions;
}

function verifiedQualityRun(commit, run) {
  if (!run || run.headSha !== commit || run.status !== "completed" || run.conclusion !== "success") {
    throw new Error("当前提交的 GitHub Quality 检查尚未通过。");
  }
  const job = run.jobs?.find(item => item.name === "release-check");
  if (job?.status !== "completed" || job.conclusion !== "success") {
    throw new Error("GitHub Quality 的 release-check 任务尚未通过。");
  }
  return { headSha: run.headSha, url: run.url, conclusion: run.conclusion };
}

function sourceIdentity(root) {
  const git = args => spawnSync("git", args, { cwd: root, encoding: "utf8", windowsHide: true });
  const head = git(["rev-parse", "HEAD"]), status = git(["status", "--porcelain", "--untracked-files=normal"]);
  const listing = git(["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--",
    ...sourceDirectories, ...rootModules, "public", "build/icon.ico", ".npmrc", ".nvmrc",
    "tools/build-glob", "tsconfig.json", "package.json", "package-lock.json"]);
  const files = listing.status === 0 ? [...new Set(listing.stdout.split("\0").filter(Boolean))].filter(name => fs.existsSync(path.join(root, name)) && fs.statSync(path.join(root, name)).isFile()).sort() : [];
  const hash = createHash("sha256");
  for (const name of files) hash.update(name + "\0" + sha256File(path.join(root, name)) + "\n");
  return { commit: head.status === 0 ? head.stdout.trim() : null, dirty: status.status === 0 ? Boolean(status.stdout.trim()) : null, treeSha256: files.length ? hash.digest("hex") : null, fileCount: files.length };
}

function releaseManifest(root, plan, versions, { signingMode, artifacts, githubQuality }) {
  return { formatVersion: 1, createdAt: new Date().toISOString(), appVersion: JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).version,
    source: sourceIdentity(root), lockfileSha256: sha256File(path.join(root, "package-lock.json")), buildId: fs.readFileSync(path.join(root, ".next", "BUILD_ID"), "utf8").trim(),
    node: process.version, dependencyVersions: versions, mode: plan.mode, signingMode,
    validation: {
      githubQuality,
      sourceChecks: plan.checks === "skipped" ? "skipped" : "passed",
      sourceChecksLocation: plan.checks === "github" ? "github" : plan.checks === "required" ? "local" : null,
      productionBuild: "passed",
      packagedRuntimeTests: plan.runtimeTests === "required" ? "passed" : "skipped",
      artifactVerification: "passed"
    },
    artifacts
  };
}

module.exports = { releasePlan, windowsReleasePaths, describeArtifacts, formatChecksums, verifyInstalledDependencies, verifiedQualityRun, releaseManifest };
