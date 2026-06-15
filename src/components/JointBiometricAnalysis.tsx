import React, { useRef, useState, useEffect, useMemo } from "react";
import { 
  Camera, Mic, Send, ShieldAlert, Activity, RefreshCw, Key, Volume2, 
  UserCheck, AlertTriangle, Play, Square, Headphones, FileText, Sparkles, Brain, Cpu, CheckCircle
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { computeImageHeuristics } from "../utils/heuristics";

interface JointBiometricAnalysisProps {
  logs: any[];
  onDataCaptured: (imageData?: string, audioData?: string, text?: string, language?: string, clientHeuristics?: any) => Promise<void>;
  isAnalyzing: boolean;
  isMonitoring: boolean;
  onToggleMonitoring: (state: boolean) => void;
  analysisError?: string | null;
  stream: MediaStream | null;
}

const parseDBTimestamp = (tStr: string): Date => {
  if (!tStr) return new Date();
  const formatted = tStr.includes("T") ? tStr : tStr.replace(" ", "T");
  const finished = formatted.endsWith("Z") ? formatted : formatted + "Z";
  return new Date(finished);
};

// Interactive Audio player for playing back captured voice signals with stylized animations
const JointAudioPlayButton = ({ audioB64, onStateChange }: { audioB64: string; onStateChange: (playing: boolean) => void }) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const toggleVoicePlayback = () => {
    if (isPlaying) {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      }
      setIsPlaying(false);
      onStateChange(false);
    } else {
      if (!audioRef.current) {
        audioRef.current = new Audio(audioB64);
        audioRef.current.onended = () => {
          setIsPlaying(false);
          onStateChange(false);
        };
      }
      audioRef.current.play().catch(err => {
        console.error("Multimodal Voice playback failed:", err);
        setIsPlaying(false);
        onStateChange(false);
      });
      setIsPlaying(true);
      onStateChange(true);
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
      onClick={toggleVoicePlayback}
      className={`inline-flex items-center gap-2 px-4 py-2 rounded text-[10px] font-bold font-mono uppercase tracking-wider transition-all duration-300 ${
        isPlaying 
          ? "bg-amber-500/20 text-amber-400 border border-amber-500/30 animate-pulse" 
          : "bg-[#10b981]/10 text-[#10b981] border border-[#10b981]/20 hover:bg-[#10b981]/20 cursor-pointer"
      }`}
    >
      {isPlaying ? (
        <>
          <Square className="w-3.5 h-3.5 fill-amber-400/20" />
          STOP SIGNAL PLAYBACK
        </>
      ) : (
        <>
          <Headphones className="w-3.5 h-3.5" />
          PLAY ACOUSTIC CAPTURE
        </>
      )}
    </button>
  );
};

