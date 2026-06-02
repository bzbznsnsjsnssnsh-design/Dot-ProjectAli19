import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  AudioLines,
  CheckCircle2,
  Download,
  Languages,
  Mic,
  Sparkles,
  Clock,
} from "lucide-react";

// ── Types ────────────────────────────────────────────────────────────────────

export interface SegmentInfo {
  index:  number;   // 1-based
  total:  number;
  status: "pending" | "processing" | "completed" | "failed";
}

interface PipelineBarProps {
  isVisible:              boolean;
  progressText:           string;
  segmentLabel:           string;
  done:                   boolean;
  firstSegmentDone?:      boolean;
  segments?:              SegmentInfo[];
  currentSegment?:        number;         // القسم الذي يشتغل الآن (بنفسجي)
  nextProcessingSegment?: number;         // القسم الذي يُعالج في الخلفية (أزرق نابض)
}

interface PipelineStep {
  label:     string;
  threshold: number;
}

// ── Constants ────────────────────────────────────────────────────────────────

const PIPELINE_STEPS: PipelineStep[] = [
  { label: "تنزيل", threshold: 20  },
  { label: "نص",    threshold: 55  },
  { label: "ترجمة", threshold: 75  },
  { label: "صوت",   threshold: 90  },
  { label: "جاهز!", threshold: 100 },
];

// ── Helpers ──────────────────────────────────────────────────────────────────

function textToPercent(text: string): number {
  if (!text)                                                               return 5;
  if (text.includes("تنزيل") || text.includes("استخراج") || text.includes("⬇️")) return 20;
  if (text.includes("Whisper") || text.includes("تحويل") || text.includes("🎙️")) return 55;
  if (text.includes("ترجمة") || text.includes("🌍"))                     return 75;
  if (text.includes("توليد") || text.includes("Edge") || text.includes("🔊")) return 90;
  if (text.includes("اكتمل") || text.includes("✅"))                      return 100;
  return 10;
}

function getStepIcon(text: string) {
  if (text.includes("🎙️") || text.includes("Whisper") || text.includes("نص"))
    return <Mic className="w-4 h-4" />;
  if (text.includes("ترجمة") || text.includes("🌍"))
    return <Languages className="w-4 h-4" />;
  if (text.includes("توليد") || text.includes("🔊") || text.includes("TTS"))
    return <Sparkles className="w-4 h-4" />;
  if (text.includes("تنزيل") || text.includes("⬇️"))
    return <Download className="w-4 h-4" />;
  if (text.includes("اكتمل") || text.includes("✅"))
    return <CheckCircle2 className="w-4 h-4 text-emerald-400" />;
  return <AudioLines className="w-4 h-4" />;
}

// ── مكوّن نقاط الأقسام ────────────────────────────────────────────────────
//
//  ألوان الحالات:
//  ✓ أخضر  → اكتمل التشغيل (completed)
//  بنفسجي  → يشتغل الآن   (currentSegment)
//  أزرق    → يُعالج في الخلفية (nextProcessingSegment)
//  رمادي   → في الانتظار  (pending / لم يُشغَّل بعد)

function SegmentDots({
  segments,
  currentSegment      = 0,
  nextProcessingSegment = 0,
}: {
  segments:               SegmentInfo[];
  currentSegment?:        number;
  nextProcessingSegment?: number;
}) {
  if (!segments || segments.length <= 1) return null;

  return (
    <div className="flex items-center gap-1.5 flex-wrap mt-2" dir="rtl">
      <span className="text-[10px] text-slate-500">الأقسام:</span>

      {segments.map((seg) => {
        const isCompleted  = seg.status === "completed";
        const isFailed     = seg.status === "failed";
        const isPlaying    = !isCompleted && !isFailed && seg.index === currentSegment;
        const isProcessing = !isCompleted && !isFailed && !isPlaying && seg.index === nextProcessingSegment;

        const sizeClass = (isPlaying || isProcessing || isCompleted || isFailed) ? "w-6 h-6" : "w-5 h-5";

        const colorClass = isCompleted
          ? "bg-emerald-500/80 text-white"
          : isFailed
          ? "bg-red-500/70 text-white"
          : isPlaying
          ? "bg-violet-600 text-white shadow-lg shadow-violet-500/40"
          : isProcessing
          ? "bg-blue-500 text-white shadow-lg shadow-blue-500/40"
          : "bg-slate-700 text-slate-400";

        const title = isCompleted
          ? `القسم ${seg.index} ✓ اكتمل`
          : isPlaying
          ? `القسم ${seg.index} ▶ يشتغل`
          : isProcessing
          ? `القسم ${seg.index} ⏳ يُعالج`
          : `القسم ${seg.index}`;

        return (
          <motion.div
            key={seg.index}
            title={title}
            initial={{ scale: 0.7, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ delay: seg.index * 0.05 }}
            className={`relative flex items-center justify-center rounded-full text-[10px] font-bold select-none ${sizeClass} ${colorClass}`}
          >
            {isCompleted ? "✓" : isFailed ? "✕" : seg.index}

            {/* بنفسجي نابض — القسم الذي يشتغل */}
            {isPlaying && (
              <motion.div
                className="absolute inset-0 rounded-full border-2 border-violet-400"
                animate={{ scale: [1, 1.5, 1], opacity: [0.8, 0, 0.8] }}
                transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }}
              />
            )}

            {/* أزرق نابض — القسم الذي يُعالج في الخلفية */}
            {isProcessing && (
              <motion.div
                className="absolute inset-0 rounded-full border-2 border-blue-400"
                animate={{ scale: [1, 1.5, 1], opacity: [0.8, 0, 0.8] }}
                transition={{ duration: 1.2, repeat: Infinity, ease: "easeInOut" }}
              />
            )}
          </motion.div>
        );
      })}

      {/* مفتاح الألوان */}
      <div className="flex items-center gap-2 mr-1">
        <span className="flex items-center gap-0.5 text-[9px] text-slate-500">
          <span className="w-2 h-2 rounded-full bg-violet-600 inline-block" />▶ يشتغل
        </span>
        <span className="flex items-center gap-0.5 text-[9px] text-slate-500">
          <span className="w-2 h-2 rounded-full bg-blue-500 inline-block" />⏳ يُعالج
        </span>
        <span className="flex items-center gap-0.5 text-[9px] text-slate-500">
          <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" />✓ أنهى
        </span>
      </div>
    </div>
  );
}

