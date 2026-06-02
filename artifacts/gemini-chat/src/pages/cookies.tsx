import { useState, useEffect } from "react";
import { useLocation } from "wouter";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowLeft, Copy, Check, Cookie, Upload, AlertTriangle,
  CheckCircle2, Save, Trash2, Clock, History, Shield, ChevronDown, ChevronUp
} from "lucide-react";
import { useParseCookies } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";

interface HistoryEntry {
  id: string;
  addedAt: string;
  psidMasked: string;
  hasPsidts: boolean;
}

function formatDate(iso: string) {
  try {
    const d = new Date(iso);
    return d.toLocaleString("ar-SA", {
      year: "numeric", month: "short", day: "numeric",
      hour: "2-digit", minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export default function CookiesPage() {
  const [cookieText, setCookieText] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const [, setLocation] = useLocation();
  const parseCookies = useParseCookies();

  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [showHistory, setShowHistory] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Cookie validation state
  const [validationStatus, setValidationStatus] = useState<{
    valid: boolean; status: string; latencyMs?: number; error?: string;
  } | null>(null);
  const [isValidating, setIsValidating] = useState(false);

  // Load history on mount
  useEffect(() => {
    fetch("/api/cookies/history")
      .then((r) => r.json())
      .then((data) => {
        setHistory(Array.isArray(data) ? data : []);
        if (Array.isArray(data) && data.length > 0) setShowHistory(true);
      })
      .catch(() => {})
      .finally(() => setHistoryLoading(false));
  }, []);

  const autoValidate = async () => {
    setIsValidating(true);
    setValidationStatus(null);
    try {
      const r = await fetch("/api/cookies/gemini/validate", { method: "POST" });
      const d = await r.json();
      setValidationStatus({ valid: d.valid, status: d.status, latencyMs: d.latencyMs, error: d.error });
    } catch {
      setValidationStatus({ valid: false, status: "error", error: "فشل الاتصال بالخادم" });
    } finally {
      setIsValidating(false);
    }
  };

  const handleParse = () => {
    if (!cookieText.trim()) return;
    parseCookies.mutate(
      { data: { cookieFile: cookieText } },
      {
        onSuccess: (data) => {
          if (data.saved) {
            // Refresh history
            fetch("/api/cookies/history")
              .then((r) => r.json())
              .then((d) => setHistory(Array.isArray(d) ? d : []))
              .catch(() => {});
            setShowHistory(true);
            // Auto-validate after successful save
            autoValidate();
          }
        },
      }
    );
  };

  const handleDeleteEntry = async (id: string) => {
    setDeletingId(id);
    try {
      const r = await fetch(`/api/cookies/history/${id}`, { method: "DELETE" });
      if (r.ok) setHistory((prev) => prev.filter((e) => e.id !== id));
    } catch {}
    setDeletingId(null);
  };

  const handleClearHistory = async () => {
    await fetch("/api/cookies/history", { method: "DELETE" });
    setHistory([]);
  };

  const handleCopy = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    setCopied(label);
    setTimeout(() => setCopied(null), 2000);
  };

  const result = parseCookies.data;
  const isLoading = parseCookies.isPending;
  const error = parseCookies.error as { data?: { error?: string } } | null;
  const saved = result?.saved === true;

  return (
    <div className="flex h-screen w-full bg-background overflow-hidden">
      <div className="flex-1 flex flex-col max-w-3xl mx-auto w-full h-full">
        {/* Header */}
        <header className="h-14 flex items-center px-4 border-b border-border shrink-0">
          <Button variant="ghost" size="icon" onClick={() => setLocation("/")} className="mr-2">
            <ArrowLeft className="w-4 h-4" />
          </Button>
          <Cookie className="w-5 h-5 text-primary mr-2" />
          <h1 className="font-semibold text-foreground">Cookie Parser</h1>
          {saved && (
            <motion.div
              initial={{ opacity: 0, x: 10 }}
              animate={{ opacity: 1, x: 0 }}
              className="ml-auto flex items-center gap-1.5 text-xs text-green-400"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              محفوظ تلقائيًا
            </motion.div>
          )}
        </header>

        <ScrollArea className="flex-1 px-4 py-6">
          <div className="space-y-6">

            {/* ── Input Section ─────────────────────────────────────────── */}
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="space-y-3"
            >
              <div className="flex items-center justify-between">
                <label className="text-sm font-medium text-foreground">
                  الصق ملف كوكيز Netscape
                </label>
                <span className="text-xs text-muted-foreground">من gemini.google.com</span>
              </div>
              <Textarea
                value={cookieText}
                onChange={(e) => setCookieText(e.target.value)}
                placeholder={`# Netscape HTTP Cookie File\n.google.com\tTRUE\t/\tTRUE\t...\t__Secure-1PSID\t...`}
                className="min-h-[200px] font-mono text-sm bg-card border-border resize-none"
              />
              <div className="flex items-center gap-2">
                <Button
                  onClick={handleParse}
                  disabled={!cookieText.trim() || isLoading}
                  className="gap-2"
                >
                  <Upload className="w-4 h-4" />
                  {isLoading ? "جار التحليل..." : "تحليل وحفظ الكوكيز"}
                </Button>
                {cookieText && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setCookieText("")}
                    className="text-muted-foreground"
                  >
                    مسح
                  </Button>
                )}
              </div>
              <p className="text-xs text-muted-foreground flex items-center gap-1">
                <Save className="w-3 h-3" />
                سيتم حفظ الكوكيز تلقائيًا وتطبيقها فور التحليل
              </p>
            </motion.div>

            {/* ── Error ─────────────────────────────────────────────────── */}
            {error && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="p-4 rounded-lg border border-destructive/30 bg-destructive/10 text-destructive flex items-start gap-3"
              >
                <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
                <div>
                  <div className="font-medium text-sm">خطأ</div>
                  <div className="text-sm opacity-90">
                    {error?.data?.error || "Failed to parse cookies"}
                  </div>
                </div>
              </motion.div>
            )}

            {/* ── Results ───────────────────────────────────────────────── */}
            <AnimatePresence>
              {result && (
                <motion.div
                  key="results"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="space-y-4"
                >
                  {/* Saved banner */}
                  {saved && (
                    <motion.div
                      initial={{ opacity: 0, scale: 0.97 }}
                      animate={{ opacity: 1, scale: 1 }}
                      className="p-3 rounded-lg border border-green-500/30 bg-green-500/10 flex items-center gap-3"
                    >
                      <CheckCircle2 className="w-5 h-5 text-green-400 shrink-0" />
                      <div>
                        <div className="text-sm font-medium text-green-400">تم الحفظ بنجاح</div>
                        <div className="text-xs text-green-400/70">
                          الكوكيز محفوظة تلقائيًا وسيتم استخدامها في المحادثات والترجمة
                        </div>
                      </div>
                    </motion.div>
                  )}

                  {/* Auto-validation result */}
                  {(isValidating || validationStatus) && (
                    <motion.div
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      className={`p-3 rounded-lg border font-mono text-xs space-y-1 ${
                        isValidating
                          ? 'border-slate-600/40 bg-slate-800/40 text-slate-400'
                          : validationStatus?.valid
                            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                            : 'border-red-500/30 bg-red-500/10 text-red-300'
                      }`}
                    >
                      {isValidating ? (
                        <div className="flex items-center gap-2">
                          <Shield className="w-4 h-4 animate-pulse" />
                          <span>جاري التحقق من الكوكيز...</span>
                        </div>
                      ) : validationStatus ? (
                        <>
                          <div>[COOKIE STATUS]</div>
                          <div>Provider   : Gemini AI</div>
                          <div>Status     : {validationStatus.valid ? 'Valid' : 'Invalid'}</div>
                          <div>Connection : {validationStatus.valid ? 'Successful ✓' : 'Failed ✗'}</div>
                          <div>Shared Mode: Enabled</div>
                          {validationStatus.latencyMs !== undefined && (
                            <div>Latency    : {validationStatus.latencyMs}ms</div>
                          )}
                          {validationStatus.error && (
                            <div className="text-red-400">Error      : {validationStatus.error}</div>
                          )}
                        </>
                      ) : null}
                    </motion.div>
                  )}

                  {/* Important Cookies */}
                  <div className="p-4 rounded-xl border border-primary/20 bg-primary/5 space-y-3">
                    <div className="text-sm font-medium text-primary mb-2">الكوكيز الأساسية</div>

                    {/* PSID */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-foreground">__Secure-1PSID</span>
                        <Badge variant="default" className="text-[10px] h-5">مطلوب</Badge>
                      </div>
                      <div className="flex items-center gap-2">
                        <code className="flex-1 p-2 rounded bg-black/40 text-xs font-mono text-primary truncate">
                          {result.psid}
                        </code>
                        <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0"
                          onClick={() => handleCopy(result.psid, "psid")}>
                          {copied === "psid" ? <Check className="w-4 h-4 text-green-500" /> : <Copy className="w-4 h-4" />}
                        </Button>
                      </div>
                    </div>

                    {/* PSIDTS */}
                    {result.psidts && (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-medium text-foreground">__Secure-1PSIDTS</span>
                          <Badge variant="secondary" className="text-[10px] h-5">اختياري</Badge>
                        </div>
                        <div className="flex items-center gap-2">
                          <code className="flex-1 p-2 rounded bg-black/40 text-xs font-mono text-muted-foreground truncate">
                            {result.psidts}
                          </code>
                          <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0"
                            onClick={() => result.psidts && handleCopy(result.psidts, "psidts")}>
                            {copied === "psidts" ? <Check className="w-4 h-4 text-green-500" /> : <Copy className="w-4 h-4" />}
                          </Button>
                        </div>
                      </div>
                    )}

                    {/* PSIDCC */}
                    {result.psidcc && (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-medium text-foreground">__Secure-1PSIDCC</span>
                          <Badge variant="secondary" className="text-[10px] h-5">اختياري</Badge>
                        </div>
                        <div className="flex items-center gap-2">
                          <code className="flex-1 p-2 rounded bg-black/40 text-xs font-mono text-muted-foreground truncate">
                            {result.psidcc}
                          </code>
                          <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0"
                            onClick={() => result.psidcc && handleCopy(result.psidcc, "psidcc")}>
                            {copied === "psidcc" ? <Check className="w-4 h-4 text-green-500" /> : <Copy className="w-4 h-4" />}
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* All Cookies Table */}
                  <div className="space-y-2">
                    <div className="text-sm font-medium text-foreground">
                      جميع الكوكيز ({result.allCookies.length})
                    </div>
                    <div className="rounded-lg border border-border overflow-hidden">
                      <div className="grid grid-cols-[1fr_2fr_1fr_auto] gap-2 p-2 text-xs font-medium text-muted-foreground bg-card border-b border-border">
                        <span>الاسم</span>
                        <span>القيمة</span>
                        <span>النطاق</span>
                        <span></span>
                      </div>
                      <ScrollArea className="max-h-[300px]">
                        {result.allCookies.map((cookie, i) => (
                          <div
                            key={i}
                            className={`grid grid-cols-[1fr_2fr_1fr_auto] gap-2 p-2 text-xs items-center border-b border-border/50 ${
                              cookie.important ? "bg-primary/5" : ""
                            }`}
                          >
                            <span className="font-medium truncate">{cookie.name}</span>
                            <code className="truncate text-muted-foreground">{cookie.value}</code>
                            <span className="text-muted-foreground truncate">{cookie.domain}</span>
                            {cookie.important && (
                              <Badge variant="default" className="text-[10px] h-4 px-1">مهم</Badge>
                            )}
                          </div>
                        ))}
                      </ScrollArea>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* ── Cookie History ────────────────────────────────────────── */}
            <div className="rounded-xl border border-border overflow-hidden">
              {/* Header toggle */}
              <button
                onClick={() => setShowHistory((v) => !v)}
                className="w-full flex items-center justify-between px-4 py-3 text-sm text-foreground hover:bg-muted/40 transition-colors"
              >
                <div className="flex items-center gap-2">
                  <History className="w-4 h-4 text-muted-foreground" />
                  <span className="font-medium">سجل الكوكيز المضافة</span>
                  {history.length > 0 && (
                    <Badge variant="secondary" className="text-[10px] h-5">
                      {history.length}
                    </Badge>
                  )}
                </div>
                {showHistory ? (
                  <ChevronUp className="w-4 h-4 text-muted-foreground" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-muted-foreground" />
                )}
              </button>

              <AnimatePresence>
                {showHistory && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.2 }}
                    className="border-t border-border overflow-hidden"
                  >
                    {historyLoading ? (
                      <div className="px-4 py-6 text-center text-xs text-muted-foreground">
                        جار التحميل...
                      </div>
                    ) : history.length === 0 ? (
                      <div className="px-4 py-6 text-center">
                        <Clock className="w-6 h-6 text-muted-foreground/40 mx-auto mb-2" />
                        <p className="text-xs text-muted-foreground">لا يوجد سجل بعد</p>
                      </div>
                    ) : (
                      <div>
                        {/* Clear all button */}
                        <div className="flex justify-end px-4 pt-3 pb-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={handleClearHistory}
                            className="text-destructive hover:text-destructive hover:bg-destructive/10 text-xs h-7 gap-1"
                          >
                            <Trash2 className="w-3 h-3" />
                            مسح الكل
                          </Button>
                        </div>

                        <ScrollArea className="max-h-[320px]">
                          <div className="px-2 pb-3 space-y-1.5">
                            {history.map((entry, idx) => (
                              <motion.div
                                key={entry.id}
                                initial={{ opacity: 0, x: -6 }}
                                animate={{ opacity: 1, x: 0 }}
                                exit={{ opacity: 0, x: 6 }}
                                transition={{ delay: idx * 0.04 }}
                                className="flex items-center gap-3 px-3 py-2.5 rounded-lg border border-border bg-card hover:bg-muted/20 transition-colors"
                              >
                                {/* Icon */}
                                <div className="w-7 h-7 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0">
                                  <Shield className="w-3.5 h-3.5 text-primary" />
                                </div>

                                {/* Info */}
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-2 mb-0.5">
                                    <code className="text-xs font-mono text-foreground truncate">
                                      {entry.psidMasked}
                                    </code>
                                    {entry.hasPsidts && (
                                      <Badge variant="outline" className="text-[9px] h-4 px-1 shrink-0">
                                        +PSIDTS
                                      </Badge>
                                    )}
                                  </div>
                                  <p className="text-[10px] text-muted-foreground flex items-center gap-1">
                                    <Clock className="w-2.5 h-2.5" />
                                    {formatDate(entry.addedAt)}
                                    {idx === 0 && (
                                      <Badge variant="default" className="text-[9px] h-4 px-1.5 ml-1">
                                        الأحدث
                                      </Badge>
                                    )}
                                  </p>
                                </div>

                                {/* Delete button */}
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 shrink-0 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                                  disabled={deletingId === entry.id}
                                  onClick={() => handleDeleteEntry(entry.id)}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </Button>
                              </motion.div>
                            ))}
                          </div>
                        </ScrollArea>
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

          </div>
        </ScrollArea>
      </div>
    </div>
  );
}
