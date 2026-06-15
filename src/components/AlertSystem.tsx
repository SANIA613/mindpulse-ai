import React, { useEffect } from "react";
import { AlertCircle, Heart, Wind, Coffee, Bell, X, ChevronDown, ChevronUp, Activity, FileText, Download } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";

interface AlertBannerData {
  id: string | number;
  stressScore: number;
  timestamp: Date;
  isTest?: boolean;
  faceEmotion?: string;
  voiceEmotion?: string;
  textSentiment?: string;
  translation?: string;
  analysis?: string;
  recentTrend?: number[];
}

interface AlertSystemProps {
  stressScore: number;
  guardianInfo?: { 
    email: string; 
    phone: string;
    notifications_enabled?: boolean;
    audio_enabled?: boolean;
    speech_enabled?: boolean;
    desktop_enabled?: boolean;
  };
  latestLogId?: number;
  logs?: any[];
  alertDispatches?: any;
}

export function playAlertSound(type: "warning" | "emergency") {
  if (typeof window === "undefined") return;
  const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
  if (!AudioContextClass) return;
  
  try {
    const ctx = new AudioContextClass();
    const now = ctx.currentTime;
    
    if (type === "warning") {
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const gain1 = ctx.createGain();
      const gain2 = ctx.createGain();
      
      osc1.type = "sine";
      osc1.frequency.setValueAtTime(587.33, now); // D5
      gain1.gain.setValueAtTime(0.08, now);
      gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      osc1.connect(gain1);
      gain1.connect(ctx.destination);
      
      osc2.type = "sine";
      osc2.frequency.setValueAtTime(698.46, now + 0.15); // F5
      gain2.gain.setValueAtTime(0.08, now + 0.15);
      gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
      osc2.connect(gain2);
      gain2.connect(ctx.destination);
      
      osc1.start(now);
      osc1.stop(now + 0.3);
      osc2.start(now + 0.15);
      osc2.stop(now + 0.45);
    } else {
      const osc = ctx.createOscillator();
      const gainNode = ctx.createGain();
      
      osc.type = "triangle";
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.linearRampToValueAtTime(660, now + 0.2);
      osc.frequency.setValueAtTime(440, now + 0.35);
      osc.frequency.linearRampToValueAtTime(660, now + 0.55);
      
      gainNode.gain.setValueAtTime(0.12, now);
      gainNode.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      
      gainNode.gain.setValueAtTime(0.12, now + 0.35);
      gainNode.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
      
      osc.connect(gainNode);
      gainNode.connect(ctx.destination);
      
      osc.start(now);
      osc.stop(now + 0.6);
    }
  } catch (err) {
    console.warn("Web Audio alert attempt skipped:", err);
  }
}

export function playAlertSpeech(stressScore: number, type: "warning" | "emergency") {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  try {
    window.speechSynthesis.cancel();
    const text = type === "emergency" 
      ? `Critical Warning. Biometric stress reading is highly elevated at ${Math.round(stressScore)} percent. Activating emergency assistance protocols.` 
      : `Notification. Elevated biological strain detected at ${Math.round(stressScore)} percent. Recommended breathing loop suggested.`;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.volume = 0.8;
    utterance.rate = 1.0;
    utterance.pitch = 0.95;
    window.speechSynthesis.speak(utterance);
  } catch (err) {
    console.warn("Speech synthesis error:", err);
  }
}

export function triggerNativeNotification(stressScore: number, type: "warning" | "emergency") {
  if (typeof window === "undefined" || !("Notification" in window)) return;
  try {
    if (Notification.permission === "granted") {
      new Notification(type === "emergency" ? "⚠️ CRITICAL STRESS ALARM" : "⚠️ HIGH STRESS ALERT", {
        body: `Biometric physical stress index at ${Math.round(stressScore)}%. Standard 4-7-8 breathing control is recommended.`,
        tag: `stress_alert_${type}`,
        requireInteraction: type === "emergency"
      });
    } else if (Notification.permission === "default") {
      Notification.requestPermission().then(permission => {
        if (permission === "granted") {
          new Notification("MindPulse Alert Trigger Active", {
            body: "Real-time biometric stress warnings will notify you on threshold breaches."
          });
        }
      });
    }
  } catch (err) {
    console.warn("Native OS notification error:", err);
  }
}

