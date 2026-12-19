const fs = require("node:fs");
const { runWithPausedLocalServer } = require("../local-server-lifecycle");
const { createStorageWorkerBridge } = require("./storage-worker-bridge");
const { createTrustedIpcRegistrar } = require("./security");

function registerStorageIpc({ ipcMain, app, dialog, shell, storage, runtime, logger }) {
  const { sendStorageProgress, runStorageWorker, withStorageOperation, cancelInspection } = createStorageWorkerBridge({ app, runtime, storage, logger });
  const trustedHandle = createTrustedIpcRegistrar(ipcMain, () => runtime.getServerUrl(), event => runtime.requireAccount(event));

  trustedHandle("card-vault:choose-storage-directory", async (event) => {
    try {
      const result = await dialog.showOpenDialog({ title: "选择卡牌资料存储路径", properties: ["openDirectory", "createDirectory"], defaultPath: storage.getDataDir() });
      await runtime.requireAccount(event);
      if (result.canceled || result.filePaths.length === 0) { logger.appendLog("desktop.log", "Storage path change cancelled."); return { cancelled: true, changed: false, path: storage.getDataDir() }; }
      return await withStorageOperation(event, "migrate", async (sender) => {
        let serverWasStopped = false;
        try {
          sendStorageProgress(sender, "migrate", { percent: 1, message: "正在停止本地数据服务..." });
          const child = runtime.stopServer(); serverWasStopped = true; await runtime.waitForProcessExit(child); await runtime.waitForAvailablePort(runtime.getServerPort());
          const migration = await runStorageWorker(sender, "migrate", { selectedPath: result.filePaths[0] }, { start: 5, end: 100 });
          if (!migration.changed) { logger.appendLog("desktop.log", `Storage path unchanged: ${migration.currentPath}`); sendStorageProgress(sender, "migrate", { percent: 96, message: "正在恢复本地数据服务..." }); await runtime.resumeLocalServer(); serverWasStopped = false; return { cancelled: false, changed: false, path: migration.currentPath }; }
          logger.appendLog("desktop.log", `Storage path updated to: ${migration.currentPath}`); setTimeout(() => { app.relaunch(); app.quit(); }, 300); return { cancelled: false, changed: true, path: migration.currentPath };
        } catch (error) {
          if (serverWasStopped) { try { await runtime.resumeLocalServer(); } catch (resumeError) { logger.appendLog("desktop.log", `Failed to resume local service after storage migration error: ${resumeError instanceof Error ? resumeError.message : "Unknown server resume error."}`); setTimeout(() => { app.relaunch(); app.quit(); }, 300); } }
          throw error;
        }
      });
    } catch (error) { logger.appendLog("desktop.log", `Storage path update failed: ${error instanceof Error ? error.message : "Unknown storage path error."}`); throw error; }
  });

  async function chooseBackup(event, sender, operation) {
    const restore = operation === "restore";
    const selected = await dialog.showOpenDialog({
      title: restore ? "选择要恢复的数据备份文件夹" : "选择要复检的备份文件夹",
      properties: ["openDirectory"], defaultPath: storage.getBackupDir()
    });
    await runtime.requireAccount(event);
    if (selected.canceled || !selected.filePaths.length) return null;
    const copies = await runStorageWorker(sender, "backupChoices", { selectedPath: selected.filePaths[0] });
    if (!copies.length) throw new Error("未找到完整备份，请选择备份日期目录或其中的 data 子目录。");
    if (copies.length === 1) return copies[0].path;
    for (let i = 0; ; i = (i + 1) % copies.length) {
      await runtime.requireAccount(event);
      const copy = copies[i];
      const choice = await dialog.showMessageBox({
        type: "question", title: "选择备份", message: `第 ${i + 1} / ${copies.length} 份 · ${new Date(copy.createdAt).toLocaleString()}`,
        detail: `卡牌 ${copy.cards ?? "—"} 张 · 卡图 ${copy.images ?? "—"} 张\n${copy.path}`,
        buttons: ["取消", "下一份", "选择这份"], cancelId: 0, defaultId: 0, noLink: true
      });
      await runtime.requireAccount(event);
      if (choice.response === 2) return copy.path;
      if (choice.response !== 1) return null;
    }
  }

  trustedHandle("card-vault:get-backup-settings", event => runStorageWorker(event.sender, "backupStatus"));
  trustedHandle("card-vault:cancel-inspection", event => cancelInspection(event.sender));
  trustedHandle("card-vault:verify-backup", (event, choose) => withStorageOperation(event, "verifyBackup", async sender => {
    const sourcePath = choose === true ? await chooseBackup(event, sender, "verifyBackup") : undefined;
    if (sourcePath === null) return { cancelled: true };
    return runStorageWorker(sender, "verifyBackup", { sourcePath });
  }));
  trustedHandle("card-vault:check-all-media", event => withStorageOperation(event, "fullHealth", sender =>
    runStorageWorker(sender, "fullHealth")
  ));
  trustedHandle("card-vault:choose-backup-directory", async (event) => {
    try {
      const result = await dialog.showOpenDialog({ title: "选择备份保存路径", properties: ["openDirectory", "createDirectory"], defaultPath: storage.getBackupDir() });
      await runtime.requireAccount(event);
      if (result.canceled || result.filePaths.length === 0) { logger.appendLog("desktop.log", "Backup path change cancelled."); return { cancelled: true, path: storage.getBackupDir() }; }
      const backup = storage.chooseBackupDir(result.filePaths[0]); logger.appendLog("desktop.log", `Backup path updated to: ${backup.path}`); return { cancelled: false, path: backup.path };
    } catch (error) { logger.appendLog("desktop.log", `Backup path update failed: ${error instanceof Error ? error.message : "Unknown backup path error."}`); throw error; }
  });
  trustedHandle("card-vault:backup-data-folder", async (event) => withStorageOperation(event, "backup", async (sender) => {
    sendStorageProgress(sender, "backup", { percent: 1, message: "正在暂停数据写入，准备一致性备份..." });
    try {
      const result = await runWithPausedLocalServer(runtime, () => runStorageWorker(sender, "backup", {}, { start: 5, end: 90 }), {
        beforeResume: () => sendStorageProgress(sender, "backup", { percent: 95, message: "备份已验证，正在恢复数据服务..." })
      });
      logger.appendLog("desktop.log", `Data folder backup created: ${result.backupPath}`);
      return result;
    } catch (error) {
      logger.appendLog("desktop.log", `Data folder backup failed: ${error instanceof Error ? error.message : "Unknown backup error."}`);
      throw error;
    }
  }));
  trustedHandle("card-vault:check-data-health", async (event) => withStorageOperation(event, "health", async (sender) => { try { const result = await runStorageWorker(sender, "health", { includeStudio: true }); logger.appendLog("desktop.log", `Data health check completed: ${result.ok ? "ok" : "issues found"}.`); return result; } catch (error) { logger.appendLog("desktop.log", `Data health check failed: ${error instanceof Error ? error.message : "Unknown data health error."}`); throw error; } }));
  trustedHandle("card-vault:show-orphan-file-in-folder", async (event, file) => {
    try {
      const result = await withStorageOperation(event, "reveal", (sender) => runStorageWorker(sender, "resolveOrphan", { file }, { start: 0, end: 100 }, "reveal"));
      if (!result.path || !fs.existsSync(result.path)) throw new Error("该文件已不在当前未引用文件列表中，请重新检查数据健康。");
      shell.showItemInFolder(result.path); logger.appendLog("desktop.log", `Revealed orphan file in folder: ${result.path}`); return { path: result.path };
    } catch (error) { logger.appendLog("desktop.log", `Failed to reveal orphan file: ${error instanceof Error ? error.message : "Unknown orphan file reveal error."}`); throw error; }
  });
  trustedHandle("card-vault:clean-orphan-files", async (event) => withStorageOperation(event, "cleanup", async (sender) => {
    try {
      const health = await runStorageWorker(sender, "health", {}, { start: 0, end: 35 }, "cleanup");
      if (!health.ok) throw new Error("数据健康检查未通过，暂时不能清理未引用文件。");
      if (health.orphanFiles.length === 0) return { cancelled: false, deletedFiles: [], failedFiles: [], health };
      const visibleFiles = health.orphanFiles.slice(0, 20).map((file) => file.path); const remainingCount = health.orphanFiles.length - visibleFiles.length;
      const detail = ["即将移出以下未被数据库引用的文件：", "", ...visibleFiles, ...(remainingCount > 0 ? [`……以及另外 ${remainingCount} 个文件`] : []), "", "文件会保留在数据目录的 .recovery 文件夹。清理时会暂停数据服务并重新核对引用，完成后自动恢复连接。"].join("\n");
      await runtime.requireAccount(event);
      const confirmation = await dialog.showMessageBox({ type: "warning", title: "确认清理未引用文件", message: `确定清理 ${health.orphanFiles.length} 个未引用文件吗？`, detail, buttons: ["取消", `清理 ${health.orphanFiles.length} 个文件`], defaultId: 0, cancelId: 0, noLink: true });
      await runtime.requireAccount(event);
      if (confirmation.response !== 1) return { cancelled: true, deletedFiles: [], failedFiles: [], health };
      sendStorageProgress(sender, "cleanup", { percent: 38, message: "已确认清理，正在进行删除前复核..." });
      const result = await runWithPausedLocalServer(runtime, () => runStorageWorker(sender, "cleanup", {}, { start: 40, end: 90 })); logger.appendLog("desktop.log", `Orphan cleanup completed: ${result.deletedFiles.length} retained in recovery, ${result.failedFiles.length} failed.`); return { cancelled: false, ...result };
    } catch (error) { logger.appendLog("desktop.log", `Orphan cleanup failed: ${error instanceof Error ? error.message : "Unknown orphan cleanup error."}`); throw error; }
  }));
  trustedHandle("card-vault:restore-data-folder", async (event) => withStorageOperation(event, "restore", async (sender) => {
    try {
      sendStorageProgress(sender, "restore", { percent: 1, message: "请选择要恢复的备份文件夹..." });
      const selectedPath = await chooseBackup(event, sender, "restore");
      if (!selectedPath) return { cancelled: true };
      const preflight = await runStorageWorker(sender, "restorePreflight", { selectedPath }, { start: 3, end: 30 }, "restore");
      if (!preflight.verified) throw new Error(preflight.problem || "备份未通过复检，未恢复。");
      sendStorageProgress(sender, "restore", { percent: 31, message: "备份检查完成，等待恢复确认..." });
      await runtime.requireAccount(event);
      const confirmation = await dialog.showMessageBox({ type: "warning", title: "确认恢复备份", message: "恢复将替换当前数据目录。程序会先自动备份当前数据，恢复期间本地数据服务会短暂停止。", detail: `恢复来源：${preflight.sourcePath}\n卡牌 ${preflight.health.counts.cards} 张 · 卡图 ${preflight.health.counts.images} 张`, buttons: ["取消", "开始恢复"], defaultId: 0, cancelId: 0, noLink: true });
      await runtime.requireAccount(event);
      if (confirmation.response !== 1) return { cancelled: true };
      sendStorageProgress(sender, "restore", { percent: 34, message: "正在暂停本地数据服务..." });
      const result = await runWithPausedLocalServer(
        runtime,
        () => runStorageWorker(sender, "restore", { sourcePath: preflight.sourcePath }, { start: 38, end: 88 }),
        {
          beforeResume: () => sendStorageProgress(sender, "restore", { percent: 90, message: "数据恢复完成，正在重新连接本地服务..." }),
          afterResume: () => sendStorageProgress(sender, "restore", { percent: 99, message: "本地服务已恢复，正在刷新页面..." }),
          beforeRecovery: () => sendStorageProgress(sender, "restore", { percent: 90, message: "恢复未完成，正在重新连接原数据..." }),
          afterRecovery: () => sendStorageProgress(sender, "restore", { percent: 99, message: "原数据服务已恢复。" })
        }
      );
      logger.appendLog("desktop.log", `Data restored in place from: ${result.restoredFrom}`);
      return { cancelled: false, ...result };
    } catch (error) { logger.appendLog("desktop.log", `Data restore failed: ${error instanceof Error ? error.message : "Unknown restore error."}`); throw error; }
  }));
}

module.exports = { registerStorageIpc };
