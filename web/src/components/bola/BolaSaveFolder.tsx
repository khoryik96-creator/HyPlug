// Save to folder (1.250.0): what Bola offers after a search, and "add Arif
// Rahman to that folder too". Nothing happens until the recruiter confirms;
// then it goes through the folders endpoints as them (their folders, their
// audit), and those already in the folder are skipped and counted.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";

import { api, type Schemas, unwrap } from "../../api/client";
import { assistantAnswersKey, foldersKey } from "../../api/keys";
import { ErrorMessage } from "../ErrorMessage";
import { useFolderList } from "../folders/useFolders";
import { folderHref, giveAgain, lastFolder, namedFolder, pickFolder, SAVE_MOST, SHOWN } from "./bolaFound";

type Answer = Schemas["AssistantAnswer"];
type Folder = Schemas["Folder"];
const chatKey = assistantAnswersKey("chat", "me");

export type Saved = { said: string; folderId: string };

/** Who of ids are in the folder already (the folders module's own memberships). */
async function inFolder(folderId: string, ids: string[]): Promise<Set<string>> {
  const got = unwrap(await api.POST("/v1/folders/memberships", { body: { kind: "candidate", itemIds: ids } })).items;
  return new Set(got.find((m) => m.folderId === folderId)?.itemIds ?? []);
}

/** Puts ids in a folder, skipping (and counting) those in it already. */
async function putIn(folder: { id: string; name: string }, ids: string[], fresh: boolean): Promise<Saved> {
  const there = fresh ? new Set<string>() : await inFolder(folder.id, ids);
  const add = ids.filter((id) => !there.has(id));
  if (add.length > 0) unwrap(await api.POST("/v1/folders/{folderId}/items", { params: { path: { folderId: folder.id } }, body: { itemIds: add } }));
  const skipped = ids.length - add.length;
  const said = add.length === 0 ? `All ${String(ids.length)} already in ${folder.name}`
    : `Saved ${String(add.length)} to ${folder.name}${skipped > 0 ? ` (${String(skipped)} already there)` : ""}`;
  return { said: said.slice(0, 120), folderId: folder.id };
}

/** Marks offer index of an answer done with the folder it saved to, for every device (and "that folder"). */
export function useMarkDone(answerId: string | undefined, index: number) {
  const client = useQueryClient();
  return async (saved: Saved) => {
    void client.invalidateQueries({ queryKey: foldersKey });
    if (!answerId) return;
    const marked = await api.POST("/v1/assistant/answers/{answerId}/actions/{index}/done", {
      params: { path: { answerId, index } }, body: { said: saved.said, folderId: saved.folderId },
    }).catch(() => null);
    if (marked?.data) {
      const answer = marked.data;
      client.setQueryData<Answer[]>(chatKey, (old) => old?.map((x) => (x.id === answer.id ? answer : x)));
    }
  };
}

/** What was saved, with the folder to open. */
export function SavedLine({ said, folderId }: { said: string; folderId?: string | null }) {
  return <p className="bola-action-done" role="status">✓ {said}{folderId && <> · <a href={folderHref(folderId)} onClick={() => { giveAgain(folderHref(folderId)); }}>Open folder</a></>}</p>;
}

/**
 * The Save to folder offer under a search: a new folder (its name suggested,
 * editable) or one of theirs, and how many: the top 10, 20, or all found up to
 * 50. Saved only on Save.
 */
