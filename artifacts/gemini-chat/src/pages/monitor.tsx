import { useEffect, useRef, useState, useCallback } from "react";
import { Link } from "wouter";
import { ArrowRight, Trash2, RefreshCw, Wifi, WifiOff } from "lucide-react";

interface TranslationLogEntry {
  id: number;
  timestamp: string;
  engine: string;
  videoLanguage: string;
  originalText: string;
  prevSentence: string;
  nextSentence: string;
  finalPrompt: string;
  translation: string;
  responseTimeMs: number;
  status: "success" | "error";
  errorMessage?: string;
}

const POLL_INTERVAL = 2500;

function formatTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString("ar-SA", { hour12: false });
  } catch {
    return iso;
  }
}

function SystemInfoCard({ entry }: { entry: TranslationLogEntry }) {
  const text = entry.originalText || "";
  const isMode    = text.includes("[TRANSLATION MODE]");
  const isCookie  = text.includes("[COOKIE") || text.includes("[COOKIE STATUS]") || text.includes("[COOKIE INFO]");
  const isSync    = text.includes("[SYNC INFO]") || entry.translation.includes("Requested Speed");
  const isWarning = text.includes("[COOKIE WARNING]");
  const color = isWarning ? "amber" : isCookie ? "blue" : isMode ? "violet" : isSync ? "emerald" : "slate";
  const colorMap: Record<string,string> = {
    amber:  "border-amber-700/50 bg-amber-950/20",
    blue:   "border-blue-700/50 bg-blue-950/20",
    violet: "border-violet-700/50 bg-violet-950/20",
    emerald:"border-emerald-700/50 bg-emerald-950/20",
    slate:  "border-slate-700/50 bg-slate-900/50",
  };
  const textMap: Record<string,string> = {
    amber: "text-amber-300", blue: "text-blue-300", violet: "text-violet-300", emerald: "text-emerald-300", slate: "text-slate-300",
  };
  return (
    <div className={`rounded-xl border mb-2 overflow-hidden text-sm ${colorMap[color]}`}>
      <div className="flex items-center gap-2 px-4 py-2 border-b border-slate-700/30">
        <span className={`text-[11px] font-bold ${textMap[color]}`}>System</span>
        <span className="text-slate-500 text-[11px]">{formatTime(entry.timestamp)}</span>
        <span className={`text-[10px] px-1.5 py-0.5 rounded-full border ml-auto ${isWarning ? "border-amber-500/30 text-amber-400" : isCookie ? "border-blue-500/30 text-blue-400" : "border-slate-600/30 text-slate-500"}`}>
          {isWarning ? "⚠️ تحذير" : isCookie ? "🔑 Cookie" : isMode ? "🎌 Mode" : isSync ? "⚡ Sync" : "ℹ️ Info"}
        </span>
      </div>
      <div className="px-4 py-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-slate-300">
        {entry.translation}
      </div>
    </div>
  );
}

function EntryCard({ entry }: { entry: TranslationLogEntry }) {
  // System/info entries get a special card
  if (entry.engine === "System") return <SystemInfoCard entry={entry} />;

  const isError = entry.status === "error";
  return (
    <div className={`rounded-xl border mb-3 overflow-hidden text-sm ${isError ? "border-red-800/50" : "border-slate-700/60"}`}>
      <div className="flex items-center gap-3 px-4 py-2.5 bg-slate-800/80 border-b border-slate-700/40">
        <span className={`px-2 py-0.5 rounded text-[11px] font-bold tracking-wide ${isError ? "bg-red-900/60 text-red-300" : "bg-violet-900/60 text-violet-300"}`}>
          {entry.engine}
        </span>
        <span className="text-slate-400 text-[11px]">{formatTime(entry.timestamp)}</span>
        <span className="text-slate-500 text-[11px]">لغة: {entry.videoLanguage || "auto"}</span>
        <span className={`ml-auto text-[11px] ${entry.responseTimeMs > 5000 ? "text-yellow-400" : "text-slate-500"}`}>
          {(entry.responseTimeMs / 1000).toFixed(2)}ث
        </span>
        <span className={`w-2 h-2 rounded-full flex-shrink-0 ${isError ? "bg-red-500" : "bg-green-500"}`} />
      </div>
      <div className="p-4 space-y-3 bg-slate-900/50">
        <div className="rounded-lg bg-slate-800/60 border border-slate-700/40 p-3 font-mono text-[12px] leading-relaxed">
          <div>
            <span className="text-yellow-500 select-none">ORIGINAL › </span>
            <span className="text-white font-semibold">{entry.originalText}</span>
          </div>
        </div>
        {isError ? (
          <div className="rounded-lg bg-red-950/40 border border-red-800/40 p-3">
            <span className="text-red-400 text-[11px] font-bold block mb-1">ERROR</span>
            <span className="text-red-300 font-mono text-[12px]">{entry.errorMessage}</span>
          </div>
        ) : (
          <div className="rounded-lg bg-emerald-950/30 border border-emerald-800/30 p-3">
            <span className="text-emerald-400 text-[11px] font-bold block mb-1">GEMINI TRANSLATION</span>
            <span className="text-emerald-100 text-base leading-relaxed" dir="rtl">{entry.translation}</span>
          </div>
        )}
      </div>
    </div>
  );
}

