// A banner's or a signature picture's image, loaded once with the user's
// token, as a blob URL a page can show; null when it cannot be had.
import { getToken } from "../../auth";

const loaded = new Map<string, Promise<string | null>>();

export function pictureUrl(id: string): Promise<string | null> {
  const known = loaded.get(id);
  if (known) return known;
  const loading = fetch(`/v1/email-banners/${encodeURIComponent(id)}/file`, { headers: { Authorization: `Bearer ${getToken() ?? ""}` } })
    .then(async (res) => (res.ok ? URL.createObjectURL(new Blob([await res.arrayBuffer()], { type: res.headers.get("content-type") ?? "" })) : null))
    .catch(() => null);
  loaded.set(id, loading);
  void loading.then((url) => { if (!url) loaded.delete(id); }); // asked for again next time
  return loading;
}
