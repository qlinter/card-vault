import type { StudioStyle } from "./ai-settings-core.js";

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
  key:["缺少生图密钥","Missing image service key"],
  quota:["请检查额度或请求频率","Check quota or rate limits"],
  access:["请检查密钥与模型权限","Check the key and model access"],
  generation:["请检查网络与首图","Check the network and original image"],
  interrupted:["上次生成中断，请核对后手动重试","Interrupted. Check the result before retrying manually."],
  stale:["首图已更改或卡牌已删除","Front changed or card deleted"],
  settings:["请恢复原服务与密钥来源，或清空等待列表后重新提交","Restore the service and key source or clear waiting jobs and resubmit"],
  "front-uncertain":["首图识别不确定，已跳过制图","Image generation skipped because the front was unclear"],
  "studio-subject":["首图主体不明确，请检查照片","Check the front photo for a clear subject"],
  moderation_blocked:["OpenAI 安全审核已拦截","Blocked by OpenAI safety review"],
  review:["服务商内容审核未通过","Blocked by provider review"],
  mismatch:["发现差异，请对照首图","Mismatch. Compare with the front photo"],
  uncertain:["请人工核对","Please verify"],
};
const checks:Record<string,[string,string]>={
  subject:["首图识别不确定","unclear front photo"], identity:["卡牌主体","card"], orientation:["方向","orientation"], packaging:["包装","packaging"],
  label:["评级与认证","label"], edges:["边缘与比例","borders"], print:["卡面细节","details"],
  foreign:["多余内容","extra content"], support:["支撑与接触","support"], unavailable:["无法自动校验","automatic check unavailable"]
};

export function studioReason(value:string,en:boolean) {
  const [key,...parts]=value.split(" ");
  const i=en?1:0;
  const detail=parts.map(part=>checks[part]?.[i] || (/^req_[\w-]+$/.test(part) ? part : "")).filter(Boolean);
  return [reasons[key]?.[i] ?? reasons.generation[i],...detail].join(" · ");
}
