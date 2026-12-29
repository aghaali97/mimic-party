import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
import { blobToBase64 } from "./audio";
import { extractReferenceFeatures } from "./scoring";

const FIELDS = actionFields<typeof Actions>();
type LibraryClip = ApiResponse<typeof api, "listClips">["clips"][number];

const CATEGORIES = [
  "Anime Dialogue", "Viral & Reels Reactions", "Dramatic Movie Lines",
  "Comedy Character Voices", "Animals",
  "Machines & Objects", "Emotions", "Funny Phrases", "Custom",
];
const LANGUAGES: [string, string][] = [
  ["ja-JP", "Japanese"], ["en-US", "English"], ["hi-IN", "Hindi"],
  ["ko-KR", "Korean"], ["es-ES", "Spanish"], ["pt-BR", "Portuguese"],
];
const DIFFICULTIES = ["Easy", "Medium", "Hard", "Expert"] as const;

type Form = {
  title: string; description: string; category: string; language: string;
  difficulty: (typeof DIFFICULTIES)[number];
  transcript: string; translation: string; translationHi: string; romanization: string;
  sourceType: "original" | "licensed";
  licenseStatus: "verified" | "unverified";
  licenseNotes: string; enabled: boolean;
};
const EMPTY: Form = {
  title: "", description: "", category: "Anime Dialogue", language: "ja-JP",
  difficulty: "Medium", transcript: "", translation: "", translationHi: "",
  romanization: "", sourceType: "original", licenseStatus: "unverified",
  licenseNotes: "", enabled: false,
};

const inputCls = "w-full rounded-2xl border-2 border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 font-bold text-[var(--text)] outline-none focus:border-[var(--accent)]";
const labelCls = "font-display text-sm font-extrabold uppercase tracking-wide text-[var(--dim)]";

