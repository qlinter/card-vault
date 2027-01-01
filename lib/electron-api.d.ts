import type { AiSettingsDraft, PublicAiSettings } from "./ai-settings";

type DesktopMediaFile = { type: string; path: string; cardId?: string };

type StudioHealthCard = { id: string; title: string };

type DesktopDataHealth = {
  ok: boolean;
  checkedAt: string;
  dataPath: string;
  databasePath: string;
  integrity: string;
  counts: { cards: number; images: number; queueItems: number; shares: number; shareCovers: number; shareBackgrounds: number };
  repairableDraftIds?: string[];
  missingFiles: DesktopMediaFile[];
  damagedFiles: DesktopMediaFile[];
  invalidFiles: DesktopMediaFile[];
  decoded?: number;
  orphanFiles: DesktopMediaFile[];
  issues: string[];
  studio?: { ready: number; missing: StudioHealthCard[]; review: StudioHealthCard[]; damaged: StudioHealthCard[]; failures: StudioHealthCard[]; stale: StudioHealthCard[]; historical: string[]; historicalPreviews: string[]; historicalCrops: string[] };
};

type DesktopStorageProgress = {
  operation: "verifyBackup" | "fullHealth" | "backup" | "restore" | "migrate" | "health" | "cleanup" | "reveal";
  percent: number;
  message: string;
  done: boolean;
};

declare global {
  interface Window {
    cardVaultDesktop?: {
      signOutAccount: () => Promise<void>;
      onAccountLocked: (callback: () => void) => () => void;
      chooseStorageDirectory: () => Promise<{ path: string; changed: boolean; cancelled: boolean }>;
      getBackupSettings: () => Promise<{ path: string; lastBackup: { path: string; createdAt: string; bytes: number; fileCount: number; imageCount: number; verified: boolean; checkedAt?: string; available: boolean } | null }>;
      chooseBackupDirectory: () => Promise<{ path: string; cancelled: boolean }>;
      backupDataFolder: () => Promise<{ backupRoot: string; datePath: string; backupPath: string; metadataWarning?: string }>;
      verifyBackup: (choose?: boolean) => Promise<{ cancelled: true } | { cancelled?: false; verified: boolean; checkedAt: string; sourcePath: string; problem?: string; health?: DesktopDataHealth }>;
      checkAllMedia: () => Promise<DesktopDataHealth | { cancelled: true }>;
      cancelInspection: () => Promise<boolean>;
      checkDataHealth: () => Promise<DesktopDataHealth>;
      showOrphanFileInFolder: (file: DesktopMediaFile) => Promise<{ path: string }>;
      cleanOrphanFiles: () => Promise<{
        recoveryPath?: string | null;
        cancelled: boolean;
        deletedFiles: Array<{ type: string; path: string }>;
        failedFiles: Array<{ type: string; path: string; reason: string }>;
        health: DesktopDataHealth;
      }>;
      restoreDataFolder: () => Promise<{
        cancelled: boolean;
        restoredFrom?: string;
        restoredTo?: string;
        retainedPaths?: string[];
        safetyBackupPath?: string | null;
        schemaVersion?: string;
      }>;
      onStorageProgress: (callback: (progress: DesktopStorageProgress) => void) => () => void;
      getAiSettings: () => Promise<PublicAiSettings & { keyRecoveryRequired?: boolean }>;
      saveAiSettings: (settings: AiSettingsDraft) => Promise<PublicAiSettings & { keyRecoveryRequired?: boolean }>;
    };
  }
}
