import { parseFrame, type Quad } from "./studio-framing.ts";
import type { CardImageRotation } from "./card-image-rotation.ts";

export type AlbumSide={id:string;version:string;rotation:CardImageRotation;points?:Quad;confirmed:true};
export type StudioAlbum={cardId:string;front:AlbumSide;back:AlbumSide;tone:"ivory"|"slate"};

function side(value:unknown):AlbumSide | null {
  const frame=parseFrame(value);
  if (!frame || frame.rotation==null) return null;
  const {id,version,confirmed}=value as AlbumSide;
  if (typeof id!=="string" || !id || id.length>128 || typeof version!=="string" || !/^[a-f0-9]{64}$/.test(version) ||
    confirmed!==true) return null;
  return {id,version,rotation:frame.rotation,points:frame.points,confirmed:true};
}

export function parseAlbum(value:unknown):StudioAlbum | null {
  if (!value || typeof value!=="object") return null;
  const {cardId,tone,front,back}=value as StudioAlbum;
  const a=side(front),b=side(back);
  if (!a || !b || a.id===b.id || typeof cardId!=="string" || !cardId || cardId.length>128 ||
    tone!=="ivory" && tone!=="slate") return null;
  return {cardId,tone,front:a,back:b};
}

export function parseAlbums(value:unknown):StudioAlbum[] {
  if (value===undefined || value===null || value==="") return [];
  const error=new Error("双面画册设置无效，请重新确认正背面。");
  if (typeof value==="string") {
    try { value=JSON.parse(value); } catch { throw error; }
  }
  if (!Array.isArray(value)) throw error;
  const result:StudioAlbum[]=[];
  const seen=new Set<string>();
  for (const entry of value) {
    const album=parseAlbum(entry);
    if (!album || seen.has(album.cardId)) throw error;
    seen.add(album.cardId);
    result.push(album);
  }
  return result;
}

// For the owner's local preview only. Public packages receive the flattened
// image with no source URLs, image IDs, proof metadata or crop coordinates.
export function albumPreviewUrl(album:StudioAlbum) {
  return "/api/studio/album?view="+encodeURIComponent(JSON.stringify(album));
}
