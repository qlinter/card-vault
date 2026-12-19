export function showcaseSourceCookie(guest: boolean) {
  return guest ? "card-vault-guest-showcase-source" : "card-vault-showcase-source";
}

export function rememberShowcaseSource(guest: boolean, studio: boolean) {
  document.cookie = showcaseSourceCookie(guest) + "=" + (studio ? "studio" : "original") + "; Path=/; Max-Age=31536000; SameSite=Strict";
}

export function studioImageUrl(id: string, thumbnail = false, version?: string | null) {
  const source = thumbnail ? "thumbnail" : "png";
  return "/api/immersive?studio=" + source + "&id=" + encodeURIComponent(id) + versionQuery(version);
}

export function studioPreviewUrl(name: string, options?: { version?: string | null; candidate?: string }) {
  const query = options?.candidate !== undefined ? "&candidate=" + encodeURIComponent(options.candidate) : versionQuery(options?.version);
  return "/api/studio?image=" + encodeURIComponent(name) + query;
}

function versionQuery(version?: string | null) {
  return version ? "&v=" + encodeURIComponent(version) : "";
}