export function SaveToFolder({ ids, name, named, onSaved }: { ids: string[]; name: string; named?: string | null; onSaved: (s: Saved) => Promise<void> | void }) {
  const [open, setOpen] = useState(false);
  const folders = useFolderList("candidate", open);
  const mine = folders.data ?? [];
  const known = pickFolder(mine, named);
  const [into, setInto] = useState<"new" | "existing" | null>(null);
  const where = into ?? (known ? "existing" : "new");
  const [title, setTitle] = useState(named && !known ? named : name);
  const [chosen, setChosen] = useState("");
  const folderId = chosen || known?.id || "";
  const total = Math.min(ids.length, SAVE_MOST); // "all found, up to 50"
  const counts = [...[SHOWN, 20].filter((n) => n < total), total];
  const countLabel = (n: number) => (n < total ? `Top ${String(n)}` : ids.length > SAVE_MOST ? `Top ${String(n)}` : `All ${String(n)}`);
  const [count, setCount] = useState(Math.min(SHOWN, ids.length));
  const id = useId();
  const save = useMutation({
    mutationFn: async (): Promise<Saved> => {
      const some = ids.slice(0, count);
      if (where === "existing") {
        const f = mine.find((x) => x.id === folderId);
        if (!f) throw new Error("Choose one of your folders.");
        return putIn(f, some, false);
      }
      const n = title.trim();
      if (!n) throw new Error("Give the new folder a name.");
      const f = unwrap(await api.POST("/v1/folders", { body: { kind: "candidate", name: n.slice(0, 100) } }));
      return putIn(f, some, true);
    },
    onSuccess: async (s) => { await onSaved(s); },
  });
  if (!open) return <button type="button" className="secondary small" onClick={() => { setOpen(true); }}>Save to folder</button>;
  return (
    <form className="bola-save" aria-label="Save to folder" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <fieldset>
        <legend>Save to</legend>
        <label className="bola-save-choice">
          <input type="radio" name={`${id}-into`} checked={where === "new"} onChange={() => { setInto("new"); }} /> A new folder
        </label>
        {where === "new" && <input type="text" aria-label="New folder's name" maxLength={100} value={title} onChange={(e) => { setTitle(e.target.value); }} />}
        <label className="bola-save-choice">
          <input type="radio" name={`${id}-into`} checked={where === "existing"} disabled={mine.length === 0} onChange={() => { setInto("existing"); }} />
          {mine.length === 0 && folders.data ? " One of mine (you have none yet)" : " One of my folders"}
        </label>
        {where === "existing" && mine.length > 0 && (
          <FolderSelect folders={mine} value={folderId} onChange={setChosen} />
        )}
      </fieldset>
      <label className="bola-save-count">How many
        <select value={count} onChange={(e) => { setCount(Number(e.target.value)); }}>
          {counts.map((n) => <option key={n} value={n}>{countLabel(n)}</option>)}
        </select>
      </label>
      <div className="bola-save-buttons">
        <button type="submit" className="small" disabled={save.isPending || (where === "existing" && !folderId)}>{save.isPending ? "Saving…" : `Save ${String(count)}`}</button>
        <button type="button" className="secondary small" disabled={save.isPending} onClick={() => { setOpen(false); }}>Cancel</button>
      </div>
      <ErrorMessage error={folders.error ?? save.error} />
    </form>
  );
}

/**
 * "Add Arif Rahman to that folder too": the folder named, or for "that
 * folder" the one this chat saved to last, else one they choose. Added only when pressed.
 */
export function BolaFolderAdd({ a, answerId, index, name, mayUse }: { a: Schemas["AssistantAction"]; answerId: string; index: number; name: string; mayUse: boolean }) {
  const client = useQueryClient();
  const folders = useFolderList("candidate", mayUse && !a.done);
  const mine = folders.data ?? [];
  const named = namedFolder(a.folder);
  // The folder named, else the one this chat saved to before this answer; else none until they choose.
  const meant = pickFolder(mine, named, lastFolder(client.getQueryData<Answer[]>(chatKey), answerId));
  const [chosen, setChosen] = useState("");
  const folderId = chosen || meant?.id || "";
  const [saved, setSaved] = useState<Saved | null>(null);
  const mark = useMarkDone(answerId, index);
  const add = useMutation({
    mutationFn: async (): Promise<Saved> => {
      const f = mine.find((x) => x.id === folderId);
      if (!f) throw new Error("Choose one of your folders.");
      const s = await putIn(f, [a.candidateId], false);
      // Said without their name: what was done is told to the AI in later questions ("that folder").
      return { ...s, said: (s.said.startsWith("All ") ? `Already in ${f.name}` : `Added to ${f.name}`).slice(0, 120) };
    },
    onSuccess: async (s) => { setSaved(s); await mark(s); },
  });
  const done = a.done ?? saved?.said;
  const who = <a href={`#/candidates/${a.candidateId}`}>{name}</a>;
  return (
    <li className="bola-action">
      <p className="bola-action-what">Add {who} to {meant ? <><strong>{meant.name}</strong>{shared(meant)}</> : "a folder"}</p>
      {!done && named && mine.length > 0 && !pickFolder(mine, named) && (
        <p className="muted small">You have no folder called “{named}”: {meant ? "this is the one this chat saved to last" : "choose one"}.</p>
      )}
      {done ? <SavedLine said={done} folderId={a.folderId ?? saved?.folderId} />
        : !mayUse ? <p className="muted small">Your role cannot use folders.</p>
          : folders.data && mine.length === 0 ? <p className="muted small">You have no folders yet: ask me to search and save some first.</p>
            : (
              <div className="bola-save-buttons">
                {(!meant || mine.length > 1) && (
                  <FolderSelect folders={mine} value={folderId} onChange={setChosen} />
                )}
                <button type="button" className="secondary small" disabled={add.isPending || !folderId} onClick={() => { add.mutate(); }}>
                  {add.isPending ? "Working…" : "Add to folder"}
                </button>
              </div>
            )}
      <ErrorMessage error={folders.error ?? add.error} />
    </li>
  );
}

const shared = (f: Folder) => (f.mine ? "" : " (shared with you)");

/** Their folders to choose from: none chosen at first, never one picked for them. */
function FolderSelect({ folders, value, onChange }: { folders: Folder[]; value: string; onChange: (id: string) => void }) {
  return (
    <select aria-label="Your folder" value={value} onChange={(e) => { onChange(e.target.value); }}>
      {value === "" && <option value="" disabled>Choose a folder</option>}
      {folders.map((f) => <option key={f.id} value={f.id}>{f.name}{shared(f)}</option>)}
    </select>
  );
}
