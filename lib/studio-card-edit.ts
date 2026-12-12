import path from "node:path";
import sharp from "sharp";
import type { StudioStyle } from "./ai-settings-core.js";

export type StudioSubject = {
  layout?: "portrait" | "landscape";
  packaging?: "bare" | "sleeve" | "toploader" | "magnetic" | "screw" | "graded" | "layered" | "other";
  oversized?: boolean;
  irregular?: boolean;
  manual?: boolean;
};
type RGB = [number, number, number];
const archiveColors: Record<StudioStyle["archive"], [RGB, RGB]> = {
  navy: [[220,225,226],[36,58,87]], wine: [[238,222,203],[104,26,38]], olive: [[227,207,177],[83,96,71]]
};

// Prefer recurrent, saturated colors in the inner card. Ignore the outer holder and table.
async function cardColor(front: Buffer): Promise<RGB> {
  const data = await sharp(front).resize(64,64,{fit:"fill"}).removeAlpha().toColourspace("srgb").raw().toBuffer();
  const buckets = new Map<number, { count: number; rgb: RGB; score: number }>();
  for (let y=10; y<54; y++) for (let x=10; x<54; x++) {
    const i = 3*(y*64+x);
    const [r,g,b] = [data[i],data[i+1],data[i+2]];
    const chroma = Math.max(r,g,b)-Math.min(r,g,b);
    if (chroma < 24) continue;
    const key = (r>>5)*64 + (g>>5)*8 + (b>>5);
    const item = buckets.get(key) ?? { count: 0, rgb: [0,0,0] as RGB, score: 0 };
    item.rgb[0]+=r; item.rgb[1]+=g; item.rgb[2]+=b;
    item.count++; item.score+=chroma;
    buckets.set(key,item);
  }
  const top = [...buckets.values()].sort((a,b)=>b.score-a.score)[0];
  return top && top.count >= 4 ? top.rgb.map(c=>Math.round(c/top.count)) as RGB : [132,146,166];
}

async function recolorScene(file: string, select: StudioStyle, front: Buffer) {
  const {data,info} = await sharp(file).removeAlpha().toColourspace("srgb").raw().toBuffer({resolveWithObject:true});
  const match = select.style === "match";
  const accent = match ? await cardColor(front) : null;
  const [paper,linen] = archiveColors[select.archive];
  const end = match ? Math.floor(info.height * .83)*info.width*3 : data.length;
  for (let i=0;i<end;i+=3) {
    const light = (data[i]*.3+data[i+1]*.59+data[i+2]*.11);
    const target = light < 124 ? linen : paper;
    for (let j=0;j<3;j++) {
      const value = accent ? (accent[j]*.8+36)*light/168 : target[j]+light-(light < 124 ? 39 : 220);
      data[i+j] = Math.max(0,Math.min(255,Math.round(value)));
    }
  }
  return sharp(data,{raw:info}).png().toBuffer();
}

export async function studioReferenceImages(directory: string, style: StudioStyle, front: Buffer, subject: StudioSubject) {
  const unsupported = subject.oversized || subject.irregular;
  const scene = path.join(directory, style.style + ".jpg");
  if (style.style === "album") {
    const background = style.album === "ivory" ? "#f4ebdc" : "#41454b";
    return { backdrop: await sharp({create:{width:384,height:512,channels:3,background}}).png().toBuffer() };
  }
  if (style.style === "classic") {
    const backdrop = sharp(scene);
    // Only the card-free wall and stone are used for pieces that cannot fit a stand.
    if (unsupported) return { backdrop: await backdrop.extract({left:0,top:0,width:180,height:1152}).resize(576,768,{fit:"fill"}).png().toBuffer() };
    return { backdrop: await backdrop.png().toBuffer(), stand: await sharp(path.join(directory,"stand.jpg")).png().toBuffer() };
  }
  const backdrop = await recolorScene(scene,style,front);
  if (style.style === "match" && unsupported) return {backdrop:await sharp(backdrop).extract({left:0,top:0,width:150,height:1152}).resize(576,768,{fit:"fill"}).png().toBuffer()};
  return { backdrop };
}

const packaging = {
  bare: "Keep the card bare, with its real edges visible.",
  sleeve: "Keep the soft sleeve.", toploader: "Retain the rigid top loader.",
  magnetic: "Retain the magnetic holder and its actual fasteners.",
  screw: "Keep every original screw in place.", layered: "Retain all nested sleeves and holders.",
  graded: "Retain the original grading or authentication slab, label color and all subgrades. Keep fine sealed edges and let the new scene show through the clear margins.",
  other: ""
};

export function singleCardStudioEdit(front: Buffer, references: {backdrop:Buffer; stand?:Buffer}, style: StudioStyle, subject: StudioSubject) {
  const classic = style.style === "classic";
  const flat = style.style === "archive" || style.style === "album";
  const stand = !flat && !subject.oversized && !subject.irregular;
  const scene = {
    classic: "Soft upper-left window light, warm grey wall, deep ivory stone plinth.",
    archive: "Overhead flat lay on fine paper with diagonal window light and the linen corner in image 2.",
    album: "Overhead flat lay on the exact uniform matte color of image 2, with only a faint tight contact shadow.",
    match: "Straight-on studio portrait. Keep the diagonal bands, colors and dark tabletop of image 2."
  };
  const prompt = [
    "Photograph only the collectible from image 1. Keep its print, lettering, signature, serial numbering, foil, fabric, wear, corners and exact proportions.",
    subject.manual ? "Keep the supplied rotation exactly." : subject.layout ? "Keep the printed artwork " + (subject.layout === "portrait" ? "vertical." : "horizontal.") : "Orient by the printed artwork.",
    "Preserve the outer contour and every visible layer exactly. Never add or remove packaging.", packaging[subject.packaging ?? "other"],
    "Copy any label, company, barcode, certificate and separate card and autograph grades as seen. Never guess unclear text or add a grade to authentication only.",
    "Correct mild camera skew, haze, noise, color casts and distracting glare only. Replace the surroundings with a fully opaque photograph extending to every frame edge.",
    scene[style.style],
    flat ? "No stand or props." : !stand ? "Rest the complete object directly on the tabletop without a stand."
      : classic ? "Use the low one-piece clear triangular easel from image 2. Image 3 guides the stand only, never the packaging. One continuous champagne-gold line joins both feet around the central fold. Seat the bottom edge flush in both hooks in the same plane. The base touches the tabletop with a contact shadow."
      : "Rest the bottom edge flush on the single silver bridge in image 2, with realistic contact shadows.",
    stand && (subject.layout==="landscape" ? "Widen the low support for the horizontal object, without raising it." : "Match the support width to the object."),
    "Center the whole object in the portrait frame. Fit within 90% width and " + (flat ? "88%" : "74%") + " height, including every edge. No extra text or objects."
  ].filter(Boolean).join(" ");
  const images = [{name:"card-front.png",png:front},{name:"studio-background.png",png:references.backdrop}];
  if (classic && stand && references.stand) images.push({name:"acrylic-stand.png",png:references.stand});
  return {prompt,images,stand};
}
