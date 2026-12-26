import "server-only";
import type { StudioAlbum } from "./studio-album";
import { composeAlbum } from "./studio-album-render";
import { studioPhotos } from "./studio-source";

export async function albumSources(album:StudioAlbum) {
  const photos=await studioPhotos(album.cardId);
  const front=photos.find(p=>p.id===album.front.id && p.version===album.front.version);
  const back=photos.find(p=>p.id===album.back.id && p.version===album.back.version);
  if (!front || !back || front.file===back.file) throw new Error("双面画册原照已更改，请重新确认正背面。");
  return {front,back};
}

export async function renderAlbum(album:StudioAlbum,maximum?:number) {
  const {front,back}=await albumSources(album);
  const result=await composeAlbum(album,front.file,back.file,maximum);
  await albumSources(album);
  return result;
}
