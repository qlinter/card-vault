"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { studioStyles } from "@/lib/ai-settings-core";
import type { StudioPhoto, StudioEntry, EntryDefaults, StudioFrame, Quad } from "@/lib/studio-framing";
import { studioSample, studioStyleNames } from "@/lib/studio-messages";
import { useLanguage } from "./language-provider";
import { StudioFrameEditor, StudioPhotoPicker } from "./studio-frame-editor";

type Style = EntryDefaults["style"];

export function studioFeeNote(defaults: EntryDefaults, style: Style, en: boolean) {
  const service = defaults.services?.[style] ?? (en ? "the image service" : "生图服务");
  return en ? `The selected photo goes to ${service}. Reading, generation and verification may cost money.`
    : `选定的照片将发送至 ${service}，判卡、生图和核对可能收费。`;
}

type Options = {
  defaults: EntryDefaults; style?: Style; photos: StudioPhoto[]; photo: StudioPhoto;
  frame?: StudioFrame; regions?: Quad[]; children?: ReactNode;
  onStyle?: (style?: Style) => void; onPhoto: (id: string) => void; onFrame: (frame: StudioFrame) => void;
};

export function StudioImageOptions({ defaults, style, photos, photo, frame, regions, onStyle, onPhoto, onFrame, children }: Options) {
  const en = useLanguage().locale === "en";
  const active = style ?? defaults.style;
  const label = en ? "Source photo" : "生图原照";
  return <div className="cv-entry-detail">
    <div className="cv-option-fields">
      <div className="cv-style-row">
        <img src={studioSample(active, defaults)} alt={en ? "Style sample" : "样式示例"} />
        {onStyle ? <label className="field"><span>{en ? "Style for this card" : "本次样式"}</span>
          <select value={style ?? ""} onChange={event => onStyle((event.target.value || undefined) as Style | undefined)}>
            <option value="">{studioStyleNames[defaults.style][en ? 1 : 0]}{en ? " (default)" : "（默认）"}</option>
            {studioStyles.filter(id => id !== defaults.style || id === style).map(id =>
              <option key={id} value={id}>{studioStyleNames[id][en ? 1 : 0]}</option>)}
          </select>
        </label> : <strong>{studioStyleNames[active][en ? 1 : 0]}</strong>}
      </div>
      {photos.length > 1 && <div className="cv-source-field">
        <strong>{label}</strong>
        <StudioPhotoPicker photos={photos} active={photo.id} label={label} onSelect={source => {
          if (source !== photo.id) onPhoto(source);
        }}/>
      </div>}
      <small>{en ? "Adjustments only affect the studio copy. Your originals and cover stay unchanged." :
        "调整只用于这张展馆图，原照和档案首图保持不变。"}</small>
      {children}
    </div>
    <StudioFrameEditor key={photo.url} photo={photo} frame={frame ?? {}} onChange={onFrame} regions={regions} />
  </div>;
}

export function StudioEntryControls({ defaults, initial, photos, front, replaced, editing }: {
  defaults: EntryDefaults; initial?: StudioEntry; photos: StudioPhoto[]; front: string; replaced: boolean; editing: boolean;
}) {
  const en = useLanguage().locale === "en";
  const field = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const optionsId = useId();
  const [selection, setSelection] = useState<{ entry: StudioEntry; url?: string }>(() => ({
    entry: initial ?? { mode: "follow" }
  }));
  // Restored files can arrive after the queue. A later selection can reuse the same slot.
  const requested = photos.find(p => p.id === selection.entry.source);
  const matches = requested && (selection.url ? requested.url === selection.url : !replaced || requested.id.startsWith("queued:"));
  const entry: StudioEntry = matches || !selection.entry.source
    ? selection.entry
    : { mode: selection.entry.mode, style: selection.entry.style };
  const photo = (matches ? requested : photos.find(p => p.id === front)) ?? photos[0];
  if (!photo) return null;
  const style = entry.style ?? defaults.style;
  const available = defaults.available.includes(style);
  const enabled = available && (entry.mode === "generate" || (entry.mode === "follow" && defaults.automatic));
  // Persist what is shown even if automatic generation is enabled elsewhere before saving.
  const submitted = { ...entry, mode: enabled ? entry.mode : "skip", source: editing ? undefined : entry.source };
  const source = !editing && entry.source ? (en ? "Photo " : "照片 ") + (photos.indexOf(photo) + 1) : (en ? "Cover photo" : "首图");

  function change(next: StudioEntry) {
    setSelection({ entry: next, url: photos.find(p => p.id === next.source)?.url });
    field.current?.form?.dispatchEvent(new Event("input", { bubbles: true }));
  }

  return <section className="full cv-entry" aria-label={en ? "Studio image for this entry" : "本次展馆图"}>
    <input type="hidden" name="studioEntry" ref={field} value={JSON.stringify(submitted)} />
    {enabled && <input type="hidden" name="studioRevision" value={defaults.revisions[style]} />}
    <div className="cv-entry-head">
      <label className="cv-generate-choice">
        <input type="checkbox" checked={enabled} disabled={!available}
          onChange={e => change({ ...entry, mode: e.target.checked ? "generate" : "skip" })} />
        <strong>{en ? "Generate a studio image after saving" : "保存后生成展馆图"}</strong>
      </label>
      <span className="cv-entry-summary">{source} · {studioStyleNames[style][en ? 1 : 0]}
        {entry.frame && (en ? " · Adjusted" : " · 已调整取景")}</span>
      <button type="button" className="btn btn-secondary" aria-expanded={open} aria-controls={optionsId}
        onClick={() => setOpen(!open)}>{open ? (en ? "Done" : "完成调整") : (en ? "Style & framing" : "样式与取景")}</button>
    </div>
    <small className="cv-entry-outcome" role="status">
      {enabled ? studioFeeNote(defaults, style, en) : !available ?
        (en ? "Save only. Set up the key for this style in Settings → AI → Image creation and group photos." :
          "本次仅保存档案和原照。要使用此样式，请在「设置 → AI → 制图与合影」配置密钥。") :
        (en ? "Save the card and originals only. You can generate an image later in Edit." :
          "本次仅保存档案和原照，以后可在「编辑」中生成展馆图。")}
    </small>
    <div id={optionsId} hidden={!open}>
      {open && <StudioImageOptions defaults={defaults} style={entry.style} photos={photos} photo={photo} frame={entry.frame}
        onStyle={style => change({ ...entry, style })}
        onPhoto={source => change({ ...entry, source, frame: undefined })}
        onFrame={frame => change({ ...entry, source: photo.id, frame })}>
        {(entry.source || entry.frame || entry.style) && <button type="button" className="btn btn-secondary"
          onClick={() => change({ mode: entry.mode })}>{editing ? (en ? "Reset style & framing" : "重置样式与取景") : (en ? "Reset style & use cover" : "恢复默认样式和首图")}</button>}
      </StudioImageOptions>}
    </div>
  </section>;
}
