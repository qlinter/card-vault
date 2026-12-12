import sharp from "sharp";

type Point = { x: number; y: number };
type Bounds = {left:number; top:number; width:number; height:number};
type Size = { width: number; height: number };

function fractions(value: unknown, count: number): value is number[] {
  return Array.isArray(value) && value.length === count &&
    value.every(n => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1);
}

function region(box: unknown, size: Size, label = false): Bounds | undefined {
  if (!fractions(box,4)) return;
  const [x,y,r,b] = box;
  const w = r-x, h = b-y;
  if (label) {
    if (Math.min(w,h)<.025 || Math.max(w,h)<.12 || w*h>.32) return;
  } else if (Math.min(w,h)<.23 || w*h<.18) return;
  const margin = label ? .015 : .08;
  const left = Math.max(0,Math.floor((x-margin)*size.width));
  const top = Math.max(0,Math.floor((y-margin)*size.height));
  return { left, top, width:Math.min(size.width,Math.ceil((r+margin)*size.width))-left,
    height:Math.min(size.height,Math.ceil((b+margin)*size.height))-top };
}

// Only the inspection request sees this detail. It is never pasted over a label.
export async function labelEvidence(source: Buffer, size: Size, box: unknown, rotation: number) {
  const bounds = region(box,size,true);
  if (!bounds || Math.min(bounds.width,bounds.height)<24) return;
  // Materialise the original-coordinate crop before applying a quarter turn.
  const detail=await sharp(source).extract(bounds).png().toBuffer();
  return sharp(detail).rotate(rotation)
    .resize(1280,1280,{fit:"inside",withoutEnlargement:true}).jpeg({quality:98,chromaSubsampling:"4:4:4"}).toBuffer();
}

function corners(value: unknown, box: unknown, {width,height}: Size) {
  if (!fractions(value,8) || !fractions(box,4)) return;
  const p: Point[] = [];
  for (let i=0;i<8;i+=2) p.push({x:value[i]*(width-1),y:value[i+1]*(height-1)});
  const xs = p.map(q=>q.x), ys = p.map(q=>q.y);
  const enclosing = [Math.min(...xs)/width,Math.min(...ys)/height,Math.max(...xs)/width,Math.max(...ys)/height];
  if (enclosing.some((n,i)=>Math.abs(n-box[i])>.024)) return;
  const [a,b,c,d]=p;
  const lengths=[b.x-a.x,c.y-b.y,c.x-d.x,d.y-a.y];
  const offsets=[b.y-a.y,c.x-b.x,c.y-d.y,d.x-a.x];
  if (lengths.some((n,i)=>n<72 || Math.abs(offsets[i])>n*.14)) return;
  if (Math.abs(lengths[0]/lengths[2]-1)>.12 || Math.abs(lengths[1]/lengths[3]-1)>.12) return;
  if (Math.max(...offsets.map(Math.abs))<2) return;
  return p;
}

// Require a real edge along all four predicted sides, not just four plausible points.
function supported(p: Point[], rgb: Buffer, width: number, height: number) {
  return p.every(({x,y},i)=>{
    const end=p[(i+1)%4];
    const dx=i%2 ? 1 : 0, dy=1-dx;
    let hits=0;
    for (let j=1;j<24;j++) {
      const u=Math.round(x+(end.x-x)*j/24), v=Math.round(y+(end.y-y)*j/24);
      if (u<4 || u>=width-4 || v<4 || v>=height-4) continue;
      const origin=3*(v*width+u), step=3*(dy*width+dx);
      for (let k=-2;k<=2;k++) {
        const l=origin+(k-2)*step, r=origin+(k+2)*step;
        if (Math.max(Math.abs(rgb[l]-rgb[r]),Math.abs(rgb[l+1]-rgb[r+1]),Math.abs(rgb[l+2]-rgb[r+2]))>=20) {
          hits++;
          break;
        }
      }
    }
    return hits>=17;
  });
}

// Inverse homography from the unit square to the observed quadrilateral.
// Keep a safety border and abandon the transform if it would sample off the photo.
async function straighten(source: Buffer, p: Point[], size: Size) {
  const {width,height}=size;
  const rgb=await sharp(source).flatten({background:"#fff"}).toColourspace("srgb").raw().toBuffer();
  if (!supported(p,rgb,width,height)) return;
  const [a,b,c,d]=p;
  const dx=b.x-c.x, dy=b.y-c.y, ex=d.x-c.x, ey=d.y-c.y;
  const sx=a.x-b.x+c.x-d.x, sy=a.y-b.y+c.y-d.y, det=dx*ey-ex*dy;
  const g=(sx*ey-ex*sy)/det, h=(dx*sy-sx*dy)/det;
  if (!Number.isFinite(g+h) || Math.abs(g)+Math.abs(h)>.22) return;
  const ax=b.x-a.x+g*b.x, bx=d.x-a.x+h*d.x, ay=b.y-a.y+g*b.y, by=d.y-a.y+h*d.y;
  const dist=(q:Point,r:Point)=>Math.hypot(q.x-r.x,q.y-r.y);
  const w=Math.round((dist(a,b)+dist(c,d))/2), t=Math.round((dist(a,d)+dist(b,c))/2);
  const pad=Math.ceil(Math.min(w,t)*.05), outWidth=w+2*pad, outHeight=t+2*pad;
  const out=Buffer.alloc(outWidth*outHeight*3);
  let offset=0;
  for (let row=0;row<outHeight;row++) {
    const v=(row-pad)/(t-1);
    for (let col=0;col<outWidth;col++) {
      const u=(col-pad)/(w-1), scale=1/(1+g*u+h*v);
      const x=(ax*u+bx*v+a.x)*scale, y=(ay*u+by*v+a.y)*scale;
      if (x<0 || x>=width-1 || y<0 || y>=height-1) return;
      const ix=Math.floor(x), iy=Math.floor(y), fx=x-ix, fy=y-iy;
      const j=3*(iy*width+ix), k=j+3*width;
      for (let channel=0;channel<3;channel++) {
        const top=rgb[j+channel]*(1-fx)+rgb[j+channel+3]*fx;
        const bottom=rgb[k+channel]*(1-fx)+rgb[k+channel+3]*fx;
        out[offset++]=Math.round(top*(1-fy)+bottom*fy);
      }
    }
  }
  return sharp(out,{raw:{width:outWidth,height:outHeight,channels:3}}).png().toBuffer();
}

export async function alignStudioFront(source: Buffer, size: Size, box: unknown, vertices: unknown) {
  const bounds=region(box,size);
  if (!bounds) return source;
  const points=corners(vertices,box,size);
  const corrected=points && await straighten(source,points,size);
  return corrected ?? sharp(source).extract(bounds).png().toBuffer();
}
