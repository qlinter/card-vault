import { isBox, validQuad, type Box, type Quad } from "./studio-framing.ts";

export const holderKinds = ["bare","sleeve","toploader","magnetic","screw","graded","layered","other"] as const;
export type StudioReading = {
  presence: "present" | "multiple" | "absent" | "unclear";
  view?: number;
  layout?: "portrait" | "landscape";
  packaging?: typeof holderKinds[number];
  oversized: boolean; irregular: boolean;
  box?: Box; labelBox?: Box; corners?: Quad; boxes: Box[];
  uncertainAngle: boolean; clipped: boolean;
};
export type StudioProof = { stamp:string; reading:StudioReading; angle:number; confirmed?: boolean };
export type InputReason = "multiple" | "absent" | "unclear" | "angle" | "edges" | "holder";
export type InputRequest = { reason:InputReason; token:string; regions:Quad[]; suggested:number; canCheckAgain:boolean };
export type StudioCheck = "identity" | "orientation" | "packaging" | "label" | "edges" | "print" | "foreign" | "support"
  | "issuer" | "certificate" | "cardGrade" | "autoGrade" | "serial" | "autograph" | "patch";
export type StudioIssue = { field:StudioCheck; result:"changed"|"unsure"; original?:Box; candidate?:Box };
export const coreChecks = ["identity","orientation","packaging","label","edges","print","foreign","support"] as const;
export const gradeChecks = ["issuer","certificate","cardGrade","autoGrade"] as const;
export const detailChecks = ["serial","autograph","patch"] as const;

export function normalizeReading(raw: Record<string, unknown>):StudioReading {
  const boxes = Array.isArray(raw.boxes) ? raw.boxes.filter(isBox).slice(0,8) : [];
  const multiple = raw.presence==="multiple" || boxes.length>1 || (typeof raw.cardCount==="number" && raw.cardCount>1);
  const box = isBox(raw.box) ? raw.box : undefined;
  const labelBox = isBox(raw.labelBox) ? raw.labelBox : undefined;
  const clipped = Boolean(labelBox && box && (labelBox[0]<box[0]-.01 || labelBox[1]<box[1]-.01 ||
    labelBox[2]>box[2]+.01 || labelBox[3]>box[3]+.01));
  return {
    presence:multiple ? "multiple" : raw.presence==="present" && raw.cardCount!==0 ? "present" : raw.presence==="absent" ? "absent" : "unclear",
    boxes, box, labelBox, corners:validQuad(raw.corners) ? raw.corners : undefined,
    view:typeof raw.view==="number" && Number.isInteger(raw.view) && raw.view>=0 && raw.view<4 ? raw.view : undefined,
    layout:raw.layout==="landscape" || raw.layout==="portrait" ? raw.layout : undefined,
    packaging:holderKinds.find(value=>value===raw.packaging),
    irregular:raw.irregular===true, oversized:raw.oversized===true,
    uncertainAngle:raw.ambiguous===true || raw.confidence==="low" || raw.uncertainAngle===true,
    clipped:raw.clipped===true || clipped
  };
}

export function needsInput(reading: StudioReading, locked:boolean, framed:boolean):InputReason | null {
  if (reading.presence!=="present") return reading.presence;
  if (!locked && (reading.uncertainAngle || reading.view===undefined || !reading.layout)) return "angle";
  if (reading.clipped || (!framed && !reading.box) || (reading.packaging==="graded" && !reading.labelBox)) return "edges";
  if (!reading.packaging || reading.packaging==="other") return "holder";
  return null;
}

// Only allow a paired, high confidence localization to move the comparison
// viewport. Never persist a transcription or any other free-form model output.
export function assessDetails(raw:Record<string,unknown>, graded:boolean, granular=true) {
  const checks: StudioCheck[] = [...coreChecks];
  if (graded) checks.push(...gradeChecks);
  if (granular) checks.push(...detailChecks);
  const issues:StudioIssue[]=[];
  const regions=raw.regions as Record<string,{ original?: unknown; candidate?: unknown; confidence?:unknown }> | undefined;
  for (const field of checks) {
    if (raw[field]==="ok") continue;
    const result=raw[field]==="changed" ? "changed" : "unsure";
    const issue:StudioIssue={field,result};
    const pair=regions?.[field];
    if (pair?.confidence==="high" && isBox(pair.original) && isBox(pair.candidate)) {
      issue.original=pair.original;
      issue.candidate=pair.candidate;
    }
    issues.push(issue);
  }
  const changed=issues.filter(item=>item.result==="changed");
  const important=changed.length ? changed : issues;
  const warning=important.length ? (changed.length ? "mismatch " : "uncertain ")+important.map(item=>item.field).join(" ") : null;
  return { issues, warning };
}
