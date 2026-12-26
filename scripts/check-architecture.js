const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { builtinModules } = require("node:module");
const ts = require("typescript");

const root = path.resolve(__dirname, "..");
const { projectSources } = require("./project-sources");
const files = projectSources(root).filter(name => /\.(?:tsx?|[cm]?js)$/.test(name) && !name.endsWith(".d.ts"));
const sources = new Map(files.map(file => [file, fs.readFileSync(path.join(root, file), "utf8")]));
const nodeModules = new Set(builtinModules.map(name => name.replace(/^node:/, "")));
const directives = new Map();

function specifiers(ast) {
  const imports = new Set();
  function visit(node) {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) imports.add(node.moduleSpecifier.text);
    if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || node.expression.getText(ast) === "require")) {
      if (node.arguments[0] && ts.isStringLiteral(node.arguments[0])) imports.add(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  return [...imports];
}

function resolve(file, specifier) {
  const base = specifier.startsWith("@/") ? specifier.slice(2)
    : specifier.startsWith(".") ? path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier)) : null;
  if (!base) return null;
  const extensions = [".ts", ".tsx", ".js", ".mjs", ".cjs"];
  return [base, ...extensions.map(extension => `${base}${extension}`), ...extensions.map(extension => `${base}/index${extension}`)]
    .find(candidate => sources.has(candidate)) ?? null;
}

const graph = new Map();
for (const [file, source] of sources) {
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const prologue = new Set();
  for (const statement of ast.statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) break;
    prologue.add(statement.expression.text);
  }
  directives.set(file, prologue);
  const imports = specifiers(ast);
  for (const specifier of imports.filter(value => value.startsWith(".") || value.startsWith("@/"))) {
    const base = specifier.startsWith("@/") ? specifier.slice(2) : path.posix.join(path.posix.dirname(file), specifier);
    assert.ok(resolve(file, specifier) || [base, `${base}.json`, `${base}.d.ts`].some(candidate => fs.existsSync(path.join(root, candidate))),
      `Missing local dependency: ${file} -> ${specifier}`);
  }
  graph.set(file, imports.map(specifier => resolve(file, specifier)).filter(Boolean));
}

const complete = new Set();
function checkCycles(file, stack = []) {
  assert.ok(!stack.includes(file), `Source dependency cycle: ${[...stack, file].join(" -> ")}`);
  if (complete.has(file)) return;
  for (const dependency of graph.get(file)) checkCycles(dependency, [...stack, file]);
  complete.add(file);
}
for (const file of files) checkCycles(file);

const checkedClientFiles = new Set();
function checkClientBoundary(file, stack = []) {
  // Next.js turns server-action imports into references; their implementation stays on the server.
  if (directives.get(file).has("use server") || checkedClientFiles.has(file)) return;
  checkedClientFiles.add(file);
  // Only client-reachable files need transpilation to remove type-only dependencies.
  const emitted = ts.transpileModule(sources.get(file), {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.Preserve }
  }).outputText;
  const runtime = ts.createSourceFile(file, emitted, ts.ScriptTarget.Latest, true);
  for (const specifier of specifiers(runtime)) {
    assert.ok(!nodeModules.has(specifier.replace(/^node:/, "")) && specifier !== "@prisma/client" && specifier !== "server-only",
      `Server dependency in client code: ${[...stack, file, specifier].join(" -> ")}`);
    const dependency = resolve(file, specifier);
    if (dependency) checkClientBoundary(dependency, [...stack, file]);
  }
}
for (const file of files) if (directives.get(file).has("use client")) checkClientBoundary(file);

process.stdout.write(`Architecture check passed: ${files.length} source files, no dependency cycles; ${checkedClientFiles.size} client-reachable modules respect the server boundary.\n`);
