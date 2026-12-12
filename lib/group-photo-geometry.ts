export type Box = { x: number; y: number; w: number; h: number };
type Bridge = {left:number;right:number; legWidth:number};
export type Framing = { holder: Box; face: Box; foot: number; standLeft: number; standRight: number; hooks: boolean; bridgeTop?: number; silver?: Bridge };

// Look for the bright, outward-sloping legs of a single silver bridge on a
// dark surface. Stop at the first fall in brightness before its reflection.
function silverBridge(pixels: Uint8ClampedArray, w: number, h: number, holder: Box) {
  const bottom=holder.y+holder.h, center=Math.round(holder.x+holder.w/2);
  const half=Math.floor(holder.w/2);
  function light(x:number,y:number) {
    const i=4*(y*w+x);
    return (pixels[i]+pixels[i+1]*2+pixels[i+2])/4;
  }
  function leg(y:number,sign:number) {
    let first=0, last=0, peak=0;
    for (let dx=Math.floor(half*.4);dx<half;dx++) {
      const v=light(center+dx*sign,y);
      if (v<82) continue;
      if (!first) first=dx;
      last=dx;
      peak=Math.max(peak,v);
    }
    if (peak<105 || last-first<2 || last-first>half*.24) return;
    return {outer:center+last*sign, width:last-first+1, peak};
  }
  let start:Bridge|undefined, last:Bridge|undefined;
  let top=0, foot=0, peak=0;
  for (let y=bottom;y<Math.min(h-1,bottom+h*.135);y++) {
    const a=leg(y,-1), b=leg(y,1);
    if (!a || !b || light(center,y)>68 || Math.min(a.peak,b.peak)<peak*.68) {
      if (start || y>bottom+1) break;
      continue;
    }
    last={left:a.outer,right:b.outer,legWidth:(a.width+b.width)/2};
    if (!start) {start=last;top=y;}
    foot=y+1;
    peak=Math.max(peak,Math.min(a.peak,b.peak));
  }
  if (start && last && foot-top>=5 && start.left-last.left>=2 && last.right-start.right>=2) {
    return {foot, left:last.left, right:last.right+1, silver:{
      left:start.left, right:start.right+1, legWidth:(start.legWidth+last.legWidth)/2
    }};
  }
}

