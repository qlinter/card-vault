const fs = require("node:fs");
const path = require("node:path");
const { _electron: electron, expect } = require("@playwright/test");
const { signInTestPage } = require("./test-account-helpers");

async function launchTestDesktop({ executable, development, userData, signedInLocale }) {
  const env = { ...process.env, CARD_VAULT_USER_DATA_DIR: userData, CARD_VAULT_ACCEPTANCE_MODE: "1" };
  delete env.ELECTRON_RUN_AS_NODE;
  const logPath = path.join(userData, "logs", "desktop.log");
  const readLog = () => fs.existsSync(logPath) ? fs.readFileSync(logPath, "utf8") : "";
  // A relaunch reuses the same profile. Only this boot's log can signal readiness.
  const offset = readLog().length;
  const startLog = () => readLog().slice(offset);
  const args = development ? [path.resolve(__dirname, "..")] : [];
  const app = await electron.launch({ executablePath: executable, args, env, timeout: 60000 });
  try {
    await expect.poll(() => {
      const log = startLog();
      if (log.includes("Startup failed:")) throw new Error("Desktop reported a startup failure.");
      return log.includes("Desktop app boot completed.");
    }, { timeout: 60000 }).toBe(true);
    const page = await app.firstWindow();
    await page.waitForLoadState("networkidle");
    if (signedInLocale) {
      await signInTestPage(page);
      const url = new URL(page.url()).origin;
      await page.context().addCookies([{ name: "card_vault_ui_locale", value: signedInLocale, url }]);
    }
    return { app, page };
  } catch (error) {
    await app.close().catch(() => {});
    console.error("Isolated startup log", startLog().slice(-1600));
    throw error;
  }
}

module.exports = { launchTestDesktop };
