"use client";

import { useLanguage } from "./language-provider";
import { StudioEntryControls } from "./studio-entry-controls";
import type { StudioEntry, EntryDefaults } from "@/lib/studio-framing";
import { CardStudioPanel } from "./card-studio-panel";
import { StudioAlbumButton, StudioAlbumSaveHint } from "./studio-album-editor";
import { UiElement, UiText } from "@/components/ui-text";
import { cardImageSelectionError } from "@/lib/card-image-limits.js";
import type { DraftImage } from "@/lib/card-entry-draft-images.js";
import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import {
  cardImageRotationStyle,
  normalizeCardImageRotation,
  rotateCardImageDegrees,
  toPersistedCardImageRotation
} from "@/lib/card-image-rotation";

type ExistingImage = {
  id: string;
  url: string;
  rotation: number;
};

type QueuedImage = {
  rotation?: number;
  id: string;
  url: string;
  side: "front" | "back";
  originalName: string;
};

type NewImagePreview = {
  id: string;
  name: string;
  url: string;
  rotation: number;
};

type CardImageFieldsProps = {
  children?: ReactNode;
  studioCardId?: string;
  mode: "create" | "edit";
  cardTitle: string;
  existingImages: ExistingImage[];
  queuedImages: QueuedImage[];
  draftImages?: DraftImage[];
  initialFrontChoice?: string;
  initialStudioEntry?: StudioEntry;
  studioDefaults?: EntryDefaults;
};

function RotationButtons({ label, onLeft, onRight }: { label: string; onLeft: () => void; onRight: () => void }) {
  return (
    <div className="card-image-rotation-actions">
      <UiElement uiMessages={{"aria-label": {text:"{0}向左旋转",values:[label],translateValues:[0]}}} as="button" uiAttributes={["title"]} type="button" className="btn btn-secondary" onClick={onLeft}  title="向左旋转">↺</UiElement>
      <UiElement uiMessages={{"aria-label": {text:"{0}向右旋转",values:[label],translateValues:[0]}}} as="button" uiAttributes={["title"]} type="button" className="btn btn-secondary" onClick={onRight}  title="向右旋转">↻</UiElement>
    </div>
  );
}

function useImageRotations(images: { id: string; rotation?: number }[], onRotate?: () => void) {
  const [rotations, setRotations] = useState<Record<string, number>>(() => Object.fromEntries(
    images.map(image => [image.id, normalizeCardImageRotation(image.rotation)])
  ));
  function rotate(id: string, direction: -1 | 1) {
    setRotations(current => ({ ...current, [id]: rotateCardImageDegrees(current[id] ?? 0, direction) }));
    onRotate?.();
  }
  const persisted = Object.fromEntries(Object.entries(rotations).map(([id, angle]) => [id, toPersistedCardImageRotation(angle)]));
  return { rotations, rotate, persisted };
}