export function LibraryManager() {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<Form>(EMPTY);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [durationMs, setDurationMs] = useState(0);
  const [notice, setNotice] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const clips = useQuery({ queryKey: ["echo-clips"], queryFn: () => api.listClips({}) });
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["echo-clips"] });
  const fail = (e: unknown) => setNotice(e instanceof Error ? e.message : "Something went wrong.");
  const canEdit = clips.data?.canEdit ?? false;

  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);

  const reset = () => {
    setForm(EMPTY); setEditingId(null); setFile(null); setDurationMs(0);
    setPreviewUrl(""); setConfirmDeleteId(null);
    if (fileRef.current) fileRef.current.value = "";
  };

  const onFile = (f: File | null) => {
    setFile(f); setDurationMs(0);
    if (!f) { setPreviewUrl(""); return; }
    if (!f.type.startsWith("audio/")) { setNotice("That file is not audio. Pick an mp3, m4a, wav, ogg or webm clip."); return; }
    if (f.size > 6_500_000) { setNotice("Clip is too big — keep challenge clips under about 6.5 MB (20 seconds max)."); return; }
    setNotice("");
    setPreviewUrl(URL.createObjectURL(f));
  };

  const save = useMutation({
    mutationFn: async () => {
      if (!form.title.trim()) throw new Error("Give the clip a title first.");
      if (form.enabled && form.licenseStatus !== "verified") {
        throw new Error("Unverified clips must stay disabled. Verify the license (original performance or documented permission) before enabling.");
      }
      if (editingId !== null) {
        await api.updateClip({ id: editingId, ...form });
        if (file) {
          await api.replaceClipAudio({
            id: editingId, audioBase64: await blobToBase64(file),
            mime: file.type, durationMs,
            referenceFeatures: await extractReferenceFeatures(file).catch(() => undefined),
          });
        }
        return "Clip updated.";
      }
      if (!file) throw new Error("Choose an audio file to upload first.");
      await api.uploadClip({
        ...form, audioBase64: await blobToBase64(file),
        mime: file.type, durationMs,
        referenceFeatures: await extractReferenceFeatures(file).catch(() => undefined),
      });
      return form.enabled && form.licenseStatus === "verified"
        ? "Clip saved and enabled — it can now appear in My Audio Library and Mixed Party games."
        : "Clip saved (disabled). Enable it after verifying its license to use it in games.";
    },
    onSuccess: (msg) => { setNotice(msg); reset(); invalidate(); },
    onError: fail,
  });

  const toggle = useMutation({
    mutationFn: (clip: LibraryClip) => api.updateClip({
      id: clip.id, title: clip.title, description: clip.description,
      category: clip.category, language: clip.language,
      difficulty: (DIFFICULTIES as readonly string[]).includes(clip.difficulty)
        ? (clip.difficulty as Form["difficulty"]) : "Medium",
      transcript: clip.transcript, translation: clip.translation,
      translationHi: clip.translationHi, romanization: clip.romanization,
      sourceType: clip.sourceType === "licensed" ? "licensed" : "original",
      licenseStatus: clip.licenseStatus === "verified" ? "verified" : "unverified",
      licenseNotes: clip.licenseNotes, enabled: !clip.enabled,
    }),
    onSuccess: invalidate, onError: fail,
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteClip({ id }),
    onSuccess: () => { setNotice("Clip deleted."); reset(); invalidate(); },
    onError: fail,
  });

  const edit = (clip: LibraryClip) => {
    setEditingId(clip.id);
    setForm({
      title: clip.title, description: clip.description, category: clip.category,
      language: clip.language,
      difficulty: (DIFFICULTIES as readonly string[]).includes(clip.difficulty)
        ? (clip.difficulty as Form["difficulty"]) : "Medium",
      transcript: clip.transcript, translation: clip.translation,
      translationHi: clip.translationHi, romanization: clip.romanization,
      sourceType: clip.sourceType === "licensed" ? "licensed" : "original",
      licenseStatus: clip.licenseStatus === "verified" ? "verified" : "unverified",
      licenseNotes: clip.licenseNotes, enabled: clip.enabled,
    });
    setFile(null); setPreviewUrl("");
    setNotice(`Editing “${clip.title}”. Choose a new audio file only if you want to replace it.`);
  };

  const set = <K extends keyof Form>(key: K, value: Form[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  return (
    <section className="mt-6 rounded-[var(--radius)] bg-[var(--surface)] p-5 shadow-[0_10px_0_rgba(0,0,0,0.25)]"
      aria-label="Audio Library Manager">
      <p className="font-display text-sm font-extrabold uppercase tracking-widest text-[var(--sky)]">
        Audio Library Manager
      </p>
      <h2 className="font-display mt-1 text-3xl font-extrabold leading-tight">Your challenge clips</h2>
      <p className="mt-2 text-[var(--dim)]">
        Upload original performances or properly licensed recordings — no code
        changes needed. Enabled + license-verified clips play in the
        <strong className="text-[var(--text)]"> My Audio Library</strong> and
        <strong className="text-[var(--text)]"> Mixed Party</strong> packs.
        Unverified clips always stay disabled.
      </p>
      {!canEdit && !clips.isPending && (
        <p className="mt-3 rounded-2xl bg-[var(--bg)] px-4 py-3 text-sm font-bold text-[var(--dim)]">
          You're viewing the library. Editing is for the space owner — open
          Mimic Party in your Muse app to upload or change clips.
        </p>
      )}
      {notice && <p role="alert" className="anim-pop mt-3 rounded-2xl bg-[#173a2e] px-4 py-3 font-bold text-[#9ff0d2]">{notice}</p>}

      {canEdit && (
        <form className="mt-5 space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <div>
            <label htmlFor="clip-file" className={labelCls}>
              {editingId !== null ? "Replace audio (optional)" : "Audio file"} · mp3/m4a/wav/ogg/webm, max 20s
            </label>
            <input id="clip-file" ref={fileRef} type="file" accept="audio/*"
              aria-label="Choose challenge audio file"
              onChange={(e) => onFile(e.target.files?.[0] ?? null)}
              className="mt-1.5 w-full rounded-2xl border-2 border-dashed border-[var(--border)] bg-[var(--bg)] px-3.5 py-3 font-bold" />
            {previewUrl && (
              <div className="mt-2 rounded-2xl bg-[var(--bg)] p-3">
                <p className="text-sm font-bold text-[var(--dim)]">
                  Preview before saving{durationMs ? ` · ${(durationMs / 1000).toFixed(1)}s` : ""}
                  {durationMs > 20000 && <span className="text-[var(--coral)]"> · too long, trim to 20s</span>}
                </p>
                <audio controls src={previewUrl} className="mt-1.5 w-full"
                  aria-label="Preview selected clip"
                  onLoadedMetadata={(e) => setDurationMs(Math.round(e.currentTarget.duration * 1000) || 0)} />
              </div>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="clip-title" className={labelCls}>Title</label>
              <input id="clip-title" {...FIELDS.uploadClip.title} value={form.title}
                onChange={(e) => set("title", e.target.value)} placeholder="e.g. Hero Power-Up (my voice)"
                className={`mt-1.5 ${inputCls}`} />
            </div>
            <div>
              <label htmlFor="clip-category" className={labelCls}>Category</label>
              <select id="clip-category" value={form.category}
                onChange={(e) => set("category", e.target.value)} className={`mt-1.5 ${inputCls}`}>
                {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="clip-language" className={labelCls}>Language</label>
              <select id="clip-language" value={form.language}
                onChange={(e) => set("language", e.target.value)} className={`mt-1.5 ${inputCls}`}>
                {LANGUAGES.map(([code, label]) => <option key={code} value={code}>{label} ({code})</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="clip-difficulty" className={labelCls}>Difficulty</label>
              <select id="clip-difficulty" value={form.difficulty}
                onChange={(e) => set("difficulty", e.target.value as Form["difficulty"])}
                className={`mt-1.5 ${inputCls}`}>
                {DIFFICULTIES.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="clip-description" className={labelCls}>Description / performance hint</label>
            <input id="clip-description" {...FIELDS.uploadClip.description} value={form.description}
              onChange={(e) => set("description", e.target.value)}
              placeholder="How should players perform it?" className={`mt-1.5 ${inputCls}`} />
          </div>
          <div>
            <label htmlFor="clip-transcript" className={labelCls}>Transcript (original language)</label>
            <textarea id="clip-transcript" {...FIELDS.uploadClip.transcript} value={form.transcript}
              onChange={(e) => set("transcript", e.target.value)} rows={2}
              placeholder="The exact line players must reproduce" className={`mt-1.5 ${inputCls}`} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="clip-romanization" className={labelCls}>Romanization</label>
              <input id="clip-romanization" {...FIELDS.uploadClip.romanization} value={form.romanization}
                onChange={(e) => set("romanization", e.target.value)}
                placeholder="e.g. Mada owari ja nai!" className={`mt-1.5 ${inputCls}`} />
            </div>
            <div>
              <label htmlFor="clip-translation" className={labelCls}>English translation</label>
              <input id="clip-translation" {...FIELDS.uploadClip.translation} value={form.translation}
                onChange={(e) => set("translation", e.target.value)} className={`mt-1.5 ${inputCls}`} />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="clip-translation-hi" className={labelCls}>Hindi translation</label>
              <input id="clip-translation-hi" {...FIELDS.uploadClip.translationHi} value={form.translationHi}
                onChange={(e) => set("translationHi", e.target.value)} className={`mt-1.5 ${inputCls}`} />
            </div>
          </div>
          <fieldset className="rounded-2xl bg-[var(--bg)] p-3.5">
            <legend className={`${labelCls} px-1`}>Licensing</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="clip-source" className={labelCls}>Source type</label>
                <select id="clip-source" value={form.sourceType}
                  onChange={(e) => set("sourceType", e.target.value as Form["sourceType"])}
                  className={`mt-1.5 ${inputCls}`}>
                  <option value="original">Original performance</option>
                  <option value="licensed">Licensed recording</option>
                </select>
              </div>
              <div>
                <label htmlFor="clip-license" className={labelCls}>License status</label>
                <select id="clip-license" value={form.licenseStatus}
                  onChange={(e) => set("licenseStatus", e.target.value as Form["licenseStatus"])}
                  className={`mt-1.5 ${inputCls}`}>
                  <option value="unverified">Unverified (stays disabled)</option>
                  <option value="verified">Verified — original or documented permission</option>
                </select>
              </div>
            </div>
            <label htmlFor="clip-license-notes" className={`${labelCls} mt-3 block`}>License notes</label>
            <input id="clip-license-notes" {...FIELDS.uploadClip.licenseNotes} value={form.licenseNotes}
              onChange={(e) => set("licenseNotes", e.target.value)}
              placeholder="e.g. Recorded by me, 2026 · or license # / permission source"
              className={`mt-1.5 ${inputCls}`} />
            <label className="mt-3 flex cursor-pointer items-center gap-2.5 font-extrabold">
              <input type="checkbox" checked={form.enabled}
                onChange={(e) => set("enabled", e.target.checked)}
                className="h-5 w-5 accent-[#3fe0b0]" />
              Enable in games (verified clips only)
            </label>
          </fieldset>
          <div className="flex flex-wrap gap-2.5">
            <button type="submit" disabled={save.isPending}
              className="btn-party flex-1 bg-[var(--mint)] px-6 py-3.5 text-lg text-[#053527]">
              {save.isPending ? "Saving…" : editingId !== null ? "Save changes" : "Upload clip"}
            </button>
            {editingId !== null && (
              <button type="button" onClick={reset}
                className="btn-party bg-[var(--surface-2)] px-6 py-3.5 text-lg">
                Cancel edit
              </button>
            )}
          </div>
        </form>
      )}

      <h3 className="font-display mt-6 text-xl font-extrabold">
        Library manifest {clips.data ? `(${clips.data.clips.length})` : ""}
      </h3>
      {clips.isPending && <p className="mt-2 font-bold text-[var(--dim)]">Loading clips…</p>}
      {clips.error && (
        <p role="alert" className="mt-2 rounded-2xl bg-[#4a1530] px-4 py-3 font-bold text-[#ffb3c0]">
          Couldn't load the library. <button type="button" className="underline" onClick={() => clips.refetch()}>Retry</button>
        </p>
      )}
      {clips.data && clips.data.clips.length === 0 && (
        <p className="mt-2 rounded-2xl bg-[var(--bg)] px-4 py-4 font-bold text-[var(--dim)]">
          No uploaded clips yet. Record an original line on your phone, upload it
          above, verify its license and enable it — then pick the
          “My Audio Library” pack when creating a room.
        </p>
      )}
      <ul className="mt-3 space-y-2.5">
        {clips.data?.clips.map((clip) => (
          <li key={clip.id} className="rounded-2xl bg-[var(--bg)] p-3.5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <h4 className="font-display text-lg font-extrabold leading-tight">{clip.title}</h4>
                <p className="text-xs font-black uppercase tracking-wide text-[var(--dim)]">
                  {clip.category} · {clip.language} · {clip.difficulty}
                  {clip.durationMs ? ` · ${(clip.durationMs / 1000).toFixed(1)}s` : ""}
                </p>
              </div>
              <div className="flex gap-1.5">
                <span className={`rounded-full px-2.5 py-1 text-xs font-black uppercase ${clip.enabled ? "bg-[var(--mint)] text-[#053527]" : "bg-[var(--surface-2)] text-[var(--dim)]"}`}>
                  {clip.enabled ? "Enabled" : "Disabled"}
                </span>
                <span className={`rounded-full px-2.5 py-1 text-xs font-black uppercase ${clip.licenseStatus === "verified" ? "bg-[var(--sky)] text-[#06283a]" : "bg-[var(--coral)] text-white"}`}>
                  {clip.sourceType} · {clip.licenseStatus}
                </span>
              </div>
            </div>
            {clip.transcript && <p className="mt-1.5 font-bold">“{clip.transcript}”</p>}
            {clip.romanization && <p className="text-sm text-[var(--dim)]">{clip.romanization}</p>}
            {clip.translation && <p className="text-sm text-[var(--dim)]">EN: {clip.translation}</p>}
            {clip.translationHi && <p className="text-sm text-[var(--dim)]">HI: {clip.translationHi}</p>}
            {clip.description && <p className="mt-1 text-sm text-[var(--dim)]">{clip.description}</p>}
            {clip.licenseNotes && <p className="mt-1 text-xs font-bold text-[var(--dim)]">License: {clip.licenseNotes}</p>}
            <p className="mt-1 break-all text-xs text-[var(--dim)]">id: {clip.clipKey}</p>
            {clip.audioPath && (
              <audio controls src={clip.audioPath} preload="none" className="mt-2 w-full"
                aria-label={`Preview ${clip.title}`} />
            )}
            {canEdit && (
              <div className="mt-2.5 flex flex-wrap gap-2">
                <button type="button" onClick={() => edit(clip)}
                  className="btn-party bg-[var(--surface-2)] px-4 py-2 text-sm">Edit</button>
                <button type="button" onClick={() => toggle.mutate(clip)} disabled={toggle.isPending}
                  className="btn-party bg-[var(--accent)] px-4 py-2 text-sm text-[var(--on-accent)]">
                  {clip.enabled ? "Disable" : "Enable"}
                </button>
                {confirmDeleteId === clip.id ? (
                  <button type="button" onClick={() => remove.mutate(clip.id)} disabled={remove.isPending}
                    className="btn-party bg-[var(--coral)] px-4 py-2 text-sm text-white">
                    {remove.isPending ? "Deleting…" : "Tap again to delete forever"}
                  </button>
                ) : (
                  <button type="button" onClick={() => setConfirmDeleteId(clip.id)}
                    className="btn-party bg-transparent px-4 py-2 text-sm text-[var(--coral)] shadow-none">
                    Delete
                  </button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