export default function MonitorPage() {
  const [logs, setLogs] = useState<TranslationLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [liveMode, setLiveMode] = useState(true);
  const [connected, setConnected] = useState(true);
  const [clearing, setClearing] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const userScrolledUp = useRef(false);

  const fetchLogs = useCallback(async () => {
    try {
      const res = await fetch("/api/monitor/logs");
      if (!res.ok) { setConnected(false); return; }
      const data = await res.json() as { logs: TranslationLogEntry[] };
      setConnected(true);
      setLogs(data.logs);
    } catch {
      setConnected(false);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  useEffect(() => {
    if (!liveMode) {
      if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
      return;
    }
    pollRef.current = setInterval(fetchLogs, POLL_INTERVAL);
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, [liveMode, fetchLogs]);

  useEffect(() => {
    if (!userScrolledUp.current && bottomRef.current) {
      bottomRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [logs]);

  const handleClear = async () => {
    setClearing(true);
    try {
      await fetch("/api/monitor/logs", { method: "DELETE" });
      setLogs([]);
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-4 md:p-6" dir="rtl">
      <div className="max-w-3xl mx-auto">
        <div className="flex items-center gap-3 mb-6">
          <Link href="/translator">
            <button className="flex items-center gap-1.5 text-slate-400 hover:text-slate-200 transition-colors text-sm">
              <ArrowRight className="w-4 h-4" />
              العودة للمترجم
            </button>
          </Link>
          <div className="flex-1" />
          <div className="flex items-center gap-1.5">
            {connected ? <Wifi className="w-3.5 h-3.5 text-emerald-400" /> : <WifiOff className="w-3.5 h-3.5 text-red-400" />}
            <span className={`text-[11px] ${connected ? "text-emerald-400" : "text-red-400"}`}>
              {connected ? "متصل" : "غير متصل"}
            </span>
          </div>
          <button onClick={() => setLiveMode(v => !v)}
            className={`text-[11px] px-2.5 py-1 rounded-full border transition-colors ${liveMode ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-300" : "bg-slate-800 border-slate-700 text-slate-400"}`}>
            {liveMode ? "🔴 مباشر" : "متوقف"}
          </button>
          <button onClick={fetchLogs} className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-200 transition-colors">
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
          <button onClick={handleClear} disabled={clearing || logs.length === 0}
            className="flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-full bg-red-900/30 border border-red-800/40 text-red-400 hover:bg-red-900/50 disabled:opacity-40 transition-colors">
            <Trash2 className="w-3 h-3" />
            مسح
          </button>
        </div>

        <div className="mb-4">
          <h1 className="text-xl font-bold text-white">مراقب ترجمة Gemini AI</h1>
          <p className="text-slate-400 text-sm mt-1">
            {logs.length === 0 ? "لا توجد سجلات بعد" : `${logs.length} عملية ترجمة`}
          </p>
        </div>

        {loading ? (
          <div className="text-center py-12 text-slate-500">جاري التحميل...</div>
        ) : logs.length === 0 ? (
          <div className="text-center py-16 space-y-3">
            <div className="w-12 h-12 rounded-full bg-slate-800 flex items-center justify-center mx-auto">
              <RefreshCw className="w-5 h-5 text-slate-600" />
            </div>
            <p className="text-slate-500 text-sm">لا توجد سجلات ترجمة بعد.</p>
            <p className="text-slate-600 text-xs">ابدأ ترجمة فيديو لرؤية السجلات هنا.</p>
          </div>
        ) : (
          <div>
            {logs.map(entry => <EntryCard key={entry.id} entry={entry} />)}
            <div ref={bottomRef} />
          </div>
        )}
      </div>
    </div>
  );
}