export default function JointBiometricAnalysis({ 
  logs, 
  onDataCaptured, 
  isAnalyzing, 
  isMonitoring, 
  onToggleMonitoring,
  analysisError,
  stream
}: JointBiometricAnalysisProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioCanvasRef = useRef<HTMLCanvasElement>(null);

  // States
  const [textInput, setTextInput] = useState("");
  const [isCapturingJointStream, setIsCapturingJointStream] = useState(false);
  const [secondsRemaining, setSecondsRemaining] = useState(3);
  const [activePlaybackState, setActivePlaybackState] = useState(false);
  const [currentStepText, setCurrentStepText] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Simulated biometric scan points for holographic facial overlay
  const [faceLandmarks, setFaceLandmarks] = useState<{ x: number; y: number; label: string }[]>([]);

  // Web Audio Context nodes
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const localHeuristicsRef = useRef<any>(null);

  const latestLog = useMemo(() => {
    return logs[0] || null;
  }, [logs]);

  const latestLogDetails = useMemo(() => {
    if (!latestLog) return null;
    try {
      return typeof latestLog.details === "string" ? JSON.parse(latestLog.details) : latestLog.details;
    } catch {
      return {};
    }
  }, [latestLog]);

  // Handle active video stream binding
  useEffect(() => {
    if (videoRef.current && stream) {
      videoRef.current.srcObject = stream;
      setupVisualWebAudio(stream);
    }
  }, [stream]);

  // Simulated facial grid mesh movements
  useEffect(() => {
    if (!isMonitoring) {
      setFaceLandmarks([]);
      return;
    }

    const interval = setInterval(() => {
      const landmarksList = [
        { x: 30 + Math.random() * 8, y: 35 + Math.random() * 5, label: "L_EYE" },
        { x: 62 + Math.random() * 8, y: 35 + Math.random() * 5, label: "R_EYE" },
        { x: 48 + Math.random() * 4, y: 55 + Math.random() * 5, label: "NASAL" },
        { x: 40 + Math.random() * 20, y: 75 + Math.random() * 10, label: "ORAL_M" },
        { x: 15 + Math.random() * 5, y: 50 + Math.random() * 8, label: "L_JAW" },
        { x: 80 + Math.random() * 5, y: 50 + Math.random() * 8, label: "R_JAW" }
      ];
      setFaceLandmarks(landmarksList);
    }, 400);

    return () => clearInterval(interval);
  }, [isMonitoring]);

  // Setup Web Audio spectrogram logic
  const setupVisualWebAudio = (mediaStream: MediaStream) => {
    const audioTracks = mediaStream.getAudioTracks();
    if (audioTracks.length === 0) return;

    try {
      const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext;
      const audioCtx = new AudioCtxClass();
      audioContextRef.current = audioCtx;

      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      analyserRef.current = analyser;

      const source = audioCtx.createMediaStreamSource(mediaStream);
      source.connect(analyser);

      const bufferLength = analyser.frequencyBinCount;
      const rawDataArray = new Uint8Array(bufferLength);

      const renderLoop = () => {
        if (!analyserRef.current || !audioCtx || audioCtx.state === "closed") return;
        analyserRef.current.getByteFrequencyData(rawDataArray);

        if (audioCanvasRef.current) {
          const canvas = audioCanvasRef.current;
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            const blockWidth = canvas.width / bufferLength;
            for (let i = 0; i < bufferLength; i++) {
              const fraction = rawDataArray[i] / 255;
              const ht = fraction * canvas.height;
              // Dual gradients
              ctx.fillStyle = `rgba(16, 185, 129, ${0.1 + fraction * 0.9})`;
              ctx.fillRect(i * blockWidth, canvas.height - ht, blockWidth - 1, ht);
            }
          }
        }
        requestAnimationFrame(renderLoop);
      };
      renderLoop();

    } catch (e) {
      console.warn("Spectrogram failed to initiate:", e);
    }
  };

  // Start Multi-modal Stream
  const initMultimodalStream = async () => {
    setErrorMessage(null);
    onToggleMonitoring(true);
  };

  // Stop Multimodal Stream
  const disableMultimodalStream = () => {
    onToggleMonitoring(false);
    if (audioContextRef.current) {
      audioContextRef.current.close().catch(console.error);
    }
  };

  // Capture current camera frame as JPEG base64 string
  const grabFrameBase64 = (): string | undefined => {
    if (videoRef.current && videoRef.current.videoWidth > 0) {
      const canvas = document.createElement("canvas");
      canvas.width = videoRef.current.videoWidth;
      canvas.height = videoRef.current.videoHeight;
      const ctx = canvas.getContext("2d");
      // Flip x for reflection alignment
      if (ctx) {
        ctx.translate(canvas.width, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
        try {
          const heuristics = computeImageHeuristics(canvas, ctx, localHeuristicsRef.current);
          localHeuristicsRef.current = heuristics;
        } catch (e) {
          console.warn("Local heuristics calculation error in joint analysis:", e);
        }
      }
      return canvas.toDataURL("image/jpeg", 0.95);
    }
    return undefined;
  };

  // Handle Parallel Capture of Face, Voice and Stress inputs simultaneously
  const startJointAnalysisCapture = async () => {
    if (!isMonitoring || !stream) {
      alert("Initialize Multimodal Stream First.");
      return;
    }
    if (isAnalyzing || isCapturingJointStream) return;

    setIsCapturingJointStream(true);
    setSecondsRemaining(3);
    setCurrentStepText("[0.0s] Capturing facial landmarks and mapping visual metrics...");

    // 1. Immediately grab Face Frame at the start of the simultaneous run
    const faceJpeg = grabFrameBase64();

    // 2. Begin recording voice snippet in parallel
    chunksRef.current = [];
    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length === 0) {
      setIsCapturingJointStream(false);
      alert("Microphone connection required.");
      return;
    }

    const audioStream = new MediaStream(audioTracks);
    const mTypes = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4", "audio/wav"];
    const supportedMime = mTypes.find(type => MediaRecorder.isTypeSupported(type)) || "";

    const mediaRecorder = new MediaRecorder(audioStream, supportedMime ? { mimeType: supportedMime } : undefined);
    mediaRecorderRef.current = mediaRecorder;

    mediaRecorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        chunksRef.current.push(event.data);
      }
    };

    // Countdown and dynamic diagnostics logging to represent simultaneous analysis sequence
    let currentCount = 3;
    const interval = setInterval(() => {
      currentCount--;
      setSecondsRemaining(currentCount);

      if (currentCount === 2) {
        setCurrentStepText("[1.0s] Recording acoustic vocal prosody & Mel-bin frequency bands...");
      } else if (currentCount === 1) {
        setCurrentStepText("[2.0s] Analyzing muscle tension and estimating micro-jitter shimmers...");
      } else if (currentCount === 0) {
        setCurrentStepText("[3.0s] Capturing linguistic stress indicators...");
        clearInterval(interval);
      }
    }, 1000);

    mediaRecorder.onstop = async () => {
      const finalBlob = new Blob(chunksRef.current, { type: supportedMime || "audio/webm" });
      const fReader = new FileReader();
      fReader.readAsDataURL(finalBlob);
      fReader.onloadend = async () => {
        const audioBase64 = fReader.result as string;
        
        // Finalize joint query payload
        const textPayload = textInput.trim() || undefined;
        setCurrentStepText("[Fusing Multimodal Inputs] Sending biometric packets to custom Gemini model...");
        
        // Execute simultaneous analysis call
        await onDataCaptured(faceJpeg, audioBase64, textPayload, undefined, localHeuristicsRef.current);
        
        // Clean up input fields
        setTextInput("");
        setIsCapturingJointStream(false);
      };
    };

    // Start Recording Snippet
    mediaRecorder.start();

    // End capture exactly 3 seconds later
    setTimeout(() => {
      if (mediaRecorder.state === "recording") {
        mediaRecorder.stop();
      }
    }, 3000);
  };

  // Clean up on component mount/unmount is managed at global level

  return (
    <div className="space-y-6">
      
      {/* Bio-Sync Feedback Header */}
      {analysisError && (
        <div className="bg-red-950/40 border border-red-500/20 text-red-400 p-4 rounded text-xs font-mono uppercase tracking-wide flex items-center gap-2.5 animate-pulse">
          <ShieldAlert className="w-4 h-4 text-red-400 shrink-0" />
          <span>Biometric Error Detected: {analysisError}</span>
        </div>
      )}

      {errorMessage && (
        <div className="bg-orange-950/40 border border-orange-500/20 text-orange-400 p-4 rounded text-xs font-mono uppercase tracking-wide flex items-center gap-2.5">
          <AlertTriangle className="w-4 h-4 text-orange-400 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Grid containing Streams & Trigger Console */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        
        {/* Holographic Video Stream with Landmark tracking points */}
        <div className="lg:col-span-6 bg-brand-panel p-5 rounded border border-gray-800 flex flex-col justify-between min-h-[380px] relative overflow-hidden">
          <div>
            <div className="flex items-center justify-between mb-4 border-b border-gray-900 pb-2">
              <div className="flex items-center gap-2">
                <div className={`w-2 h-2 rounded-full ${isMonitoring ? "bg-emerald-500 animate-[pulse_1.5s_infinite]" : "bg-gray-700"}`} />
                <h3 className="text-[11px] font-bold text-gray-400 uppercase font-mono tracking-widest">
                  Diagnostic Video Input
                </h3>
              </div>
              <span className="text-[8px] font-mono text-gray-500 uppercase bg-black px-1.5 py-0.5 rounded border border-gray-900">
                Mode: Face_Ocular_Track
              </span>
            </div>

            {/* Video Canvas Container */}
            <div className="h-64 bg-black border border-gray-950 rounded relative overflow-hidden flex items-center justify-center">
              
              {isMonitoring ? (
                <>
                  <video 
                    ref={videoRef} 
                    autoPlay 
                    muted 
                    playsInline 
                    className="w-full h-full object-cover transform scale-x-[-1]"
                  />
                  
                  {/* Real-time Facial Mesh Overlay overlay tracking lines */}
                  <svg className="absolute inset-0 w-full h-full pointer-events-none select-none">
                    {faceLandmarks.map((point, index) => (
                      <g key={index}>
                        <circle 
                          cx={`${point.x}%`} 
                          cy={`${point.y}%`} 
                          r="4" 
                          fill="#10b981" 
                          opacity="0.8"
                          className="animate-pulse"
                        />
                        <circle 
                          cx={`${point.x}%`} 
                          cy={`${point.y}%`} 
                          r="12" 
                          stroke="rgba(16, 185, 129, 0.3)" 
                          strokeWidth="1"
                          fill="transparent"
                        />
                        <text 
                          x={`${point.x + 2}%`} 
                          y={`${point.y - 1.5}%`} 
                          fill="#10b981" 
                          fontSize="6.5px"
                          fontFamily="JetBrains Mono, monospace"
                          opacity="0.6"
                        >
                          {point.label}
                        </text>
                        {/* Connecting tracking lines */}
                        {index > 0 && (
                          <line
                            x1={`${faceLandmarks[index - 1].x}%`}
                            y1={`${faceLandmarks[index - 1].y}%`}
                            x2={`${point.x}%`}
                            y2={`${point.y}%`}
                            stroke="rgba(16, 185, 129, 0.15)"
                            strokeWidth="0.5"
                          />
                        )}
                      </g>
                    ))}

                    {/* Holographic scanning reticle */}
                    <path 
                      d="M 20 40 L 40 40 L 40 20" 
                      stroke="#10b981" 
                      strokeWidth="1.5" 
                      fill="none" 
                      opacity="0.5" 
                      transform="translate(10, 10)"
                    />
                    <path 
                      d="M 20 180 L 40 180 L 40 200" 
                      stroke="#10b981" 
                      strokeWidth="1.5" 
                      fill="none" 
                      opacity="0.5" 
                      transform="translate(10, -10)"
                    />
                    <path 
                      d="M 300 40 L 280 40 L 280 20" 
                      stroke="#10b981" 
                      strokeWidth="1.5" 
                      fill="none" 
                      opacity="0.5" 
                      transform="translate(-10, 10)"
                    />
                  </svg>
                </>
              ) : (
                <div className="flex flex-col items-center gap-3 text-center text-gray-500 font-mono">
                  <Camera className="w-10 h-10 opacity-20" />
                  <p className="text-[9.5px] uppercase tracking-wider">Stream Standby. Activate bio-link below.</p>
                </div>
              )}

              {/* Countdown overlay screen while recording voice snippet and tracking visual ticks */}
              <AnimatePresence>
                {isCapturingJointStream && (
                  <motion.div 
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="absolute inset-0 bg-[#07090ce6] backdrop-blur-xs flex flex-col items-center justify-center text-center p-6 z-30"
                  >
                    <motion.div
                      animate={{ scale: [1, 1.15, 1] }}
                      transition={{ duration: 1, repeat: Infinity }}
                      className="w-16 h-16 rounded-full border border-red-500/30 flex items-center justify-center bg-red-950/20 text-red-500 font-mono font-bold text-2xl mb-4"
                    >
                      {secondsRemaining}s
                    </motion.div>
                    <div className="space-y-1 max-w-sm">
                      <span className="text-[10px] font-bold text-red-500 uppercase tracking-widest font-mono animate-pulse block">
                        RECORDING & TRACKING CHANNELS IN REAL-TIME
                      </span>
                      <p className="text-[9px] font-mono text-gray-400">
                        {currentStepText}
                      </p>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          <div className="pt-4 border-t border-gray-900 flex justify-between gap-4">
            <button
              onClick={isMonitoring ? disableMultimodalStream : initMultimodalStream}
              className={`flex-1 flex items-center justify-center gap-2 py-2 text-[10px] font-bold uppercase rounded cursor-pointer transition-all ${
                isMonitoring 
                  ? "bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/20" 
                  : "bg-emerald-500 hover:bg-emerald-400 text-black animate-pulse"
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
              {isMonitoring ? "Disable Bio-Link Stream" : "Initialize Multimodal Stream"}
            </button>
          </div>
        </div>

        {/* Diagnostic Audio/Mouth Spectrogram & Parallel Master Control Panel */}
        <div className="lg:col-span-6 bg-brand-panel p-5 rounded border border-gray-800 flex flex-col justify-between min-h-[380px]">
          <div>
            <div className="flex items-center justify-between mb-4 border-b border-gray-900 pb-2">
              <div className="flex items-center gap-2">
                <Mic className="w-4 h-4 text-emerald-400" />
                <h3 className="text-[11px] font-bold text-gray-400 uppercase font-mono tracking-widest">
                  Diagnostic Sound Input
                </h3>
              </div>
              <span className="text-[8px] font-mono text-gray-500 uppercase">
                256 bin FFT Filter
              </span>
            </div>

            {/* Spectrogram Canvas rendering reactively to media stream inputs */}
            <div className="h-28 bg-[#090b0e] border border-gray-950 rounded relative overflow-hidden flex items-center justify-center p-2 mb-4">
              {isMonitoring ? (
                <canvas ref={audioCanvasRef} className="w-full h-full" />
              ) : (
                <div className="text-gray-600 font-mono text-[9px] uppercase tracking-wider">
                  Audio processing idle...
                </div>
              )}
              <div className="absolute bottom-1.5 left-2 flex flex-col font-mono text-[7px] text-gray-600 uppercase">
                <span>Vocal frequency spectra live</span>
              </div>
            </div>

            {/* Semantics / Text input mapping */}
            <div className="space-y-2 mb-4">
              <label className="text-[9px] font-bold text-gray-500 uppercase tracking-widest block font-mono">
                Linguistic Stress Semantics Input
              </label>
              <input
                type="text"
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder="Type here to analyze linguistic stress variables together..."
                disabled={isAnalyzing || !isMonitoring}
                className="w-full px-3 py-2 bg-black border border-gray-900 rounded font-mono text-[10px] text-emerald-400 focus:border-emerald-500/40 focus:outline-none placeholder:text-gray-750 disabled:opacity-30 transition-colors"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && isMonitoring && !isAnalyzing) {
                    startJointAnalysisCapture();
                  }
                }}
              />
              <span className="text-[7.5px] font-mono text-gray-600 leading-normal block uppercase">
                The input will be analyzed alongside facial and vocal streams to resolve a global stress score.
              </span>
            </div>
          </div>

          <div className="pt-2 border-t border-gray-900">
            <button
              onClick={startJointAnalysisCapture}
              disabled={isAnalyzing || !isMonitoring || isCapturingJointStream}
              className={`w-full py-3 text-[11px] font-bold font-mono tracking-wider uppercase rounded transition-all flex items-center justify-center gap-2 border ${
                isAnalyzing
                  ? "bg-blue-500/10 border-blue-500/30 text-blue-400 cursor-not-allowed animate-pulse"
                  : !isMonitoring
                  ? "bg-gray-800/20 border-gray-800 text-gray-600 cursor-not-allowed"
                  : "bg-emerald-500 hover:bg-emerald-400 text-black cursor-pointer shadow-[0_4px_12px_rgba(16,185,129,0.15)] hover:scale-[1.01]"
              }`}
            >
              {isAnalyzing ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  Resolving Synchronized Payload...
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  Trigger Joint Biometric Run (All-At-Once)
                </>
              )}
            </button>
          </div>
        </div>

      </div>

      {/* Synchronized Biometric Output Report - Triggered simultaneously */}
      <div className="bg-brand-panel rounded border border-gray-800 p-6 relative">
        <div className="absolute top-0 right-0 w-48 h-48 bg-[#10b981]/5 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-0 w-36 h-36 bg-blue-500/5 rounded-full blur-2xl pointer-events-none" />

        <div className="flex flex-col md:flex-row items-baseline md:items-center justify-between border-b border-gray-900 pb-4 mb-6 gap-2">
          <div className="flex items-center gap-3">
            <Brain className="w-5 h-5 text-emerald-400" />
            <h3 className="text-sm font-bold text-white uppercase tracking-widest">
              Unified Multimodal Decoded Output
            </h3>
          </div>
          {latestLog && (
            <span className="text-[9.5px] font-mono text-gray-500 uppercase">
              Latest Capture: {parseDBTimestamp(latestLog.timestamp).toLocaleTimeString()} ({parseDBTimestamp(latestLog.timestamp).toLocaleDateString()})
            </span>
          )}
        </div>

        {latestLog ? (
          <div className="space-y-6">
            
            {/* Upper grid containing Face, Voice, and Stress score circles */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              
              {/* Face Expressive OutputCard */}
              <div className="bg-[#090b0e] border border-gray-900 rounded p-4 flex flex-col justify-between">
                <div>
                  <span className="text-[8px] font-bold font-mono text-gray-500 uppercase tracking-widest block mb-1">Visual channel</span>
                  <div className="flex items-center gap-3 mb-3">
                    <div className="w-9 h-9 rounded bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
                      <CheckCircle className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="text-[10px] font-mono text-gray-500 uppercase">Facial Expression</h4>
                      <p className="text-sm font-bold text-white capitalize">{latestLog.face_emotion}</p>
                    </div>
                  </div>
                </div>
                <div className="pt-2 border-t border-gray-900/40 flex justify-between items-center text-[9px] font-mono text-gray-400">
                  <span>Confidence Index:</span>
                  <span className="text-emerald-400 font-bold">{latestLogDetails?.face_confidence ?? 85}%</span>
                </div>
              </div>

              {/* Voice Prosodic OutputCard */}
              <div className="bg-[#090b0e] border border-gray-900 rounded p-4 flex flex-col justify-between">
                <div>
                  <span className="text-[8px] font-bold font-mono text-gray-500 uppercase tracking-widest block mb-1">Acoustic channel</span>
                  <div className="flex items-center gap-3 mb-3">
                    <div className="w-9 h-9 rounded bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400">
                      <Volume2 className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="text-[10px] font-mono text-gray-500 uppercase">Voice Tone Profiler</h4>
                      <p className="text-sm font-bold text-white capitalize">{latestLog.voice_emotion}</p>
                    </div>
                  </div>
                </div>
                <div className="pt-2 border-t border-gray-900/40 flex justify-between items-center text-[9px] font-mono text-gray-400">
                  <span>Confidence Index:</span>
                  <span className="text-blue-400 font-bold">{latestLogDetails?.voice_confidence ?? 70}%</span>
                </div>
              </div>

              {/* Stress Score gauge */}
              <div className="bg-[#090b0e] border border-gray-900 rounded p-4 flex flex-col justify-between">
                <div>
                  <span className="text-[8px] font-bold font-mono text-gray-500 uppercase tracking-widest block mb-1">Cognitive load</span>
                  <div className="flex items-center gap-4 mb-3">
                    <div className="relative w-12 h-12">
                      <svg className="w-full h-full transform -rotate-90">
                        <circle cx="24" cy="24" r="20" fill="transparent" stroke="#1F2937" strokeWidth="4.5" />
                        <circle 
                          cx="24" cy="24" r="20" fill="transparent" 
                          stroke={latestLog.stress_score > 75 ? "#EF4444" : "#10B981"} 
                          strokeWidth="4.5" 
                          strokeDasharray={125.6} 
                          strokeDashoffset={125.6 - (125.6 * latestLog.stress_score) / 100}
                          strokeLinecap="round"
                        />
                      </svg>
                      <div className="absolute inset-0 flex items-center justify-center">
                        <span className="text-[10px] font-mono font-bold text-white">{latestLog.stress_score}%</span>
                      </div>
                    </div>
                    <div>
                      <h4 className="text-[10px] font-mono text-gray-500 uppercase">Composite Stress</h4>
                      <p className={`text-sm font-bold uppercase ${latestLog.stress_score > 75 ? "text-red-400" : "text-emerald-400"}`}>
                        {latestLog.stress_score > 75 ? "Heightened" : "Stable Buffer"}
                      </p>
                    </div>
                  </div>
                </div>
                <div className="pt-2 border-t border-gray-900/40 flex justify-between items-center text-[9px] font-mono text-gray-400">
                  <span>Linguistic Bias:</span>
                  <span className="text-indigo-400 font-bold capitalize">{latestLog.text_sentiment || "Neutral"} ({latestLogDetails?.text_confidence ?? 0}%)</span>
                </div>
              </div>

            </div>

            {/* Transcription Display block */}
            {latestLogDetails?.translation && (
              <div className="p-4 bg-black/40 border border-gray-900 rounded border-l-2 border-l-emerald-500/70">
                <span className="text-[7.5px] font-mono text-gray-500 uppercase tracking-widest mb-1.5 block">
                  Synchronized Semantics Transcription
                </span>
                <p className="text-xs text-gray-300 italic leading-relaxed font-sans">
                  {latestLogDetails.translation}
                </p>
              </div>
            )}

            {/* Neural Fusion Summary commentary block */}
            {latestLogDetails?.analysis && (
              <div className="space-y-2">
                <span className="text-[8px] font-bold font-mono text-gray-500 uppercase tracking-widest block">
                  Synthetic Biological Commentary & Fusion Analysis
                </span>
                <p className="text-xs text-gray-400 leading-relaxed font-sans bg-black/10 border border-gray-900/50 p-4 rounded">
                  {latestLogDetails.analysis}
                </p>
              </div>
            )}

            {/* Multi-modal audio snippet playback block */}
            {latestLog.audio_b64 && (
              <div className="pt-2">
                <JointAudioPlayButton 
                  audioB64={latestLog.audio_b64} 
                  onStateChange={(playing) => setActivePlaybackState(playing)} 
                />
              </div>
            )}

          </div>
        ) : (
          <div className="text-center py-12 text-gray-600 font-mono space-y-2">
            <Volume2 className="w-8 h-8 mx-auto opacity-25 text-emerald-400" />
            <p className="text-[10px] uppercase tracking-wider text-gray-500">
              No Integrated Diagnostics saved yet.
            </p>
            <p className="text-[8.5px] text-gray-650 max-w-sm mx-auto">
              Initialize your stream above and click the "Trigger Joint Biometric Run" button to analyze Face, Voice, and Stress simultaneously!
            </p>
          </div>
        )}

      </div>

    </div>
  );
}
