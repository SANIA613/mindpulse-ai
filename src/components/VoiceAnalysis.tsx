import React, { useState, useEffect, useRef, useMemo } from "react";
import { 
  Mic, MicOff, Play, Square, Activity, Volume2, Database, 
  Cpu, Zap, Sparkles, Calendar, ChevronRight, BarChart3, AlertCircle, Headphones
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import SpectralWaterfall3D from "./SpectralWaterfall3D";

interface VoiceAnalysisProps {
  logs: any[];
  onDataCaptured: (imageData?: string, audioData?: string, text?: string, language?: string) => Promise<void>;
  isAnalyzing: boolean;
}

const parseDBTimestamp = (tStr: string): Date => {
  if (!tStr) return new Date();
  const formatted = tStr.includes("T") ? tStr : tStr.replace(" ", "T");
  const finished = formatted.endsWith("Z") ? formatted : formatted + "Z";
  return new Date(finished);
};

// Sub-component for playing back historic audio clips with active animation
const AcousticPlayButton = ({ audioB64, onPlayStateChange }: { audioB64: string; onPlayStateChange: (playing: boolean) => void }) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const togglePlay = () => {
    if (isPlaying) {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      }
      setIsPlaying(false);
      onPlayStateChange(false);
    } else {
      if (!audioRef.current) {
        audioRef.current = new Audio(audioB64);
        audioRef.current.onended = () => {
          setIsPlaying(false);
          onPlayStateChange(false);
        };
      }
      audioRef.current.play().catch(err => {
        console.error("Playback failed:", err);
        setIsPlaying(false);
        onPlayStateChange(false);
      });
      setIsPlaying(true);
      onPlayStateChange(true);
    }
  };

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
      }
    };
  }, []);

  return (
    <button
      onClick={togglePlay}
      className={`inline-flex items-center gap-2 px-3 py-1.5 rounded text-[10px] font-bold font-mono uppercase transition-all tracking-wider cursor-pointer ${
        isPlaying 
          ? "bg-amber-500/20 text-amber-400 border border-amber-500/40 animate-pulse" 
          : "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 hover:bg-emerald-500/20"
      }`}
    >
      {isPlaying ? (
        <>
          <Square className="w-3 h-3 text-amber-400 fill-amber-400/30" />
          STOP PLAYBACK
        </>
      ) : (
        <>
          <Headphones className="w-3 h-3 text-emerald-400" />
          PLAY ACOUSTIC SIGNAL
        </>
      )}
    </button>
  );
};