// ── Component ────────────────────────────────────────────────────────────────

export function PipelineBar({
  isVisible,
  progressText,
  segmentLabel,
  done,
  firstSegmentDone      = false,
  segments              = [],
  currentSegment        = 0,
  nextProcessingSegment = 0,
}: PipelineBarProps) {
  const [displayPercent, setDisplayPercent] = useState(0);

  // الشريط الكلي يظهر فقط بعد اكتمال القسم الأول
  const showOverall = firstSegmentDone && segments.length > 1;

  const targetPercent = done ? 100 : textToPercent(progressText);

  // تحريك الشريط نحو الهدف
  useEffect(() => {
    if (!isVisible) { setDisplayPercent(0); return; }
    const diff = targetPercent - displayPercent;
    if (Math.abs(diff) < 1) return;
    const step  = diff > 0 ? Math.max(1, diff * 0.15) : diff;
    const timer = setTimeout(
      () => setDisplayPercent((p) => Math.min(100, Math.max(0, p + step))),
      60,
    );
    return () => clearTimeout(timer);
  }, [targetPercent, displayPercent, isVisible]);

  // إعادة ضبط عند تغيير القسم
  useEffect(() => {
    if (isVisible && !done) setDisplayPercent(2);
  }, [segmentLabel]);

  // نسبة التقدم الكلية: فقط الأقسام التي انتهى تشغيلها (completed)
  const completedCount = segments.filter((s) => s.status === "completed").length;
  const totalCount     = segments.length;
  const overallPercent = totalCount > 0
    ? Math.round(((completedCount + (done ? 1 : displayPercent / 100)) / totalCount) * 100)
    : displayPercent;

  return (
    <AnimatePresence>
      {isVisible && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 10 }}
          className="w-full rounded-xl bg-slate-800/80 border border-slate-700/50 p-4"
        >
          {/* Header */}
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2 text-slate-300 text-sm">
              <motion.div
                animate={done ? {} : { rotate: 360 }}
                transition={{ duration: 2, repeat: Infinity, ease: "linear" }}
              >
                {getStepIcon(progressText)}
              </motion.div>
              <span className="font-medium">معالجة Gemini AI</span>
            </div>

            <div className="flex items-center gap-2">
              {/* عداد الأقسام — يظهر فقط بعد القسم الأول */}
              {showOverall && (
                <motion.span
                  initial={{ opacity: 0, scale: 0.8 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="text-xs text-emerald-300 bg-emerald-900/40 border border-emerald-700/40 px-2 py-0.5 rounded-full flex items-center gap-1"
                >
                  <Clock className="w-3 h-3" />
                  {completedCount}/{totalCount} قسم
                </motion.span>
              )}
              {segmentLabel && (
                <span className="text-xs text-slate-400 bg-slate-700/50 px-2 py-0.5 rounded-full">
                  {segmentLabel}
                </span>
              )}
            </div>
          </div>

          {/* شريط القسم الحالي — بنفسجي */}
          <div className="relative h-2 bg-slate-700 rounded-full overflow-hidden mb-2">
            <motion.div
              className="h-full rounded-full bg-gradient-to-r from-violet-500 to-indigo-400"
              style={{ width: `${displayPercent}%` }}
              transition={{ duration: 0.3 }}
            />
          </div>

          {/* تسميات الخطوات */}
          <div className="flex justify-between mt-1">
            {PIPELINE_STEPS.map((step) => (
              <span
                key={step.label}
                className={`text-xs transition-colors duration-500 ${
                  displayPercent >= step.threshold ? "text-indigo-300" : "text-slate-600"
                }`}
              >
                {step.label}
              </span>
            ))}
          </div>

          {/* ── شريط التقدم الكلي — يظهر فقط بعد اكتمال القسم 1 ── */}
          <AnimatePresence>
            {showOverall && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                className="mt-3 overflow-hidden"
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs text-slate-400">التقدم الكلي</span>
                  <span className="text-xs text-indigo-300 font-medium">{overallPercent}%</span>
                </div>
                <div className="relative h-1.5 bg-slate-700 rounded-full overflow-hidden">
                  <motion.div
                    className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-400"
                    animate={{ width: `${overallPercent}%` }}
                    transition={{ duration: 0.5, ease: "easeOut" }}
                  />
                </div>

                {/* نقاط الأقسام مع الألوان الجديدة */}
                <SegmentDots
                  segments={segments}
                  currentSegment={currentSegment}
                  nextProcessingSegment={nextProcessingSegment}
                />
              </motion.div>
            )}
          </AnimatePresence>

          {/* نص الحالة */}
          <p className="mt-2 text-xs text-slate-400 truncate">{progressText}</p>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
