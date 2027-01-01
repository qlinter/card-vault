import { expect, test } from '@playwright/test';

for (const locale of ['zh', 'en']) test(`backup status waits for a successful read and updates after first backup (${locale})`, async ({ page, context, baseURL }) => {
  if (locale === 'en') await context.addCookies([{ name: 'card_vault_ui_locale', value: 'en', url: baseURL }]);
  await page.addInitScript(() => {
    let loaded = false, lastBackup = null;
    window.cardVaultDesktop = {
      onStorageProgress: () => () => {},
      getBackupSettings: async () => loaded ? { path: 'D:\\Backups', lastBackup } : new Promise(resolve => {
        window.resolveBackupSettings = () => { loaded = true; resolve({ path: 'D:\\Backups', lastBackup }); };
      }),
      verifyBackup: async () => {
        const verified = !lastBackup.checkedAt;
        const checkedAt = new Date().toISOString();
        lastBackup = { ...lastBackup, verified, checkedAt, available:verified };
        return { verified, checkedAt, sourcePath: "First copy" };
      },
      backupDataFolder: async () => {
        lastBackup = { createdAt: new Date().toISOString(), bytes: 1048576, imageCount: 3, available: true };
        return { backupRoot: 'D:\\Backups', backupPath: 'D:\\Backups\\first' };
      }
    };
  });
  await page.goto('/settings#data-settings');
  const backup = page.locator('.backup-settings');
  await expect.poll(() => page.evaluate(() => typeof window.resolveBackupSettings)).toBe('function');
  await expect(backup.getByRole('status')).toHaveCount(0);
  await page.evaluate(() => window.resolveBackupSettings());
  const empty = locale === 'en' ? 'This collection has no successful backup yet.' : '当前收藏库尚无成功备份记录。';
  await expect(backup.getByRole('status')).toHaveText(empty);
  await backup.getByRole('button', { name: locale === 'en' ? 'Create Backup' : '一键备份', exact: true }).click();
  await expect(backup.getByRole('status')).not.toContainText(empty);
  await expect(backup.getByRole('status')).toContainText(locale === 'en' ? '3 images' : '3 张图片');
  await expect(backup.getByRole('status')).toContainText(locale === 'en' ? 'Integrity' : '完整性校验');
  await page.locator("#data-maintenance > summary").click();
  const verify = page.getByRole("button", {name: locale === "en" ? "Verify This Backup" : "复检此备份"});
  await verify.click();
  await expect(backup.getByRole("status")).toContainText(locale === "en" ? "Last check passed" : "最近复检通过");
  await verify.click();
  await expect(backup.getByRole("status")).toContainText(locale === "en" ? "Last check failed" : "最近复检未通过");
  await expect(backup.getByRole("status")).toContainText(locale === "en" ? "backup is unavailable" : "备份文件当前不可用");
});

for (const mode of ['unavailable', 'failed']) test(`backup does not claim an empty history when settings are ${mode}`, async ({ page }) => {
  if (mode === 'failed') await page.addInitScript(() => {
    window.cardVaultDesktop = { onStorageProgress: () => () => {}, getBackupSettings: async () => { throw new Error('read failed'); } };
  });
  await page.goto('/settings#data-settings');
  const backup = page.locator('.backup-settings');
  await expect(backup).toContainText(mode === 'failed' ? '读取备份路径失败。' : '请在 Windows 桌面端备份或恢复收藏库。');
  await expect(backup.getByRole('status')).toHaveCount(0);
  await expect(backup).not.toContainText('当前收藏库尚无成功备份记录');
});

test("backup settings retry restores the correct status after a read failure", async ({ page }) => {
  await page.addInitScript(() => {
    let attempts = 0;
    window.cardVaultDesktop = {
      onStorageProgress: () => () => {},
      getBackupSettings: async () => {
        if (!attempts++) throw new Error("offline");
        return { path: "D:\\Backups", lastBackup: null };
      }
    };
  });
  await page.goto("/settings#data-settings");
  const section = page.locator(".backup-settings");
  await expect(section.getByRole("alert")).toBeVisible();
  await section.getByRole("button", { name: "重试" }).click();
  await expect(section.getByRole("status")).toHaveText("当前收藏库尚无成功备份记录。");
  await expect(section.getByRole("alert")).toHaveCount(0);
});
