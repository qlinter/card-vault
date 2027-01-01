"use client";

import { SettingsSubsection } from "./settings-subsection";
import { studioPreviewUrl } from "@/lib/showcase-source";
import { ShowcaseLightbox } from "./showcase-lightbox";
import { useLanguage } from "./language-provider";
import { UiText } from "@/components/ui-text";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { OperationProgress } from "@/components/operation-progress";
import { useDesktopStorageProgress } from "@/components/use-desktop-storage-progress";
import { errorMessage } from "@/lib/feedback-messages";

type StorageSettingsProps = {
  currentPath: string;
};

type DesktopApi = NonNullable<Window["cardVaultDesktop"]>;
type DataHealth = Awaited<ReturnType<DesktopApi["checkDataHealth"]>>;
type OrphanFile = DataHealth["orphanFiles"][number];

const orphanTypeLabels: Record<string, string> = {
  cardImage: "卡牌图片",
  queueSource: "待处理源图",
  queueImage: "队列图片",
  draftImage: "草稿图片",
  shareCover: "分享封面",
  shareBackground: "分享背景"
};

function desktopApi() {
  return window.cardVaultDesktop;
}

function orphanTypeLabel(file: OrphanFile) {
  return orphanTypeLabels[file.type] || "媒体文件";
}

function StudioHealth({ studio }: { studio: NonNullable<DataHealth["studio"]> }) {
  const groups = [
    { label: "缺图", cards: studio.missing },
    { label: "待确认", cards: studio.review },
    { label: "损坏", cards: studio.damaged },
    { label: "失败记录", cards: studio.failures ?? [] },
    { label: "失效任务", cards: studio.stale ?? [] }
  ];
  return <details>
    <summary>
      <UiText text="展馆图" /> · <UiText text="已就绪" /> {studio.ready}
      {groups.map(({ label, cards }) => (
        <span key={label}> · <UiText text={label} /> {cards.length}</span>
      ))}
      {" · "}<UiText text="历史图片" /> {studio.historical.length}
      {studio.historicalPreviews?.length > 0 && <> · <UiText text="失效预览" /> {studio.historicalPreviews.length}</>}
      {studio.historicalCrops?.length > 0 && <> · <UiText text="历史校准文件" /> {studio.historicalCrops.length}</>}
    </summary>
    {groups.map(({ label, cards }) => cards.map((card,index) => (
      <p key={label+card.id+index}>
        <UiText text={label} /> · {card.title ? <a href={"/cards/" + encodeURIComponent(card.id) + "/edit#studio-image"}>{card.title}</a> : <a href="/settings?section=ai#studio-photos"><UiText text="查看生成任务" /></a>}
      </p>
    )))}
    <HistoricalStudioImages names={studio.historical} />
    <HistoricalStudioImages names={studio.historicalPreviews ?? []} preview />
    {studio.historicalCrops?.map(file => <p className="settings-path" key={file}><UiText text="历史校准文件" /> · {file}</p>)}
  </details>;
}

function HistoricalStudioImages({ names, preview = false }: { names: string[]; preview?: boolean }) {
  const [selected, setSelected] = useState<number | null>(null);
  const images = names.map(name => ({
    id: name,
    path: preview ? studioPreviewUrl(name.slice(0, -".preview".length), { candidate: "" }) : studioPreviewUrl(name)
  }));
  return <>
    {images.map(({ id, path }, index) => <p className="settings-path" key={id}>
      <UiText text={preview ? "失效预览" : "历史图片"} /> · <a href={path} aria-haspopup="dialog" onClick={event => {
        event.preventDefault();
        setSelected(index);
      }}>{id}</a>
    </p>)}
    {selected !== null && images[selected] && createPortal(
      <ShowcaseLightbox cardTitle={names[selected]} images={images} activeIndex={selected} rotation={0}
        onSelect={setSelected} onClose={() => setSelected(null)} />, document.body
    )}
  </>;
}

