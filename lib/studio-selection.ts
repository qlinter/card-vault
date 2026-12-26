import sharp from "sharp";
import { fullFrame, quadTransform, validQuad, type Quad } from "./studio-framing.ts";

// Rectify only the explicitly selected pixels. Automatic detection uses the
// more conservative alignStudioFront routine, which also checks physical edges.
export async function selectStudioPhoto(input: string | Buffer, points?: Quad, maximum = 2400) {
  if (points !== undefined && !validQuad(points)) throw new Error("studio-region");
  const base = sharp(input, { limitInputPixels: 80_000_000, failOn: "warning" }).autoOrient()
    .flatten({background:"#fff"}).toColourspace("srgb");
  if (!points || points.every((n,i) => n === fullFrame[i])) {
    return base.resize(maximum,maximum,{fit:"inside",withoutEnlargement:true}).png().toBuffer();
  }
  // Keep a high-resolution source for small crops without allocating a full
  // decoded 80 MP bitmap for each corner adjustment.
  const {data, info} = await base.resize(4096,4096,{fit:"inside",withoutEnlargement:true}).raw().toBuffer({resolveWithObject:true});
  const w = info.width - 1, h = info.height - 1;
  const length = (a:number,b:number) => Math.hypot((points[a]-points[b])*w,(points[a+1]-points[b+1])*h);
  const width = (length(0,2) + length(4,6))/2 + 1, height = (length(2,4) + length(6,0))/2 + 1;
  const scale = Math.min(1, maximum / Math.max(width,height));
  const cols = Math.round(width*scale), rows = Math.round(height*scale);
  if (Math.min(cols,rows) < 16 || !w || !h) throw new Error("studio-region");
  const project = quadTransform(points);
  const output = Buffer.alloc(cols*rows*3);
  let pos=0;
  for (let y=0; y<rows; y++) for (let x=0; x<cols; x++) {
    const [u,v] = project(x/(cols-1),y/(rows-1));
    const a=Math.min(w,Math.max(0,u*w)), b=Math.min(h,Math.max(0,v*h));
    const left=Math.min(w-1,Math.floor(a)), top=Math.min(h-1,Math.floor(b));
    const dx=a-left, dy=b-top, stride=info.width*3;
    for (let k=0;k<3;k++) {
      const j=(top*info.width+left)*3+k;
      output[pos++]=Math.round((data[j]*(1-dx)+data[j+3]*dx)*(1-dy) + (data[j+stride]*(1-dx)+data[j+stride+3]*dx)*dy);
    }
  }
  return sharp(output,{raw:{width:cols,height:rows,channels:3}}).png().toBuffer();
}
