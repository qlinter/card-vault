import "server-only";
import { createHash } from "node:crypto";
import { lstat, realpath } from "node:fs/promises";
import path from "node:path";
import { cardImageOrder } from "./card-image-order";
import { prisma } from "./prisma";
import { getUploadsDir } from "./storage-paths";

export type SourceRef={id:string; version:string};
export const studioPhotosSelect={orderBy:cardImageOrder,select:{id:true,path:true,rotation:true},take:5};

// Resolve only a photo already owned by this card. Never accept a path or an
// external image URL from an editor, a pending job or a share configuration.
export async function studioPhotos(id:string) {
  const card=await prisma.card.findUnique({where:{id},select:{images:studioPhotosSelect}});
  if (!card) return [];
  const root=await realpath(getUploadsDir()).catch(()=>null);
  if (!root) return [];
  const list=await Promise.all(card.images.map(async (image,index)=>{
    if (!/^\/media\/[\w.-]+\.(?:webp|jpe?g|png)$/i.test(image.path)) return null;
    const file=path.join(root,path.basename(image.path));
    const stat=await lstat(file).catch(()=>null);
    if (!stat?.isFile() || path.dirname(await realpath(file).catch(()=>""))!==root) return null;
    const version=createHash("sha256").update(JSON.stringify([id,image.id,image.path,image.rotation,stat.size,stat.mtimeMs,stat.ctimeMs])).digest("hex");
    return {index,id:image.id,url:image.path,rotation:image.rotation,version,file};
  }));
  return list.filter(image=>image!==null);
}

export async function studioSource(id:string,ref?:{id:string;version?:string}) {
  const images=await studioPhotos(id);
  const source=ref ? images.find(item=>item.id===ref.id) : images.find(item=>item.index===0);
  if (!source || ref?.version && source.version!==ref.version) return null;
  return source;
}

export function publicPhoto({id,url,rotation,version}:Awaited<ReturnType<typeof studioPhotos>>[number]) {
  return {id,url,rotation,version};
}
