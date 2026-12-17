"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Analysis, Category, ClientQuestion, Deliverable, Label, Priority, ReviewItem } from "@/lib/types";
import { CATEGORY_LABEL } from "@/lib/lexicon";
import { analyzeLocal, applyReply, itemText, briefMarkdown, diffVersions, finalize, pushVersion, questionsText, quoteVerdict, VERDICT_LABEL } from "@/lib/engine";
import { SAMPLES } from "@/lib/samples";
import { uid } from "@/lib/text";

type Tab = "review" | "brief" | "deliverables" | "questions" | "versions";
const HISTORY_KEY = "briefready.history.v1";
const CURRENT_KEY = "briefready:current";

// Stable key for a request, so re-analysing the same text updates one History row instead of adding another.
function requestKey(text: string): string {
  const norm = text.toLowerCase().replace(/\s+/g, " ").trim();
  let h = 5381;
  for (let i = 0; i < norm.length; i++) h = ((h << 5) + h + norm.charCodeAt(i)) | 0;
  return "r" + (h >>> 0).toString(36);
}
interface HistoryEntry {
  key: string;
  title: string;
  savedAt: string;
  data: Analysis;
}

const CATS = Object.keys(CATEGORY_LABEL) as Category[];
const LABEL_STYLE: Record<Label, { name: string; pill: string; ring: string; dot: string }> = {
  confirmed: { name: "Confirmed", pill: "bg-ok-100 text-ok-700", ring: "border-ok-500/30", dot: "bg-ok-500" },
  unclear: { name: "Unclear", pill: "bg-warn-100 text-warn-700", ring: "border-warn-500/30", dot: "bg-warn-500" },
  missing: { name: "Missing", pill: "bg-miss-100 text-miss-700", ring: "border-miss-500/30", dot: "bg-miss-500" },
};
const PRI: Record<Priority, { name: string; cls: string }> = {
  must: { name: "Must ask", cls: "bg-miss-100 text-miss-700" },
  should: { name: "Should ask", cls: "bg-warn-100 text-warn-700" },
  nice: { name: "Nice to know", cls: "bg-black/5 text-black/60" },
};

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