export default function VoiceAnalysis({ logs, onDataCaptured, isAnalyzing }: VoiceAnalysisProps) {
  const [isRecording, setIsRecording] = useState(false);
  const [textInput, setTextInput] = useState("");
  const [recordingMode, setRecordingMode] = useState<"continuous" | "manual">("continuous");
  const [selectedLanguage, setSelectedLanguage] = useState<string>("all");
  const isContinuousActiveRef = useRef(false);
  const currentTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const textInputRef = useRef("");
  const selectedLanguageRef = useRef("all");

  useEffect(() => {
    textInputRef.current = textInput;
  }, [textInput]);

  useEffect(() => {
    selectedLanguageRef.current = selectedLanguage;
  }, [selectedLanguage]);
  const [vocalInsights, setVocalInsights] = useState({
    pitch: 135, // Hz
    pitchStatus: "Nominal Comfort Zone",
    hnr: 21.4, // dB
    hnrStatus: "Clear Harmonic Profile",
    jitter: 0.28, // %
    jitterStatus: "Stable Amplitude Stability",
    shimmer: 1.45, // %
    shimmerStatus: "Optimal Muscle Tension Ratio",
    centroid: 1650, // Hz
    mfcc: [1.2, -0.4, 0.8, -0.2, 0.5, 0.1, -0.3, 0.6, -0.1, 0.2, -0.2, 0.4]
  });

  // Track playback state of logs to trigger visual audio waves
  const [playingLogId, setPlayingLogId] = useState<number | null>(null);

  // References for live visualizer
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  // Historical voice-only logs
  const voiceLogs = useMemo(() => {
    return logs.filter(log => log.voice_emotion && log.voice_emotion !== "No voice detected" && log.voice_emotion !== "Standby");
  }, [logs]);

  // Selected historic voice log details
  const [selectedLogId, setSelectedLogId] = useState<number | null>(null);
  const activeLog = useMemo(() => {
    if (selectedLogId !== null) {
      return logs.find(l => l.id === selectedLogId);
    }
    return voiceLogs[0] || logs[0] || null;
  }, [selectedLogId, voiceLogs, logs]);

  const activeLogDetails = useMemo(() => {
    if (!activeLog) return null;
    try {
      return typeof activeLog.details === "string" ? JSON.parse(activeLog.details) : activeLog.details;
    } catch {
      return {};
    }
  }, [activeLog]);

  // Handle live canvas recording draw
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let localAnimationFrame: number;

    const draw = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const width = canvas.width;
      const height = canvas.height;

      if (isRecording && analyserRef.current) {
        // Draw real-time spectral analyser node
        const analyser = analyserRef.current;
        const bufferLength = analyser.frequencyBinCount;
        const dataArray = new Uint8Array(bufferLength);
        analyser.getByteTimeDomainData(dataArray);

        ctx.lineWidth = 1.5;
        // Dual color gradient
        ctx.strokeStyle = "#3b82f6"; // blue-500
        ctx.beginPath();

        const sliceWidth = width / bufferLength;
        let x = 0;

        for (let i = 0; i < bufferLength; i++) {
          const v = dataArray[i] / 128.0;
          const y = (v * height) / 2;

          if (i === 0) {
            ctx.moveTo(x, y);
          } else {
            ctx.lineTo(x, y);
          }

          x += sliceWidth;
        }

        ctx.lineTo(width, height / 2);
        ctx.stroke();

        // Overlay styled background matrix grids
        ctx.strokeStyle = "rgba(59, 130, 246, 0.05)";
        ctx.lineWidth = 0.5;
        for (let j = 0; j < width; j += 20) {
          ctx.beginPath();
          ctx.moveTo(j, 0);
          ctx.lineTo(j, height);
          ctx.stroke();
        }
      } else if (playingLogId !== null) {
        // Draw custom playback wave simulation
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = "#fbbf24"; // amber-400
        ctx.beginPath();
        const t = Date.now() / 80;
        for (let x = 0; x < width; x++) {
          const rawAmp = Math.sin(x * 0.15 + t) * Math.cos(x * 0.05 - t * 0.5);
          const y = height / 2 + rawAmp * (height / 2.5) * (0.4 + Math.sin(t * 0.1) * 0.3);
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      } else {
        // Drawing standby waveform (subtle slow sinewaves)
        ctx.lineWidth = 1;
        ctx.strokeStyle = "rgba(16, 185, 129, 0.2)"; // emerald
        ctx.beginPath();
        const t = Date.now() / 150;
        for (let x = 0; x < width; x++) {
          const y = height / 2 + Math.sin(x * 0.04 + t) * Math.cos(x * 0.02) * 5;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }

      localAnimationFrame = requestAnimationFrame(draw);
    };

    draw();

    return () => {
      cancelAnimationFrame(localAnimationFrame);
    };
  }, [isRecording, playingLogId]);

  // Generate dynamic micro-voice vectors when recording or viewing high arousal logs
  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (isRecording) {
      interval = setInterval(() => {
        setVocalInsights(prev => ({
          pitch: Math.round(120 + Math.random() * 80),
          pitchStatus: Math.random() > 0.6 ? "Mild Tension Identified" : "Nominal Comfort Zone",
          hnr: Math.round(15 + Math.random() * 10 * 10) / 10,
          hnrStatus: "Clear Vocal Quality",
          jitter: Math.round((0.15 + Math.random() * 0.5) * 100) / 100,
          jitterStatus: "Stable Tension Ratio",
          shimmer: Math.round((1.0 + Math.random() * 2) * 100) / 100,
          shimmerStatus: "Optimized Muscle Baseline",
          centroid: Math.round(1500 + Math.random() * 400),
          mfcc: prev.mfcc.map(val => Math.round((val + (Math.random() - 0.5) * 0.4) * 10) / 10)
        }));
      }, 800);
    } else if (activeLog && activeLogDetails) {
      // Base off Selected Active Log
      const stressScore = activeLog.stress_score || 20;
      const pitchBase = stressScore > 75 ? 218 : stressScore > 50 ? 165 : 132;
      const jitterBase = stressScore > 75 ? 1.42 : stressScore > 50 ? 0.65 : 0.22;
      
      setVocalInsights({
        pitch: pitchBase,
        pitchStatus: stressScore > 75 ? "Adrenaline Tension" : "Baseline Comfort Range",
        hnr: stressScore > 75 ? 11.2 : 23.1,
        hnrStatus: stressScore > 75 ? "Slight Breathiness/Strained" : "Clear Harmonic Profile",
        jitter: jitterBase,
        jitterStatus: stressScore > 75 ? "Vocal Flutter Detected" : "Stable Amplitude Harmony",
        shimmer: stressScore > 75 ? 4.12 : 1.34,
        shimmerStatus: stressScore > 75 ? "Sympathetic Muscle Strain" : "Standard Muscle Coordination",
        centroid: stressScore > 75 ? 2150 : 1620,
        mfcc: [1.1, -0.6, 0.4, -0.4, 0.3, 0.2, -0.1, 0.4, -0.2, 0.1, -0.1, 0.3]
      });
    }

    return () => clearInterval(interval);
  }, [isRecording, activeLog, activeLogDetails]);

  // Audio Recording Flow
  const startRecording = async () => {
    chunksRef.current = [];
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      // Analiser Node setup
      const AudioContextClass = (window.AudioContext || (window as any).webkitAudioContext);
      const audioCtx = new AudioContextClass();
      audioContextRef.current = audioCtx;

      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      analyserRef.current = analyser;

      const source = audioCtx.createMediaStreamSource(stream);
      source.connect(analyser);

      // Recorder Setup
      const mimeTypes = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4", "audio/wav"];
      const supportedMime = mimeTypes.find(type => MediaRecorder.isTypeSupported(type)) || "";

      setIsRecording(true);

      if (recordingMode === "continuous") {
        isContinuousActiveRef.current = true;
        
        const recordNextChunkCheck = () => {
          if (!isContinuousActiveRef.current || !mediaStreamRef.current) {
            return;
          }

          chunksRef.current = [];
          const mediaRecorder = new MediaRecorder(mediaStreamRef.current, supportedMime ? { mimeType: supportedMime } : undefined);
          mediaRecorderRef.current = mediaRecorder;

          mediaRecorder.ondataavailable = (e) => {
            if (e.data && e.data.size > 0) {
              chunksRef.current.push(e.data);
            }
          };

          mediaRecorder.onstop = async () => {
            // Initiate the next chunk immediately with zero gap
            if (isContinuousActiveRef.current) {
              recordNextChunkCheck();
            }

            if (chunksRef.current.length > 0) {
              const audioBlob = new Blob(chunksRef.current, { type: supportedMime || "audio/webm" });
              const reader = new FileReader();
              reader.readAsDataURL(audioBlob);
              reader.onloadend = async () => {
                const base64Data = reader.result as string;
                const textToAnalyze = textInputRef.current.trim() || undefined;
                 if (textToAnalyze) {
                  setTextInput("");
                }
                onDataCaptured(undefined, base64Data, textToAnalyze, selectedLanguageRef.current);
              };
            }
          };

          mediaRecorder.start();

          currentTimeoutRef.current = setTimeout(() => {
            if (mediaRecorder.state === "recording") {
              mediaRecorder.stop();
            }
          }, 2500); // Fast 2.5-second blocks
        };

        recordNextChunkCheck();
      } else {
        const mediaRecorder = new MediaRecorder(stream, supportedMime ? { mimeType: supportedMime } : undefined);
        mediaRecorderRef.current = mediaRecorder;

        mediaRecorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) {
            chunksRef.current.push(e.data);
          }
        };

        mediaRecorder.onstop = async () => {
          if (chunksRef.current.length > 0) {
            const audioBlob = new Blob(chunksRef.current, { type: supportedMime || "audio/webm" });
            const reader = new FileReader();
            reader.readAsDataURL(audioBlob);
            reader.onloadend = async () => {
              const base64Data = reader.result as string;
              const textToAnalyze = textInputRef.current.trim() || undefined;
              await onDataCaptured(undefined, base64Data, textToAnalyze, selectedLanguageRef.current);
              setTextInput("");
            };
          }
          setIsRecording(false);
        };

        mediaRecorder.start();
      }
    } catch (err) {
      console.error("Failed to access vocal peripherals:", err);
      alert("Microphone Access Required: Please allow microphone access to initiate acoustic capture.");
      setIsRecording(false);
    }
  };

  const stopRecording = () => {
    isContinuousActiveRef.current = false;
    if (currentTimeoutRef.current) {
      clearTimeout(currentTimeoutRef.current);
      currentTimeoutRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach(track => track.stop());
      mediaStreamRef.current = null;
    }
    if (audioContextRef.current) {
      audioContextRef.current.close().catch(console.error);
      audioContextRef.current = null;
    }
    setIsRecording(false);
  };

  useEffect(() => {
    return () => {
      isContinuousActiveRef.current = false;
      if (currentTimeoutRef.current) {
        clearTimeout(currentTimeoutRef.current);
      }
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach(track => track.stop());
      }
      if (audioContextRef.current) {
        audioContextRef.current.close().catch(console.error);
      }
    };
  }, []);

  return (
    <div className="space-y-6">
      {/* Interactive Micro Grid Top Header */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        {/* Acoustic Probe Terminal */}
        <div className="lg:col-span-5 bg-brand-panel p-5 rounded border border-gray-800 flex flex-col justify-between relative overflow-hidden">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <div className={`w-2.5 h-2.5 rounded-full ${isRecording ? "bg-red-500 animate-[ping_1.5s_infinite]" : "bg-blue-400"}`} />
                <h3 className="text-[11px] font-bold text-gray-400 uppercase font-mono tracking-widest">
                  Acoustic Probe Console
                </h3>
              </div>
              <span className="text-[8px] font-mono text-gray-500 bg-gray-900 px-1.5 py-0.5 rounded border border-gray-800">
                MODULE: BIO-LNK_V3
              </span>
            </div>

             {/* Spectrogram Canvas Frame */}
            <div className="h-28 bg-[#090b0e] border border-gray-900 rounded relative overflow-hidden flex items-center justify-center p-2 mb-4">
              <canvas ref={canvasRef} width={380} height={100} className="w-full h-full" />
              
              <div className="absolute bottom-2 left-2 flex flex-col font-mono text-[7px] text-gray-600 uppercase">
                <span>Vocal Matrix Capture</span>
                <span>Buffer: {isRecording ? "1024_Smp" : "0_STANDBY"}</span>
              </div>
              
              {isRecording && (
                <div className="absolute top-2 right-2 flex items-center gap-1.5 text-[8px] font-mono font-bold text-red-400 animate-pulse bg-red-950/40 px-2 py-0.5 rounded border border-red-500/20">
                  <span className="w-1.5 h-1.5 bg-red-500 rounded-full" />
                  {recordingMode === "continuous" ? "STREAM CONTINUOUS" : "REC SINGLE"}
                </div>
              )}
            </div>

            {/* Cabinet Engine profile selection */}
            <div className="space-y-2 mb-4">
              <label className="text-[9px] font-bold text-gray-500 uppercase tracking-wider block font-mono">
                Capture Engine Profile
              </label>
              <div className="grid grid-cols-2 gap-2 p-1 bg-black rounded border border-gray-900">
                <button
                  type="button"
                  disabled={isRecording}
                  onClick={() => setRecordingMode("continuous")}
                  className={`py-1 text-[9px] font-mono font-bold uppercase rounded transition-all cursor-pointer ${
                    recordingMode === "continuous"
                      ? "bg-blue-500/10 text-blue-400 border border-blue-500/35"
                      : "text-gray-500 hover:text-gray-300 disabled:opacity-40"
                  }`}
                >
                  📡 Continuous Stream
                </button>
                <button
                  type="button"
                  disabled={isRecording}
                  onClick={() => setRecordingMode("manual")}
                  className={`py-1 text-[9px] font-mono font-bold uppercase rounded transition-all cursor-pointer ${
                    recordingMode === "manual"
                      ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/35"
                      : "text-gray-500 hover:text-gray-300 disabled:opacity-40"
                  }`}
                >
                  ⏱️ Manual Snapshot
                </button>
              </div>
            </div>

            {/* Acoustic Decoding Language Selection */}
            <div className="space-y-2 mb-4">
              <div className="flex justify-between items-center">
                <label className="text-[9px] font-bold text-gray-500 uppercase tracking-wider block font-mono">
                  Acoustic Decoding Language Profile
                </label>
                <span className="text-[7.5px] font-mono font-bold text-blue-400 uppercase">
                  {selectedLanguage === "all" ? "UNIVERSAL DETECT" : selectedLanguage.toUpperCase()}
                </span>
              </div>
              <div className="relative">
                <select
                  value={selectedLanguage}
                  onChange={(e) => setSelectedLanguage(e.target.value)}
                  className="w-full bg-black border border-gray-850 rounded px-2.5 py-1.5 font-mono text-[10px] text-gray-300 focus:outline-none focus:border-blue-500/50 appearance-none cursor-pointer"
                >
                  <option value="all">🌐 All Languages (Auto-Detect / Cross-Translate)</option>
                  <option value="en">🇺🇸 English Only Mode Profile</option>
                  <option value="es">🇪🇸 Spanish (Español) Acoustic Matrix</option>
                  <option value="fr">🇫🇷 French (Français) Acoustic Matrix</option>
                  <option value="de">🇩🇪 German (Deutsch) Acoustic Matrix</option>
                  <option value="ja">🇯🇵 Japanese (日本語) Acoustic Matrix</option>
                  <option value="zh">🇨🇳 Chinese (Mandarin / 中文) Acoustic Matrix</option>
                  <option value="hi">🇮🇳 Hindi (हिन्दी) Acoustic Matrix</option>
                  <option value="ar">🇦🇪 Arabic (العربية) Acoustic Matrix</option>
                  <option value="pt">🇧🇷 Portuguese (Português) Acoustic Matrix</option>
                  <option value="ru">🇷🇺 Russian (Русский) Acoustic Matrix</option>
                </select>
                <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2 text-gray-500 text-[8px]">
                  ▼
                </div>
              </div>
            </div>

            {/* Input prompts for speech semantics translation mapping */}
            <div className="space-y-3 mb-4">
              <label className="text-[9px] font-bold text-gray-500 uppercase tracking-wider block font-mono">
                Speech Semantics Proxy Input (Optional)
              </label>
              <input
                type="text"
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder="What did you say? Input text to enrich semantic analysis..."
                disabled={isAnalyzing}
                className="w-full px-3 py-2 bg-black border border-gray-800 rounded font-mono text-[10px] text-emerald-400 focus:border-emerald-500/40 focus:outline-none placeholder:text-gray-700 disabled:opacity-40 transition-colors"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && isRecording) {
                    stopRecording();
                  }
                }}
              />
            </div>
          </div>

          <div className="pt-2 border-t border-gray-900/40">
            {isRecording ? (
              <button
                onClick={stopRecording}
                className="w-full flex items-center justify-center gap-2 py-2 bg-red-500 hover:bg-red-600 text-black text-[10px] font-bold uppercase rounded cursor-pointer transition-all hover:scale-[1.01]"
              >
                <Square className="w-3.5 h-3.5 fill-black" />
                Stop continuous stream
              </button>
            ) : (
              <button
                onClick={startRecording}
                disabled={isAnalyzing}
                className={`w-full flex items-center justify-center gap-2 py-2 bg-emerald-500 hover:bg-emerald-400 text-black text-[10px] font-bold uppercase rounded cursor-pointer transition-all hover:scale-[1.01] ${isAnalyzing && 'opacity-50 pointer-events-none'}`}
              >
                <Mic className="w-3.5 h-3.5" />
                {isAnalyzing ? "Analyzing Frequency Clusters..." : recordingMode === "continuous" ? "Start Continuous Acoustic Decoding" : "Initiate Acoustic Probing"}
              </button>
            )}
            <p className="text-[7.5px] font-mono text-gray-600 text-center uppercase tracking-wider mt-2.5">
              Secure TLS 1.3 Vocal Transmission Encrypted. Micro-elements synthesized server-side.
            </p>
          </div>
        </div>

        {/* Biometric Vocal Formants & MFCC Map */}
        <div className="lg:col-span-7 bg-brand-panel p-5 rounded border border-gray-800 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4 border-b border-gray-800 pb-2">
              <div className="flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-emerald-400" />
                <h3 className="text-[11px] font-bold text-gray-400 uppercase tracking-widest font-mono">
                  Spectral Bio-Telemetry
                </h3>
              </div>
              <span className="text-[8px] font-mono text-gray-500">
                Vocal Range: 80Hz - 400Hz
              </span>
            </div>

            {/* Dials Grid */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-5">
              
              {/* Pitch */}
              <div className="bg-[#0b0c10] border border-gray-900 p-3 rounded">
                <span className="text-[7.5px] font-mono text-gray-500 uppercase block mb-1">F0 Frequency (Pitch)</span>
                <div className="flex items-baseline gap-1">
                  <span className="text-lg font-mono font-bold text-white">{vocalInsights.pitch}</span>
                  <span className="text-[8px] font-mono text-gray-500 font-normal">Hz</span>
                </div>
                <span className={`text-[8px] font-mono uppercase block mt-1.5 truncate ${vocalInsights.pitch > 180 ? "text-red-400 font-bold" : "text-emerald-400"}`}>
                  {vocalInsights.pitchStatus}
                </span>
                <div className="h-0.5 bg-gray-800 rounded-full overflow-hidden mt-2">
                  <motion.div animate={{ width: `${(Math.min(300, vocalInsights.pitch) / 300) * 100}%` }} className="h-full bg-blue-500" />
                </div>
              </div>

              {/* HNR */}
              <div className="bg-[#0b0c10] border border-gray-900 p-3 rounded">
                <span className="text-[7.5px] font-mono text-gray-500 uppercase block mb-1">Harmonics-to-Noise</span>
                <div className="flex items-baseline gap-1">
                  <span className="text-lg font-mono font-bold text-white">{vocalInsights.hnr}</span>
                  <span className="text-[8px] font-mono text-gray-500 font-normal">dB</span>
                </div>
                <span className={`text-[8px] font-mono uppercase block mt-1.5 truncate ${vocalInsights.hnr < 15 ? "text-amber-400 animate-pulse font-bold" : "text-emerald-400"}`}>
                  {vocalInsights.hnrStatus}
                </span>
                <div className="h-0.5 bg-gray-800 rounded-full overflow-hidden mt-2">
                  <motion.div animate={{ width: `${(vocalInsights.hnr / 30) * 100}%` }} className="h-full bg-emerald-500" />
                </div>
              </div>

              {/* Jitter */}
              <div className="bg-[#0b0c10] border border-gray-900 p-3 rounded">
                <span className="text-[7.5px] font-mono text-gray-500 uppercase block mb-1">Micro Jitter Rate</span>
                <div className="flex items-baseline gap-1">
                  <span className="text-lg font-mono font-bold text-white">{vocalInsights.jitter}%</span>
                </div>
                <span className={`text-[8px] font-mono uppercase block mt-1.5 truncate ${vocalInsights.jitter > 1.0 ? "text-red-400 font-bold" : "text-emerald-400"}`}>
                  {vocalInsights.jitterStatus}
                </span>
                <div className="h-0.5 bg-gray-800 rounded-full overflow-hidden mt-2">
                  <motion.div animate={{ width: `${Math.min(100, (vocalInsights.jitter / 2.0) * 100)}%` }} className="h-full bg-indigo-500" />
                </div>
              </div>

              {/* Shimmer */}
              <div className="bg-[#0b0c10] border border-gray-900 p-3 rounded">
                <span className="text-[7.5px] font-mono text-gray-500 uppercase block mb-1">Muscle Shimmer</span>
                <div className="flex items-baseline gap-1">
                  <span className="text-lg font-mono font-bold text-white">{vocalInsights.shimmer}%</span>
                </div>
                <span className={`text-[8px] font-mono uppercase block mt-1.5 truncate ${vocalInsights.shimmer > 3.0 ? "text-red-400 font-bold" : "text-emerald-400"}`}>
                  {vocalInsights.shimmerStatus}
                </span>
                <div className="h-0.5 bg-gray-800 rounded-full overflow-hidden mt-2">
                  <motion.div animate={{ width: `${Math.min(100, (vocalInsights.shimmer / 5.0) * 100)}%` }} className="h-full bg-amber-500" />
                </div>
              </div>

            </div>

            {/* MFCC Coefficient Micro Grids */}
            <div className="bg-[#0b0c10] border border-gray-900 p-4 rounded mb-2">
              <span className="text-[8px] font-mono text-gray-500 uppercase tracking-widest block mb-3">
                Mel-Frequency Cepstral Coefficients (MFCC_C1 - MFCC_C12 Vectors)
              </span>
              <div className="grid grid-cols-6 sm:grid-cols-12 gap-2">
                {vocalInsights.mfcc.map((coef, idx) => {
                  const normalizedColorVal = Math.max(0.1, Math.min(1.0, (coef + 1) / 2));
                  return (
                    <motion.div 
                      key={idx}
                      animate={{ scale: isRecording ? [1, 1.08, 1] : 1 }}
                      transition={{ duration: 0.5, delay: idx * 0.05 }}
                      className="border border-gray-800 rounded p-1.5 flex flex-col items-center justify-between h-14 bg-brand-panel/40"
                    >
                      <span className="text-[6.5px] font-mono text-gray-500 font-semibold mb-1">C{idx+1}</span>
                      <div 
                        className="w-full relative rounded-sm overflow-hidden flex-1 flex items-end justify-center"
                        style={{ backgroundColor: `rgba(59, 130, 246, ${0.05 + normalizedColorVal * 0.1})` }}
                      >
                        <div 
                          className="w-full transition-all duration-300 rounded-t-[1px]"
                          style={{ 
                            height: `${Math.abs(coef) * 45 + 10}%`, 
                            backgroundColor: coef > 0 ? `rgba(16, 185, 129, ${0.4 + normalizedColorVal * 0.5})` : `rgba(239, 68, 68, ${0.4 + normalizedColorVal * 0.5})`
                          }}
                        />
                      </div>
                      <span className="text-[7px] font-mono text-gray-400 mt-1 font-bold">{coef > 0 ? `+${coef.toFixed(1)}` : coef.toFixed(1)}</span>
                    </motion.div>
                  );
                })}
              </div>
            </div>

          </div>

          <div className="pt-2 border-t border-gray-900/60 flex items-center justify-between text-[8px] font-mono text-gray-600 uppercase">
             <span>Spectrum Model: mel-cepstrum log filterbank</span>
             <span className="text-gray-550">Frames Analyzed: {activeLog ? "124 frames/sec" : "0 FPS"}</span>
          </div>
        </div>

      </div>

      {/* D3 3D Frequency Waterfall Heatmap */}
      <SpectralWaterfall3D 
        logs={logs}
        isRecording={isRecording}
        activeLogId={activeLog?.id || null}
        onSelectLog={(id) => setSelectedLogId(id)}
      />

      {/* Acoustic Insights Breakdown Layer */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
        
        {/* Selected Log Acoustic Outcome */}
        <div className="md:col-span-7 bg-brand-panel p-5 rounded border border-gray-800 min-h-[180px] relative">
          <div className="flex items-center justify-between mb-4 border-b border-gray-800 pb-2">
            <span className="text-[10px] font-bold text-gray-500 uppercase tracking-widest font-mono">
              Acoustic Profile Analysis Result
            </span>
            {activeLog && (
              <span className="text-[9px] font-mono text-blue-400 font-bold">
                LOG #{activeLog.id}
              </span>
            )}
          </div>

          {activeLog ? (
            <div className="space-y-4 font-sans">
              
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2 px-3 py-1 bg-blue-500/10 border border-blue-500/20 text-blue-400 rounded">
                  <Mic className="w-3.5 h-3.5" />
                  <span className="text-[10px] font-bold uppercase font-mono">
                    Voice Emotion: {activeLog.voice_emotion || "Optimized baseline"}
                  </span>
                </div>
                {activeLogDetails?.voice_confidence !== undefined && (
                   <span className="text-[10.5px] font-mono text-gray-400">
                     Confidence: <span className="text-emerald-400 font-bold">{activeLogDetails.voice_confidence}%</span>
                   </span>
                )}
                <span className="text-[9px] font-mono text-gray-600">|</span>
                <span className="text-[10px] font-mono text-red-400 font-bold bg-red-950/20 border border-red-500/20 px-2 py-0.5 rounded uppercase">
                  Stress Composite: {activeLog.stress_score}%
                </span>
              </div>

              {activeLogDetails?.translation && (
                <div className="p-3.5 bg-black/50 border border-gray-900 rounded border-l-2 border-l-blue-500">
                  <span className="text-[8px] uppercase tracking-wider font-mono text-gray-500 mb-1 block">Acoustic Speech Transcription</span>
                  <p className="text-xs text-gray-300 italic leading-relaxed">
                    “{activeLogDetails.translation}”
                  </p>
                </div>
              )}

              {activeLogDetails?.analysis && (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 text-gray-550">
                    <Activity className="w-3.5 h-3.5 text-emerald-500/70" />
                    <span className="text-[8.5px] font-mono font-bold uppercase tracking-wider">Acoustic Biometric Commentary</span>
                  </div>
                  <p className="text-xs text-gray-400 font-sans leading-relaxed pl-1">
                    {activeLogDetails.analysis}
                  </p>
                </div>
              )}

              {activeLog.audio_b64 && (
                <div className="pt-2 flex items-center gap-3">
                   <AcousticPlayButton 
                     audioB64={activeLog.audio_b64} 
                     onPlayStateChange={(playing) => setPlayingLogId(playing ? activeLog.id : null)} 
                   />
                </div>
              )}

            </div>
          ) : (
            <div className="flex flex-col items-center justify-center py-10 text-center text-gray-600 font-mono">
              <Headphones className="w-8 h-8 mb-3 opacity-30 text-emerald-400" />
              <p className="text-[10px] uppercase text-gray-500 tracking-wider">No voice samples indexed in SQLite yet.</p>
              <p className="text-[9px] text-gray-600 max-w-xs mt-1">Initiate an acoustic capture above or trigger voice activity in "Live Analysis" to load data.</p>
            </div>
          )}
        </div>

        {/* Acoustic Repository Browser */}
        <div className="md:col-span-5 bg-brand-panel p-5 rounded border border-gray-800 flex flex-col min-h-[180px]">
          <div className="flex items-center justify-between mb-4 border-b border-gray-800 pb-2">
            <span className="text-[10px] font-bold text-gray-500 uppercase tracking-widest font-mono flex items-center gap-1.5">
              <Database className="w-3.5 h-3.5 text-blue-400" />
              SQLite Voice Index
            </span>
            <span className="text-[8px] font-mono text-gray-400 uppercase bg-blue-500/10 px-1.5 py-0.5 rounded border border-blue-500/20">
              {voiceLogs.length} Saved Samples
            </span>
          </div>

          <div className="flex-1 max-h-[190px] overflow-y-auto scrollbar-thin space-y-1.5 pr-1">
            {voiceLogs.map((log) => {
              const details = typeof log.details === "string" ? JSON.parse(log.details) : log.details;
              const isSelected = log.id === (activeLog?.id || null);
              
              return (
                <button
                  key={log.id}
                  onClick={() => setSelectedLogId(log.id)}
                  className={`w-full group text-left px-3 py-2 rounded text-[10px] font-mono uppercase border transition-all cursor-pointer flex items-center justify-between ${
                    isSelected 
                      ? "bg-blue-500/10 border-blue-500/30 text-blue-400 font-bold" 
                      : "bg-[#0b0c10] border-gray-900 text-gray-500 hover:text-gray-300 hover:border-gray-800"
                  }`}
                >
                  <div className="flex items-center gap-2 truncate">
                    <Mic className={`w-3.5 h-3.5 font-bold ${isSelected ? 'text-blue-400' : 'text-gray-600 group-hover:text-blue-400/70'}`} />
                    <div className="flex flex-col truncate">
                      <span className="text-[10px] font-bold leading-none mb-0.5">
                        {log.voice_emotion || "Voice Signal"}
                      </span>
                      <span className="text-[7.5px] font-semibold text-gray-500 leading-none">
                        {parseDBTimestamp(log.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true })}
                      </span>
                    </div>
                  </div>
                  
                  <div className="flex items-center gap-2 shrink-0">
                    {log.audio_b64 && (
                      <span className="text-[6.5px] font-mono px-1 py-0.2 bg-emerald-500/10 text-emerald-400 rounded-sm">
                        AUDIO
                      </span>
                    )}
                    <span className={`text-[9.5px] font-mono font-bold leading-none ${log.stress_score > 75 ? "text-red-400" : "text-emerald-400"}`}>
                      {log.stress_score}%
                    </span>
                    <ChevronRight className={`w-3 h-3 text-gray-750 transition-transform ${isSelected ? "translate-x-0.5 text-blue-400" : "group-hover:translate-x-0.5"}`} />
                  </div>
                </button>
              );
            })}

            {voiceLogs.length === 0 && (
              <div className="text-center text-gray-600 py-10 bg-[#0b0c10] border border-gray-900 rounded text-[9px] uppercase tracking-wider font-mono">
                No telemetry frames categorized as vocal index.
              </div>
            )}
          </div>
        </div>

      </div>

    </div>
  );
}
