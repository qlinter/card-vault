const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("cardVaultDesktop", {
  signOutAccount: () => ipcRenderer.invoke("card-vault:sign-out-account"),
  onAccountLocked: (callback) => {
    const listener = () => callback();
    ipcRenderer.on("card-vault:account-locked", listener);
    return () => ipcRenderer.removeListener("card-vault:account-locked", listener);
  },
  chooseStorageDirectory: () => ipcRenderer.invoke("card-vault:choose-storage-directory"),
  getBackupSettings: () => ipcRenderer.invoke("card-vault:get-backup-settings"),
  chooseBackupDirectory: () => ipcRenderer.invoke("card-vault:choose-backup-directory"),
  backupDataFolder: () => ipcRenderer.invoke("card-vault:backup-data-folder"),
  verifyBackup: (choose = false) => ipcRenderer.invoke("card-vault:verify-backup", choose === true),
  checkAllMedia: () => ipcRenderer.invoke("card-vault:check-all-media"),
  cancelInspection: () => ipcRenderer.invoke("card-vault:cancel-inspection"),
  checkDataHealth: () => ipcRenderer.invoke("card-vault:check-data-health"),
  showOrphanFileInFolder: (file) => ipcRenderer.invoke("card-vault:show-orphan-file-in-folder", file),
  cleanOrphanFiles: () => ipcRenderer.invoke("card-vault:clean-orphan-files"),
  restoreDataFolder: () => ipcRenderer.invoke("card-vault:restore-data-folder"),
  onStorageProgress: (callback) => {
    const listener = (_event, progress) => callback(progress);
    ipcRenderer.on("card-vault:storage-progress", listener);
    return () => ipcRenderer.removeListener("card-vault:storage-progress", listener);
  },
  getAiSettings: () => ipcRenderer.invoke("card-vault:get-ai-settings"),
  saveAiSettings: (settings) => ipcRenderer.invoke("card-vault:save-ai-settings", settings)
});

ipcRenderer.send("card-vault:preload-ready");
