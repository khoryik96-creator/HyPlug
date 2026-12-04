// A record just saved, written into the page's copy (1.122.2): any read of it
// already on its way is stopped first. Otherwise that read, begun before the
// save, finishes after it and puts back the record as it was before: the page
// shows the old values (a screening call's salary notes showed this, under
// load) until the next read.
import type { QueryClient, QueryKey } from "@tanstack/react-query";

export async function keepSaved(client: QueryClient, key: QueryKey, saved: unknown): Promise<void> {
  await client.cancelQueries({ queryKey: key, exact: true });
  client.setQueryData(key, saved);
}
