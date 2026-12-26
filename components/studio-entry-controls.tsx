"use client";

import { useId, useRef, useState } from "react";
import { studioStyles } from "@/lib/ai-settings-core";
import type { StudioPhoto, StudioEntry, EntryDefaults } from "@/lib/studio-framing";
import { studioStyleNames } from "@/lib/studio-messages";
import { useLanguage } from "./language-provider";
import { StudioFrameEditor, StudioPhotoPicker } from "./studio-frame-editor";

export function StudioStyleSelect({style,onChange,defaults}:{
  style?:StudioEntry["style"]; onChange:(value:StudioEntry["style"])=>void; defaults:EntryDefaults
}) {
  const en=useLanguage().locale==="en";
  return <select aria-label={en?"Style for this card":"本次样式"} value={style ?? ""}
    onChange={event=>onChange((event.target.value || undefined) as StudioEntry["style"])}>
    <option value="">{en?"Default":"默认"} · {studioStyleNames[defaults.style][en?1:0]}</option>
    {studioStyles.map(id=><option key={id} value={id}>{studioStyleNames[id][en?1:0]}</option>)}
  </select>;
}

export function StudioEntryControls({defaults,initial,photos,front}:{
  defaults:EntryDefaults; initial?:StudioEntry; photos:StudioPhoto[]; front:string;
}) {
  const en = useLanguage().locale === "en";
  const field = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [help, setHelp] = useState(false);
  const guide = useId();
  const [selection, setSelection] = useState<{ entry: StudioEntry; url?: string }>(() => ({
    entry: initial ?? { mode: "follow" },
    url: photos.find(p => p.id === initial?.source)?.url
  }));
  // Replacing a photo can reuse its slot. Never apply an old crop to the new image.
  const requested = photos.find(p => p.id === selection.entry.source);
  const matches = requested && (!selection.url || requested.url === selection.url);
  const entry = matches || !selection.entry.source
    ? selection.entry
    : { mode: selection.entry.mode, style: selection.entry.style };
  const photo = (matches ? requested : photos.find(p => p.id === front)) ?? photos[0];
  const available = defaults.available.includes(entry.style ?? defaults.style);
  const choices = [
    {
      mode: "follow", label: en ? "Use global" : "跟随全局",
      help: en ? "Uses auto-generation in Settings → AI → Image creation and group photos." : "按「设置 → AI → 制图与合影」的自动生成开关执行。"
    },
    {
      mode: "skip", label: en ? "Save only" : "仅保存档案",
      help: en ? "Skip generation for this card." : "只存资料和原照。"
    },
    {
      mode: "generate", label: en ? "Generate after saving" : "保存后生成",
      help: en ? "Queue this card even with auto off." : "全局关闭时也为这张卡生图。"
    }
  ] as const;

  function change(next: StudioEntry) {
    setSelection({ entry: next, url: photos.find(p => p.id === next.source)?.url });
    field.current?.form?.dispatchEvent(new Event("input", { bubbles: true }));
  }

  return <section className="full cv-entry" aria-label={en?"Studio image for this entry":"本次展馆图"}>
    <input type="hidden" name="studioEntry" ref={field} value={JSON.stringify(entry)}/>
    <div className="cv-toolbar">
      <strong>{en?"Studio image":"本次展馆图"}</strong>
      <select aria-label={en?"After saving":"保存后的处理"} value={entry.mode}
        onChange={e=>change({...entry,mode:e.target.value as StudioEntry["mode"]})}>
        {choices.map(({ mode, label }) => {
          const needsKey = mode === "generate" && !available;
          return <option key={mode} value={mode} disabled={needsKey}>
            {label}{needsKey && (en ? " (key needed)" : "（需密钥）")}
          </option>;
        })}
      </select>
      {entry.mode!=="skip" && <>
        <label className="cv-entry-style">{en?"Style":"样式"}
          <StudioStyleSelect style={entry.style} defaults={defaults} onChange={style=>change({...entry,style})}/>
        </label>
        <button type="button" className="btn btn-secondary" aria-expanded={open} onClick={()=>setOpen(!open)}>
          {open ? (en?"Close framing":"收起取景") : (en?"Frame & rotate":"取景与方向")}{(entry.frame || entry.source) && " ✓"}
        </button>
      </>}
      <button type="button" className="cv-explain" aria-expanded={help} aria-controls={guide} onClick={()=>setHelp(!help)}>
        {help ? (en?"Hide help":"收起说明") : (en?"How it works":"选项说明")}
      </button>
    </div>
    {!available && entry.mode==="generate" && <small role="status">
      {en?"Missing key · Save only":"缺少密钥，仅存档"}
    </small>}
    {photos.length>=2 && <span className="cv-album-note">
      {en?"Save and View → Images → Double-sided album":"保存并查看 → 图片展示 → 双面画册"}
    </span>}
    <div id={guide} className="cv-entry-guide" hidden={!help}>
      <dl>
        {choices.map(({ mode, label, help }) =>
          <div key={mode}><dt>{label}</dt><dd>{help}</dd></div>
        )}
        <div><dt>{en?"Style and framing":"样式与取景"}</dt><dd>{en?"Defaults to the global style and cover. Changes only affect this image.":"默认用全局样式和首图，调整只影响本次展馆图。"}</dd></div>
        <div><dt>{en?"Rotation":"方向"}</dt><dd>{en?"Auto detects orientation. 0° keeps the original. Other angles rotate clockwise.":"自动判向，0° 保持原方向，其他角度顺时针旋转。"}</dd></div>
      </dl>
    </div>
    {open && entry.mode!=="skip" && <div className="cv-entry-detail">
      <div>
        <strong>{en?"Image source":"展馆图来源"}</strong>
        <StudioPhotoPicker photos={photos} active={photo.id} label={en?"Image source":"展馆图来源"}
          onSelect={source=>{ if (source!==photo.id) change({...entry,source,frame:undefined}); }}/>
        {(entry.source || entry.frame) && <button type="button" className="btn btn-secondary"
          onClick={()=>change({...entry,source:undefined,frame:undefined})}>{en?"Use archive front":"恢复跟随首图"}</button>}
      </div>
      <StudioFrameEditor key={photo.url} photo={photo} frame={entry.frame ?? {}} onChange={frame=>change({...entry,source:photo.id,frame})}/>
    </div>}
  </section>;
}