// All distances below use the same isotropic survey pixels, including rotated cards.
// The physical reference is the paper insert (2.5 × 3.5 inches), inside either holder.
export function measureCard(pixels: Uint8ClampedArray, w: number, h: number, graded: boolean, studio: boolean): Framing {
  const stride = w + 1;
  const vertical = new Float32Array(stride * (h + 1));
  const horizontal = new Float32Array(vertical.length);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = 4 * (y * w + x);
    const edge = (offset: number) => {
      const a = i - offset, b = i + offset;
      return Math.min(42, Math.max(Math.abs(pixels[a] - pixels[b]), Math.abs(pixels[a+1] - pixels[b+1]), Math.abs(pixels[a+2] - pixels[b+2])));
    };
    const k = y * stride + x;
    vertical[k + stride] = vertical[k] + edge(4);
    horizontal[k + 1] = horizontal[k] + edge(4 * w);
  }
  function border(x: number, y: number, rw: number, rh: number) {
    const l = Math.max(1, Math.round(x)), r = Math.min(w - 2, Math.round(x + rw));
    const t = Math.max(1, Math.round(y)), b = Math.min(h - 2, Math.round(y + rh));
    if (r <= l || b <= t) return 0;
    const v = (col: number) => (vertical[b * stride + col] - vertical[t * stride + col]) / (b - t);
    const u = (row: number) => (horizontal[row * stride + r] - horizontal[row * stride + l]) / (r - l);
    return (v(l) + v(r) + u(t) + u(b) + Math.min(v(l), v(r)) + Math.min(u(t), u(b))) / 6;
  }
  let holder: Box = { x: 0, y: 0, w, h };
  if (studio) {
    // Trace the outside of both vertical rims through the central part of the photo.
    // The slanted window light and horizontal tabletop have little vertical continuity.
    const t = Math.round(.38 * h), mid = Math.round(.5 * h), b = Math.round(.62 * h);
    // A diagonal Color Match stripe may cross just one half of the band.
    // A holder rim must continue above and below the centre.
    const rim = (x: number) => Math.min(
      (vertical[mid * stride + x] - vertical[t * stride + x]) / Math.max(1, mid - t),
      (vertical[b * stride + x] - vertical[mid * stride + x]) / Math.max(1, b - mid)
    );
    const middle = Math.floor(w / 2);
    let left = 1, right = w - 2;
    while (left < middle && rim(left) < 11) left++;
    while (right > middle && rim(right) < 11) right--;
    if (right - left > w * .26) {
      const sideStrength = (x: number, y: number, sign: number) => {
        let peak = 0;
        for (let j = -1; j <= 5; j++) {
          const col = Math.max(1, Math.min(w - 2, x + sign * j));
          peak = Math.max(peak, (vertical[(y + 2) * stride + col] - vertical[(y - 1) * stride + col]) / 3);
        }
        return peak;
      };
      const end = (step: number) => {
        let quiet = 0, last = Math.round(.5 * h);
        for (let y = last; y >= 2 && y < h - 3; y += step) {
          if (Math.min(sideStrength(left, y, 1), sideStrength(right, y, -1)) >= 8) { last = y; quiet = 0; }
          else if (++quiet >= 4) break;
        }
        return last;
      };
      const top = Math.max(0, end(-1) - 1), bottom = Math.min(h, end(1) + 1);
      if (bottom - top > h * .22) holder = { x: left, y: top, w: right - left + 1, h: bottom - top };
    }
  }
  const short = Math.min(holder.w, holder.h), long = Math.max(holder.w, holder.h);
  let face = holder, best = -Infinity;
  // A raw portrait photograph can contain a landscape card (or the reverse).
  for (const wide of studio ? [holder.w > holder.h] : [false, true]) {
    const maxShort = wide ? Math.min(holder.h, holder.w * 5 / 7) : Math.min(holder.w, holder.h * 5 / 7);
    const expectedShort = Math.min(short * (studio ? graded ? .80 : .86 : .95), long * 5 / 7);
    for (let s = Math.max(2, Math.round(expectedShort * (studio ? .81 : .43))); s <= maxShort; s++) {
      const rw = wide ? s * 7 / 5 : s, rh = wide ? s : s * 7 / 5;
      const freeX = holder.w - rw, freeY = holder.h - rh;
      for (let dx = 0; dx <= freeX + .5; dx += 2) for (let dy = 0; dy <= freeY + .5; dy += 2) {
        const x = holder.x + dx, y = holder.y + dy;
        const targetY = studio && !wide ? (graded ? .78 : .62) : .5;
        const xDeviation = wide && graded ? Math.min(Math.abs(dx - .2 * freeX), Math.abs(dx - .8 * freeX)) : Math.abs(dx - .5 * freeX);
        const score = border(x, y, rw, rh) - 44 * Math.abs(s / expectedShort - 1) - 48 * (xDeviation / holder.w + Math.abs(dy - freeY * targetY) / holder.h);
        if (score > best) { best = score; face = { x, y, w: rw, h: rh }; }
      }
    }
  }
  const bottom = holder.y + holder.h, middle = holder.x + holder.w / 2;
  const row = (y:number, l:number, r:number) => {
    if (y<1 || y>=h-1) return 0;
    const a=Math.max(1,Math.round(l)), b=Math.min(w-1,Math.round(r));
    return b>a ? (horizontal[y*stride+b]-horizontal[y*stride+a])/(b-a) : 0;
  };

  // A horizontal ticket can have its label above the print, rather than along
  // the side of a rotated standard slab. Require four independent inner edges.
  if (studio && graded && holder.w>holder.h && holder.h>=60) {
    function peak(start:number,end:number,score:(i:number)=>number) {
      let best=Math.ceil(start);
      for (let i=best+1;i<=end;i++) if (score(i)>score(best)) best=i;
      return best;
    }
    const {x,y,w:width,h:height}=holder;
    const across=(i:number)=>row(i,x+.12*width,x+.88*width);
    const header=peak(y+.17*height,y+.27*height,across);
    const top=peak(y+.28*height,y+.39*height,across);
    const base=peak(y+.84*height,y+.955*height,across);
    const side=(i:number)=>(vertical[base*stride+i]-vertical[top*stride+i])/(base-top);
    const l=peak(x+.035*width,x+.12*width,side), r=peak(x+.88*width,x+.965*width,side);
    if (Math.min(across(header),across(top),across(base),side(l),side(r))>=22 &&
        (r-l)/(base-top)>1.75 && top-header>height*.04) {
      face={x:l,y:top,w:r-l,h:base-top};
    }
  }

  let foot = bottom, standLeft = middle - holder.w * .28, standRight = middle + holder.w * .28;
  let bridgeTop: number | undefined;
  let hooks=false;
  if (studio) {
    const half=holder.w/2;
    // Old horizontal holders sometimes have a real loop above the top edge.
    // Width alone would cut a piece of background out of every flat lay.
    if (holder.w>holder.h && holder.y>h*.08) {
      let curved=0;
      for (let y=holder.y-3;y>=holder.y-holder.h*.115;y--) {
        if (row(y,middle-half*.1,middle+half*.1)>12) curved++;
      }
      hooks=curved>=3;
    }
    const bridge=silverBridge(pixels,w,h,holder);
    if (bridge) return {holder,face,hooks,foot:bridge.foot,standLeft:bridge.left,standRight:bridge.right,silver:bridge.silver};
    // Follow both support legs from the rim. Stop at the first quiet gap.
    // Table edges are continuous horizontally, reflections extend vertically.
    let gap=0;
    for (let y=bottom+2;y<=Math.min(h-3,bottom+h*.135);y++) {
      let l=w, r=0, leftCount=0, rightCount=0;
      for (let x=Math.ceil(middle-half*.94);x<=middle+half*.94;x++) {
        if (Math.abs(x-middle)<half*.30) continue;
        const strength=(vertical[(y+2)*stride+x]-vertical[(y-1)*stride+x])/3;
        if (strength<11 || row(y,x,x+1)<15) continue;
        l=Math.min(l,x); r=Math.max(r,x);
        if (x<middle) leftCount++; else rightCount++;
      }
      if (leftCount>=3 && rightCount>=3) {
        foot=y+1;
        standLeft=l-1;
        standRight=r+1;
        gap=0;
      } else if (++gap>=4 && (foot>bottom || gap>=7)) break;
    }
    if (foot>bottom) {
      // Estimate the ridge of the continuous V at the centre. The old cutout
      // removed the connecting edge and left two apparently separate feet.
      const depth=foot-bottom;
      let best=0;
      for (let level=2;level<=depth*.74;level++) {
        let score=0;
        for (let i=1;i<=16;i++) {
          const u=i/19, y=Math.round(bottom+level+u*(depth-level-1));
          const a=middle+(standLeft-middle)*u, b=middle+(standRight-middle)*u;
          score+=Math.min(row(y,a-1,a+2),row(y,b-1,b+2));
        }
        if (score>best) {best=score;bridgeTop=Math.min(foot-1,bottom+level+2);}
      }
      if (best<16*10) bridgeTop=undefined;
    }
  }
  return { holder, face, foot, standLeft, standRight, hooks, bridgeTop };
}