export function CardImageFields({ mode, cardTitle, existingImages, queuedImages, draftImages, initialFrontChoice, initialStudioEntry, studioDefaults, children, studioCardId }: CardImageFieldsProps) {
  const existing = useImageRotations(existingImages);
  const en = useLanguage().locale === "en";
  const queued = useImageRotations(queuedImages, notifyChange);
  const [newImages, setNewImages] = useState<NewImagePreview[]>([]);
  const [replaced, setReplaced] = useState(false);
  const [choice, setChoice] = useState(initialFrontChoice ?? "");
  const [removed, setRemoved] = useState<string[]>([]);
  const available = [
    ...existingImages.filter(image => !removed.includes(image.id)).map(image => "existing:" + image.id),
    ...queuedImages.map(image => "queued:" + image.id),
    ...newImages.map((_, index) => "new:" + index)
  ];
  const front = available.includes(choice) ? choice : available[0] ?? "";
  const savedFront = existingImages[0];
  const frontChanged = savedFront ? (front !== "existing:" + savedFront.id ||
    existing.persisted[savedFront.id] !== savedFront.rotation) : Boolean(front);
  const photosChanged = Boolean(frontChanged || newImages.length || removed.length ||
    existingImages.some(image => existing.persisted[image.id] !== image.rotation));
  function selectFront(key: string) {
    setChoice(key);
    notifyChange();
  }
  function frontButton(key: string) {
    const selected = front === key;
    return <button type="button" className="card-front-choice" aria-pressed={selected} disabled={!available.includes(key)} onClick={() => selectFront(key)}>
      {selected && <span aria-hidden="true">✓</span>}<UiText text={selected ? "首图" : "设为首图"} />
    </button>;
  }
  const [selectionError, setSelectionError] = useState("");
  const objectUrls = useRef<string[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const selectedFiles = useRef<File[]>([]);
  useEffect(() => {
    if (!draftImages?.length) return;
    const controller = new AbortController();
    const input = fileInput.current;
    input?.setCustomValidity("正在恢复草稿图片，请稍候。");
    void Promise.all(draftImages.map(async image => {
      const response = await fetch(image.path, { signal: controller.signal });
      if (!response.ok) throw new Error("草稿图片恢复失败，请重新选择图片。");
      return new File([await response.blob()], image.name, { type: response.headers.get("content-type") || "image/jpeg", lastModified: 0 });
    })).then(files => {
      if (controller.signal.aborted || selectedFiles.current.length || !input) return;
      const transfer = new DataTransfer();
      files.forEach(file => transfer.items.add(file));
      input.files = transfer.files;
      input.dataset.draftRestored = "restored";
      input.setCustomValidity("");
      selectedFiles.current = files;
      objectUrls.current.forEach(url => URL.revokeObjectURL(url));
      const next = files.map((file, index) => ({ id: `restored-${index}`, name: file.name, url: URL.createObjectURL(file), rotation: draftImages[index].rotation }));
      objectUrls.current = next.map(image => image.url);
      setNewImages(next);
    }).catch(error => {
      if (controller.signal.aborted) return;
      input?.setCustomValidity("");
      setSelectionError(error instanceof Error ? error.message : "草稿图片恢复失败。");
    });
    return () => controller.abort();
  }, [draftImages]);
  useEffect(() => {
    const form = fileInput.current?.form;
    const restore = () => queueMicrotask(() => {
      if (!fileInput.current || !selectedFiles.current.length) return;
      const transfer = new DataTransfer();
      selectedFiles.current.forEach(file => transfer.items.add(file));
      fileInput.current.files = transfer.files;
    });
    form?.addEventListener("reset", restore);
    return () => form?.removeEventListener("reset", restore);
  }, []);

  useEffect(() => () => {
    objectUrls.current.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  function selectNewImages(event: ChangeEvent<HTMLInputElement>) {
    setReplaced(true);
    if (choice.startsWith("new:")) setChoice("");
    event.target.dataset.draftRestored = "selected";
    event.target.dataset.selectionKey = crypto.randomUUID();
    selectedFiles.current = Array.from(event.target.files ?? []);
    const error = cardImageSelectionError(selectedFiles.current);
    event.target.setCustomValidity(error);
    setSelectionError(error);
    objectUrls.current.forEach((url) => URL.revokeObjectURL(url));
    const next = Array.from(event.target.files ?? []).map((file, index) => ({
      id: `${file.name}-${file.lastModified}-${index}`,
      name: file.name,
      url: URL.createObjectURL(file),
      rotation: 0
    }));
    objectUrls.current = next.map((image) => image.url);
    setNewImages(next);
  }

  function notifyChange() {
    fileInput.current?.form?.dispatchEvent(new Event("input", { bubbles: true }));
  }

  function rotateNew(id: string, direction: -1 | 1) {
    setNewImages((current) => current.map((image) => image.id === id
      ? { ...image, rotation: rotateCardImageDegrees(image.rotation, direction) }
      : image));
    notifyChange();
  }

  return (
    <>
      <div id="archive-images" className="field full card-image-upload">
        <div className="card-upload-row">
          <label className="card-upload-picker">
            <span>{newImages.length ? (en ? "Replace selection" : "重新选图") : (en ? "Choose photos" : "选择图片")}</span>
            <input ref={fileInput} name="images" type="file" accept="image/jpeg,image/png,image/webp" multiple
              aria-describedby="archive-photo-limit" required={mode === "create" && queuedImages.length === 0} onChange={selectNewImages} />
          </label>
          <span className="card-upload-count" aria-live="polite">
            {available.length ? (en ? available.length + " of 5 photos" : "已选 " + available.length + " / 5 张") :
              mode === "create" ? (en ? "Add at least one photo" : "请至少选择 1 张") : (en ? "Optional" : "可选")}
          </span>
          <small id="archive-photo-limit">{en ? "JPG, PNG or WebP · Up to 5 photos, 15 MB each" : "JPG、PNG 或 WebP · 最多 5 张，单张不超过 15 MB"}</small>
        </div>
        {selectionError ? <span role="alert" className="note-error"><UiText text={selectionError} /></span> : null}
      </div>
      <input type="hidden" name="frontChoice" value={front} />

      <input type="hidden" name="existingImageRotations" value={JSON.stringify(existing.persisted)} />
      <input type="hidden" name="queuedImageRotations" value={JSON.stringify(queued.persisted)} />
      <input type="hidden" name="newImageRotations" value={JSON.stringify(
        newImages.map((image) => toPersistedCardImageRotation(image.rotation))
      )} />

      {mode === "create" && queuedImages.length > 0 ? (
        <section className="card-image-editor full">
          <h3><UiText text={"队列预处理图片"} /></h3>
          <div className="gallery">
            {queuedImages.map((image, index) => (
              <figure className="card-image-edit-item" key={image.id}>
                <div className="card-image-preview-frame">
                  <img src={image.url} alt={`${image.side === "front" ? "正面" : "背面"}：${image.originalName}`} style={cardImageRotationStyle(queued.rotations[image.id], { continuous: true })} />
                </div>
                {frontButton("queued:" + image.id)}
                <RotationButtons label={`队列第 ${index + 1} 张图片`} onLeft={() => queued.rotate(image.id, -1)} onRight={() => queued.rotate(image.id, 1)} />
                <figcaption><span><UiText text={image.side === "front" ? "正面" : "背面"} /></span></figcaption>
              </figure>
            ))}
          </div>
        </section>
      ) : null}

      {newImages.length > 0 ? (
        <section className="card-image-editor full">
          <h3><UiText text={"新增图片"} /></h3>
          <div className="gallery">
            {newImages.map((image, index) => (
              <figure className="card-image-edit-item" key={image.id}>
                <div className="card-image-preview-frame">
                  <img src={image.url} alt={`${cardTitle || "卡牌"} 新增图片 ${index + 1}`} style={cardImageRotationStyle(image.rotation, { continuous: true })} />
                </div>
                {frontButton("new:" + index)}
                <RotationButtons label={`第 ${index + 1} 张新增图片`} onLeft={() => rotateNew(image.id, -1)} onRight={() => rotateNew(image.id, 1)} />
                <figcaption><span title={image.name}>{image.name}</span></figcaption>
              </figure>
            ))}
          </div>
        </section>
      ) : null}

      {mode==="edit" && studioCardId && !existingImages.length && <div className="full cv-toolbar">
        <StudioAlbumButton id={studioCardId} photoCount={0} editHref="#archive-images" disabled={photosChanged}/>
        {photosChanged && <StudioAlbumSaveHint/>}
      </div>}
      {mode === "edit" && existingImages.length > 0 ? (
        <div className="full card-image-workspace">
          <section className="card-image-editor">
            <h3><UiText text={"现有图片"} /></h3>
            <div className="gallery">
              {existingImages.map((image, index) => (
                <figure className="card-image-edit-item" key={image.id}>
                  <div className="card-image-preview-frame">
                    <img src={image.url} alt={`${cardTitle} 图片 ${index + 1}`} style={cardImageRotationStyle(existing.rotations[image.id], { continuous: true })} />
                  </div>
                  {frontButton("existing:" + image.id)}
                  <RotationButtons label={`第 ${index + 1} 张现有图片`} onLeft={() => existing.rotate(image.id, -1)} onRight={() => existing.rotate(image.id, 1)} />
                  <label>
                    <input type="checkbox" name="removeImageIds" value={image.id} checked={removed.includes(image.id)} onChange={event => {
                      const checked = event.target.checked;
                      event.currentTarget.defaultChecked = checked;
                      setRemoved(ids => checked ? [...ids, image.id] : ids.filter(id => id !== image.id));
                    }} /><UiText text={"删除此图"} /></label>
                </figure>
              ))}
            </div>
          </section>
          {studioCardId && <CardStudioPanel id={studioCardId} front={savedFront} frontChanged={frontChanged}
            photoCount={existingImages.length} photosChanged={photosChanged} />}
        </div>

      ) : null}
      {studioDefaults && <StudioEntryControls
        defaults={studioDefaults} initial={initialStudioEntry} front={front} editing={mode === "edit"}
        replaced={replaced}
        photos={[
          ...existingImages.map(image => ({id: "existing:" + image.id, url: image.url, rotation: existing.persisted[image.id]})),
          ...queuedImages.map(image => ({id: "queued:" + image.id, url: image.url, rotation: queued.persisted[image.id]})),
          ...newImages.map((image, index) => ({id: "new:" + index, url: image.url, rotation: toPersistedCardImageRotation(image.rotation)}))
        ].filter(photo => mode === "create" || (frontChanged && photo.id === front))} />}
      {children}
    </>
  );
}