function MediaIssues({ health }: { health: DataHealth }) {
  const groups = [
    { label: "文件缺失", files: health.missingFiles },
    { label: "图片损坏", files: health.damagedFiles },
    { label: "路径无效", files: health.invalidFiles }
  ];
  return groups.map(({ label, files }) => files?.length ? <details key={label}>
    <summary><UiText text={label} /> · {files.length}</summary>
    {files.map((file, i) => <p key={i} className="settings-path">
      <UiText text={orphanTypeLabel(file)} /> · {file.cardId ? <a href={"/cards/" + encodeURIComponent(file.cardId) + "/edit"}>{file.path}</a> : file.path}
    </p>)}
  </details> : null);
}

export function StorageSettings({ currentPath }: StorageSettingsProps) {
  const { t } = useLanguage();
  const [displayedPath, setDisplayedPath] = useState(currentPath);
  const [available, setAvailable] = useState(false);
  useEffect(() => { setAvailable(Boolean(desktopApi())); }, []);
  const [busyAction, setBusyAction] = useState<"storage" | "health" | "fullHealth" | "cleanup" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [health, setHealth] = useState<DataHealth | null>(null);
  const [revealingPath, setRevealingPath] = useState<string | null>(null);
  const { progress, setProgress, activeStorageOperation } = useDesktopStorageProgress(["migrate", "health", "fullHealth", "cleanup"]);

  useEffect(() => {
    setDisplayedPath(currentPath);
  }, [currentPath]);

  async function handleChooseDirectory() {
    const api = desktopApi();
    if (!api) {
      setMessage("当前运行环境不支持修改存储路径。");
      return;
    }

    setBusyAction("storage");
    setProgress({ percent: 0, message: "正在准备存储路径迁移..." });
    setMessage(null);
    try {
      const result = await api.chooseStorageDirectory();
      if (!result.cancelled) {
        setDisplayedPath(result.path);
      }
      if (result.cancelled) {
        setMessage("已取消修改存储路径。");
      } else if (!result.changed) {
        setMessage("已选择当前路径，无需变更。");
      } else {
        setHealth(null);
        setMessage(`新路径已保存到 ${result.path}，应用正在重启。`);
      }
    } catch (error) {
      setMessage(`修改存储路径失败：${errorMessage(error, "请稍后重试。")}`);
    } finally {
      setBusyAction(null);
      setProgress(null);
    }
  }

  async function handleHealthCheck(full = false) {
    const api = desktopApi();
    if (!api) {
      setMessage("当前运行环境不支持数据健康检查。");
      return;
    }

    setBusyAction(full ? "fullHealth" : "health");
    setProgress({ percent: 0, message: "正在准备健康检查..." });
    setMessage(null);
    try {
      const result = full ? await api.checkAllMedia() : await api.checkDataHealth();
      if ("cancelled" in result) {
        setMessage("已取消检查。");
        return;
      }
      setHealth(result);
      setMessage(result.ok ? "数据健康检查通过。" : "数据健康检查发现问题，请查看下方结果。");
    } catch (error) {
      setMessage(`数据健康检查失败：${errorMessage(error, "请稍后重试。")}`);
    } finally {
      setBusyAction(null);
      setProgress(null);
    }
  }

  async function handleCleanup() {
    const api = desktopApi();
    if (!api) {
      setMessage("当前运行环境不支持清理未引用文件。");
      return;
    }

    setBusyAction("cleanup");
    setProgress({ percent: 0, message: "正在准备清理前复核..." });
    setMessage(null);
    try {
      const result = await api.cleanOrphanFiles();
      setHealth(result.health);
      if (result.cancelled) {
        setMessage("已取消清理，未删除任何文件。");
      } else if (result.failedFiles.length > 0) {
        setMessage(`已清理 ${result.deletedFiles.length} 个文件，另有 ${result.failedFiles.length} 个文件清理失败。`);
      } else {
        setMessage(`清理完成，已移出 ${result.deletedFiles.length} 个未引用文件。${result.recoveryPath ? `恢复副本：${result.recoveryPath}` : ""}`);
      }
    } catch (error) {
      setMessage(`清理失败：${errorMessage(error, "请稍后重试。")}`);
    } finally {
      setBusyAction(null);
      setProgress(null);
    }
  }

  async function handleRevealOrphanFile(file: OrphanFile) {
    const api = desktopApi();
    if (!api) {
      setMessage("当前运行环境不支持在文件夹中查看文件。");
      return;
    }

    setRevealingPath(file.path);
    setMessage(null);
    try {
      await api.showOrphanFileInFolder(file);
    } catch (error) {
      setMessage(`无法在文件夹中定位该文件：${errorMessage(error, "请重新检查数据健康。")}`);
    } finally {
      setRevealingPath(null);
    }
  }

  const busy = busyAction !== null || revealingPath !== null || activeStorageOperation !== null;

  return (
    <SettingsSubsection className="storage-settings" title={t("收藏库")} meta={
        available && <div className="storage-actions">
          <button type="button" className="btn btn-secondary" onClick={handleChooseDirectory} disabled={busy}>
            {busyAction === "storage" ? <UiText text={"处理中..."} /> : <UiText text={"更改存储路径"} />}
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => handleHealthCheck()} disabled={busy}>
            {busyAction === "health" ? <UiText text={"检查中..."} /> : <UiText text={"检查数据健康"} />}
          </button>
        </div>
    }>
      <p id="storage" className="settings-path">
        <UiText text={"当前路径："} /><span data-testid="storage-path">{displayedPath}</span>
      </p>
      <OperationProgress progress={progress} />
      {health ? (
        <div className={health.ok ? "note-ok health-result" : "note-error health-result"}>
          <strong>{health.ok ? <UiText text={"数据状态正常"} /> : <UiText text={"数据需要处理"} />}</strong>
          <p><UiText text="数据库：{0}；卡牌 {1} 张；图片记录 {2} 条；待处理项目 {3} 个；分享集 {4} 个。" values={[health.integrity, health.counts.cards, health.counts.images, health.counts.queueItems, health.counts.shares]} /></p>
          <p><UiText text="缺失文件 {0} 个；未被数据库引用的文件 {1} 个。" values={[health.missingFiles.length, health.orphanFiles.length]} /></p>
          {health.repairableDraftIds?.length ? <div className="draft-repair-links">
            <strong><UiText text="有 {0} 份草稿需要重新关联图片" values={[health.repairableDraftIds.length]} /></strong>
            {health.repairableDraftIds.map((id, index) => <a className="btn btn-secondary" key={id} href={`/cards/new?draft=${encodeURIComponent(id)}`}>
              <UiText text="恢复草稿 {0}" values={[index + 1]} /></a>)}
          </div> : null}
          <MediaIssues health={health} />
          {health.studio && <StudioHealth studio={health.studio} />}
          {health.issues.map((issue, i) => <p key={i}><UiText text={issue} /></p>)}
          {health.decoded !== undefined && <p><UiText text="已检查图片解码 · {0} 个文件" values={[health.decoded]} /></p>}
          {busyAction === "fullHealth"
            ? <button type="button" className="btn btn-secondary" onClick={() => void desktopApi()?.cancelInspection()}><UiText text="取消检查" /></button>
            : <button type="button" className="btn btn-secondary" disabled={busy || health.integrity !== "ok"} onClick={() => handleHealthCheck(true)}><UiText text="完整检查图片" /></button>}
          {health.orphanFiles.length > 0 ? (
            <div className="orphan-cleanup-panel">
              <details>
                <summary><UiText text="查看未引用文件明细（{0} 个）" values={[health.orphanFiles.length]} /></summary>
                <p className="muted"><UiText text={"这些文件位于当前数据目录中，但没有被任何卡牌或分享集引用。"} /></p>
                <ul className="orphan-file-list">
                  {health.orphanFiles.map((file) => (
                    <li key={`${file.type}:${file.path}`}>
                      <span><UiText text={orphanTypeLabel(file)} /></span>
                      <code>{file.path}</code>
                      <button
                        type="button"
                        className="btn btn-secondary orphan-reveal-button"
                        onClick={() => void handleRevealOrphanFile(file)}
                        disabled={busy}
                      >
                        {revealingPath === file.path ? <UiText text={"正在打开..."} /> : <UiText text={"在文件夹中查看"} />}
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
              <button type="button" className="btn btn-secondary" onClick={handleCleanup} disabled={busy || !health.ok}>
                {busyAction === "cleanup" ? <UiText text={"清理中..."} /> : <UiText text={"清理 {0} 个未引用文件"} values={[health.orphanFiles.length]} />}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
      {message ? <p className="muted backup-message"><UiText text={message} /></p> : null}
    </SettingsSubsection>
  );
}
