import type { StudioStyle } from "./ai-settings-core.js";

export function studioSample(style: StudioStyle["style"], colors: Pick<StudioStyle, "archive" | "album">) {
  const file = { classic: "classic", archive: "archive-" + (colors.archive ?? "navy"),
    album: "album-" + (colors.album ?? "ivory"), match: "team" }[style];
  return "/studio-style/sample-" + file + ".jpg";
}

export const studioStyleNames = {
  classic:["经典展馆","Classic"], archive:["私藏档案","Archive"],
  album:["纯色画册","Album"], match:["Color Match","Color Match"]
} as const;
export const studioPalettes = {
  archive: [["navy","深蓝","Navy","#243a57"],["wine","酒红","Wine","#681a26"],["olive","橄榄绿","Olive","#536047"]],
  album: [["ivory","象牙白","Ivory","#f4ebdc"],["slate","石墨灰","Graphite","#41454b"]]
} as const;

export function studioStyleLabel(settings:StudioStyle,en:boolean) {
  const style = settings.style;
  const name = studioStyleNames[style][en ? 1 : 0];
  if (style!=="archive" && style!=="album") return name;
  const color = studioPalettes[style].find(([key])=>key===settings[style]);
  return color ? name+" · "+color[en ? 2 : 1] : name;
}

const reasons:Record<string,[string,string]> = {
  key:["缺少读图或生图密钥","Missing reading or generation key"],
  inspection:["判卡未完成，未生图。请检查网络和读图服务后手动重试","Reading failed. No image was requested. Check the service before retrying."],
  "studio-region":["选区过小，请调整四角或换一张清晰原照","Select a larger region or a clearer photo"],
  multiple:["检测到多张实物，请点选一张或手动框选","Select one physical card or adjust the corners"],
  absent:["没有找到卡牌，请更换原照","No card found. Choose another photo"],
  unclear:["原照不够清晰，请换一张照片或重新取景","Unclear photo. Choose another or adjust the crop"],
  angle:["方向不确定，请锁定正读角度","Lock the correct reading direction"],
  edges:["边界或评级签可能不完整，请检查四角","Check all edges, including the grading label"],
  holder:["外壳不明确，请确认整张实物都在框内","Check the entire card and holder are in frame"],
  quota:["请检查额度或请求频率","Check quota or rate limits"],
  access:["请检查密钥与模型权限","Check the key and model access"],
  generation:["请检查网络与生图原照","Check the network and source photo"],
  interrupted:["上次生成中断，请核对后手动重试","Interrupted. Check the result before retrying manually."],
  stale:["原照已更改或卡牌已删除，请重新选择","Source changed or card deleted. Select the photo again."],
  settings:["请恢复原来的读图模型、生图模型及密钥来源，或取消该任务后重新提交","Restore both models and their key sources, or cancel this job and resubmit"],
  "front-uncertain":["首图识别不确定，已跳过制图","Image generation skipped because the front was unclear"],
  "studio-subject":["首图主体不明确，请检查照片","Check the front photo for a clear subject"],
  moderation_blocked:["OpenAI 安全审核已拦截","Blocked by OpenAI safety review"],
  review:["服务商内容审核未通过","Blocked by provider review"],
  mismatch:["发现差异，请对照原照","Mismatch. Compare with the source photo"],
  uncertain:["请人工核对","Please verify"],
};
export const studioChecks:Record<string,[string,string]>={
  issuer:["评级机构","Issuer"],certificate:["证书号与条码","Certificate and barcode"],cardGrade:["卡分与小分","Grade and subgrades"],autoGrade:["签字分","Autograph grade"],
  serial:["限编编号","Serial number"],autograph:["签名字迹","Autograph"],patch:["球衣切片","Patch"],
  subject:["首图识别不确定","unclear front photo"], identity:["卡牌主体","card"], orientation:["方向","orientation"], packaging:["包装","packaging"],
  label:["评级与认证","label"], edges:["边缘与比例","borders"], print:["卡面细节","details"],
  foreign:["多余内容","extra content"], support:["支撑与接触","support"], unavailable:["无法自动校验","automatic check unavailable"]
};

export function studioReason(value:string,en:boolean) {
  const [key,...parts]=value.split(" ");
  const i=en?1:0;
  const detail=parts.map(part=>studioChecks[part]?.[i] || (/^req_[\w-]+$/.test(part) ? part : "")).filter(Boolean);
  return [reasons[key]?.[i] ?? reasons.generation[i],...detail].join(" · ");
}
