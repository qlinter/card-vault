import sharp, { type OverlayOptions } from "sharp";
import { selectStudioPhoto } from "./studio-selection.ts";
import type { AlbumSide, StudioAlbum } from "./studio-album.ts";

async function sidePixels(file:string|Buffer,side:AlbumSide) {
  const source=await selectStudioPhoto(file,side.points,2400);
  return sharp(source).rotate(side.rotation).png().toBuffer({resolveWithObject:true});
}

// The original planes are the only card pixels. No generated card, invented
// lettering, inpainting or uncertain texture alignment enters this composition.
export async function composeAlbum(album:StudioAlbum,a:string|Buffer,b:string|Buffer,maximum=3200) {
  const sides=[await sidePixels(a,album.front),await sidePixels(b,album.back)];
  const horizontal=sides[0].info.width>sides[0].info.height;
  const sizes=sides.map(({info})=>{
    const long=Math.max(info.width,info.height);
    return {width:info.width/long,height:info.height/long};
  });
  const gap=.068,pad=.098;
  const range=(axis:"width"|"height",stack:boolean)=>stack ?
    sizes[0][axis]+sizes[1][axis]+gap : Math.max(sizes[0][axis],sizes[1][axis]);
  const w=range("width",!horizontal)+2*pad,h=range("height",horizontal)+2*pad;
  const unit=maximum/Math.max(w,h);
  const width=Math.round(w*unit),height=Math.round(h*unit);
  const dark=album.tone==="slate";
  const colors=dark ? ["#525960","#363a40","#262b30"] : ["#fbf7ef","#f0e9dc","#ddd2c1"];
  const paper=Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <defs><linearGradient id="paper" x2="62%" y2="100%"><stop stop-color="${colors[0]}"/><stop offset=".64" stop-color="${colors[1]}"/><stop offset="1" stop-color="${colors[2]}"/></linearGradient></defs>
    <rect width="100%" height="100%" fill="url(#paper)"/>
    <rect x="1.5%" y="1.5%" width="97%" height="97%" fill="none" stroke="${dark?"#d6d2c9":"#79694d"}" stroke-opacity=".19" stroke-width="${Math.max(1,unit/1100)}"/>
  </svg>`);
  const layers:OverlayOptions[]=[];
  for (let i=0;i<2;i++) {
    const size=sizes[i];
    const cols=Math.max(1,Math.round(size.width*unit)),rows=Math.max(1,Math.round(size.height*unit));
    const left=horizontal ? Math.round((width-cols)/2) : Math.round(unit*(pad+(i ? sizes[0].width+gap : 0)));
    const top=horizontal ? Math.round(unit*(pad+(i ? sizes[0].height+gap : 0))) : Math.round((height-rows)/2);
    const margin=Math.ceil(unit*.045);
    const shadow=await sharp({create:{width:cols,height:rows,channels:4,background:{r:14,g:13,b:12,alpha:dark ? .48 : .26}}})
      .extend({top:margin,bottom:margin,left:margin,right:margin,background:"#0000"}).png().toBuffer();
    const blurred=await sharp(shadow).blur(Math.max(1,unit*.014)).png().toBuffer();
    layers.push({input:blurred,left:left-margin+Math.round(unit*.004),top:top-margin+Math.round(unit*.013)});
    const face=await sharp(sides[i].data).resize(cols,rows,{fit:"fill"}).png().toBuffer();
    layers.push({input:face,left,top});
  }
  const bytes=await sharp(paper).composite(layers).removeAlpha().jpeg({quality:96,chromaSubsampling:"4:4:4"}).toBuffer();
  return {bytes,width,height,horizontal};
}
