import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Link } from 'wouter';
import {
  Play, Square, Youtube, VolumeX, Volume2, Loader2, CheckCircle2,
  Cookie, ChevronDown, ChevronUp, Trash2, Globe, Mic, Video,
  MessageCircle, Send, X, Bot, User, Activity, MessageSquare,
  BookOpen, Zap, Shield, Wifi, WifiOff, AlertTriangle,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useToast } from '@/hooks/use-toast';
import { useYoutubeUrl } from '@/hooks/use-youtube-url';
import { useYouTubePlayer, YT_STATE, type YTPlayer } from '@/hooks/use-youtube-player';
import { PipelineBar, type SegmentInfo } from '@/components/pipeline-bar';
import { SentenceNav } from '@/components/sentence-nav';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { ScrollArea } from '@/components/ui/scroll-area';

// ─── Constants ────────────────────────────────────────────────────────────────
const SEGMENT_STEP = 59;

type SentenceStatus = 'pending' | 'translating' | 'tts' | 'completed' | 'failed';

interface StoredSentence {
  videoStart: number;
  videoEnd: number;
  arabicText: string;
  audioStart: number;
  audioEnd: number;
  audioUrl?: string;
  audioDuration?: number;
  sentenceStatus?: SentenceStatus;
  originalDuration?: number;
  requestedSpeed?: number;
  appliedSpeed?: number;
  videoAdjustment?: number;
  suggestedVideoRate?: number;
  ttsDuration?: number;
}

interface SegJob {
  jobId: string;
  status: 'processing' | 'completed' | 'failed';
  progress: string;
  suggestedRate: number | null;
  audioDurationSec: number | null;
  sentences: StoredSentence[] | null;
}

interface AiMessage {
  role: 'user' | 'assistant';
  text: string;
}

const AI_SESSION_ID = `web-${Date.now()}-${Math.random().toString(36).slice(2)}`;

const TRANSLATION_MODES = [
  { id: 'normal',   nameAr: 'الوضع العادي',  name: 'Normal Mode',  icon: '📝', desc: 'ترجمة احترافية عامة' },
  { id: 'manga',    nameAr: 'وضع المانجا',   name: 'Manga Mode',   icon: '🎌', desc: 'يحافظ على الأسلوب الياباني' },
  { id: 'manhwa',   nameAr: 'وضع المانهوا',  name: 'Manhwa Mode',  icon: '🇰🇷', desc: 'يحافظ على الأسلوب الكوري' },
  { id: 'disabled', nameAr: 'إيقاف الميزة', name: 'Disabled',     icon: '⛔', desc: 'ترجمة عادية بدون وضع محدد' },
];

const VOICES = [
  { id: "ar-SA-HamedNeural",  name: "🇸🇦 حامد - السعودية" },
  { id: "ar-SA-ZariyahNeural",name: "🇸🇦 ذرية - السعودية" },
  { id: "ar-EG-ShakirNeural", name: "🇪🇬 شاكر - مصر" },
  { id: "ar-EG-SalmaNeural",  name: "🇪🇬 سلمى - مصر" },
  { id: "ar-IQ-BasselNeural", name: "🇮🇶 باسل - العراق" },
  { id: "ar-IQ-RanaNeural",   name: "🇮🇶 رنا - العراق" },
  { id: "ar-KW-FahedNeural",  name: "🇰🇼 فهد - الكويت" },
  { id: "ar-KW-NouraNeural",  name: "🇰🇼 نورا - الكويت" },
];

const WHISPER_LANGUAGES = [
  { code: 'en', name: 'English',   nameAr: 'الإنجليزية' },
  { code: 'ar', name: 'Arabic',    nameAr: 'العربية' },
  { code: 'fr', name: 'French',    nameAr: 'الفرنسية' },
  { code: 'de', name: 'German',    nameAr: 'الألمانية' },
  { code: 'es', name: 'Spanish',   nameAr: 'الإسبانية' },
  { code: 'zh', name: 'Chinese',   nameAr: 'الصينية' },
  { code: 'ja', name: 'Japanese',  nameAr: 'اليابانية' },
  { code: 'ko', name: 'Korean',    nameAr: 'الكورية' },
  { code: 'ru', name: 'Russian',   nameAr: 'الروسية' },
  { code: 'tr', name: 'Turkish',   nameAr: 'التركية' },
  { code: 'it', name: 'Italian',   nameAr: 'الإيطالية' },
  { code: 'pt', name: 'Portuguese',nameAr: 'البرتغالية' },
  { code: 'hi', name: 'Hindi',     nameAr: 'الهندية' },
  { code: 'fa', name: 'Persian',   nameAr: 'الفارسية' },
  { code: 'ur', name: 'Urdu',      nameAr: 'الأردية' },
];

function fmt(s: number) {
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}

function segLabel(start: number) {
  return `${fmt(start)} – ${fmt(start + SEGMENT_STEP)}`;
}

function getSegStart(videoTime: number, step: number): number {
  return Math.floor(videoTime / step) * step;
}

async function postProcess(videoUrl: string, startTime: number, voice: string, sourceLanguage?: string) {
  const r = await fetch('/api/translate/process', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ videoUrl, startTime, voice, forceAudioExtraction: true, ...(sourceLanguage ? { sourceLanguage } : {}) }),
  });
  const d = await r.json();
  if (!r.ok) throw new Error(d.detail || d.error || 'فشل الطلب');
  return d.jobId as string;
}

async function fetchStatus(jobId: string) {
  const r = await fetch(`/api/translate/status/${jobId}`);
  return r.json();
}

