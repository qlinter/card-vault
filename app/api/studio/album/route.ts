import { accountStatus } from "@/lib/account-server";
import { parseAlbum } from "@/lib/studio-album";
import { renderAlbum } from "@/lib/studio-album-service";

export async function GET(request:Request) {
  if (!(await accountStatus()).authenticated) return new Response(null,{status:403});
  const query=new URL(request.url).searchParams;
  const value=query.get("view");
  if (!value || value.length>4096) return new Response(null,{status:400});
  const download=query.get("download")==="jpg";
  try {
    const album=parseAlbum(JSON.parse(value));
    if (!album) return new Response(null,{status:400});
    const {bytes,horizontal}=await renderAlbum(album,download ? 3200 : 1600);
    return new Response(new Uint8Array(bytes),{headers:{
      "Content-Type":"image/jpeg","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff",
      "X-Album-Layout":horizontal?"stacked":"paired",
      ...(download ? {"Content-Disposition":'attachment; filename="Card-Vault-album-'+album.front.version.slice(0,12)+'.jpg"'} : {})
    }});
  } catch {
    return new Response(null,{status:409});
  }
}