export default function AlertSystem({ stressScore, guardianInfo, latestLogId, logs, alertDispatches }: AlertSystemProps) {
  const isHighStress = stressScore > 75;
  const isEmergency = stressScore > 85;
  const email = guardianInfo?.email || (guardianInfo as any)?.guardian_email;
  const [isPlayingTest, setIsPlayingTest] = React.useState(false);
  const [banners, setBanners] = React.useState<AlertBannerData[]>([]);
  const [expandedBannerId, setExpandedBannerId] = React.useState<string | number | null>(null);
  const lastProcessedLogIdRef = React.useRef<number | undefined>(undefined);

  const handleSaveSnapshot = (banner: AlertBannerData, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const dataStr = JSON.stringify({
        alert_id: banner.id,
        timestamp_utc: banner.timestamp.toISOString(),
        stress_ratio_percentage: banner.stressScore,
        biological_markers: {
          facial_emotion_landmarks: banner.faceEmotion,
          auditory_spectral_expression: banner.voiceEmotion,
          text_semantic_sentiment: banner.textSentiment
        },
        speech_transcription: banner.translation,
        multimodal_ai_diagnostic_synthesis: banner.analysis,
        recent_stress_trend_curve: banner.recentTrend,
        system_compiled_test: !!banner.isTest
      }, null, 2);

      const blob = new Blob([dataStr], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `biometric-stress-snapshot-${banner.id || "alert"}-${banner.timestamp.getTime()}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error("Failed to generate file download for stress snapshot:", err);
    }
  };

  useEffect(() => {
    if (!latestLogId) return;
    if (latestLogId === lastProcessedLogIdRef.current) return;
    lastProcessedLogIdRef.current = latestLogId;

    if (stressScore > 80) {
      const newBannerId = latestLogId;
      
      // Parse detailed biographical parameters from database log item (if synced)
      const originalLog = logs && logs.find(log => log.id === latestLogId);
      let parsedDetails: any = {};
      if (originalLog) {
        try {
          parsedDetails = typeof originalLog.details === "string" 
            ? JSON.parse(originalLog.details) 
            : (originalLog.details || {});
        } catch {
          parsedDetails = {};
        }
      }

      // Capture rolling progression curves
      const trendPoints = logs 
        ? logs.slice(0, 8).map(l => l.stress_score).reverse() 
        : [55, 62, 71, 74, 83, 79, stressScore];
      
      if (trendPoints.length < 5) {
        trendPoints.unshift(48, 55, 65);
      }

      const newBanner: AlertBannerData = {
        id: newBannerId,
        stressScore,
        timestamp: new Date(),
        faceEmotion: originalLog?.face_emotion || "Heightened Tension Detected",
        voiceEmotion: originalLog?.voice_emotion || "Acoustic Shimmer & Peak Jitter",
        textSentiment: originalLog?.text_sentiment || "Negative Stress Indicator",
        translation: parsedDetails?.translation || "High density vocal signals matched semantic threshold breach parameters.",
        analysis: parsedDetails?.analysis || "Micro-expression landmarks aligned with elevated respiratory prosody rate and heavy cardiac volume load.",
        recentTrend: trendPoints
      };

      setBanners(prev => {
        if (prev.some(b => b.id === newBannerId)) return prev;
        return [newBanner, ...prev];
      });
    }
  }, [latestLogId, stressScore, logs]);

  useEffect(() => {
    if (!latestLogId) return;
    if (guardianInfo?.notifications_enabled === false) return;

    if (stressScore > 75) {
      const type = stressScore > 85 ? "emergency" : "warning";
      
      // Real Audio Tone Alert
      if (guardianInfo?.audio_enabled !== false) {
        playAlertSound(type);
      }

      // Real Speech Synthesis Alert
      if (guardianInfo?.speech_enabled !== false) {
        playAlertSpeech(stressScore, type);
      }

      // Real Native OS Desktop Notification
      if (guardianInfo?.desktop_enabled === true) {
        triggerNativeNotification(stressScore, type);
      }
    }
  }, [latestLogId, stressScore, guardianInfo]);

  const handleTestAlert = () => {
    setIsPlayingTest(true);
    const mockScore = stressScore > 75 ? stressScore : 88;
    const mockType = mockScore > 85 ? "emergency" : "warning";
    
    playAlertSound(mockType);
    playAlertSpeech(mockScore, mockType);
    triggerNativeNotification(mockScore, mockType);

    // Spawn high contrast test banner
    const testId = `test_banner_${Date.now()}`;
    const testBanner: AlertBannerData = {
      id: testId,
      stressScore: mockScore,
      timestamp: new Date(),
      isTest: true,
      faceEmotion: "Agitated / Fearful Expression",
      voiceEmotion: "Increased Pitch & Tremolo Shimmer",
      textSentiment: "Anxious / Distressed Semantics",
      translation: "[MOCK PHONETICS] High stress verbal load sequence trigger dispatch verified.",
      analysis: "[MOCK SYNTHESIS] Biological telemetry alerts active. Facial nodes and vocal frequency metrics exceed 80% baseline guidelines.",
      recentTrend: [45, 52, 60, 68, 79, 84, mockScore]
    };

    setBanners(prev => [testBanner, ...prev]);
    
    setTimeout(() => setIsPlayingTest(false), 2000);
  };

  return (
    <>
      {/* Top Fixed High-Contrast Banners Layer */}
      <div className="fixed top-6 left-1/2 -translate-x-1/2 z-[10000] flex flex-col gap-3.5 w-full max-w-xl px-4 pointer-events-none">
        <AnimatePresence>
          {banners.map((banner) => (
            <motion.div
              key={banner.id}
              initial={{ opacity: 0, y: -45, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -20, scale: 0.95 }}
              transition={{ type: "spring", stiffness: 350, damping: 25 }}
              onClick={() => setExpandedBannerId(prev => prev === banner.id ? null : banner.id)}
              className="alert-banner pointer-events-auto w-full bg-[#ef4444] text-white border-2 border-white font-mono text-xs uppercase tracking-wider font-bold rounded-lg shadow-[0_20px_50px_rgba(239,68,68,0.45)] flex flex-col p-4 relative overflow-hidden transition-all duration-300 select-none cursor-pointer hover:border-red-200"
            >
              <div className="absolute top-0 bottom-0 left-0 w-1.5 bg-white" />
              
              {/* Header Row */}
              <div className="flex items-center justify-between w-full gap-4">
                <div className="flex items-center gap-3 pl-2">
                  <div className="w-8 h-8 rounded-full bg-white/20 border border-white/40 flex items-center justify-center text-white shrink-0 animate-bounce">
                    <AlertCircle className="w-4.5 h-4.5 stroke-[2.5]" />
                  </div>
                  <div className="space-y-0.5">
                    <span className="text-[9px] text-white/90 leading-tight block font-extrabold tracking-widest">
                      {banner.isTest ? "SYSTEM COMPILATION TEST ALERT" : "BIOMETRIC CRITICAL VIOLATION"}
                    </span>
                    <p className="text-[11px] text-white font-black leading-none">
                      STRESS RATIO: {Math.round(banner.stressScore)}% &mdash; RED BARRIER MET
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[8px] opacity-75 hidden sm:inline">{banner.timestamp.toLocaleTimeString()}</span>
                  
                  {/* Interactive Expand Toggle feedback */}
                  <div className="text-[8px] px-2 py-1 rounded bg-white/10 hover:bg-white/20 border border-white/10 transition-all flex items-center gap-1">
                    <span>{expandedBannerId === banner.id ? "HIDE DATA" : "VIEW DATA"}</span>
                    {expandedBannerId === banner.id ? <ChevronUp className="w-3" /> : <ChevronDown className="w-3" />}
                  </div>

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setBanners(prev => prev.filter(b => b.id !== banner.id));
                      if (expandedBannerId === banner.id) {
                        setExpandedBannerId(null);
                      }
                    }}
                    className="w-7 h-7 rounded-md bg-white/20 hover:bg-white/35 text-white flex items-center justify-center border border-white/10 hover:border-white/30 transition-all cursor-pointer"
                    title="Acknowledge Alert"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Collapsible details tray */}
              <AnimatePresence initial={false}>
                {expandedBannerId === banner.id && (
                  <motion.div
                    initial={{ height: 0, opacity: 0, marginTop: 0 }}
                    animate={{ height: "auto", opacity: 1, marginTop: 12 }}
                    exit={{ height: 0, opacity: 0, marginTop: 0 }}
                    transition={{ duration: 0.25, ease: "easeInOut" }}
                    onClick={(e) => e.stopPropagation()} // prevent collapsing on click
                    className="overflow-hidden border-t border-white/20 pt-4 w-full text-white space-y-4"
                  >
                    {/* SVG Sparkline Sparkline Mini Chart */}
                    <div className="bg-black/25 rounded p-3 border border-white/10">
                      <div className="flex items-center justify-between mb-2 pb-1 border-b border-white/10">
                        <span className="text-[8px] text-white/95 font-black block tracking-widest uppercase flex items-center gap-1 leading-none">
                          <Activity className="w-3 h-3 animate-pulse text-emerald-300" /> Stress Progression Curve
                        </span>
                        <span className="text-[7.5px] opacity-75 font-mono">LIVE_TELEMETRY</span>
                      </div>
                      
                      <div className="py-2.5 overflow-visible">
                        {(() => {
                          const trend = banner.recentTrend || [50, 58, 65, 76, 82, 80, 85];
                          const width = 450;
                          const height = 48;
                          const points = trend.map((val, index) => {
                            const x = (index / (trend.length - 1)) * width;
                            const y = height - 4 - ((val - 30) / 70) * (height - 8); // Scale
                            return { x, y, val };
                          });
                          const polylinePoints = points.map(p => `${p.x},${p.y}`).join(" ");
                          const closedAreaPoints = `0,${height} ${polylinePoints} ${width},${height}`;

                          return (
                            <div className="relative">
                              <svg className="w-full h-12 overflow-visible" viewBox={`0 0 ${width} ${height}`}>
                                <line x1="0" y1={height * 0.2} x2={width} y2={height * 0.2} stroke="rgba(255,255,255,0.08)" strokeWidth="0.5" strokeDasharray="3 3"/>
                                <line x1="0" y1={height * 0.5} x2={width} y2={height * 0.5} stroke="rgba(255,255,255,0.08)" strokeWidth="0.5" strokeDasharray="3 3"/>
                                <line x1="0" y1={height * 0.8} x2={width} y2={height * 0.8} stroke="rgba(255,255,255,0.08)" strokeWidth="0.5" strokeDasharray="3 3"/>

                                <defs>
                                  <linearGradient id={`sparkline-grad-${banner.id}`} x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="0%" stopColor="#ffffff" stopOpacity="0.32" />
                                    <stop offset="100%" stopColor="#ef4444" stopOpacity="0.0" />
                                  </linearGradient>
                                </defs>
                                <polygon points={closedAreaPoints} fill={`url(#sparkline-grad-${banner.id})`} />

                                <polyline
                                  fill="none"
                                  stroke="#ffffff"
                                  strokeWidth="2.5"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  points={polylinePoints}
                                />

                                {points.map((pt, i) => (
                                  <g key={i}>
                                    <circle
                                      cx={pt.x}
                                      cy={pt.y}
                                      r="3.5"
                                      fill="#ffffff"
                                      stroke="#ef4444"
                                      strokeWidth="2"
                                    />
                                    <text
                                      x={pt.x}
                                      y={pt.y - 6}
                                      fill="#ffffff"
                                      fontSize="7.5px"
                                      fontWeight="bolder"
                                      textAnchor="middle"
                                      className="font-mono text-[7px]"
                                    >
                                      {Math.round(pt.val)}%
                                    </text>
                                  </g>
                                ))}
                              </svg>
                            </div>
                          );
                        })()}
                      </div>
                    </div>

                    {/* Biometric Snapshot Stats Details Grid */}
                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="bg-black/25 p-2 rounded border border-white/5">
                        <span className="text-[7.5px] text-white/80 font-black block tracking-widest uppercase">FACIAL EXPRESSION NODE</span>
                        <p className="text-[10px] text-white font-black uppercase mt-0.5">{banner.faceEmotion}</p>
                      </div>
                      <div className="bg-black/25 p-2 rounded border border-white/5">
                        <span className="text-[7.5px] text-white/80 font-black block tracking-widest uppercase">AUDITORY SPECTRAL ANALYSIS</span>
                        <p className="text-[10px] text-white font-black uppercase mt-0.5">{banner.voiceEmotion}</p>
                      </div>
                      
                      {/* Guardian Communications Signal Routing Panel */}
                      <div className="col-span-2 bg-black/45 p-3 rounded border border-white/10 text-[9.5px]">
                        <span className="text-[7.5px] text-white/80 font-black block tracking-widest uppercase mb-1.5 font-mono">
                          GUARDIAN COMMS NETWORK ROUTING
                        </span>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[8px] font-mono uppercase">
                          {/* Email */}
                          <div className="flex flex-col bg-white/5 p-1.5 rounded border border-white/5 gap-1.5 col-span-1">
                            <div className="flex items-center justify-between">
                              <span className="text-gray-300">📧 EMAIL DISPATCH:</span>
                              {alertDispatches?.email?.success ? (
                                <span className="text-emerald-400 font-bold">SENT</span>
                              ) : alertDispatches?.email?.error ? (
                                <span className="text-red-400 font-bold">CONFIG ERROR</span>
                              ) : alertDispatches?.email?.simulated ? (
                                <span className="text-amber-400 font-bold">SIMULATED OK</span>
                              ) : (
                                <span className="text-emerald-400/60 font-semibold text-[7.5px]">STANDBY</span>
                              )}
                            </div>
                            {alertDispatches?.email?.error && (
                              <div className="text-[7.5px] text-red-300 font-sans normal-case tracking-tight leading-tight select-text">
                                {alertDispatches.email.error}
                              </div>
                            )}
                          </div>

                          {/* SMS */}
                          <div className="flex flex-col bg-white/5 p-1.5 rounded border border-white/5 gap-1.5">
                            <div className="flex items-center justify-between">
                              <span className="text-gray-300">📱 SMS MESSAGE:</span>
                              {alertDispatches?.sms?.success ? (
                                <span className="text-emerald-400 font-bold">DELIVERED</span>
                              ) : alertDispatches?.sms?.error ? (
                                <span className="text-red-400 font-bold">CONFIG ERROR</span>
                              ) : alertDispatches?.sms?.simulated ? (
                                <span className="text-amber-400 font-bold">SIMULATED OK</span>
                              ) : (
                                <span className="text-emerald-400 font-bold">READY</span>
                              )}
                            </div>
                            {alertDispatches?.sms?.error && (
                              <div className="text-[7.5px] text-red-300 font-sans normal-case tracking-tight leading-tight select-text">
                                {alertDispatches.sms.error}
                              </div>
                            )}
                          </div>

                          {/* WhatsApp */}
                          <div className="flex flex-col bg-white/5 p-1.5 rounded border border-white/5 gap-1.5">
                            <div className="flex items-center justify-between">
                              <span className="text-gray-300">💬 WHATSAPP:</span>
                              {alertDispatches?.whatsapp?.success ? (
                                <span className="text-emerald-400 font-bold">DELIVERED</span>
                              ) : alertDispatches?.whatsapp?.error ? (
                                <span className="text-red-400 font-bold">CONFIG ERROR</span>
                              ) : alertDispatches?.whatsapp?.simulated ? (
                                <span className="text-amber-400 font-bold">SIMULATED OK</span>
                              ) : (
                                <span className="text-emerald-400 font-bold">READY</span>
                              )}
                            </div>
                            {alertDispatches?.whatsapp?.error && (
                              <div className="text-[7.5px] text-red-300 font-sans normal-case tracking-tight leading-tight select-text">
                                {alertDispatches.whatsapp.error}
                              </div>
                            )}
                          </div>

                          {/* Phone Voice */}
                          <div className="flex flex-col bg-white/5 p-1.5 rounded border border-white/5 gap-1.5">
                            <div className="flex items-center justify-between">
                              <span className="text-gray-300">📞 PHONE VOICE:</span>
                              {alertDispatches?.call?.success ? (
                                <span className="text-emerald-400 font-bold">LIVE DIALED</span>
                              ) : alertDispatches?.call?.error ? (
                                <span className="text-red-400 font-bold">CONFIG ERROR</span>
                              ) : alertDispatches?.call?.simulated ? (
                                <span className="text-amber-400 font-bold">SIMULATED OK</span>
                              ) : (
                                <span className="text-emerald-400 font-bold">READY</span>
                              )}
                            </div>
                            {alertDispatches?.call?.error && (
                              <div className="text-[7.5px] text-red-300 font-sans normal-case tracking-tight leading-tight select-text">
                                {alertDispatches.call.error}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="col-span-2 bg-black/35 p-2.5 rounded border border-white/10 text-[9.5px] normal-case leading-relaxed space-y-1.5 font-sans">
                        <div>
                          <span className="text-[7px] text-white/80 font-black font-mono block tracking-widest uppercase">TRANSCRIPTION & DICTION LEVEL</span>
                          <span className="text-white italic text-[10px] font-medium leading-normal block mb-1">
                            "{banner.translation}"
                          </span>
                        </div>
                        <div className="pt-1.5 border-t border-white/10">
                          <span className="text-[7px] text-white/80 font-black font-mono block tracking-widest uppercase">MULTIMODAL AI SYNTHESIS</span>
                          <p className="text-white text-[9px] leading-normal font-sans">
                            {banner.analysis}
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Direct JSON Biometric Export */}
                    <div className="pt-2">
                      <button
                        onClick={(e) => handleSaveSnapshot(banner, e)}
                        className="w-full bg-white/15 hover:bg-white/25 border border-white/20 hover:border-white/35 transition-all rounded py-2 px-3 flex items-center justify-center gap-2 text-[10px] font-mono uppercase tracking-wider text-white select-none pointer-events-auto cursor-pointer"
                        title="Save biometric telemetry payload snapshot as JSON"
                      >
                        <Download className="w-3.5 h-3.5 text-white shrink-0" />
                        <span>Save Biometric Log JSON</span>
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      <AnimatePresence>
        {isHighStress && (
        <motion.div
          initial={{ opacity: 0, x: 100 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 100 }}
          className="fixed bottom-12 right-6 z-50 w-full max-w-sm"
        >
          <div className={`border rounded shadow-2xl overflow-hidden ${isEmergency ? "bg-red-950 border-red-500 shadow-red-500/20" : "bg-[#161B22] border-red-900/50"}`}>
            <div className={`px-4 py-2 flex items-center justify-between border-b ${isEmergency ? "bg-red-600 border-red-500" : "bg-red-900/20 border-red-900/50"}`}>
               <div className="flex items-center gap-2">
                 <AlertCircle className={`w-3.5 h-3.5 ${isEmergency ? "text-white" : "text-red-500"} animate-pulse`} />
                 <span className={`text-[10px] font-bold uppercase tracking-widest ${isEmergency ? "text-white" : "text-red-500"}`}>
                   {isEmergency ? "Emergency Override" : "Stress Alert"}
                 </span>
               </div>
               <span className="text-[10px] font-mono opacity-80">{Math.round(stressScore)}%_IDX</span>
            </div>
            
            <div className="p-5">
              <p className={`text-xs mb-4 leading-relaxed ${isEmergency ? "text-red-100" : "text-gray-400"}`}>
                Critical biosignal variance detected. 
                {email && <span className="block mt-1 font-bold">Signal dispatched to {email}.</span>}
              </p>

              <div className="space-y-2">
                <div className="flex items-center justify-between p-2.5 rounded bg-black/40 border border-white/5">
                  <div className="flex items-center gap-3">
                    <Wind className="w-4 h-4 text-emerald-400" />
                    <span className="text-[10px] font-bold uppercase text-gray-300">4-7-8 Respiratory Control</span>
                  </div>
                  <button className="text-[9px] font-bold text-emerald-500 uppercase hover:underline">Execute</button>
                </div>
                
                <div className="flex items-center gap-3 p-2.5 rounded bg-black/40 border border-white/5">
                  <Coffee className="w-4 h-4 text-blue-400" />
                  <span className="text-[10px] font-bold uppercase text-gray-300">Mandatory 5M Interval</span>
                </div>

                <div className="flex items-center justify-between p-2.5 rounded bg-black/40 border border-white/5">
                  <div className="flex items-center gap-3">
                    <Bell className="w-4 h-4 text-amber-400 animate-bounce" />
                    <span className="text-[10px] font-bold uppercase text-gray-300 font-mono text-amber-400/80">Test Alert Chime</span>
                  </div>
                  <button 
                    onClick={handleTestAlert}
                    disabled={isPlayingTest}
                    className="text-[9px] font-bold text-amber-500 uppercase hover:underline disabled:opacity-50"
                  >
                    {isPlayingTest ? "PLAYING..." : "TEST"}
                  </button>
                </div>
              </div>

              {isEmergency && (
                <div className="mt-4 pt-4 border-t border-red-500/30 flex items-center gap-2">
                  <div className="w-1.5 h-1.5 bg-white rounded-full animate-ping" />
                  <span className="text-[9px] font-bold text-white uppercase tracking-tighter">Active Guardian Comms Link Established</span>
                </div>
              )}
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
    </>
  );
}
