/**
 * SentenceNav — النقطة 2: أزرار التنقل بين الجمل
 * ─────────────────────────────────────────────────────────
 * زر ◀ للرجوع للجملة السابقة + زر ▶ للتقدم للجملة التالية
 * مع مزامنة كاملة بين وقت الفيديو وصوت TTS
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ChevronLeft, ChevronRight, Volume2, VolumeX } from "lucide-react";

// ── Types ────────────────────────────────────────────────────────────────────

export interface NavSentence {
  videoStart:      number;
  videoEnd:        number;
  arabicText:      string;
  audioUrl?:       string | null;
  sentenceStatus?: string;
}

interface SentenceNavProps {
  sentences:     NavSentence[];
  currentIndex:  number;
  onIndexChange: (idx: number) => void;
  // مرجع الفيديو (يوتيوب أو مباشر)
  ytPlayer?:     { seekTo: (t: number, a: boolean) => void; playVideo: () => void; pauseVideo: () => void } | null;
  videoRef?:     React.RefObject<HTMLVideoElement | null>;
  // دالة تشغيل الصوت الموجودة في translator.tsx
  playAudio?:    (url: string) => Promise<void>;
  disabled?:     boolean;
}

// ── Component ────────────────────────────────────────────────────────────────

export function SentenceNav({
  sentences,
  currentIndex,
  onIndexChange,
  ytPlayer,
  videoRef,
  playAudio,
  disabled = false,
}: SentenceNavProps) {
  const [muted,   setMuted]   = useState(false);
  const [flash,   setFlash]   = useState<string | null>(null);
  const audioRef              = useRef<HTMLAudioElement | null>(null);

  // ── الانتقال لجملة بعينها ────────────────────────────────────────────────
  const goTo = useCallback(
    async (idx: number) => {
      if (disabled || idx < 0 || idx >= sentences.length) return;

      const sent = sentences[idx];
      onIndexChange(idx);

      // 1. إيقاف الصوت الحالي
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = "";
      }

      // 2. البحث في الفيديو عند وقت بداية الجملة
      if (ytPlayer) {
        ytPlayer.seekTo(sent.videoStart, true);
        ytPlayer.pauseVideo();           // نوقف أثناء الصوت
      }
      if (videoRef?.current) {
        videoRef.current.currentTime = sent.videoStart;
        videoRef.current.pause();
      }

      // 3. تشغيل صوت TTS إن وُجد
      if (!muted && sent.audioUrl && sent.sentenceStatus === "completed") {
        if (playAudio) {
          // نستخدم دالة playAudioAndWait الموجودة في translator
          await playAudio(sent.audioUrl);
        } else {
          await new Promise<void>((resolve) => {
            const audio       = new Audio(sent.audioUrl!);
            audioRef.current  = audio;
            const done        = () => resolve();
            audio.addEventListener("ended", done);
            audio.addEventListener("error", done);
            audio.play().catch(done);
          });
        }
      }

      // 4. استئناف الفيديو بعد الصوت
      if (ytPlayer) ytPlayer.playVideo();
      if (videoRef?.current) videoRef.current.play().catch(() => {});

      // 5. إظهار تسمية مؤقتة
      setFlash(`${idx + 1} / ${sentences.length}`);
      setTimeout(() => setFlash(null), 1400);
    },
    [disabled, sentences, muted, ytPlayer, videoRef, playAudio, onIndexChange],
  );

  // تنظيف عند الإلغاء التثبيت
  useEffect(() => () => { audioRef.current?.pause(); }, []);

  const hasPrev = currentIndex > 0;
  const hasNext = currentIndex < sentences.length - 1;

  if (!sentences.length) return null;

  return (
    <div className="flex items-center gap-2 select-none" dir="rtl">

      {/* ◀ الرجوع للجملة السابقة */}
      <motion.button
        whileTap={{ scale: 0.88 }}
        onClick={() => goTo(currentIndex - 1)}
        disabled={disabled || !hasPrev}
        title="الجملة السابقة"
        className={`
          flex items-center justify-center w-10 h-10 rounded-full border transition-all duration-200
          ${hasPrev && !disabled
            ? "bg-slate-700 border-slate-600 text-white hover:bg-violet-600 hover:border-violet-500 hover:shadow-lg hover:shadow-violet-500/25"
            : "bg-slate-800/50 border-slate-700/50 text-slate-600 cursor-not-allowed"}
        `}
      >
        <ChevronRight className="w-5 h-5" />
      </motion.button>

      {/* عداد الجملة الحالية */}
      <div className="relative flex items-center justify-center min-w-[4rem]">
        <AnimatePresence mode="wait">
          <motion.span
            key={currentIndex}
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            transition={{ duration: 0.15 }}
            className="text-sm font-medium text-slate-300 tabular-nums"
          >
            {currentIndex + 1}
            <span className="text-slate-500 text-xs"> / {sentences.length}</span>
          </motion.span>
        </AnimatePresence>

        {/* تسمية وامضة */}
        <AnimatePresence>
          {flash && (
            <motion.span
              initial={{ opacity: 0, scale: 0.75, y: 4 }}
              animate={{ opacity: 1, scale: 1,    y: 0  }}
              exit={{ opacity: 0, scale: 0.75, y: -4 }}
              className="absolute -top-8 text-[11px] bg-violet-600 text-white px-2 py-0.5 rounded-full shadow whitespace-nowrap"
            >
              {flash}
            </motion.span>
          )}
        </AnimatePresence>
      </div>

      {/* ▶ التقدم للجملة التالية */}
      <motion.button
        whileTap={{ scale: 0.88 }}
        onClick={() => goTo(currentIndex + 1)}
        disabled={disabled || !hasNext}
        title="الجملة التالية"
        className={`
          flex items-center justify-center w-10 h-10 rounded-full border transition-all duration-200
          ${hasNext && !disabled
            ? "bg-slate-700 border-slate-600 text-white hover:bg-violet-600 hover:border-violet-500 hover:shadow-lg hover:shadow-violet-500/25"
            : "bg-slate-800/50 border-slate-700/50 text-slate-600 cursor-not-allowed"}
        `}
      >
        <ChevronLeft className="w-5 h-5" />
      </motion.button>

      {/* زر كتم صوت TTS */}
      <motion.button
        whileTap={{ scale: 0.88 }}
        onClick={() => setMuted((m) => !m)}
        title={muted ? "تشغيل صوت TTS" : "كتم صوت TTS"}
        className="flex items-center justify-center w-8 h-8 rounded-full border border-slate-700 bg-slate-800 text-slate-400 hover:text-white transition-colors duration-200 mr-1"
      >
        {muted
          ? <VolumeX className="w-4 h-4 text-rose-400" />
          : <Volume2 className="w-4 h-4" />
        }
      </motion.button>
    </div>
  );
}