export default function TranslatorPage() {
  const { url, setUrl, videoId, directVideoUrl, isValid } = useYoutubeUrl();
  const [selectedVoice, setSelectedVoice] = useState('ar-SA-HamedNeural');
  const [selectedLanguage, setSelectedLanguage] = useState('');
  const [showLangDropdown, setShowLangDropdown] = useState(false);
  const [langSearch, setLangSearch] = useState('');

  const [isRunning, setIsRunning] = useState(false);
  const [activeSeg, setActiveSeg] = useState(-1);
  const [isWaitingForProcess, setIsWaitingForProcess] = useState(false);
  // ── النقطة 1: تتبع الأقسام للشريط التقدمي ──────────────────────────────
  const [firstSegmentDone, setFirstSegmentDone] = useState(false);
  const [segmentInfos, setSegmentInfos] = useState<SegmentInfo[]>([]);
  const [currentSegNum, setCurrentSegNum] = useState(1);       // القسم الذي يشتغل الآن
  const [nextProcessingSegNum, setNextProcessingSegNum] = useState(0); // القسم الذي يُعالج في الخلفية
  const [processingProgress, setProcessingProgress] = useState('');
  const [currentSentence, setCurrentSentence] = useState<string | null>(null);
  const [currentSentenceIdx, setCurrentSentenceIdx] = useState(-1);
  const [muteOriginal, setMuteOriginal] = useState(true);
  const [videoTitle, setVideoTitle] = useState<string | null>(null);

  const [hasCookies, setHasCookies] = useState(false);
  const [showCookies, setShowCookies] = useState(false);
  const [cookieText, setCookieText] = useState('');
  const [cookiesSaving, setCookiesSaving] = useState(false);

  const [translationMode, setTranslationModeState] = useState<string>(() => localStorage.getItem('translation-mode') || 'normal');
  const [showModePanel, setShowModePanel] = useState(false);
  const [geminiStatus, setGeminiStatus] = useState<{ isReady: boolean; status: string; error?: string } | null>(null);
  const [geminiValidating, setGeminiValidating] = useState(false);
  const [showGeminiPanel, setShowGeminiPanel] = useState(false);
  const [geminiPsid, setGeminiPsid] = useState('');
  const [geminiPsidts, setGeminiPsidts] = useState('');
  const [geminiCookieFile, setGeminiCookieFile] = useState('');
  const [geminiInputMode, setGeminiInputMode] = useState<'file' | 'manual'>('file');
  const [geminiSaving, setGeminiSaving] = useState(false);
  const [geminiCookieExpired, setGeminiCookieExpired] = useState(false);
  const [showSyncDetails, setShowSyncDetails] = useState(false);

  const [showAiPanel, setShowAiPanel] = useState(false);
  const [aiMessages, setAiMessages] = useState<AiMessage[]>([]);
  const [aiInput, setAiInput] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const aiChatBottomRef = useRef<HTMLDivElement>(null);

  const { toast } = useToast();

  const jobsRef = useRef<Map<number, SegJob>>(new Map());
  const audioRef = useRef<HTMLAudioElement>(new Audio());
  const preloadRef = useRef<HTMLAudioElement>(new Audio());
  const videoRef = useRef<HTMLVideoElement>(null);
  const stopRequestedRef = useRef(false);
  // ── تتبع الأقسام لشريط التقدم الكلي ────────────────────────────────────
  const segOrderRef = useRef<number[]>([]);   // قائمة بدء كل قسم بالترتيب
  const segNumMap   = useRef<Map<number, number>>(new Map()); // seg→رقم القسم
  const waitingRef = useRef(false);
  const stepRef = useRef(SEGMENT_STEP);
  const activeSegRef = useRef(-1);
  const currentSentIdxRef = useRef(-1);
  const audioLoadedForSent = useRef(-1);
  // Used to abort any pending playAudioAndWait promise on stop
  const audioAbortRef = useRef<(() => void) | null>(null);
  const [sentenceListVersion, setSentenceListVersion] = useState(0);

  // YT Player
  const ytRef = useRef<YTPlayer | null>(null);
  const { getPlayer } = useYouTubePlayer({
    containerId: 'yt-player-container',
    videoId,
    onReady: (player) => { ytRef.current = player; },
    onStateChange: (state) => {
      if (state === YT_STATE.PLAYING && muteOriginal) {
        ytRef.current?.mute();
      }
    },
  });

  const getCurrentTime = useCallback((): number => {
    if (ytRef.current) return ytRef.current.getCurrentTime();
    if (videoRef.current) return videoRef.current.currentTime;
    return 0;
  }, []);

  const muteVideo = useCallback(() => {
    ytRef.current?.mute();
    if (videoRef.current) videoRef.current.muted = true;
  }, []);

  const unmuteVideo = useCallback(() => {
    ytRef.current?.unMute();
    if (videoRef.current) videoRef.current.muted = false;
  }, []);

  useEffect(() => {
    if (muteOriginal && isRunning) muteVideo();
    else if (!muteOriginal) unmuteVideo();
  }, [muteOriginal, isRunning, muteVideo, unmuteVideo]);

  // Fetch video title
  useEffect(() => {
    if (!isValid || (!videoId && !directVideoUrl)) { setVideoTitle(null); return; }
    const fetchTitle = async () => {
      try {
        const r = await fetch(`/api/translate/info?url=${encodeURIComponent(url)}`);
        const d = await r.json();
        setVideoTitle(d.title || null);
      } catch {}
    };
    fetchTitle();
  }, [url, isValid, videoId, directVideoUrl]);

  // Fetch cookies status
  useEffect(() => {
    fetch('/api/translate/cookies/status').then(r => r.json()).then(d => setHasCookies(d.hasCookies)).catch(() => {});
  }, []);

  // Sync translation mode to backend on mount + when changed
  useEffect(() => {
    fetch('/api/translate/mode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: translationMode }),
    }).catch(() => {});
  }, [translationMode]);

  // Fetch Gemini status on mount
  useEffect(() => {
    fetch('/api/cookies/gemini/status').then(r => r.json()).then(d => {
      setGeminiStatus({ isReady: d.isReady, status: d.status, error: d.error });
    }).catch(() => {});
  }, []);

  const startSegJob = useCallback(async (seg: number) => {
    if (jobsRef.current.has(seg)) return;
    console.log(`بدء job للقسم: ${seg}`);
    jobsRef.current.set(seg, { jobId: '', status: 'processing', progress: 'بدء...', suggestedRate: null, audioDurationSec: null, sentences: null });
    try {
      const jobId = await postProcess(url, seg, selectedVoice, selectedLanguage || undefined);
      jobsRef.current.set(seg, { jobId, status: 'processing', progress: 'جاري المعالجة...', suggestedRate: null, audioDurationSec: null, sentences: null });
    } catch (e: any) {
      jobsRef.current.delete(seg);
      toast({ title: 'خطأ', description: e.message, variant: 'destructive' });
    }
  }, [url, selectedVoice, selectedLanguage, toast]);

  // ─── Play audio URL and wait for NATURAL completion ─────────────────────
  //     Automatically pauses / resumes audio when the YouTube video is paused.
  const playAudioAndWait = useCallback((audioUrl: string): Promise<void> => {
    return new Promise<void>((resolve) => {
      audioAbortRef.current = resolve;
      const audio = audioRef.current;
      audio.pause();
      audio.src = audioUrl;

      // Poll every 200 ms — pause / resume audio in sync with video state
      const pauseInterval = setInterval(() => {
        const ytState = ytRef.current?.getPlayerState?.();
        const videoPaused = ytState === YT_STATE.PAUSED;
        if (videoPaused && !audio.paused && !audio.ended) {
          audio.pause();
        } else if (!videoPaused && audio.paused && !audio.ended) {
          audio.play().catch(() => {});
        }
      }, 200);

      const finish = () => {
        clearInterval(pauseInterval);
        audio.removeEventListener('ended',  finish);
        audio.removeEventListener('error',  finish);
        if (audioAbortRef.current === resolve) audioAbortRef.current = null;
        resolve();
      };
      audio.addEventListener('ended',  finish);
      audio.addEventListener('error',  finish);
      audio.play().catch(finish);
    });
  }, []);

  // ─── Poll job status until a segment is fully completed ──────────────────
  const waitForSegment = useCallback(async (seg: number): Promise<SegJob | null> => {
    // ① انتظر حتى يُنشأ الـ job في الـ map
    let waited = 0;
    while (!jobsRef.current.has(seg) && !stopRequestedRef.current) {
      await new Promise(r => setTimeout(r, 200));
      waited += 200;
      if (waited > 15_000) {
        console.warn(`waitForSegment: timeout waiting for seg ${seg} to be created`);
        return null;
      }
    }

    // ② انتظر حتى يحصل الـ job على jobId حقيقي (ليس string فارغ)
    waited = 0;
    while (!stopRequestedRef.current) {
      const job = jobsRef.current.get(seg);
      if (!job) return null;
      if (job.jobId !== '') break;
      await new Promise(r => setTimeout(r, 200));
      waited += 200;
      if (waited > 15_000) {
        console.warn(`waitForSegment: timeout waiting for jobId of seg ${seg}`);
        return null;
      }
    }

    // ③ poll حتى يكتمل الـ job
    while (!stopRequestedRef.current) {
      const job = jobsRef.current.get(seg);
      if (!job) return null;
      if (job.status === 'completed') return job;
      if (job.status === 'failed') {
        console.warn(`waitForSegment: seg ${seg} failed`);
        return null;
      }

      if (job.progress) setProcessingProgress(job.progress);

      try {
        const data = await fetchStatus(job.jobId);
        if (data.jobId) {
          jobsRef.current.set(seg, {
            jobId: data.jobId, status: data.status, progress: data.progress,
            suggestedRate: data.suggestedRate, audioDurationSec: data.audioDurationSec,
            sentences: data.sentences,
          });
          setSentenceListVersion(v => v + 1);
          // ارجع فوراً عند الاكتمال
          if (data.status === 'completed') return jobsRef.current.get(seg)!;
        }
      } catch {}

      await new Promise(r => setTimeout(r, 400));
    }
    return null;
  }, []);

  // ─── Play every sentence of a segment in order, video-position-driven ───────
  //     Waits for video to reach sentence.videoStart before playing each audio.
  //     This ensures audio stays in sync with the visible video content.
  const playSegmentSequentially = useCallback(async (seg: number, job: SegJob): Promise<void> => {
    setActiveSeg(seg);
    activeSegRef.current = seg;

    const totalSents = job.sentences?.length ?? 0;

    for (let i = 0; i < totalSents; i++) {
      if (stopRequestedRef.current) break;

      // ── Wait for this individual sentence to be ready ────────────────────
      let readySent = jobsRef.current.get(seg)?.sentences?.[i] ?? job.sentences![i];
      if (readySent.sentenceStatus !== 'completed' || !readySent.audioUrl) {
        let waited = 0;
        while (waited < 45_000 && !stopRequestedRef.current) {
          await new Promise(r => setTimeout(r, 400));
          waited += 400;
          const j2 = jobsRef.current.get(seg);
          const s2 = j2?.sentences?.[i];
          if (s2?.sentenceStatus === 'completed' && s2.audioUrl) {
            readySent = s2;
            setSentenceListVersion(v => v + 1);
            break;
          }
          if (s2?.sentenceStatus === 'failed') break;
          if (j2?.jobId) {
            try {
              const data = await fetchStatus(j2.jobId);
              if (data.jobId) {
                jobsRef.current.set(seg, {
                  jobId: data.jobId, status: data.status, progress: data.progress,
                  suggestedRate: data.suggestedRate, audioDurationSec: data.audioDurationSec,
                  sentences: data.sentences,
                });
                setSentenceListVersion(v => v + 1);
                const s3 = jobsRef.current.get(seg)?.sentences?.[i];
                if (s3?.sentenceStatus === 'completed' && s3.audioUrl) { readySent = s3; break; }
              }
            } catch {}
          }
        }
      }

      // Genuinely failed after full wait — skip only this sentence
      if (!readySent.audioUrl || readySent.sentenceStatus !== 'completed') continue;
      if (stopRequestedRef.current) break;

      // ── SYNC: انتظر حتى يصل الفيديو لبداية الجملة (بدون seek أبداً) ──────
      //   videoStart مطلق (= whisper_start + segment_start_time)
      //   إذا الفيديو خلف → انتظر (حد 8 ث)
      //   إذا الفيديو متقدم → شغّل فوراً (لا تتراجع للخلف)
      const sentStart = readySent.videoStart;
      const timeToSent = sentStart - getCurrentTime();
      if (timeToSent > 0.3) {
        const deadline = Date.now() + Math.min(timeToSent * 1000 + 600, 8000);
        while (Date.now() < deadline && !stopRequestedRef.current) {
          // احترم إيقاف الفيديو المؤقت — لا تنتهِ من الانتظار أثناء الإيقاف
          const yt = ytRef.current?.getPlayerState?.();
          if (yt !== YT_STATE.PAUSED && getCurrentTime() >= sentStart - 0.05) break;
          await new Promise(r => setTimeout(r, 40));
        }
      }
      // إذا الفيديو متقدم (timeToSent <= 0): شغّل الصوت فوراً بدون seek

      if (stopRequestedRef.current) break;

      // ── Update UI ────────────────────────────────────────────────────────
      currentSentIdxRef.current = i;
      setCurrentSentenceIdx(i);
      setCurrentSentence(readySent.arabicText);

      // ── Apply per-sentence video rate (يبطئ الفيديو إن طالت TTS) ──────────
      const vRate = readySent.suggestedVideoRate ?? 1.0;
      ytRef.current?.setPlaybackRate(vRate);
      if (videoRef.current) videoRef.current.playbackRate = vRate;

      // ── Play audio — pause/resume handled inside playAudioAndWait ─────────
      await playAudioAndWait(readySent.audioUrl);
      if (stopRequestedRef.current) break;

      // ── Restore speed — بدون فجوة (لتفادي تراكم الانجراف) ───────────────
      ytRef.current?.setPlaybackRate(1.0);
      if (videoRef.current) videoRef.current.playbackRate = 1.0;
    }

    // Segment finished — reset display
    ytRef.current?.setPlaybackRate(1.0);
    if (videoRef.current) videoRef.current.playbackRate = 1.0;
    currentSentIdxRef.current = -1;
    setCurrentSentence(null);
    setCurrentSentenceIdx(-1);
  }, [playAudioAndWait, getCurrentTime]);

  // ─── Main translation entry point ────────────────────────────────────────
  //   Phase 1: pause video, wait for FIRST segment only (shows overlay once)
  //   Phase 2: play segments in order; next segments fetched in background
  const startTranslation = useCallback(async () => {
    if (!isValid || isRunning) return;
    stopRequestedRef.current = false;
    jobsRef.current.clear();
    setSentenceListVersion(0);
    // ── إعادة ضبط تتبع الأقسام ───────────────────────────────────────────
    setFirstSegmentDone(false);
    setSegmentInfos([]);
    setCurrentSegNum(1);
    segOrderRef.current   = [];
    segNumMap.current.clear();

    setIsRunning(true);
    setActiveSeg(-1);
    setCurrentSentence(null);
    setCurrentSentenceIdx(-1);
    activeSegRef.current  = -1;
    currentSentIdxRef.current = -1;
    audioLoadedForSent.current = -1;

    if (muteOriginal) muteVideo();

    const startTime = getCurrentTime();
    let curSeg = getSegStart(startTime, SEGMENT_STEP);

    // ── Phase 1: pause + process first segment (ONLY this once) ─────────
    ytRef.current?.pauseVideo();
    if (videoRef.current) videoRef.current.pause();
    setIsWaitingForProcess(true);
    setProcessingProgress('⬇️ تجهيز القسم الأول...');

    await startSegJob(curSeg);
    // سجّل القسم الأول في قائمة التتبع
    segOrderRef.current = [curSeg];
    segNumMap.current.set(curSeg, 1);
    setSegmentInfos([{ index: 1, total: 1, status: "processing" }]);
    setCurrentSegNum(1);

    const firstJob = await waitForSegment(curSeg);

    setIsWaitingForProcess(false);       // overlay disappears — never shown again

    if (!firstJob || stopRequestedRef.current) {
      setIsRunning(false);
      unmuteVideo();
      return;
    }

    // ── القسم الأول اكتمل → أظهر شريط الأقسام ──────────────────────────
    setFirstSegmentDone(true);
    setSegmentInfos([{ index: 1, total: 1, status: "completed" }]);

    if (!firstJob || stopRequestedRef.current) {
      setIsRunning(false);
      unmuteVideo();
      return;
    }

    // ── Resume video — will NOT pause again for subsequent segments ──────
    ytRef.current?.playVideo();
    if (videoRef.current) videoRef.current.play().catch(() => {});
    if (muteOriginal) muteVideo();

    // ── Phase 2: تشغيل متواصل بدون توقف ────────────────────────────────

    // helper: سجّل قسماً جديداً في شريط التقدم وابدأ job-ه (fire-and-forget)
    const launchSeg = (seg: number) => {
      if (jobsRef.current.has(seg)) return;
      const segNum = segOrderRef.current.length + 1;
      segOrderRef.current.push(seg);
      segNumMap.current.set(seg, segNum);
      setSegmentInfos((prev) => [
        ...prev,
        { index: segNum, total: segNum, status: "processing" as const },
      ]);
      // لا نغيّر currentSegNum هنا — يُعيَّن في الحلقة الرئيسية فقط
      console.log(`بدء job للقسم: ${seg} (رقم ${segNum})`);
      startSegJob(seg); // fire-and-forget — لا await هنا أبداً
    };

    // ── ابدأ تحميل القسم 2 و 3 فوراً قبل ما يبدأ تشغيل القسم 1 ──────────
    launchSeg(curSeg + SEGMENT_STEP);
    launchSeg(curSeg + SEGMENT_STEP * 2);

    while (!stopRequestedRef.current) {
      const job = jobsRef.current.get(curSeg);
      if (!job) { console.warn(`Phase2: لا يوجد job للقسم ${curSeg}`); break; }

      const nextSeg   = curSeg + SEGMENT_STEP;
      const afterSeg  = nextSeg + SEGMENT_STEP;
      const after2Seg = afterSeg + SEGMENT_STEP;

      // pre-launch upcoming segments
      launchSeg(afterSeg);
      launchSeg(after2Seg);

      const playingNum = segNumMap.current.get(curSeg) ?? 1;
      const bgNum      = segNumMap.current.get(nextSeg) ?? 0;

      // القسم الذي يشتغل (بنفسجي) والقسم الذي يُعالج في الخلفية (أزرق)
      setCurrentSegNum(playingNum);
      setNextProcessingSegNum(bgNum);

      // علّم القسم الحالي كـ "يشتغل" في شريط التقدم
      setSegmentInfos((prev) =>
        prev.map((s) =>
          s.index === playingNum ? { ...s, status: "processing" as const } : s
        )
      );

      // ── Background poller: يُحدِّث حالة القسم التالي أثناء تشغيل الحالي ──
      let bgPollActive = true;
      void (async () => {
        while (bgPollActive && !stopRequestedRef.current) {
          const nj = jobsRef.current.get(nextSeg);
          if (!nj) { await new Promise(r => setTimeout(r, 300)); continue; }
          if (nj.status === 'completed') break;
          if (nj.jobId) {
            try {
              const data = await fetchStatus(nj.jobId);
              if (data.jobId) {
                jobsRef.current.set(nextSeg, {
                  jobId: data.jobId,
                  status: data.status,
                  progress: data.progress,
                  suggestedRate: data.suggestedRate,
                  audioDurationSec: data.audioDurationSec,
                  sentences: data.sentences,
                });
                setSentenceListVersion(v => v + 1);
                if (bgNum > 0 && data.progress) {
                  setProcessingProgress(`⏳ [قسم ${bgNum}] ${data.progress}`);
                }
              }
            } catch {}
          }
          await new Promise(r => setTimeout(r, 500));
        }
      })();

      // شغّل القسم الحالي — بالتوازي مع polling الخلفية
      await playSegmentSequentially(curSeg, job);
      bgPollActive = false; // أوقف الـ polling الخلفي

      // علّم القسم الحالي كمكتمل فوراً ← ✓ أخضر
      setSegmentInfos((prev) =>
        prev.map((s) =>
          s.index === playingNum ? { ...s, status: "completed" as const } : s
        )
      );
      setNextProcessingSegNum(0);

      if (stopRequestedRef.current) break;

      // انتقل للقسم التالي — يجب أن يكون جاهزاً من الـ polling الخلفي
      console.log(`Phase2: انتقل للقسم ${nextSeg}`);
      const nextJob = await waitForSegment(nextSeg);
      if (!nextJob || stopRequestedRef.current) {
        console.log(`Phase2: توقف عند القسم ${nextSeg} — nextJob=${!!nextJob}`);
        break;
      }

      curSeg = nextSeg;
    }

    // ── Cleanup ──────────────────────────────────────────────────────────
    ytRef.current?.setPlaybackRate(1.0);
    if (videoRef.current) videoRef.current.playbackRate = 1.0;
    audioRef.current.pause();
    audioRef.current.src = '';
    unmuteVideo();
    setIsRunning(false);
    setIsWaitingForProcess(false);
    setCurrentSentence(null);
    setCurrentSentenceIdx(-1);
    setActiveSeg(-1);
    setNextProcessingSegNum(0);
  }, [isValid, isRunning, muteOriginal, muteVideo, unmuteVideo, getCurrentTime,
      startSegJob, waitForSegment, playSegmentSequentially]);

  const stopTranslation = useCallback(() => {
    stopRequestedRef.current = true;
    waitingRef.current = false;
    // Immediately abort any in-progress audio wait
    audioAbortRef.current?.();
    audioAbortRef.current = null;
    audioRef.current.pause();
    audioRef.current.src = '';
    ytRef.current?.setPlaybackRate(1.0);
    if (videoRef.current) videoRef.current.playbackRate = 1.0;
    unmuteVideo();
    setIsRunning(false);
    setIsWaitingForProcess(false);
    setCurrentSentence(null);
    setCurrentSentenceIdx(-1);
    setActiveSeg(-1);
    setNextProcessingSegNum(0);
    activeSegRef.current  = -1;
    currentSentIdxRef.current = -1;
    audioLoadedForSent.current = -1;
  }, [unmuteVideo]);

  // Cleanup on unmount
  useEffect(() => () => {
    stopRequestedRef.current = true;
    audioAbortRef.current?.();
    audioRef.current.pause();
  }, []);

  const setTranslationMode = useCallback(async (mode: string) => {
    setTranslationModeState(mode);
    localStorage.setItem('translation-mode', mode);
    try {
      await fetch('/api/translate/mode', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode }),
      });
    } catch {}
  }, []);

  const validateGemini = useCallback(async () => {
    setGeminiValidating(true);
    try {
      const r = await fetch('/api/cookies/gemini/validate', { method: 'POST' });
      const d = await r.json();
      setGeminiStatus({ isReady: d.valid, status: d.status, error: d.error });
      toast({ title: d.message || (d.valid ? '✅ Gemini AI متصل بنجاح' : '❌ فشل الاتصال بـ Gemini'), description: d.valid ? `زمن الاستجابة: ${d.latencyMs}ms` : (d.error || '') });
    } catch {
      setGeminiStatus({ isReady: false, status: 'error' });
      toast({ title: 'خطأ في الاتصال', variant: 'destructive' });
    } finally {
      setGeminiValidating(false);
    }
  }, [toast]);

  // Save Gemini cookie from full Netscape file
  const handleSaveGeminiCookieFile = async () => {
    if (!geminiCookieFile.trim()) return;
    setGeminiSaving(true);
    try {
      const r = await fetch('/api/cookies/parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cookieFile: geminiCookieFile.trim() }),
      });
      const d = await r.json();
      if (r.ok && d.saved) {
        setGeminiStatus({ isReady: true, status: 'valid' });
        setGeminiCookieExpired(false);
        toast({ title: '✅ تم حفظ كوكيز Gemini AI بنجاح وتطبيقها فوراً' });
        setGeminiCookieFile('');
      } else {
        toast({ title: 'فشل تحليل الكوكيز', description: d.detail || 'تأكد أن الملف يحتوي على __Secure-1PSID', variant: 'destructive' });
      }
    } catch {
      toast({ title: 'خطأ في الشبكة', variant: 'destructive' });
    } finally {
      setGeminiSaving(false);
    }
  };

  // Save shared Gemini cookie (applies to all parts instantly)
  const handleSaveGeminiCookie = async () => {
    if (!geminiPsid.trim()) return;
    setGeminiSaving(true);
    try {
      const r = await fetch('/api/cookies/gemini/set', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ psid: geminiPsid.trim(), psidts: geminiPsidts.trim() || undefined }),
      });
      const d = await r.json();
      if (r.ok && d.success) {
        setGeminiStatus({ isReady: true, status: 'valid' });
        setGeminiCookieExpired(false);
        toast({ title: d.message });
        setGeminiPsid('');
        setGeminiPsidts('');
      } else {
        setGeminiStatus({ isReady: false, status: 'invalid', error: d.message });
        toast({ title: d.message || 'فشل الاتصال', variant: 'destructive' });
      }
    } catch {
      toast({ title: 'خطأ في الشبكة', variant: 'destructive' });
    } finally {
      setGeminiSaving(false);
    }
  };

  // Periodic expiry check every 5 minutes
  useEffect(() => {
    const checkExpiry = () => {
      fetch('/api/cookies/gemini/check-expiry', { method: 'POST' })
        .then(r => r.json())
        .then(d => { if (d.expired) setGeminiCookieExpired(true); })
        .catch(() => {});
    };
    checkExpiry();
    const id = setInterval(checkExpiry, 5 * 60 * 1000);
    return () => clearInterval(id);
  }, []);

  const handleSaveCookies = async () => {
    if (!cookieText.trim()) return;
    setCookiesSaving(true);
    const r = await fetch('/api/translate/cookies', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cookies: cookieText.trim() }),
    });
    const d = await r.json();
    setCookiesSaving(false);
    if (r.ok) {
      toast({ title: d.message });
      setHasCookies(true);
      setCookieText('');
    } else {
      toast({ title: 'خطأ', description: d.detail || d.error, variant: 'destructive' });
    }
  };

  const handleDeleteCookies = async () => {
    await fetch('/api/translate/cookies', { method: 'DELETE' });
    setHasCookies(false);
    toast({ title: 'تم حذف الكوكيز' });
  };

  const sendAiMessage = useCallback(async () => {
    if (!aiInput.trim() || aiLoading) return;
    const userMsg = aiInput.trim();
    setAiInput('');
    setAiMessages(prev => [...prev, { role: 'user', text: userMsg }]);
    setAiLoading(true);
    try {
      const resp = await fetch('/api/agent/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: userMsg, sessionId: AI_SESSION_ID, context: { videoTitle: videoTitle || undefined, currentSentence: currentSentence || undefined } }),
        signal: AbortSignal.timeout(35_000),
      });
      const data = await resp.json();
      setAiMessages(prev => [...prev, { role: 'assistant', text: data.reply || data.detail || 'لم أتمكن من الحصول على رد.' }]);
    } catch {
      setAiMessages(prev => [...prev, { role: 'assistant', text: 'انتهت مهلة الاتصال. حاول مجدداً.' }]);
    } finally {
      setAiLoading(false);
    }
  }, [aiInput, aiLoading, videoTitle, currentSentence]);

  useEffect(() => {
    if (showAiPanel && aiChatBottomRef.current) {
      aiChatBottomRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [aiMessages, showAiPanel]);

  // sentenceListVersion triggers re-render when sentence data updates in jobsRef
  void sentenceListVersion;
  const activeJob = activeSeg >= 0 ? jobsRef.current.get(activeSeg) : undefined;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-4 md:p-6 flex flex-col items-center" dir="rtl">
      <div className="w-full max-w-2xl space-y-4">

        {/* Header */}
        <div className="text-center pt-4 pb-2">
          <div className="flex items-center justify-center gap-2 mb-1">
            <Youtube className="w-6 h-6 text-red-500" />
            <h1 className="text-2xl font-bold text-white">مترجم الفيديو</h1>
            <span className="text-xs bg-violet-500/20 text-violet-300 px-2 py-0.5 rounded-full border border-violet-500/30">Gemini AI</span>
          </div>
          <p className="text-slate-400 text-sm">ترجمة فورية لمقاطع يوتيوب إلى العربية عبر Gemini AI</p>
          <div className="flex items-center justify-center gap-2 mt-2">
            <Link href="/translator/monitor">
              <button className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-800/70 hover:bg-slate-700/80 border border-slate-700/50 text-[11px] text-slate-400 hover:text-slate-200 transition-colors">
                <Activity className="w-3 h-3" />
                مراقب الترجمة
              </button>
            </Link>
            <Link href="/">
              <button className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-800/70 hover:bg-slate-700/80 border border-slate-700/50 text-[11px] text-slate-400 hover:text-slate-200 transition-colors">
                <MessageSquare className="w-3 h-3" />
                Gemini Chat
              </button>
            </Link>
          </div>
        </div>

        {/* URL Input */}
        <div className="bg-slate-900/50 border border-slate-800/60 rounded-xl p-4 space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs text-slate-400 font-medium flex items-center gap-1.5">
              {videoId ? <Youtube className="w-3.5 h-3.5 text-red-400" /> : <Video className="w-3.5 h-3.5 text-blue-400" />}
              رابط الفيديو
            </label>
            <input
              placeholder="https://youtube.com/watch?v=..."
              value={url}
              onChange={e => setUrl(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-slate-100 placeholder:text-slate-500 text-left text-sm outline-none focus:border-violet-500/50 transition-colors"
              dir="ltr"
            />
            <AnimatePresence>
              {videoTitle && (
                <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}
                  className="flex items-start gap-2 bg-slate-800/50 rounded-lg px-3 py-2 border border-slate-700/40">
                  <Youtube className="w-3.5 h-3.5 text-red-400 mt-0.5 shrink-0" />
                  <span className="text-xs text-slate-300 leading-relaxed line-clamp-2">{videoTitle}</span>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Pipeline info */}
          <div className="flex items-center gap-2 bg-slate-800/40 rounded-lg px-3 py-2 border border-slate-700/30">
            <Mic className="w-4 h-4 text-violet-400 shrink-0" />
            <div className="flex-1">
              <p className="text-xs font-medium text-slate-300">Whisper → Gemini AI → Edge TTS</p>
              <p className="text-[11px] text-slate-500">نسخ الصوت • ترجمة احترافية بالذكاء الاصطناعي • توليد صوت عربي</p>
            </div>
            <span className="text-[10px] bg-violet-500/20 text-violet-400 px-2 py-0.5 rounded-full shrink-0">Gemini</span>
          </div>

          {/* Source Language */}
          <div className="space-y-1.5 relative">
            <label className="text-xs text-slate-400 font-medium flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5" />
              لغة الفيديو الأصلية
            </label>
            <div className="relative">
              <button type="button" onClick={() => setShowLangDropdown(v => !v)}
                className="w-full flex items-center justify-between px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-slate-100 text-sm hover:border-slate-600 transition-colors">
                <span>{selectedLanguage ? (WHISPER_LANGUAGES.find(l => l.code === selectedLanguage)?.nameAr ?? selectedLanguage) : '🔍 كشف تلقائي'}</span>
                <svg className={`w-4 h-4 text-slate-400 transition-transform ${showLangDropdown ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
              </button>
              {showLangDropdown && (
                <div className="absolute z-50 top-full mt-1 w-full bg-slate-800 border border-slate-700 rounded-lg shadow-xl overflow-hidden">
                  <div className="p-2 border-b border-slate-700">
                    <input autoFocus type="text" value={langSearch} onChange={e => setLangSearch(e.target.value)} placeholder="ابحث..."
                      className="w-full px-2 py-1.5 text-sm bg-slate-700 text-slate-100 rounded-md outline-none placeholder-slate-400" />
                  </div>
                  <div className="max-h-48 overflow-y-auto">
                    <button type="button" onClick={() => { setSelectedLanguage(''); setLangSearch(''); setShowLangDropdown(false); }}
                      className={`w-full text-right px-3 py-2 text-sm hover:bg-slate-700 transition-colors ${selectedLanguage === '' ? 'bg-violet-500/20 text-violet-200' : 'text-slate-300'}`}>
                      🔍 كشف تلقائي
                    </button>
                    {WHISPER_LANGUAGES.filter(l => !langSearch || l.nameAr.includes(langSearch) || l.name.toLowerCase().includes(langSearch.toLowerCase())).map(l => (
                      <button key={l.code} type="button" onClick={() => { setSelectedLanguage(l.code); setLangSearch(''); setShowLangDropdown(false); }}
                        className={`w-full text-right px-3 py-2 text-sm hover:bg-slate-700 transition-colors flex justify-between items-center ${selectedLanguage === l.code ? 'bg-violet-500/20 text-violet-200' : 'text-slate-300'}`}>
                        <span className="text-slate-500 text-xs">{l.code}</span>
                        <span>{l.nameAr}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Voice */}
          <div className="space-y-1.5">
            <label className="text-xs text-slate-400 font-medium">الصوت العربي</label>
            <select value={selectedVoice} onChange={e => setSelectedVoice(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-slate-100 text-sm outline-none focus:border-violet-500/50">
              {VOICES.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          </div>

          {/* Translation Mode */}
          <div className="space-y-1.5">
            <button onClick={() => setShowModePanel(v => !v)}
              className="w-full flex items-center justify-between text-xs text-slate-400 font-medium hover:text-slate-200 transition-colors">
              <div className="flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5" />
                وضع الترجمة
                <span className={`ml-1 px-1.5 py-0.5 rounded-full text-[10px] border ${translationMode === 'disabled' ? 'bg-slate-700/50 text-slate-500 border-slate-600/40' : translationMode === 'manga' ? 'bg-pink-500/20 text-pink-300 border-pink-500/30' : translationMode === 'manhwa' ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' : 'bg-blue-500/20 text-blue-300 border-blue-500/30'}`}>
                  {TRANSLATION_MODES.find(m => m.id === translationMode)?.icon} {TRANSLATION_MODES.find(m => m.id === translationMode)?.nameAr}
                </span>
              </div>
              {showModePanel ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
            <AnimatePresence>
              {showModePanel && (
                <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.18 }}
                  className="grid grid-cols-2 gap-2 pt-1 overflow-hidden">
                  {TRANSLATION_MODES.map(m => (
                    <button key={m.id} onClick={() => { setTranslationMode(m.id); setShowModePanel(false); }}
                      className={`flex flex-col items-start px-3 py-2.5 rounded-lg border transition-all text-left ${translationMode === m.id ? 'bg-violet-500/20 border-violet-500/50 text-violet-100' : 'bg-slate-800/60 border-slate-700/50 text-slate-300 hover:border-slate-600 hover:bg-slate-800'}`}>
                      <span className="text-sm mb-0.5">{m.icon} <span className="font-medium text-[13px]">{m.nameAr}</span></span>
                      <span className="text-[10px] opacity-60">{m.desc}</span>
                    </button>
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Mute toggle */}
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-400">كتم الصوت الأصلي</span>
            <button onClick={() => setMuteOriginal(v => !v)}
              className={`relative w-10 h-5 rounded-full transition-colors ${muteOriginal ? 'bg-violet-600' : 'bg-slate-700'}`}>
              <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${muteOriginal ? 'translate-x-5' : 'translate-x-0'}`} />
            </button>
          </div>
        </div>

        {/* YouTube Player */}
        {videoId && (
          <div className="w-full aspect-video rounded-xl overflow-hidden border border-slate-800 group" style={{ position: 'relative' }} id="yt-fullscreen-wrapper">
            <div id="yt-player-container" className="w-full h-full" style={{ position: 'absolute', inset: 0 }} />

            {/* ── Processing overlay ──────────────────────────────────── */}
            <AnimatePresence>
              {isRunning && isWaitingForProcess && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.25 }}
                  className="absolute inset-0 z-20 flex flex-col items-center justify-center rounded-xl"
                  style={{ background: 'rgba(255,255,255,0.92)', backdropFilter: 'blur(6px)' }}
                >
                  <motion.div
                    animate={{ rotate: 360 }}
                    transition={{ repeat: Infinity, duration: 1.1, ease: 'linear' }}
                    className="w-12 h-12 mb-4"
                  >
                    <Loader2 className="w-12 h-12 text-violet-600" />
                  </motion.div>
                  <p className="text-slate-800 font-bold text-xl mb-1" dir="rtl">جاري المعالجة</p>
                  <p className="text-slate-500 text-sm text-center px-8 leading-relaxed" dir="rtl">
                    {processingProgress || '⬇️ تنزيل الصوت وتجهيز الترجمة...'}
                  </p>
                  <p className="text-slate-400 text-xs mt-3" dir="rtl">
                    سيبدأ الفيديو تلقائيًا عند اكتمال المعالجة
                  </p>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Fullscreen button overlay */}
            <button
              onClick={() => {
                const wrapper = document.getElementById('yt-fullscreen-wrapper');
                if (!wrapper) return;
                if (!document.fullscreenElement) {
                  wrapper.requestFullscreen().catch(() => {});
                } else {
                  document.exitFullscreen().catch(() => {});
                }
              }}
              title="ملء الشاشة"
              className="absolute bottom-2 left-2 z-10 opacity-0 group-hover:opacity-100 transition-opacity bg-black/60 hover:bg-black/80 text-white rounded-md px-2 py-1 text-xs flex items-center gap-1 select-none"
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5v-4m0 4h-4m4 0l-5-5" />
              </svg>
              ملء الشاشة
            </button>
          </div>
        )}

        {/* Direct video */}
        {directVideoUrl && (
          <div className="w-full aspect-video rounded-xl overflow-hidden border border-slate-800 bg-black">
            <video ref={videoRef} src={directVideoUrl} controls className="w-full h-full" />
          </div>
        )}

        {/* Controls */}
        <div className="flex gap-3">
          {!isRunning ? (
            <Button onClick={startTranslation} disabled={!isValid} className="flex-1 bg-violet-600 hover:bg-violet-500 gap-2 text-white">
              <Play className="w-4 h-4" />
              بدء الترجمة
            </Button>
          ) : (
            <Button onClick={stopTranslation} variant="destructive" className="flex-1 gap-2">
              <Square className="w-4 h-4" />
              إيقاف الترجمة
            </Button>
          )}
          <Button variant="outline" size="icon" onClick={() => setMuteOriginal(v => !v)} className="border-slate-700 text-slate-300 hover:bg-slate-800">
            {muteOriginal ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </Button>
        </div>

        {/* Pipeline progress — Phase 1: overlay انتظار | Phase 2: شريط خلفي مع نقاط الأقسام */}
        <PipelineBar
          isVisible={isRunning && (isWaitingForProcess || firstSegmentDone)}
          progressText={processingProgress}
          segmentLabel={
            isWaitingForProcess
              ? (activeSeg >= 0 ? segLabel(activeSeg) : '')
              : nextProcessingSegNum > 0
                ? `القسم ${nextProcessingSegNum} - خلفية`
                : ''
          }
          done={false}
          firstSegmentDone={firstSegmentDone}
          segments={segmentInfos}
          currentSegment={currentSegNum}
          nextProcessingSegment={nextProcessingSegNum}
        />

        {/* Current sentence */}
        <AnimatePresence>
          {currentSentence && isRunning && (
            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}
              className="p-4 rounded-xl bg-gradient-to-br from-violet-900/40 to-indigo-900/30 border border-violet-700/30 text-center">
              <p className="text-lg font-medium text-white leading-relaxed" dir="rtl">{currentSentence}</p>
              <p className="text-xs text-violet-400 mt-1">جملة {currentSentenceIdx + 1} • Gemini AI</p>

              {/* ── النقطة 2: أزرار التنقل بين الجمل ── */}
              {activeJob?.sentences && activeJob.sentences.length > 0 && (
                <div className="flex justify-center mt-3">
                  <SentenceNav
                    sentences={activeJob.sentences}
                    currentIndex={currentSentenceIdx >= 0 ? currentSentenceIdx : 0}
                    onIndexChange={(idx) => {
                      currentSentIdxRef.current = idx;
                      setCurrentSentenceIdx(idx);
                      setCurrentSentence(activeJob.sentences![idx]?.arabicText ?? null);
                    }}
                    ytPlayer={ytRef.current ?? undefined}
                    videoRef={videoRef}
                    playAudio={playAudioAndWait}
                    disabled={false}
                  />
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Sentence list */}
        {activeJob?.sentences && activeJob.sentences.length > 0 && (
          <div className="rounded-xl border border-slate-800 overflow-hidden">
            <div className="px-4 py-2 bg-slate-900/60 border-b border-slate-800 text-xs text-slate-400 flex items-center justify-between">
              <span>الجمل المترجمة</span>
              <div className="flex items-center gap-2">
                <button onClick={() => setShowSyncDetails(v => !v)} className="text-[10px] text-slate-500 hover:text-slate-300 transition-colors border border-slate-700/50 rounded px-1.5 py-0.5">
                  {showSyncDetails ? 'إخفاء السرعات' : 'عرض السرعات'}
                </button>
                <span>{activeJob.sentences.filter(s => s.sentenceStatus === 'completed').length} / {activeJob.sentences.length}</span>
              </div>
            </div>
            <ScrollArea className="max-h-56">
              {activeJob.sentences.map((s, i) => (
                <div key={i} className={`flex items-start gap-3 px-4 py-2.5 border-b border-slate-800/50 transition-colors ${i === currentSentenceIdx ? 'bg-violet-900/20' : ''}`}>
                  <span className="text-[10px] text-slate-500 mt-0.5 shrink-0 w-5">{i + 1}</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-slate-200 leading-relaxed" dir="rtl">{s.arabicText || '...'}</p>
                    <div className="flex items-center gap-2 flex-wrap mt-0.5">
                      <p className="text-[10px] text-slate-500">{fmt(s.videoStart)} – {fmt(s.videoEnd)}</p>
                      {s.sentenceStatus === 'completed' && s.appliedSpeed !== undefined && (
                        <span className={`text-[10px] px-1.5 py-0.5 rounded-full border flex items-center gap-0.5 ${s.appliedSpeed > 1.05 ? 'text-amber-400 bg-amber-500/10 border-amber-500/20' : 'text-slate-500 bg-slate-700/30 border-slate-600/20'}`}>
                          <Zap className="w-2.5 h-2.5" />
                          {s.appliedSpeed.toFixed(2)}x
                        </span>
                      )}
                      {s.videoAdjustment !== undefined && s.videoAdjustment < -5 && (
                        <span className="text-[10px] text-orange-400 bg-orange-500/10 border border-orange-500/20 px-1.5 py-0.5 rounded-full flex items-center gap-0.5">
                          <AlertTriangle className="w-2.5 h-2.5" />
                          فيديو {Math.abs(s.videoAdjustment).toFixed(0)}%
                        </span>
                      )}
                      {/* Video slowdown badge */}
                      {s.sentenceStatus === 'completed' && s.suggestedVideoRate !== undefined && s.suggestedVideoRate < 0.99 && (
                        <span className="text-[10px] text-blue-400 bg-blue-500/10 border border-blue-500/20 px-1.5 py-0.5 rounded-full flex items-center gap-0.5">
                          🐢 فيديو {(s.suggestedVideoRate * 100).toFixed(0)}%
                        </span>
                      )}
                      {showSyncDetails && s.sentenceStatus === 'completed' && s.requestedSpeed !== undefined && (
                        <div className="w-full mt-1 text-[10px] text-slate-500 bg-slate-800/40 rounded px-2 py-1 border border-slate-700/30 space-y-0.5 font-mono" dir="ltr">
                          <div>Orig: 1.0x | Req: {s.requestedSpeed?.toFixed(2)}x | Applied: {s.appliedSpeed?.toFixed(2)}x | Adj: {(s.videoAdjustment ?? 0) < 0 ? s.videoAdjustment?.toFixed(1) + '%' : '0%'}</div>
                          {s.suggestedVideoRate !== undefined && s.suggestedVideoRate < 0.99 && (
                            <div className="text-blue-400">VideoRate: {s.suggestedVideoRate.toFixed(4)}x (video slowed to sync)</div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                  <span className="text-[11px] shrink-0">
                    {s.sentenceStatus === 'completed' ? '✅' : s.sentenceStatus === 'failed' ? '❌' : s.sentenceStatus === 'tts' ? '🔊' : s.sentenceStatus === 'translating' ? '🌍' : '⏳'}
                  </span>
                </div>
              ))}
            </ScrollArea>
          </div>
        )}

        {/* YouTube Cookies */}
        <div className="border border-slate-800 rounded-xl overflow-hidden">
          <button onClick={() => setShowCookies(v => !v)}
            className="w-full flex items-center justify-between px-4 py-3 text-sm text-slate-400 hover:text-slate-300 hover:bg-slate-800/30 transition-colors">
            <div className="flex items-center gap-2">
              <Cookie className="w-4 h-4" />
              <span>كوكيز يوتيوب</span>
              {hasCookies && <span className="text-[10px] bg-emerald-500/20 text-emerald-400 px-1.5 py-0.5 rounded-full">محفوظة ✓</span>}
            </div>
            {showCookies ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
          {showCookies && (
            <div className="px-4 pb-4 space-y-3 border-t border-slate-800">
              <p className="text-xs text-slate-500 mt-3">إذا طلب يوتيوب تسجيل الدخول، أضف كوكيز المتصفح هنا (Netscape format).</p>
              {hasCookies ? (
                <div className="flex items-center justify-between bg-emerald-500/10 border border-emerald-500/20 rounded-lg px-3 py-2">
                  <span className="text-xs text-emerald-400">✅ كوكيز يوتيوب محفوظة</span>
                  <Button size="sm" variant="ghost" onClick={handleDeleteCookies} className="text-red-400 hover:text-red-300 hover:bg-red-500/10 h-7 gap-1">
                    <Trash2 className="w-3 h-3" /> حذف
                  </Button>
                </div>
              ) : (
                <div className="space-y-2">
                  <Textarea value={cookieText} onChange={e => setCookieText(e.target.value)}
                    placeholder={"# Netscape HTTP Cookie File\n.youtube.com  TRUE  /  ..."}
                    className="bg-slate-800 border-slate-700 text-slate-100 placeholder:text-slate-600 font-mono text-xs h-24 resize-none" dir="ltr" />
                  <Button onClick={handleSaveCookies} disabled={cookiesSaving || !cookieText.trim()} size="sm" className="w-full bg-violet-600 hover:bg-violet-500">
                    {cookiesSaving ? <Loader2 className="w-3 h-3 animate-spin ml-1" /> : null}
                    حفظ الكوكيز
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Gemini AI Cookie — Shared Panel */}
        {geminiCookieExpired && (
          <div className="flex items-start gap-2 bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-3">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-medium text-amber-300">⚠️ انتهت صلاحية Gemini Cookie</p>
              <p className="text-xs text-amber-400/70 mt-0.5">يرجى إضافة كوكيز جديدة — جميع الطلبات الجديدة معطلة مؤقتاً</p>
            </div>
          </div>
        )}

        <div className="border border-slate-800 rounded-xl overflow-hidden">
          <button onClick={() => setShowGeminiPanel(v => !v)}
            className="w-full flex items-center justify-between px-4 py-3 text-sm text-slate-400 hover:text-slate-300 hover:bg-slate-800/30 transition-colors">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4" />
              <span>Gemini AI Cookie</span>
              <span className="text-[10px] bg-blue-500/20 text-blue-300 border border-blue-500/30 px-1.5 py-0.5 rounded-full">مشترك بين جميع الأجزاء</span>
              {geminiStatus && (
                <span className={`text-[10px] px-1.5 py-0.5 rounded-full border flex items-center gap-1 ${geminiStatus.isReady ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30' : 'bg-red-500/20 text-red-400 border-red-500/30'}`}>
                  {geminiStatus.isReady ? <Wifi className="w-2.5 h-2.5" /> : <WifiOff className="w-2.5 h-2.5" />}
                  {geminiStatus.isReady ? 'متصل ✓' : 'غير متصل'}
                </span>
              )}
            </div>
            {showGeminiPanel ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
          {showGeminiPanel && (
            <div className="px-4 pb-4 space-y-3 border-t border-slate-800">
              {/* Status block */}
              <div className="mt-3">
                {geminiStatus ? (
                  <div className={`flex items-center gap-2 rounded-lg px-3 py-2.5 border ${geminiStatus.isReady ? 'bg-emerald-500/10 border-emerald-500/20' : 'bg-red-500/10 border-red-500/20'}`}>
                    {geminiStatus.isReady ? <Wifi className="w-4 h-4 text-emerald-400 shrink-0" /> : <WifiOff className="w-4 h-4 text-red-400 shrink-0" />}
                    <div className="flex-1">
                      <p className={`text-xs font-medium ${geminiStatus.isReady ? 'text-emerald-400' : 'text-red-400'}`}>
                        {geminiStatus.isReady ? '✅ الاتصال بـ Gemini AI نشط' : '❌ الاتصال بـ Gemini AI غير نشط'}
                      </p>
                      <p className="text-[10px] text-slate-500 mt-0.5">Shared Mode: Enabled · Project Sync: Enabled</p>
                      {geminiStatus.error && <p className="text-[10px] text-slate-500 mt-0.5 truncate">{geminiStatus.error}</p>}
                      {(geminiStatus.status === 'expired' || geminiCookieExpired) && (
                        <p className="text-[10px] text-amber-400 mt-1 flex items-center gap-1">
                          <AlertTriangle className="w-2.5 h-2.5" />
                          انتهت صلاحية الكوكيز — أدخل كوكيز جديدة أدناه
                        </p>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 bg-slate-800/40 border border-slate-700/30 rounded-lg px-3 py-2">
                    <Loader2 className="w-4 h-4 text-slate-400 animate-spin shrink-0" />
                    <span className="text-xs text-slate-400">جاري التحقق...</span>
                  </div>
                )}
              </div>

              {/* Add new shared Gemini cookie */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs text-slate-500 font-medium">إضافة Gemini Cookie:</p>
                  <div className="flex rounded-lg overflow-hidden border border-slate-700 text-[11px]">
                    <button
                      onClick={() => setGeminiInputMode('file')}
                      className={`px-2.5 py-1 transition-colors ${geminiInputMode === 'file' ? 'bg-violet-600 text-white' : 'bg-slate-800 text-slate-400 hover:bg-slate-700'}`}
                    >
                      📄 ملف كوكيز
                    </button>
                    <button
                      onClick={() => setGeminiInputMode('manual')}
                      className={`px-2.5 py-1 transition-colors ${geminiInputMode === 'manual' ? 'bg-violet-600 text-white' : 'bg-slate-800 text-slate-400 hover:bg-slate-700'}`}
                    >
                      ✏️ يدوي
                    </button>
                  </div>
                </div>

                {geminiInputMode === 'file' ? (
                  <div className="space-y-1.5">
                    <p className="text-[10px] text-slate-500">الصق ملف الكوكيز كاملاً (Netscape HTTP Cookie File) — يتم استخراج PSID تلقائياً</p>
                    <Textarea
                      value={geminiCookieFile}
                      onChange={e => setGeminiCookieFile(e.target.value)}
                      placeholder={"# Netscape HTTP Cookie File\n.google.com\tTRUE\t/\tTRUE\t...\t__Secure-1PSID\tg.a000..."}
                      className="bg-slate-800 border-slate-700 text-slate-100 placeholder:text-slate-600 font-mono text-xs h-28 resize-none"
                      dir="ltr"
                    />
                    <Button
                      onClick={handleSaveGeminiCookieFile}
                      disabled={geminiSaving || !geminiCookieFile.trim()}
                      size="sm"
                      className="w-full bg-violet-600 hover:bg-violet-500 gap-2"
                    >
                      {geminiSaving ? <Loader2 className="w-3 h-3 animate-spin" /> : <Shield className="w-3 h-3" />}
                      {geminiSaving ? 'جاري الحفظ والتحقق...' : 'تحليل وحفظ الكوكيز'}
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <p className="text-[10px] text-slate-500">أدخل قيمة الكوكي مباشرةً</p>
                    <input
                      type="password"
                      value={geminiPsid}
                      onChange={e => setGeminiPsid(e.target.value)}
                      placeholder="__Secure-1PSID (مطلوب)"
                      className="w-full px-3 py-2 text-xs rounded-lg bg-slate-800 border border-slate-700 text-slate-100 placeholder:text-slate-500 outline-none focus:border-violet-500/50 font-mono"
                      dir="ltr"
                    />
                    <input
                      type="password"
                      value={geminiPsidts}
                      onChange={e => setGeminiPsidts(e.target.value)}
                      placeholder="__Secure-1PSIDTS (اختياري)"
                      className="w-full px-3 py-2 text-xs rounded-lg bg-slate-800 border border-slate-700 text-slate-100 placeholder:text-slate-500 outline-none focus:border-violet-500/50 font-mono"
                      dir="ltr"
                    />
                    <Button
                      onClick={handleSaveGeminiCookie}
                      disabled={geminiSaving || !geminiPsid.trim()}
                      size="sm"
                      className="w-full bg-violet-600 hover:bg-violet-500 gap-2"
                    >
                      {geminiSaving ? <Loader2 className="w-3 h-3 animate-spin" /> : <Shield className="w-3 h-3" />}
                      {geminiSaving ? 'جاري الحفظ والتحقق...' : 'حفظ وتطبيق الكوكيز'}
                    </Button>
                  </div>
                )}
              </div>

              <Button onClick={validateGemini} disabled={geminiValidating} size="sm" variant="outline"
                className="w-full border-slate-700 text-slate-300 hover:bg-slate-800 gap-2">
                {geminiValidating ? <Loader2 className="w-3 h-3 animate-spin" /> : <Wifi className="w-3 h-3" />}
                {geminiValidating ? 'جاري اختبار الاتصال...' : 'اختبار الاتصال بـ Gemini AI'}
              </Button>
            </div>
          )}
        </div>

        {/* AI Chat Panel */}
        <div className="border border-violet-800/40 rounded-xl overflow-hidden bg-slate-900/40">
          <button onClick={() => setShowAiPanel(v => !v)}
            className="w-full flex items-center justify-between px-4 py-3 text-sm hover:bg-slate-800/30 transition-colors">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded-full bg-violet-500/20 border border-violet-500/40 flex items-center justify-center">
                <Bot className="w-3.5 h-3.5 text-violet-400" />
              </div>
              <span className="text-violet-300 font-medium">مساعد Gemini AI</span>
              <span className="text-[10px] bg-violet-500/20 text-violet-400 px-1.5 py-0.5 rounded-full">مدمج</span>
            </div>
            {showAiPanel ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
          </button>
          <AnimatePresence>
            {showAiPanel && (
              <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }}
                className="border-t border-violet-800/30">
                <div className="max-h-72 overflow-y-auto px-4 py-3 space-y-3">
                  {aiMessages.length === 0 ? (
                    <div className="text-center py-6">
                      <Bot className="w-8 h-8 text-violet-400/40 mx-auto mb-2" />
                      <p className="text-xs text-slate-500">اسألني عن الترجمة أو محتوى الفيديو!</p>
                      <div className="flex flex-wrap gap-1.5 justify-center mt-3">
                        {['ما معنى هذه الجملة؟', 'اشرح الترجمة', 'ما موضوع الفيديو؟'].map(q => (
                          <button key={q} onClick={() => setAiInput(q)}
                            className="text-[11px] bg-violet-500/10 border border-violet-500/20 text-violet-300 px-2 py-1 rounded-full hover:bg-violet-500/20 transition-colors">
                            {q}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <>
                      {aiMessages.map((msg, i) => (
                        <div key={i} className={`flex gap-2 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                          {msg.role === 'assistant' && (
                            <div className="w-6 h-6 rounded-full bg-violet-500/20 border border-violet-500/30 flex items-center justify-center shrink-0 mt-0.5">
                              <Bot className="w-3 h-3 text-violet-400" />
                            </div>
                          )}
                          <div className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm leading-relaxed ${msg.role === 'user' ? 'bg-violet-600/30 border border-violet-500/20 text-violet-100 rounded-tr-sm' : 'bg-slate-800/80 border border-slate-700/50 text-slate-200 rounded-tl-sm'}`}>
                            {msg.text}
                          </div>
                          {msg.role === 'user' && (
                            <div className="w-6 h-6 rounded-full bg-slate-700 flex items-center justify-center shrink-0 mt-0.5">
                              <User className="w-3 h-3 text-slate-300" />
                            </div>
                          )}
                        </div>
                      ))}
                      {aiLoading && (
                        <div className="flex gap-2 justify-start">
                          <div className="w-6 h-6 rounded-full bg-violet-500/20 border border-violet-500/30 flex items-center justify-center shrink-0">
                            <Bot className="w-3 h-3 text-violet-400" />
                          </div>
                          <div className="bg-slate-800/80 border border-slate-700/50 rounded-2xl rounded-tl-sm px-3 py-2">
                            <div className="flex gap-1">
                              {[0, 1, 2].map(i => (
                                <motion.div key={i} className="w-1.5 h-1.5 rounded-full bg-violet-400"
                                  animate={{ scale: [1, 1.4, 1], opacity: [0.4, 1, 0.4] }}
                                  transition={{ duration: 0.8, repeat: Infinity, delay: i * 0.18 }} />
                              ))}
                            </div>
                          </div>
                        </div>
                      )}
                      <div ref={aiChatBottomRef} />
                    </>
                  )}
                </div>
                <div className="px-4 pb-4 pt-2 border-t border-slate-800/60">
                  <div className="flex gap-2">
                    <input type="text" value={aiInput} onChange={e => setAiInput(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendAiMessage(); } }}
                      placeholder="اكتب سؤالك..." disabled={aiLoading}
                      className="flex-1 bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-100 placeholder-slate-500 outline-none focus:border-violet-500/50 transition-colors disabled:opacity-50" />
                    <button onClick={sendAiMessage} disabled={aiLoading || !aiInput.trim()}
                      className="w-9 h-9 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-40 flex items-center justify-center transition-colors shrink-0">
                      {aiLoading ? <Loader2 className="w-4 h-4 text-white animate-spin" /> : <Send className="w-4 h-4 text-white" />}
                    </button>
                    {aiMessages.length > 0 && !aiLoading && (
                      <button onClick={() => setAiMessages([])}
                        className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 flex items-center justify-center transition-colors shrink-0 border border-slate-700">
                        <X className="w-4 h-4 text-slate-400" />
                      </button>
                    )}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div className="h-8" />
      </div>
    </div>
  );
}
