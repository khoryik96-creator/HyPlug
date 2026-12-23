// The company's email banners, with their images loaded (with the user's
// token) as blob URLs the editor can show.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { api, throwFor, unwrap } from "../../api/client";
import { emailBannersKey } from "../../api/keys";
import { getToken } from "../../auth";
import { pictureUrl } from "./pictureUrl";

export function useBanners() {
  const queryClient = useQueryClient();
  const list = useQuery({ queryKey: emailBannersKey, queryFn: async () => unwrap(await api.GET("/v1/email-banners")).items });
  const [urls, setUrls] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    for (const b of list.data ?? []) {
      if (urls[b.id]) continue;
      void pictureUrl(b.id).then((url) => { if (url && !cancelled) setUrls((u) => ({ ...u, [b.id]: url })); });
    }
    return () => { cancelled = true; };
  }, [list.data, urls]);

  const upload = useMutation({
    mutationFn: async (file: File) => {
      const body = new FormData();
      body.append("file", file);
      const res = await fetch("/v1/email-banners", { method: "POST", body, headers: { Authorization: `Bearer ${getToken() ?? ""}` } });
      if (!res.ok) await throwFor(res);
      return (await res.json()) as { id: string };
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: emailBannersKey }),
  });

  return { banners: list.data ?? [], urls, upload };
}