export const groupPhotoLimit = 36;
export const groupStageLimit = 5;
export const groupStyles = {
  stage: { zh: "精选陈列", en: "Display plinth", min: 1, max: groupStageLimit },
  tiers: { zh: "错层看台", en: "Stepped plinth", min: 3, max: 7 },
  wall: { zh: "系列展墙", en: "Gallery wall", min: 1, max: groupPhotoLimit },
  mosaic: { zh: "无缝拼图", en: "Card mosaic", min: 1, max: 4096 }
} as const;
export type ExhibitSize = { width: number; height: number; faceLong: number };
export type GroupPhotoStyle = keyof typeof groupStyles;

export function planGroupPhoto(exhibits: ExhibitSize[], style: Exclude<GroupPhotoStyle,"mosaic">, title: boolean) {
  if (exhibits.length < groupStyles[style].min || exhibits.length > groupStyles[style].max) throw new RangeError("Invalid exhibit count");
  const wall = style === "wall", width = 2400, inset = wall ? 85 : 80;
  const columns = wall ? Math.min(exhibits.length, exhibits.length > 12 ? 4 : 3) : exhibits.length;
  const rows = Math.ceil(exhibits.length / columns), cell = (width - 2 * inset) / columns;
  const maxHeight = wall ? 680 : 1020, header = title && wall ? 176 : wall ? 65 : 54;
  // Solve once for the entire wall. A large slab or a wide card reduces the common
  // scale, so the incomplete final row and the centrepiece share the same face size.
  const faceLong = Math.min(...exhibits.map(item => Math.min(cell * .91 * item.faceLong / item.width, maxHeight * item.faceLong / item.height)));
  const objectHeights = exhibits.map(item => item.height * faceLong / item.faceLong);
  const lifts = exhibits.map(() => 0);
  if (style === "tiers") {
    const step = Math.min(cell * .19, Math.max(...objectHeights) * .16);
    for (let left = 1, right = columns - 2; left <= right; left++, right--) {
      // A landscape centrepiece sits lower on its stand than a portrait slab.
      // Raise the paired plinths together so the centre is visibly highest.
      const outer = Math.max(objectHeights[left-1], objectHeights[right+1]);
      const inner = Math.min(objectHeights[left], objectHeights[right]);
      const lift = lifts[left-1] + Math.max(step, outer - inner + step * .25);
      lifts[left] = lift;
      lifts[right] = lift;
    }
  }
  const bay = Math.ceil(Math.max(...objectHeights.map((height, i) => height + lifts[i])) + (wall ? 213 : 248)), gap = wall ? 20 : 0;
  const height = header + rows * (bay + gap) + (title && !wall ? 95 : 25);
  const items = exhibits.map((item, i) => {
    const row = Math.floor(i / columns), count = Math.min(columns, exhibits.length - row * columns);
    const scale = faceLong / item.faceLong;
    const cx = width / 2 + (i % columns - (count - 1) / 2) * cell;
    const foot = header + row * (bay + gap) + bay - (wall ? 102 : 116);
    return { cx, foot: foot - lifts[i], lift: lifts[i], width: item.width * scale, height: item.height * scale, scale };
  });
  return { width, height, inset, rows, columns, header, bay, gap, faceLong, items };
}
