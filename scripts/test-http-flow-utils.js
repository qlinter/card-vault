const fs = require("node:fs");
const net = require("node:net");
const { randomInt } = require("node:crypto");
const { once } = require("node:events");
const path = require("node:path");
const { execFileSync, spawn } = require("node:child_process");
const { accountTestEnvironment, authenticateTestServer } = require("./test-account-helpers");

const rootDir = process.env.CARD_VAULT_TEST_APP_ROOT ? path.resolve(process.env.CARD_VAULT_TEST_APP_ROOT) : path.resolve(__dirname, "..");
const initDbScriptPath = path.join(rootDir, "scripts", "init-db.js");
const nextCliPath = path.join(rootDir, "node_modules", "next", "dist", "bin", "next");

function fileDatabaseUrl(filePath) {
  return `file:${filePath.replace(/\\/g, "/")}`;
}

// OS-assigned ports can land on Fetch's restricted list on Windows.
async function listenTestServer(server, startPort) {
  for (let attempt = 0; ; attempt++) {
    const port = startPort ? startPort + attempt : randomInt(20000, 45000);
    try {
      server.listen(port, "127.0.0.1");
      await once(server, "listening");
      return port;
    } catch (error) {
      if (attempt >= 32 || !["EADDRINUSE", "EACCES"].includes(error.code)) throw error;
    }
  }
}

async function findAvailablePort(startPort) {
  const server = net.createServer();
  const port = await listenTestServer(server, startPort);
  await new Promise(resolve => server.close(resolve));
  return port;
}

function initializeTestDatabase(env) {
  execFileSync(process.execPath, [initDbScriptPath], { cwd: rootDir, env, stdio: "pipe" });
}

function startTestServer(port, env, output) {
  const serverProcess = spawn(
    process.execPath,
    [nextCliPath, "start", "--hostname", "127.0.0.1", "--port", String(port)],
    { cwd: rootDir, env: accountTestEnvironment(env), windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }
  );
  serverProcess.stdout.on("data", (chunk) => output.push(chunk.toString()));
  serverProcess.stderr.on("data", (chunk) => output.push(chunk.toString()));
  return serverProcess;
}

async function waitForServer(baseUrl, output, serverProcess, label) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (serverProcess.exitCode !== null) {
      throw new Error(`${label} server exited with code ${serverProcess.exitCode}.\n${output.join("")}`);
    }
    try {
      const response = await fetch(`${baseUrl}/api/health`);
      if (response.ok) { await authenticateTestServer(baseUrl); return; }
    } catch (error) {
      if (error.message?.startsWith("Account fixture")) throw error;
      // The server may still be starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for the ${label.toLowerCase()} server.\n${output.join("")}`);
}

async function fetchTestServer(url, options = {}) {
  // Synchronous SQLite fixtures can block the client past the server's idle
  // timeout. Avoid reusing a socket whose close event has not been processed.
  const headers = new Headers(options.headers);
  headers.set("Connection", "close");
  try {
    return await fetch(url, { ...options, headers });
  } catch (error) {
    // Never retry writes: the server may already have committed the request.
    throw new Error(`${options.method || "GET"} ${url} failed`, { cause: error });
  }
}

async function fetchPage(baseUrl, route) {
  const response = await fetch(`${baseUrl}${route}`);
  const html = await response.text();
  if (!response.ok) {
    throw new Error(`${route} returned HTTP ${response.status}.\n${html.slice(0, 500)}`);
  }
  return html;
}

function decodeHtmlAttribute(value = "") {
  return value.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&");
}

// Bind both the Server Action reference and the optimistic version to the same form.
function appendActionFields(formData, html, marker = 'name="playerName"') {
  const form = html.match(/<form\b[\s\S]*?<\/form>/g)?.find(candidate => candidate.includes(marker));
  if (!form) throw new Error('Missing action form: ' + marker);
  const fields = form.matchAll(/<input type="hidden" name="(\$ACTION_[^"]+)"(?: value="([^"]*)")?\/>/g);
  let found = false;
  for (const [, name, value] of fields) {
    found = true;
    formData.append(name, decodeHtmlAttribute(value));
  }
  if (!found) throw new Error('Missing Server Action reference: ' + marker);
  const version = form.match(/name="editVersion" value="([^"]*)"/);
  if (version) formData.set("editVersion", decodeHtmlAttribute(version[1]));
}

function stopServer(serverProcess) {
  if (!serverProcess || serverProcess.killed) return;
  try {
    serverProcess.kill();
  } catch {
    // The server may already have exited.
  }
  try {
    if (process.platform === "win32") {
      execFileSync("taskkill.exe", ["/pid", String(serverProcess.pid), "/t", "/f"], {
        stdio: "ignore",
        timeout: 3000
      });
    }
  } catch {
    // The child process tree may already have exited.
  }
}

async function removeTempRoot(tempRoot) {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    try {
      fs.rmSync(tempRoot, { recursive: true, force: true });
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
  console.warn(`Unable to remove temporary E2E directory: ${tempRoot}`);
}

module.exports = {
  appendActionFields,
  fetchPage,
  fetchTestServer,
  fileDatabaseUrl,
  findAvailablePort,
  listenTestServer,
  initializeTestDatabase,
  removeTempRoot,
  startTestServer,
  stopServer,
  waitForServer
};