function download(name: string, text: string) {
  const blob = new Blob([text], { type: "text/markdown;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function slug(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "brief";
}

// ---------------------------------------------------------------- highlighted request

function HighlightedRequest({ a, onPick }: { a: Analysis; onPick: (start: number) => void }) {
  const segs = useMemo(() => {
    const t = a.request;
    const cls: (0 | 1 | 2 | 3)[] = new Array(t.length).fill(0); // 0 none, 1 confirmed, 2 unclear, 3 vague
    const tip: string[] = new Array(t.length).fill("");
    const paint = (s: number, e: number, v: 1 | 2 | 3, why: string) => {
      for (let i = s; i < e && i < t.length; i++) if (v >= cls[i]) {
        cls[i] = v;
        tip[i] = why;
      }
    };
    for (const it of a.items) {
      if (!it.span || it.label === "missing") continue;
      paint(it.span.start, it.span.end, it.label === "confirmed" ? 1 : 2, `${LABEL_STYLE[it.label].name}: ${it.text}`);
    }
    for (const f of a.flags) {
      if (a.items.some((i) => i.span && i.span.start === f.span.start && i.span.end === f.span.end && i.label === "unclear"))
        paint(f.span.start, f.span.end, 3, `Vague: "${f.term}". ${f.why}`);
    }
    // keep real spaces outside highlights so copied / screen-read text keeps its word breaks
    for (let k = 0; k < t.length; k++) {
      if (cls[k] && /\s/.test(t[k]) && (k === 0 || cls[k - 1] !== cls[k] || k === t.length - 1 || cls[k + 1] !== cls[k])) {
        cls[k] = 0;
        tip[k] = "";
      }
    }
    const out: { s: number; e: number; c: number; tip: string }[] = [];
    let i = 0;
    while (i < t.length) {
      let j = i + 1;
      while (j < t.length && cls[j] === cls[i] && tip[j] === tip[i]) j++;
      out.push({ s: i, e: j, c: cls[i], tip: tip[i] });
      i = j;
    }
    return out;
  }, [a]);
  return (
    <div className="whitespace-pre-wrap break-words font-serif text-[15px] leading-7 text-ink">
      {segs.map((g) =>
        g.c === 0 ? (
          <span key={g.s}>{a.request.slice(g.s, g.e)}</span>
        ) : (
          <mark
            key={g.s}
            data-s={g.s}
            data-e={g.e}
            title={g.tip}
            onClick={() => onPick(g.s)}
            className={`cursor-pointer text-inherit ${g.c === 1 ? "mark-confirmed" : g.c === 2 ? "mark-unclear" : "mark-vague"}`}
          >
            {a.request.slice(g.s, g.e)}
          </mark>
        )
      )}
    </div>
  );
}

// ---------------------------------------------------------------- item card

function ItemCard({
  it,
  onChange,
  onDelete,
  onShow,
  focused,
}: {
  it: ReviewItem;
  onChange: (p: Partial<ReviewItem>) => void;
  onDelete: () => void;
  onShow: () => void;
  focused: boolean;
}) {
  const st = LABEL_STYLE[it.label];
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focused && ref.current) {
      ref.current.scrollIntoView({ behavior: "smooth", block: "center" });
      ref.current.classList.remove("flash");
      void ref.current.offsetWidth;
      ref.current.classList.add("flash");
    }
  }, [focused]);
  return (
    <div ref={ref} id={`item-${it.id}`} className={`rounded-xl border bg-white px-3 py-2.5 shadow-[0_1px_0_rgba(0,0,0,.03)] ${st.ring}`}>
      <div className="flex flex-wrap items-center gap-1.5">
        <select
          aria-label="Label"
          value={it.label}
          onChange={(e) => onChange({ label: e.target.value as Label })}
          className={`chip cursor-pointer border-0 py-1 pr-6 outline-none ${st.pill}`}
        >
          <option value="confirmed">Confirmed</option>
          <option value="unclear">Unclear</option>
          <option value="missing">Missing</option>
        </select>
        <select
          aria-label="Category"
          value={it.category}
          onChange={(e) => onChange({ category: e.target.value as Category })}
          className="chip cursor-pointer border-0 bg-black/5 py-1 pr-6 text-black/70 outline-none"
        >
          {CATS.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABEL[c]}
            </option>
          ))}
        </select>
        {it.label === "confirmed" && it.quote && <span className="chip text-ok-700">✓ quote verified</span>}
        {it.source === "ai" && <span className="chip bg-indigo-50 text-indigo-700">AI · quote checked</span>}
        {it.edited && <span className="chip bg-sky-50 text-sky-700">Edited by you</span>}
        {it.label === "confirmed" && !it.quote && <span className="chip bg-miss-50 text-miss-700">No quote: confirmed by you</span>}
        <button onClick={onDelete} className="ml-auto rounded p-1 text-black/40 hover:bg-black/5 hover:text-black/70" title="Remove item" aria-label="Remove item">
          ✕
        </button>
      </div>
      <input value={it.text} onChange={(e) => onChange({ text: e.target.value })} className="field-quiet mt-1" aria-label="Item text" />
      {it.reply && (
        <div className="mt-1 rounded-md border-l-[3px] border-sky-400/60 bg-sky-50/60 px-2.5 py-1.5 font-serif text-[13px] italic text-black/70">
          “{it.reply.quote}” <span className="not-italic text-[11px] text-sky-700">client reply{it.prevLabel && it.prevLabel !== it.label ? ` · was ${LABEL_STYLE[it.prevLabel].name}` : ""}</span>
        </div>
      )}
      {it.quote && !it.reply && (
        <button onClick={onShow} className="mt-1 block w-full rounded-md border-l-[3px] border-black/20 bg-black/[.03] px-2.5 py-1.5 text-left font-serif text-[13px] italic text-black/70 hover:bg-black/[.06]" title="Show in the original request">
          “{it.quote}” <span className="not-italic text-[11px] text-black/40">↖ show</span>
        </button>
      )}
      {it.note && !/^Stated in the request/.test(it.note) && <p className="mt-1.5 text-xs text-black/55">{it.note}</p>}
      {it.question && it.label !== "confirmed" && <p className="mt-1 text-xs text-black/70"><span className="font-semibold">Ask:</span> {it.question}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- main

export default function Workspace({ sharedId }: { sharedId?: string }) {
  const [request, setRequest] = useState("");
  const [a, setA] = useState<Analysis | null>(null);
  const [key, setKey] = useState<string>("");
  const [tab, setTab] = useState<Tab>("review");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);
  const [health, setHealth] = useState<{ ai: boolean; db: boolean }>({ ai: false, db: false });
  const [useAi, setUseAi] = useState(true);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [toast, setToast] = useState("");
  const [focusId, setFocusId] = useState<string>("");
  const [editingRequest, setEditingRequest] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [vPick, setVPick] = useState<{ a: number; b: number } | null>(null);

  const say = useCallback((m: string) => {
    setToast(m);
    window.clearTimeout((say as unknown as { t?: number }).t);
    (say as unknown as { t?: number }).t = window.setTimeout(() => setToast(""), 2200);
  }, []);

  useEffect(() => {
    fetch("/api/health").then((r) => r.json()).then((h) => setHealth({ ai: !!h.ai, db: !!h.db })).catch(() => {});
    try {
      const raw: HistoryEntry[] = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
      // collapse duplicates left by older versions (same request text)
      const seen = new Set<string>();
      const clean = raw.filter((h) => {
        const k = h.data?.request ? requestKey(h.data.request) : h.key;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
      setHistory(clean);
      if (clean.length !== raw.length) localStorage.setItem(HISTORY_KEY, JSON.stringify(clean));
    } catch {}
    // restore the brief that was open before a reload (not on shared links)
    if (!sharedId) {
      try {
        const cur = JSON.parse(localStorage.getItem(CURRENT_KEY) || "null");
        if (cur?.a?.items) {
          setA(cur.a);
          setRequest(cur.request || cur.a.request || "");
          setKey(cur.key || requestKey(cur.a.request || ""));
        }
      } catch {}
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // keep the open brief across reloads (reset() clears it)
  useEffect(() => {
    try {
      if (a && !sharedId) localStorage.setItem(CURRENT_KEY, JSON.stringify({ a, request, key }));
    } catch {}
  }, [a, request, key, sharedId]);

  useEffect(() => {
    if (!sharedId) return;
    setLoading(true);
    fetch(`/api/briefs/${sharedId}`)
      .then(async (r) => {
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "Not found");
        return r.json();
      })
      .then((d: Analysis) => {
        setA(d);
        setRequest(d.request);
        setKey("shared-" + sharedId);
      })
      .catch((e) => setError(`Couldn't open this shared brief: ${e.message}`))
      .finally(() => setLoading(false));
  }, [sharedId]);

  // autosave to local history
  useEffect(() => {
    if (!a || !key) return;
    const t = setTimeout(() => {
      setHistory((h) => {
        const rk = requestKey(a.request || "");
        // keep History light: the first version and the last four per brief
        const vs = a.versions ?? [];
        const data = vs.length > 5 ? { ...a, versions: [vs[0], ...vs.slice(-4)] } : a;
        const next = [{ key, title: a.title, savedAt: new Date().toISOString(), data }, ...h.filter((x) => x.key !== key && requestKey(x.data?.request || "") !== rk)].slice(0, 15);
        try {
          localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
        } catch {}
        return next;
      });
    }, 500);
    return () => clearTimeout(t);
  }, [a, key]);

  const runRef = useRef(0);
  const analyze = async (text?: string) => {
    if (loading) return; // ignore double-clicks while a run is in flight
    const req = (text ?? request).trim();
    if (req.length < 8) {
      setError("Paste a project request first (at least a sentence).");
      return;
    }
    setError("");
    setLoading(true);
    const run = ++runRef.current;
    let result: Analysis | null = null;
    try {
      const r = await fetch("/api/analyze", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ request: req, useAi }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Analysis failed");
      result = d;
    } catch (e) {
      if (run !== runRef.current) return; // a newer run superseded this one
      if (e instanceof TypeError) {
        // network failure: run the rules engine in the browser
        result = analyzeLocal(req);
        say("Offline: analysed in your browser");
      } else {
        setError((e as Error).message);
        setLoading(false);
        return;
      }
    }
    if (run !== runRef.current) return; // stale response
    setA(result ? pushVersion(result, "analyse") : result);
    setRequest(req);
    setKey(requestKey(req));
    setTab("review");
    setDirty(false);
    setEditingRequest(false);
    setLoading(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const patch = (fn: (x: Analysis) => Analysis) => setA((x) => (x ? fn(x) : x));
  const updateItem = (id: string, p: Partial<ReviewItem>) => {
    patch((x) => ({ ...x, items: x.items.map((i) => (i.id === id ? { ...i, ...p, edited: true } : i)) }));
    setDirty(true);
  };
  const deleteItem = (id: string) => {
    patch((x) => ({ ...x, items: x.items.filter((i) => i.id !== id) }));
    setDirty(true);
  };
  const addItem = (label: Label) => {
    const it: ReviewItem = { id: uid("u"), category: label === "confirmed" ? "features" : "general", label, text: label === "missing" ? "New missing decision" : "New item", source: "user", edited: true };
    patch((x) => ({ ...x, items: [...x.items, it] }));
    setFocusId(it.id);
    setDirty(true);
  };

  const rebuild = () => {
    if (!a) return;
    const f = finalize(a.request, a.items, a.flags, a.engine);
    patch((x) => ({
      ...x,
      items: f.items,
      questions: [...f.questions, ...x.questions.filter((q) => q.id.startsWith("u"))],
      deliverables: [
        ...f.deliverables.map((d) => ({ ...d, done: x.deliverables.find((o) => o.text === d.text)?.done })),
        ...x.deliverables.filter((d) => d.id.startsWith("u")),
      ],
      brief: f.brief.map((b) => x.brief.find((o) => o.key === b.key && o.edited) ?? b),
    }));
    patch((x) => pushVersion(x, "edit"));
    setDirty(false);
    say("Brief, checklist and questions updated · new version saved");
  };

  const showSource = (start: number) => {
    const el = document.querySelector(`mark[data-s][data-e]`) && Array.from(document.querySelectorAll<HTMLElement>("mark[data-s]")).find((m) => Number(m.dataset.s) <= start && Number(m.dataset.e) > start);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.remove("flash");
      void el.offsetWidth;
      el.classList.add("flash");
    }
  };
  const pickFromRequest = (start: number) => {
    if (!a) return;
    const hit = a.items.filter((i) => i.span && i.span.start <= start && i.span.end > start).sort((x, y) => (x.label === "unclear" ? -1 : 1) - (y.label === "unclear" ? -1 : 1))[0];
    if (hit) {
      setTab("review");
      setFocusId("");
      setTimeout(() => setFocusId(hit.id), 30);
    }
  };

  const md = a ? briefMarkdown(a) : "";
  const verdict = useMemo(() => (a ? quoteVerdict(a.items) : null), [a]);
  const counts = useMemo(() => {
    const c = { confirmed: 0, unclear: 0, missing: 0 };
    a?.items.forEach((i) => c[i.label]++);
    return c;
  }, [a]);

  const share = async () => {
    if (!a) return;
    setSharing(true);
    try {
      const r = await fetch("/api/briefs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(a) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      const url = `${location.origin}/b/${d.id}`;
      await copyText(url);
      say("Share link copied");
    } catch (e) {
      say(`Couldn't save: ${(e as Error).message}`);
    } finally {
      setSharing(false);
    }
  };

  const applyClientReply = () => {
    if (!a) return;
    const t = replyText.trim();
    if (t.length < 2) {
      say("Paste the client's reply first");
      return;
    }
    const { analysis, change } = applyReply(a, t);
    setA(analysis);
    setReplyText("");
    setDirty(false);
    const n = change.moved.length + change.replaced.length + change.added.length;
    say(n ? `${change.moved.length} item${change.moved.length === 1 ? "" : "s"} resolved from the reply` : "Nothing in the reply matched an open item");
  };

  // Print only swaps what's visible via @media print; snapshot first so nothing is lost even if the dialog misbehaves.
  const printBrief = () => {
    if (!a) return;
    try {
      localStorage.setItem(CURRENT_KEY, JSON.stringify({ a, request, key }));
    } catch {}
    window.print();
  };

  const reset = () => {
    try {
      localStorage.removeItem(CURRENT_KEY);
    } catch {}
    setA(null);
    setReplyText("");
    setRequest("");
    setKey("");
    setError("");
    setDirty(false);
    if (sharedId) window.history.replaceState(null, "", "/");
  };

  // ---------------------------------------------------------------- render

  const header = (
    <header className="no-print sticky top-0 z-30 border-b border-black/5 bg-paper/85 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-3">
        <button onClick={reset} className="flex items-center gap-2" aria-label="BriefReady home">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-ink text-sm font-bold text-white">B✓</span>
          <span className="hidden text-lg font-semibold tracking-tight min-[380px]:inline">BriefReady</span>
        </button>
        <span className="hidden text-sm text-black/45 sm:inline">No quote, no confirmation.</span>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <button className="btn btn-ghost whitespace-nowrap" onClick={() => setShowHistory((s) => !s)}>
            History{history.length ? ` (${history.length})` : ""}
          </button>
          {a && (
            <button className="btn btn-primary whitespace-nowrap" onClick={reset}>
              + New<span className="hidden sm:inline">&nbsp;brief</span>
            </button>
          )}
        </div>
      </div>
      {showHistory && (
        <div className="mx-auto max-w-7xl px-4 pb-3">
          <div className="rounded-xl border border-black/10 bg-white p-2 shadow-lg">
            {history.length === 0 ? (
              <p className="p-3 text-sm text-black/50">No saved briefs yet. Briefs autosave in this browser.</p>
            ) : (
              <ul className="max-h-72 divide-y divide-black/5 overflow-auto">
                {history.map((h) => (
                  <li key={h.key} className="flex items-center gap-2 px-2 py-2">
                    <button
                      className="min-w-0 flex-1 text-left"
                      onClick={() => {
                        setA(h.data);
                        setRequest(h.data.request);
                        setKey(h.key);
                        setShowHistory(false);
                        setDirty(false);
                      }}
                    >
                      <div className="truncate text-sm font-medium">{h.title}</div>
                      <div className="truncate text-xs text-black/45">
                        {new Date(h.savedAt).toLocaleString()} · {h.data.request.slice(0, 80)}
                      </div>
                    </button>
                    <button
                      className="rounded p-1 text-xs text-black/40 hover:bg-black/5"
                      onClick={() => {
                        const next = history.filter((x) => x.key !== h.key);
                        setHistory(next);
                        localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
                      }}
                      aria-label="Delete from history"
                    >
                      ✕
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </header>
  );

  const toastEl = toast ? (
    <div className="no-print fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-full bg-ink px-4 py-2 text-sm text-white shadow-lg">{toast}</div>
  ) : null;

  const inputCard = (
    <div className="rounded-2xl border border-black/10 bg-white p-4 shadow-sm sm:p-5">
      <label htmlFor="req" className="text-sm font-medium text-black/70">
        Client&apos;s project request
      </label>
      <textarea
        id="req"
        value={request}
        onChange={(e) => setRequest(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) analyze();
        }}
        placeholder={'Paste the message exactly as the client sent it, e.g. "Need a modern website for my salon quickly, with booking. Budget is low."'}
        rows={7}
        className="mt-2 w-full resize-y rounded-xl border border-black/10 bg-paper/60 p-3 font-serif text-[15px] leading-7 outline-none focus:border-black/30 focus:ring-4 focus:ring-black/5"
      />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="text-xs text-black/45">Try an example:</span>
        {SAMPLES.map((s) => (
          <button key={s.label} onClick={() => setRequest(s.text)} className="chip border border-black/10 bg-white py-1 text-black/70 hover:bg-black/5">
            {s.label}
          </button>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button onClick={() => analyze()} disabled={loading} className="btn btn-primary px-5 py-2.5 text-[15px]">
          {loading ? "Analysing…" : "Analyse request →"}
        </button>
        <span className="text-xs text-black/40">Ctrl/⌘ + Enter</span>
        {health.ai && (
          <label className="ml-auto flex items-center gap-2 text-xs text-black/60">
            <input type="checkbox" checked={useAi} onChange={(e) => setUseAi(e.target.checked)} /> AI pass (every AI quote is verified)
          </label>
        )}
      </div>
      {error && <p className="mt-3 rounded-lg bg-miss-50 px-3 py-2 text-sm text-miss-700">{error}</p>}
    </div>
  );

  if (!a) {
    return (
      <>
        {header}
        <main className="mx-auto max-w-3xl px-4 pb-16 pt-10 sm:pt-16">
          {sharedId && loading ? (
            <p className="text-center text-black/50">Opening shared brief…</p>
          ) : (
            <>
              <h1 className="font-serif text-3xl leading-tight tracking-tight sm:text-[42px]">
                Turn a vague client request into a brief you can actually quote from.
              </h1>
              <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-black/60">
                Paste the message as you got it. BriefReady separates what the client <em>actually said</em> from what&apos;s unclear or missing, quotes the original for every point, and writes the questions to send back. It never fills a gap with a guess.
              </p>
              <div className="mt-6">{inputCard}</div>
              <div className="mt-8 grid gap-3 sm:grid-cols-3">
                {[
                  ["1 · Evidence", "Every Confirmed point carries the exact quote it came from. No quote, no confirmation."],
                  ["2 · Gaps", "13-point brief checklist finds what's Missing; vague words like “modern” and “ASAP” get flagged."],
                  ["3 · Ready to send", "Edit the brief, tick the deliverables and copy prioritised questions for WhatsApp or email."],
                ].map(([h, p]) => (
                  <div key={h} className="rounded-xl border border-black/5 bg-white/60 p-4">
                    <div className="text-sm font-semibold">{h}</div>
                    <p className="mt-1 text-[13px] leading-relaxed text-black/55">{p}</p>
                  </div>
                ))}
              </div>
            </>
          )}
        </main>
        {toastEl}
      </>
    );
  }

  const groups: Label[] = ["confirmed", "unclear", "missing"];
  const tabs: { id: Tab; name: string; n?: number }[] = [
    { id: "review", name: "Review", n: a.items.length },
    { id: "brief", name: "Draft brief" },
    { id: "deliverables", name: "Deliverables", n: a.deliverables.length },
    { id: "questions", name: "Client questions", n: a.questions.length },
    { id: "versions", name: "Versions", n: a.versions?.length ?? 0 },
  ];
  const versions = a.versions ?? [];
  const vB = versions.find((v) => v.n === vPick?.b) ?? versions[versions.length - 1];
  const vA = versions.find((v) => v.n === vPick?.a) ?? versions[Math.max(0, versions.length - 2)];
  const vDiff = vA && vB && vA.n !== vB.n ? diffVersions(vA, vB) : null;
  const restoreVersion = (n: number) => {
    const v = versions.find((x) => x.n === n);
    if (!v) return;
    const f = finalize(a.request, v.items.map((i) => ({ ...i })), a.flags, a.engine);
    patch((x) => pushVersion({ ...x, items: f.items, questions: f.questions, deliverables: f.deliverables, brief: v.brief.map((b) => ({ ...b })) }, "edit", `Restored v${n}`));
    setVPick(null);
    say(`Restored version ${n} as a new version`);
  };

  const setQ = (id: string, p: Partial<ClientQuestion>) => patch((x) => ({ ...x, questions: x.questions.map((q) => (q.id === id ? { ...q, ...p } : q)) }));
  const setD = (id: string, p: Partial<Deliverable>) => patch((x) => ({ ...x, deliverables: x.deliverables.map((d) => (d.id === id ? { ...d, ...p } : d)) }));
  const moveQ = (id: string, dir: -1 | 1) =>
    patch((x) => {
      const qs = [...x.questions];
      const i = qs.findIndex((q) => q.id === id);
      const j = i + dir;
      if (j < 0 || j >= qs.length) return x;
      [qs[i], qs[j]] = [qs[j], qs[i]];
      return { ...x, questions: qs };
    });

  return (
    <>
      {header}
      <main className="no-print mx-auto max-w-7xl px-4 pb-20 pt-5">
        {/* top bar */}
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={a.title}
            onChange={(e) => patch((x) => ({ ...x, title: e.target.value }))}
            className="min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-1 py-1 font-serif text-2xl tracking-tight outline-none hover:border-black/10 focus:border-black/20 focus:bg-white"
            aria-label="Brief title"
          />
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-ghost" onClick={async () => say((await copyText(md)) ? "Brief copied (Markdown)" : "Copy failed")}>
              Copy brief
            </button>
            <button className="btn btn-ghost" onClick={() => download(`${slug(a.title)}.md`, md)}>
              Download .md
            </button>
            <button className="btn btn-ghost" type="button" onClick={printBrief}>
              Print / PDF
            </button>
            {health.db && (
              <button className="btn btn-ghost" onClick={share} disabled={sharing}>
                {sharing ? "Saving…" : "Save & share link"}
              </button>
            )}
          </div>
        </div>

        {dirty && (
          <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-sky-200 bg-sky-50 px-4 py-2.5 text-sm text-sky-900">
            You changed the review.
            <button className="btn btn-primary" onClick={rebuild}>
              Update brief, checklist &amp; questions
            </button>
          </div>
        )}

        <div className="mt-4 grid gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          {/* left: original */}
          <aside className="lg:sticky lg:top-[72px] lg:self-start">
            <div className="rounded-2xl border border-black/10 bg-white p-4 shadow-sm">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-black/50">Original request</h2>
                <button className="text-xs text-black/50 underline-offset-2 hover:underline" onClick={() => setEditingRequest((v) => !v)}>
                  {editingRequest ? "Cancel" : "Edit & re-analyse"}
                </button>
              </div>
              {editingRequest ? (
                <>
                  <textarea value={request} onChange={(e) => setRequest(e.target.value)} rows={8} className="w-full rounded-lg border border-black/10 p-2 font-serif text-[15px] leading-7 outline-none focus:border-black/30" />
                  <button className="btn btn-primary mt-2" onClick={() => analyze()} disabled={loading}>
                    {loading ? "Analysing…" : "Re-analyse"}
                  </button>
                  {error && <p className="mt-2 text-sm text-miss-700">{error}</p>}
                </>
              ) : (
                <div className="max-h-[46vh] overflow-auto pr-1">
                  <HighlightedRequest a={a} onPick={pickFromRequest} />
                </div>
              )}
              <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 border-t border-black/5 pt-3 text-[11px] text-black/55">
                <span><span className="mark-confirmed px-1">text</span> confirmed</span>
                <span><span className="mark-unclear px-1">text</span> unclear</span>
                <span><span className="mark-vague px-1">text</span> vague word</span>
                <span>Click a highlight to see its item.</span>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2">
              {groups.map((g) => (
                <button key={g} onClick={() => { setTab("review"); setTimeout(() => document.getElementById(`group-${g}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 30); }} className="rounded-xl border border-black/5 bg-white p-3 text-left hover:border-black/15">
                  <div className="flex items-center gap-1.5 text-xs text-black/55">
                    <span className={`h-2 w-2 rounded-full ${LABEL_STYLE[g].dot}`} /> {LABEL_STYLE[g].name}
                  </div>
                  <div className="mt-0.5 text-2xl font-semibold">{counts[g]}</div>
                </button>
              ))}
            </div>
            {verdict && (
              <div className={`mt-3 flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 ${verdict.verdict === "safe" ? "border-ok-500/40 bg-ok-50" : verdict.verdict === "caveats" ? "border-warn-500/40 bg-warn-50" : "border-miss-500/40 bg-miss-50"}`}>
                <span className={`chip text-[12px] ${verdict.verdict === "safe" ? "bg-ok-100 text-ok-700" : verdict.verdict === "caveats" ? "bg-warn-100 text-warn-700" : "bg-miss-100 text-miss-700"}`}>
                  {verdict.verdict === "safe" ? "✓ " : ""}Safe to quote? {VERDICT_LABEL[verdict.verdict]}
                </span>
                <span className="text-sm font-semibold">Clarity {verdict.score}%</span>
                <span className="h-1.5 w-28 overflow-hidden rounded-full bg-black/10" aria-hidden>
                  <span className={`block h-full ${verdict.verdict === "safe" ? "bg-ok-500" : verdict.verdict === "caveats" ? "bg-warn-500" : "bg-miss-500"}`} style={{ width: `${verdict.score}%` }} />
                </span>
                <span className="text-xs text-black/55">
                  {verdict.blockers.length ? `Confirm first: ${verdict.blockers.join(", ")}` : verdict.verdict === "safe" ? "Scope, budget and deadline are confirmed in the client's words." : "Key fields are confirmed; more answers will raise the score."}
                </span>
              </div>
            )}
            <p className="mt-2 px-1 text-[11px] leading-relaxed text-black/45">
              {a.flags.length} vague term{a.flags.length === 1 ? "" : "s"} flagged · analysed in {a.engine.ms} ms by the rules engine
              {a.engine.ai === "used" && <> + AI ({a.engine.aiModel}): {a.engine.aiAdded} added, {a.engine.aiDowngraded} downgraded for missing quotes</>}
              {a.engine.ai === "failed" && <> (AI pass unavailable, rules only)</>}
            </p>
          </aside>

          {/* right: tabs */}
          <section className="min-w-0">
            <div className="flex gap-1 overflow-x-auto rounded-xl border border-black/5 bg-white p-1" role="tablist">
              {tabs.map((t) => (
                <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={`whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition ${tab === t.id ? "bg-ink text-white" : "text-black/60 hover:bg-black/5"}`}>
                  {t.name}
                  {t.n !== undefined && <span className={`ml-1.5 text-xs ${tab === t.id ? "text-white/60" : "text-black/35"}`}>{t.n}</span>}
                </button>
              ))}
            </div>

            {tab === "review" && (
              <div className="mt-4 space-y-6">
                {groups.map((g) => {
                  const list = a.items.filter((i) => i.label === g);
                  return (
                    <div key={g} id={`group-${g}`} className="scroll-mt-24">
                      <div className="mb-2 flex items-center gap-2">
                        <span className={`h-2.5 w-2.5 rounded-full ${LABEL_STYLE[g].dot}`} />
                        <h3 className="font-semibold">
                          {LABEL_STYLE[g].name} <span className="font-normal text-black/40">({list.length})</span>
                        </h3>
                        <span className="text-xs text-black/45">
                          {g === "confirmed" ? "Stated in the request, with the quote." : g === "unclear" ? "Mentioned, but open to interpretation." : "Every brief needs this; the request doesn't say."}
                        </span>
                        <button className="ml-auto text-xs text-black/55 hover:text-black" onClick={() => addItem(g)}>
                          + Add
                        </button>
                      </div>
                      <div className="grid gap-2">
                        {list.length === 0 && <p className="rounded-lg border border-dashed border-black/10 p-3 text-sm text-black/40">None.</p>}
                        {list.map((it) => (
                          <ItemCard key={it.id} it={it} focused={focusId === it.id} onChange={(p) => updateItem(it.id, p)} onDelete={() => deleteItem(it.id)} onShow={() => it.span && showSource(it.span.start)} />
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {tab === "brief" && (
              <div className="mt-4 rounded-2xl border border-black/10 bg-white p-4 sm:p-5">
                <p className="mb-4 text-sm text-black/55">
                  Built only from Confirmed items. Anything not confirmed reads <span className="rounded bg-warn-100 px-1 text-warn-700">To be confirmed</span>. Edit any field once the client replies.
                </p>
                <div className="grid gap-3">
                  {a.brief.map((f) => (
                    <div key={f.key} className="grid gap-1 sm:grid-cols-[170px_minmax(0,1fr)] sm:items-start">
                      <label className="pt-1.5 text-sm font-medium text-black/70">{f.label}</label>
                      <textarea
                        value={f.value}
                        rows={Math.min(4, Math.max(1, Math.ceil(f.value.length / 70)))}
                        onChange={(e) => patch((x) => ({ ...x, brief: x.brief.map((b) => (b.key === f.key ? { ...b, value: e.target.value, edited: true, tbc: /^to be confirmed/i.test(e.target.value) } : b)) }))}
                        className={`field resize-y leading-relaxed ${f.tbc ? "border-warn-500/40 bg-warn-50 text-warn-700" : ""}`}
                      />
                    </div>
                  ))}
                </div>
                <div className="mt-5 flex flex-wrap gap-2">
                  <button className="btn btn-primary" onClick={async () => say((await copyText(md)) ? "Brief copied" : "Copy failed")}>
                    Copy full brief
                  </button>
                  <button className="btn btn-ghost" onClick={() => download(`${slug(a.title)}.md`, md)}>
                    Download .md
                  </button>
                </div>
              </div>
            )}

            {tab === "versions" && (
              <div className="mt-4 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 rounded-2xl border border-black/10 bg-white p-3 sm:p-5">
                {versions.length === 0 ? (
                  <p className="text-sm text-black/55">No versions yet. A version is saved when you analyse, click Update brief, or apply a client reply.</p>
                ) : (
                  <>
                    <ol className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1.5">
                      {[...versions].reverse().map((v) => (
                        <li key={v.n} className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-black/5 px-2.5 py-1.5 text-sm">
                          <b className="w-8">v{v.n}</b>
                          <span className="chip bg-black/5 text-black/60">{v.reason === "analyse" ? "Analysed" : v.reason === "reply" ? "Client reply" : "Edited"}</span>
                          <span className="min-w-0 basis-full truncate text-black/55 sm:basis-0 sm:flex-1 order-last sm:order-none">{v.note ? `“${v.note}${v.note.length >= 60 ? "…" : ""}”` : ""}</span>
                          <span className="text-xs text-black/45">{new Date(v.at).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
                          <span className="chip bg-ok-100 text-ok-700">{v.score}% clear</span>
                          {v.n !== versions[versions.length - 1].n && (
                            <button type="button" className="text-xs text-black/50 underline-offset-2 hover:underline" onClick={() => restoreVersion(v.n)}>
                              Restore
                            </button>
                          )}
                        </li>
                      ))}
                    </ol>
                    {versions.length > 1 && vA && vB && (
                      <div className="min-w-0 rounded-xl border border-black/10 p-3">
                        <div className="flex flex-wrap items-center gap-2 text-sm">
                          <span className="font-semibold">Compare</span>
                          <select className="field !w-20" value={vA.n} onChange={(e) => setVPick({ a: Number(e.target.value), b: vB.n })} aria-label="From version">
                            {versions.map((v) => <option key={v.n} value={v.n}>v{v.n}</option>)}
                          </select>
                          <span>→</span>
                          <select className="field !w-20" value={vB.n} onChange={(e) => setVPick({ a: vA.n, b: Number(e.target.value) })} aria-label="To version">
                            {versions.map((v) => <option key={v.n} value={v.n}>v{v.n}</option>)}
                          </select>
                        </div>
                        {!vDiff ? (
                          <p className="mt-2 text-xs text-black/55">Pick two different versions.</p>
                        ) : (
                          <>
                            <p className={`mt-2 rounded-lg px-2.5 py-1.5 text-sm font-medium ${vDiff.scopeChanged ? "bg-warn-100 text-warn-700" : "bg-black/5 text-black/60"}`}>
                              {vDiff.summary} · clarity {vDiff.scoreDelta >= 0 ? "+" : ""}{vDiff.scoreDelta} pts
                            </p>
                            {vDiff.changes.length === 0 ? (
                              <p className="mt-2 text-xs text-black/55">No differences.</p>
                            ) : (
                              <ul className="mt-2 grid gap-1.5 text-[13px]">
                                {vDiff.changes.map((d) => (
                                  <li key={d.category} className={`rounded-lg border px-2.5 py-1.5 ${["type", "scope", "features", "platforms", "deadline", "budget"].includes(d.category) && (d.added.length || d.removed.length) ? "border-warn-500/40" : "border-black/5"}`}>
                                    <b>{CATEGORY_LABEL[d.category]}</b>
                                    {d.status && (
                                      <span className="ml-2 inline-flex flex-wrap items-center gap-1">
                                        <span className={`chip ${LABEL_STYLE[d.status.from].pill}`}>{LABEL_STYLE[d.status.from].name}</span> → <span className={`chip ${LABEL_STYLE[d.status.to].pill}`}>{LABEL_STYLE[d.status.to].name}</span>
                                      </span>
                                    )}
                                    {d.added.map((t) => <div key={"+" + t} className="break-words text-ok-700">+ {itemText(d.category, t)}</div>)}
                                    {d.removed.map((t) => <div key={"-" + t} className="break-words text-miss-700 line-through">− {itemText(d.category, t)}</div>)}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {tab === "deliverables" && (
              <div className="mt-4 rounded-2xl border border-black/10 bg-white p-4 sm:p-5">
                <p className="mb-3 text-sm text-black/55">Confirmed deliverables come from quoted items. Items marked TBC need the client&apos;s answer before you price them.</p>
                <ul className="grid gap-1.5">
                  {a.deliverables.map((d) => (
                    <li key={d.id} className="flex items-center gap-2 rounded-lg px-1 py-1 hover:bg-black/[.02]">
                      <input type="checkbox" checked={!!d.done} onChange={(e) => setD(d.id, { done: e.target.checked })} className="h-4 w-4 accent-black" aria-label="Done" />
                      <input value={d.text} onChange={(e) => setD(d.id, { text: e.target.value })} className={`field ${d.done ? "text-black/40 line-through" : ""}`} />
                      <button onClick={() => setD(d.id, { status: d.status === "tbc" ? "confirmed" : "tbc" })} className={`chip shrink-0 ${d.status === "tbc" ? "bg-warn-100 text-warn-700" : "bg-ok-100 text-ok-700"}`} title="Toggle status">
                        {d.status === "tbc" ? "TBC" : "Confirmed"}
                      </button>
                      <button className="shrink-0 rounded p-1 text-black/40 hover:bg-black/5" onClick={() => patch((x) => ({ ...x, deliverables: x.deliverables.filter((y) => y.id !== d.id) }))} aria-label="Remove">
                        ✕
                      </button>
                    </li>
                  ))}
                </ul>
                <button className="btn btn-ghost mt-3" onClick={() => patch((x) => ({ ...x, deliverables: [...x.deliverables, { id: uid("u"), text: "New deliverable", status: "tbc" }] }))}>
                  + Add deliverable
                </button>
              </div>
            )}

            {tab === "questions" && (
              <div className="mt-4 rounded-2xl border border-sky-200 bg-sky-50/40 p-4 sm:p-5">
                <h3 className="text-sm font-semibold">Client replied? Paste it here</h3>
                <p className="mt-0.5 text-xs text-black/55">Each answer is checked against the reply&apos;s own words. Answered items turn Confirmed and their questions drop off.</p>
                <textarea
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  rows={3}
                  placeholder="e.g. Hosting on our GoDaddy domain, and 3 months support please"
                  className="field mt-2 resize-y leading-relaxed"
                  aria-label="Client reply"
                />
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button type="button" className="btn btn-primary" onClick={applyClientReply} disabled={!replyText.trim()}>
                    Apply reply
                  </button>
                  {!!a.replies?.length && <span className="text-xs text-black/45">{a.replies.length} repl{a.replies.length === 1 ? "y" : "ies"} applied</span>}
                </div>
                {a.lastChange && (
                  <div className="mt-3 rounded-xl border border-black/10 bg-white p-3">
                    <h4 className="text-sm font-semibold">What changed</h4>
                    {a.lastChange.moved.length + a.lastChange.replaced.length + a.lastChange.added.length + a.lastChange.stillUnclear.length === 0 ? (
                      <p className="mt-1 text-xs text-black/55">Nothing in the last reply answered an open item. Try pasting the full message.</p>
                    ) : (
                      <ul className="mt-1.5 grid gap-1 text-[13px]">
                        {a.lastChange.moved.map((m, i) => (
                          <li key={"m" + i}>
                            <span className={`chip mr-1 ${LABEL_STYLE[m.from].pill}`}>{LABEL_STYLE[m.from].name}</span>→<span className={`chip mx-1 ${LABEL_STYLE[m.to].pill}`}>{LABEL_STYLE[m.to].name}</span>
                            <b>{CATEGORY_LABEL[m.category]}</b>: {itemText(m.category, m.text)}
                          </li>
                        ))}
                        {a.lastChange.replaced.map((m, i) => (
                          <li key={"r" + i}>
                            <span className="chip mr-1 bg-sky-100 text-sky-800">Changed</span>
                            <b>{CATEGORY_LABEL[m.category]}</b>: <s className="text-black/45">{itemText(m.category, m.before)}</s> → {itemText(m.category, m.after)}
                          </li>
                        ))}
                        {a.lastChange.added.map((m, i) => (
                          <li key={"a" + i}>
                            <span className="chip mr-1 bg-ok-100 text-ok-700">Added</span>
                            <b>{CATEGORY_LABEL[m.category]}</b>: {itemText(m.category, m.text)}
                          </li>
                        ))}
                        {a.lastChange.stillUnclear.map((m, i) => (
                          <li key={"u" + i}>
                            <span className="chip mr-1 bg-warn-100 text-warn-700">Still unclear</span>
                            <b>{CATEGORY_LABEL[m.category]}</b>: {itemText(m.category, m.text)}
                          </li>
                        ))}
                        {a.lastChange.answered > 0 && <li className="text-xs text-black/55">{a.lastChange.answered} question{a.lastChange.answered === 1 ? "" : "s"} answered and removed.</li>}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            )}

            {tab === "questions" && (
              <div className="mt-4 rounded-2xl border border-black/10 bg-white p-4 sm:p-5">
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <p className="mr-auto text-sm text-black/55">Ordered by what blocks a quote first. Edit, reorder, then copy.</p>
                  <button className="btn btn-primary" onClick={async () => say((await copyText(questionsText(a.questions, "whatsapp"))) ? "Copied for WhatsApp" : "Copy failed")}>
                    Copy for WhatsApp
                  </button>
                  <button className="btn btn-ghost" onClick={async () => say((await copyText(questionsText(a.questions, "email"))) ? "Copied as email" : "Copy failed")}>
                    Copy as email
                  </button>
                </div>
                <ol className="grid gap-2">
                  {a.questions.map((q, i) => (
                    <li key={q.id} className="flex items-start gap-2 rounded-xl border border-black/5 p-2">
                      <span className="mt-1.5 w-5 shrink-0 text-right text-sm text-black/40">{i + 1}.</span>
                      <div className="min-w-0 flex-1">
                        <textarea value={q.text} onChange={(e) => setQ(q.id, { text: e.target.value })} rows={Math.min(4, Math.max(1, Math.ceil(q.text.length / 80)))} className="field resize-y leading-relaxed" />
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <select value={q.priority} onChange={(e) => setQ(q.id, { priority: e.target.value as Priority })} className={`chip cursor-pointer border-0 py-1 pr-6 outline-none ${PRI[q.priority].cls}`}>
                            <option value="must">Must ask</option>
                            <option value="should">Should ask</option>
                            <option value="nice">Nice to know</option>
                          </select>
                          <span className="chip bg-black/5 text-black/55">{CATEGORY_LABEL[q.category]}</span>
                          {q.reason && <span className="text-[11px] text-black/40">{q.reason}</span>}
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-col">
                        <button className="rounded px-1 text-black/40 hover:bg-black/5" onClick={() => moveQ(q.id, -1)} aria-label="Move up">↑</button>
                        <button className="rounded px-1 text-black/40 hover:bg-black/5" onClick={() => moveQ(q.id, 1)} aria-label="Move down">↓</button>
                        <button className="rounded px-1 text-black/40 hover:bg-black/5" onClick={() => patch((x) => ({ ...x, questions: x.questions.filter((y) => y.id !== q.id) }))} aria-label="Remove">✕</button>
                      </div>
                    </li>
                  ))}
                </ol>
                <button className="btn btn-ghost mt-3" onClick={() => patch((x) => ({ ...x, questions: [...x.questions, { id: uid("u"), priority: "should", text: "New question", category: "general", reason: "Added by you" }] }))}>
                  + Add question
                </button>
              </div>
            )}
          </section>
        </div>
      </main>

      {/* print view */}
      <div className="print-only p-8 font-serif">
        <div className="flex items-start justify-between border-b border-black/30 pb-2">
          <div>
            <h1 className="text-2xl font-bold">{a.title}</h1>
            <p className="text-xs">
              Project brief · {new Date().toLocaleDateString([], { day: "numeric", month: "long", year: "numeric" })}
              {a.versions?.length ? ` · version ${a.versions[a.versions.length - 1].n}` : ""}
            </p>
          </div>
          {verdict && (
            <div className="text-right text-sm">
              <b>{VERDICT_LABEL[verdict.verdict]}</b>
              <div>Clarity {verdict.score}%</div>
            </div>
          )}
        </div>
        <h2 className="mt-4 font-bold">Original request</h2>
        <blockquote className="whitespace-pre-wrap border-l-4 border-black/30 pl-3 italic">{a.request}</blockquote>
        <h2 className="mt-4 font-bold">Draft brief</h2>
        <table className="mt-1 w-full text-sm">
          <tbody>
            {a.brief.map((b) => (
              <tr key={b.key}>
                <td className="w-48 py-1 pr-3 align-top font-semibold">{b.label}</td>
                <td className="py-1">{b.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <h2 className="mt-4 font-bold">Deliverables</h2>
        <ul className="text-sm">
          {a.deliverables.map((d) => (
            <li key={d.id}>☐ {d.text}{d.status === "tbc" ? " (TBC)" : ""}</li>
          ))}
        </ul>
        <h2 className="mt-4 font-bold">Questions for the client</h2>
        <ol className="list-decimal pl-6 text-sm">
          {a.questions.map((q) => (
            <li key={q.id}>[{PRI[q.priority].name}] {q.text}</li>
          ))}
        </ol>
        {a.brief.some((b) => b.tbc) && (
          <>
            <h2 className="mt-4 font-bold">Still to be confirmed</h2>
            <ul className="list-disc pl-6 text-sm">
              {a.brief.filter((b) => b.tbc).map((b) => (
                <li key={b.key}>{b.label}</li>
              ))}
            </ul>
          </>
        )}
        {!!a.replies?.length && (
          <>
            <h2 className="mt-4 font-bold">Client replies applied</h2>
            <ol className="list-decimal pl-6 text-sm">
              {a.replies.map((r) => (
                <li key={r.id} className="italic">“{r.text}”</li>
              ))}
            </ol>
          </>
        )}
        <div className="mt-10 grid grid-cols-2 gap-10 text-sm">
          <div className="border-t border-black/50 pt-1">Client sign-off and date</div>
          <div className="border-t border-black/50 pt-1">Developer sign-off and date</div>
        </div>
        <p className="mt-6 text-xs">Generated with BriefReady. Confirmed items are backed by a quote from the original request.</p>
      </div>
      {toastEl}
    </>
  );
}
