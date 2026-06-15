import React, { useRef, useState, useEffect } from "react";
import { Camera, Mic, Send, StopCircle, PlayCircle, Eye, EyeOff, Activity, AlertTriangle, ShieldAlert, Search, RefreshCw, CameraOff, Lock, ExternalLink } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { computeImageHeuristics } from "../utils/heuristics";

interface MonitoringPanelProps {
  onDataCaptured: (imageData?: string, audioData?: string, text?: string, language?: string, clientHeuristics?: any) => void;
  isMonitoring: boolean;
  onToggleMonitoring: (state: boolean) => void;
  onSpeakingChange?: (isSpeaking: boolean) => void;
  analysisError?: string | null;
  triggerManualSync?: number;
  stream: MediaStream | null;
}

export default function MonitoringPanel({ onDataCaptured, isMonitoring, onToggleMonitoring, onSpeakingChange, analysisError, triggerManualSync, stream }: MonitoringPanelProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const lastHeuristicsRef = useRef<any>(null);
  const [textInput, setTextInput] = useState("");
  const [showPreview, setShowPreview] = useState(true);
  const [isDemoMode, setIsDemoMode] = useState(() => {
    if (typeof window !== "undefined") {
      return localStorage.getItem("demo_mode_active") === "true";
    }
    return false;
  });
  const [selectedDemoEmotion, setSelectedDemoEmotion] = useState(() => {
    if (typeof window !== "undefined") {
      return localStorage.getItem("forced_simulated_emotion") || "Neutral";
    }
    return "Neutral";
  });

  useEffect(() => {
    if (typeof window !== "undefined") {
      localStorage.setItem("demo_mode_active", isDemoMode ? "true" : "false");
      localStorage.setItem("forced_simulated_emotion", selectedDemoEmotion);
    }
  }, [isDemoMode, selectedDemoEmotion]);

  const [isSpeaking, setIsSpeaking] = useState(false);
  const [activeMimeType, setActiveMimeType] = useState<string>("Scanning...");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorType, setErrorType] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const analyzerRef = useRef<AnalyserNode | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const speechDetectedRef = useRef(false);

  useEffect(() => {
    if (videoRef.current && stream) {
      videoRef.current.srcObject = stream;
      setupVAD(stream);
    }
  }, [stream]);

  const [noiseFloor, setNoiseFloor] = useState(20);
  const [sensitivity, setSensitivity] = useState(1.5); // Multiplier for noise floor
  const noiseFloorRef = useRef(20);
  const isManualFloorRef = useRef(false);
  const isSpeakingRef = useRef(false);
  const silenceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const lastCaptureTimeRef = useRef<number>(0);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const setupVAD = (mediaStream: MediaStream) => {
    const audioTracks = mediaStream.getAudioTracks();
    if (audioTracks.length === 0) return;

    try {
      const AudioContextClass = (window.AudioContext || (window as any).webkitAudioContext);
      const audioContext = new AudioContextClass();
      const analyzer = audioContext.createAnalyser();
      // Higher FFT size for better visualization detail
      analyzer.fftSize = 1024;
      analyzer.smoothingTimeConstant = 0.6; // Less smoothing for faster response
      const source = audioContext.createMediaStreamSource(mediaStream);
      source.connect(analyzer);

      audioContextRef.current = audioContext;
      analyzerRef.current = analyzer;

      const dataArray = new Uint8Array(analyzer.frequencyBinCount);
      let noiseFloorSum = 0;
      let noiseFloorCount = 0;

      const drawAndCheck = () => {
        if (!analyzerRef.current || !audioContextRef.current) return;
        analyzerRef.current.getByteFrequencyData(dataArray);
        
        // --- VAD Logic ---
        let sum = 0;
        let speechWeightedSum = 0;
        // Focus on speech frequency range (approx 300Hz to 3400Hz)
        // For 44.1kHz, each bin is approx 43Hz. Bins 7 to 80 roughly cover speech.
        for (let i = 0; i < dataArray.length; i++) {
          sum += dataArray[i];
          if (i > 5 && i < 60) {
            speechWeightedSum += dataArray[i] * 1.5; // Favor speech frequencies
          }
        }
        const average = sum / dataArray.length;

        // Calibrate noise floor for first 2 seconds
        if (!isManualFloorRef.current && noiseFloorCount < 100) {
          noiseFloorSum += average;
          noiseFloorCount++;
          if (noiseFloorCount === 100) {
            const calculatedFloor = (noiseFloorSum / 100) + 2;
            noiseFloorRef.current = calculatedFloor;
            setNoiseFloor(calculatedFloor);
            console.log("Noise floor calibrated to:", calculatedFloor);
          }
        }

        const speakingThreshold = noiseFloorRef.current * sensitivity;
        const speaking = average > speakingThreshold; 
        
        if (isSpeakingRef.current !== speaking) {
          isSpeakingRef.current = speaking;
          setIsSpeaking(speaking);
          
          if (onSpeakingChange) {
            setTimeout(() => onSpeakingChange(speaking), 0);
          }
          
          if (speaking) {
            speechDetectedRef.current = true;
            if (silenceTimerRef.current) {
              clearTimeout(silenceTimerRef.current);
              silenceTimerRef.current = null;
            }
          } else {
            if (speechDetectedRef.current && !silenceTimerRef.current) {
              silenceTimerRef.current = setTimeout(() => {
                triggerCapture();
                silenceTimerRef.current = null;
              }, 1500); // More aggressive 1.5s silence trigger
            }
          }
        }

        // --- Visualization Logic ---
        if (canvasRef.current) {
          const canvas = canvasRef.current;
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            const barWidth = (canvas.width / (dataArray.length / 2));
            let x = 0;

            for (let i = 0; i < dataArray.length / 2; i++) {
              const barHeight = (dataArray[i] / 255) * canvas.height;
              const opacity = (dataArray[i] / 255);
              
              const hue = 160; // Emerald hue
              ctx.fillStyle = `hsla(${hue}, 70%, 50%, ${opacity + 0.1})`;
              ctx.fillRect(x, canvas.height - barHeight, barWidth - 1, barHeight);
              
              x += barWidth;
            }
          }
        }

        if (audioContextRef.current.state !== 'closed') {
          if (typeof document !== 'undefined' && document.visibilityState === "hidden") {
            // Under browser background tab throttling, requestAnimationFrame suspends completely (0Hz).
            // Fall back to a background low-CPU setTimeout loop to keep voice activity detection fully functional.
            setTimeout(drawAndCheck, 250);
          } else {
            requestAnimationFrame(drawAndCheck);
          }
        }
      };
      drawAndCheck();
    } catch (err) {
      console.warn("VAD Initialization failed:", err);
    }
  };

  const handleTogglePiP = async () => {
    if (!videoRef.current) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await videoRef.current.requestPictureInPicture();
      }
    } catch (err) {
      console.warn("Pop-out Stream (PiP) error or browser restriction:", err);
    }
  };

  const startMonitoring = async () => {
    setErrorMsg(null);
    setErrorType(null);
    onToggleMonitoring(true);
  };

  const stopMonitoring = () => {
    setErrorMsg(null);
    setErrorType(null);
    if (audioContextRef.current) {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    analyzerRef.current = null;
    setIsSpeaking(false);
    if (onSpeakingChange) onSpeakingChange(false);
    onToggleMonitoring(false);
  };

  const captureFrame = () => {
    if (videoRef.current && videoRef.current.videoWidth > 0) {
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 800 / Math.max(videoRef.current.videoWidth, videoRef.current.videoHeight));
      canvas.width = videoRef.current.videoWidth * scale;
      canvas.height = videoRef.current.videoHeight * scale;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
        try {
          const heuristics = computeImageHeuristics(canvas, ctx, lastHeuristicsRef.current);
          lastHeuristicsRef.current = heuristics;
        } catch (e) {
          console.warn("Client heuristics extraction error:", e);
        }
      }
      return canvas.toDataURL("image/jpeg", 0.8);
    }
    return undefined;
  };

  const recordAudioSnippet = (duration: number): Promise<string> => {
    return new Promise((resolve) => {
      if (!stream || !stream.active) return resolve("");

      const audioTracks = stream.getAudioTracks();
      if (audioTracks.length === 0) {
        console.warn("No audio tracks available for recording.");
        return resolve("");
      }

      try {
        const audioStream = new MediaStream(audioTracks);
        const mimeTypes = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4", "audio/aac", "audio/wav"];
        const mimeType = mimeTypes.find(type => MediaRecorder.isTypeSupported(type)) || "";
        setActiveMimeType(mimeType || "Default/Audio");
        
        const mediaRecorder = new MediaRecorder(audioStream, mimeType ? { mimeType } : undefined);
        const chunks: Blob[] = [];
        let speechInThisSnippet = false;

        // Monitor speech during this specific recording
        const speechCheckInterval = setInterval(() => {
          if (isSpeaking) speechInThisSnippet = true;
        }, 100);

        mediaRecorder.ondataavailable = (e) => {
          if (e.data.size > 0) chunks.push(e.data);
        };

        mediaRecorder.onstop = () => {
          clearInterval(speechCheckInterval);
          if (!speechInThisSnippet) {
            console.log("No speech detected during this 3s window, discarding...");
            return resolve("");
          }

          const blob = new Blob(chunks, { type: mimeType || "audio/wav" });
          const reader = new FileReader();
          reader.onloadend = () => resolve(reader.result as string);
          reader.readAsDataURL(blob);
        };

        mediaRecorder.onerror = (e) => {
          console.error("MediaRecorder Error:", e);
          clearInterval(speechCheckInterval);
          resolve("");
        };

        mediaRecorder.start();
        setTimeout(() => {
          if (mediaRecorder.state === "recording") {
            mediaRecorder.stop();
          }
        }, duration);
      } catch (err) {
        console.error("Critical MediaRecorder Failure:", err);
        resolve("");
      }
    });
  };

  const triggerCapture = async (isManual = false) => {
    if (isDemoMode) {
      console.log("Demo Mode Active: Generating simulated signals.");
      // In demo mode, we just trigger the capture with null data to signify a refresh
      onDataCaptured(captureFrame(), undefined, textInput || `MOCK_EMOTION:${selectedDemoEmotion}`, undefined, lastHeuristicsRef.current);
      if (textInput) setTextInput("");
      return;
    }

    const now = Date.now();
    // Responsive throttle allowing frequent, real-time syncs
    const throttleTime = isManual ? 1000 : 5000;
    if (now - lastCaptureTimeRef.current < throttleTime) {
      if (isManual) {
        console.warn("Manual override throttled. Wait a few seconds.");
      }
      return;
    }
    
    lastCaptureTimeRef.current = now;
    
    let audioData: string | undefined = undefined;
    if (speechDetectedRef.current) {
      console.log("Voice activity confirmed, capturing high-priority audio snippet...");
      audioData = await recordAudioSnippet(3000);
      speechDetectedRef.current = false; 
    }

    const frame = captureFrame();
    onDataCaptured(frame, audioData, textInput, undefined, lastHeuristicsRef.current);
    if (textInput) setTextInput(""); 
  };

  useEffect(() => {
    return () => {
      if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (triggerManualSync && triggerManualSync > 0) {
      triggerCapture(true);
    }
  }, [triggerManualSync]);

  return (
    <div className="bg-brand-panel rounded border border-gray-800 p-5 h-full flex flex-col">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
           <div className={`w-2 h-2 rounded-full ${isMonitoring ? "bg-emerald-500 shadow-[0_0_8px_#10b981]" : "bg-gray-700"}`}></div>
           <h2 className="text-[11px] font-bold text-gray-400 font-mono tracking-widest uppercase">
            Multimodal Stream
          </h2>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => setIsDemoMode(!isDemoMode)}
            className={`px-2 py-1 text-[9px] font-mono font-bold uppercase rounded border transition-all ${
              isDemoMode 
                ? "bg-amber-500/20 border-amber-500/50 text-amber-400" 
                : "bg-gray-800/40 border-gray-700 text-gray-500 hover:text-gray-300"
            }`}
            title="Toggle Presentation Demo Mode (Failsafe)"
          >
            {isDemoMode ? "DEMO ACTIVE" : "AI LIVE"}
          </button>
          {isMonitoring && (
            <button
              onClick={() => triggerCapture(true)}
              className="p-1.5 hover:bg-emerald-500/20 rounded text-emerald-400 transition-colors border border-emerald-500/20 cursor-pointer"
              title="Manual Sync"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          )}
          {isMonitoring && typeof document !== 'undefined' && document.pictureInPictureEnabled && (
            <button
              onClick={handleTogglePiP}
              className="p-1.5 hover:bg-emerald-500/20 rounded text-emerald-400 transition-colors border border-emerald-500/20 cursor-pointer"
              title="Pop-out Camera (PiP Mode)"
            >
              <ExternalLink className="w-4 h-4" />
            </button>
          )}
          <button
            onClick={() => setShowPreview(!showPreview)}
            className="p-1.5 hover:bg-gray-800 rounded text-gray-500 transition-colors"
          >
            {showPreview ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
          <button
            onClick={isMonitoring ? stopMonitoring : startMonitoring}
            className={`flex items-center gap-2 px-3 py-1 rounded text-[10px] font-bold uppercase transition-all ${
              isMonitoring 
              ? "bg-red-900/30 text-red-400 border border-red-500/30 hover:bg-red-900/50" 
              : "bg-emerald-500 text-black hover:bg-emerald-400 animate-pulse"
            }`}
          >
            {isMonitoring ? <StopCircle className="w-3.5 h-3.5" /> : <PlayCircle className="w-3.5 h-3.5" />}
            {isMonitoring ? "Terminal" : "Start Bio-Link"}
          </button>
        </div>
      </div>

      <AnimatePresence>
        {isDemoMode && (
          <motion.div 
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="border border-amber-500/20 bg-amber-500/5 mb-4 p-3 rounded text-[10px] space-y-2 overflow-hidden shrink-0"
          >
            <div className="flex items-center justify-between">
              <span className="font-mono text-[9px] font-bold text-amber-400 uppercase tracking-wider flex items-center gap-1">
                <Activity className="w-3 h-3" /> Biometric Test Generator
              </span>
              <span className="text-[8px] bg-amber-500/10 text-amber-400 px-1 rounded font-mono border border-amber-500/10">Active Simulated State</span>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {[
                { id: "Neutral", label: "Neutral", emoji: "😐", stress: "15%" },
                { id: "Stressed", label: "Stressed", emoji: "😰", stress: "90%" },
                { id: "Angry", label: "Angry", emoji: "😡", stress: "80%" },
                { id: "Sad", label: "Sad", emoji: "😢", stress: "65%" },
                { id: "Happy", label: "Happy", emoji: "😊", stress: "5%" },
                { id: "Confident", label: "Confident", emoji: "🌟", stress: "10%" },
                { id: "Surprise", label: "Surprise", emoji: "😲", stress: "40%" },
                { id: "Confused", label: "Confused", emoji: "🌀", stress: "50%" }
              ].map((emo) => {
                const active = selectedDemoEmotion === emo.id;
                return (
                  <button
                    key={emo.id}
                    onClick={() => {
                      setSelectedDemoEmotion(emo.id);
                      onDataCaptured(captureFrame(), undefined, `MOCK_EMOTION:${emo.id}`);
                    }}
                    className={`py-1 px-0.5 rounded flex flex-col items-center justify-center transition-all border font-mono text-[8.5px] cursor-pointer ${
                      active
                        ? "bg-amber-500 text-black border-amber-400 font-bold shadow-[0_0_6px_rgba(245,158,11,0.3)]"
                        : "bg-[#090b0e] hover:bg-[#12161c] border-gray-800 text-gray-400 hover:text-white"
                    }`}
                    title={`${emo.label} State (Stress Baseline: ${emo.stress})`}
                  >
                    <span className="text-xs mb-0.5">{emo.emoji}</span>
                    <span className="truncate w-full text-center leading-none">{emo.label}</span>
                  </button>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex-1 relative rounded border border-gray-800 overflow-hidden bg-black min-h-[200px]">
        {analysisError && (
          <motion.div 
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            className={`absolute top-0 left-0 right-0 z-20 backdrop-blur-md p-3 border-b flex items-start gap-4 ${
              analysisError.includes("NOMINAL") || analysisError.includes("STABILITY") || analysisError.includes("RECOVERY")
                ? "bg-emerald-500/90 border-emerald-400/50" 
                : analysisError.toLowerCase().includes("simulation")
                ? "bg-amber-500/90 border-amber-400/50" 
                : "bg-red-500/90 border-red-400/50"
            }`}
          >
            {analysisError.includes("STABILITY") || analysisError.includes("RECOVERY") ? (
              <ShieldAlert className="w-5 h-5 text-white shrink-0 mt-0.5" />
            ) : analysisError.toLowerCase().includes("simulation") ? (
              <Activity className="w-5 h-5 text-white shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-5 h-5 text-white shrink-0 mt-0.5" />
            )}
            <div className="flex-1">
              <h4 className="text-[10px] font-bold text-white uppercase tracking-widest mb-1">
                {analysisError.includes("RECOV") || analysisError.includes("SYNC") || analysisError.length > 60
                  ? "Neural_Synchronizer_Active" 
                  : analysisError.includes("INTERRUPT") || analysisError.includes("FAIL")
                  ? "AI Engine Fault" 
                  : "Signal_Status_Nominal"}
              </h4>
              <p className="text-[9px] text-white/90 font-mono leading-tight">
                {analysisError}
              </p>
            </div>
          </motion.div>
        )}
        <AnimatePresence>
          {errorMsg && (
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 z-50 flex flex-col items-center justify-center p-6 text-center space-y-6 bg-black/80 backdrop-blur-md"
            >
              <div className="relative">
                <motion.div
                  initial={{ scale: 0.8, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ type: "spring", damping: 12 }}
                  className="relative z-10 p-5 bg-red-500/10 rounded-full border border-red-500/20"
                >
                  {errorType === "NotAllowedError" ? (
                    <div className="relative">
                      <Lock className="w-10 h-10 text-red-500" />
                      <motion.div 
                        initial={{ pathLength: 0 }}
                        animate={{ pathLength: 1 }}
                        className="absolute inset-0 flex items-center justify-center"
                      >
                         <div className="w-12 h-0.5 bg-red-500/50 rotate-45 absolute" />
                      </motion.div>
                    </div>
                  ) : errorType === "NotFoundError" ? (
                    <motion.div
                      animate={{ 
                        x: [0, -5, 5, -5, 0],
                        rotate: [0, -10, 10, -10, 0]
                      }}
                      transition={{ duration: 2, repeat: Infinity }}
                    >
                      <Search className="w-10 h-10 text-orange-400" />
                    </motion.div>
                  ) : errorType === "NotReadableError" ? (
                    <motion.div
                      animate={{ opacity: [1, 0.4, 1] }}
                      transition={{ duration: 1.5, repeat: Infinity }}
                    >
                      <ShieldAlert className="w-10 h-10 text-red-400" />
                    </motion.div>
                  ) : (
                    <AlertTriangle className="w-10 h-10 text-red-500" />
                  )}
                </motion.div>
                
                {/* Visual pulses around icon */}
                <motion.div 
                  animate={{ scale: [1, 1.5], opacity: [0.3, 0] }}
                  transition={{ duration: 2, repeat: Infinity }}
                  className="absolute inset-0 bg-red-500/10 rounded-full"
                />
              </div>

              <div className="space-y-3 max-w-[280px]">
                <motion.h3 
                  initial={{ y: 10, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  transition={{ delay: 0.1 }}
                  className="text-[13px] font-mono font-bold text-red-400 uppercase tracking-[0.2em]"
                >
                  {errorType === "NotAllowedError" ? "Access Encrypted" : 
                   errorType === "NotFoundError" ? "Hardware Missing" :
                   errorType === "NotReadableError" ? "Hardware Locked" : "Signal Interrupt"}
                </motion.h3>
                
                <motion.p 
                  initial={{ y: 10, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  transition={{ delay: 0.2 }}
                  className="text-[10px] font-mono text-gray-400 leading-relaxed"
                >
                  {errorMsg}
                </motion.p>
              </div>

              <motion.button 
                initial={{ y: 10, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                transition={{ delay: 0.3 }}
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
                onClick={startMonitoring}
                className="group flex items-center gap-2 px-6 py-2.5 bg-red-900/30 border border-red-500/40 text-red-400 text-[10px] uppercase font-bold hover:bg-red-900/50 transition-all rounded-sm overflow-hidden relative"
              >
                <div className="absolute inset-0 w-0 group-hover:w-full bg-red-500/10 transition-all duration-300" />
                <RefreshCw className="w-3.5 h-3.5 group-hover:rotate-180 transition-transform duration-500" />
                <span className="relative z-10">Reinitialize sequence</span>
              </motion.button>
              
              <div className="flex gap-1 pt-2">
                {[...Array(3)].map((_, i) => (
                  <motion.div
                    key={i}
                    animate={{ opacity: [0.2, 1, 0.2] }}
                    transition={{ duration: 1, delay: i * 0.2, repeat: Infinity }}
                    className="w-1 h-1 bg-red-500/30 rounded-full"
                  />
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {!errorMsg && !isMonitoring && (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-gray-600 p-8 text-center font-mono">
            <motion.div
              animate={{ y: [0, -4, 0] }}
              transition={{ duration: 3, repeat: Infinity, ease: "easeInOut" }}
            >
              <CameraOff className="w-10 h-10 mb-4 opacity-10" />
            </motion.div>
            <p className="text-[10px] uppercase tracking-widest opacity-40 max-w-[200px]">Waiting for Bio-Link connection signal...</p>
          </div>
        )}
        
        <video
          ref={videoRef}
          autoPlay
          muted
          playsInline
          onLoadedMetadata={(e) => {
            const video = e.currentTarget;
            video.play().catch(console.error);
          }}
          className={`w-full h-full object-cover transform scale-x-[-1] transition-opacity duration-500 ${isMonitoring && showPreview ? "opacity-100" : "opacity-0 invisible"}`}
        />

        {isMonitoring && (
          <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
             <div className="relative w-40 h-40 border border-emerald-500/20 rounded-full flex items-center justify-center">
                <div className="absolute inset-0 animate-[pulse_2s_infinite] border-2 border-emerald-500/10 rounded-full scale-110"></div>
                {!showPreview && (
                  <div className="flex flex-col items-center gap-2">
                    <Activity className="w-6 h-6 text-emerald-500/50 animate-pulse" />
                    <span className="text-[8px] font-mono text-emerald-400 uppercase tracking-widest">Active Analysis</span>
                  </div>
                )}
             </div>
             
             <div className="absolute top-4 left-4 flex flex-col gap-2 pointer-events-auto">
                <div className="flex items-end gap-0.5 h-10 w-32 relative bg-emerald-500/5 rounded border border-emerald-500/10 overflow-hidden">
                   <canvas 
                    ref={canvasRef} 
                    width={128} 
                    height={40} 
                    className="w-full h-full"
                   />
                </div>
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between w-32">
                    <span className={`text-[8px] font-mono uppercase transition-colors duration-300 ${isSpeaking ? "text-emerald-400" : "text-gray-500"}`}>
                      {isSpeaking ? "Voice_Activity" : "Flux_Idle"}
                    </span>
                    <div className="flex gap-1">
                       <div className={`w-1 h-1 rounded-full ${isSpeaking ? "bg-emerald-500 animate-pulse" : "bg-gray-800"}`} />
                    </div>
                  </div>
                  
                  {/* Sensitivity Control */}
                  <div className="flex flex-col gap-0.5 w-32">
                    <div className="flex justify-between text-[6px] text-gray-500 uppercase font-mono">
                      <span>Gain</span>
                      <span>{sensitivity.toFixed(1)}x</span>
                    </div>
                    <input 
                      type="range" 
                      min="1.0" 
                      max="3.0" 
                      step="0.1" 
                      value={sensitivity}
                      onChange={(e) => setSensitivity(parseFloat(e.target.value))}
                      className="w-full h-1 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-emerald-500"
                    />
                  </div>

                  {/* Noise Floor Control */}
                  <div className="flex flex-col gap-0.5 w-32">
                    <div className="flex justify-between text-[6px] text-gray-500 uppercase font-mono font-bold text-[#10b981]">
                      <span>VAD Floor</span>
                      <span>{Math.round(noiseFloor)}</span>
                    </div>
                    <input 
                      type="range" 
                      min="1" 
                      max="100" 
                      step="1" 
                      value={Math.round(noiseFloor)}
                      onChange={(e) => {
                        const val = parseInt(e.target.value);
                        setNoiseFloor(val);
                        isManualFloorRef.current = true;
                        noiseFloorRef.current = val;
                      }}
                      className="w-full h-1 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-emerald-500"
                    />
                  </div>

                  {isSpeaking && (
                    <motion.span 
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      className="text-[7px] font-mono text-blue-400/80 uppercase tracking-tighter"
                    >
                      MFCC_Extracting...
                    </motion.span>
                  )}
                  <span className="text-[7px] font-mono text-gray-600 uppercase tracking-tighter overflow-hidden text-ellipsis whitespace-nowrap max-w-[120px]">
                    Codec: {activeMimeType}
                  </span>
                </div>
             </div>

             <div className="absolute bottom-4 right-4 text-right">
                <span className="text-[8px] font-mono text-emerald-400/60 uppercase block">Landmarks_Detected</span>
                <span className="text-[8px] font-mono text-gray-600 uppercase">V2.4.0_Stable</span>
             </div>
          </div>
        )}
      </div>

      <div className="mt-4 space-y-4">
        {isMonitoring && (
          <div className="p-2 border border-emerald-500/10 bg-emerald-500/5 rounded">
            <p className="text-[8px] font-mono text-emerald-400/80 leading-relaxed uppercase">
              AI Security protocol active: Recording voice signals, extracting MFCC features, detecting cognitive-emotional vectors, and calculating stress indices. Real-time alerts will trigger if safety thresholds are breached.
            </p>
          </div>
        )}
        <div className="relative">
          <input
            type="text"
            value={textInput}
            onChange={(e) => setTextInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && triggerCapture(true)}
            placeholder="FEED ANALYTIC TEXT INPUT..."
            className="w-full px-3 py-2 bg-black border border-gray-800 rounded font-mono text-[11px] text-emerald-400 focus:border-emerald-500/50 focus:outline-none pr-10 transition-all placeholder:text-gray-700"
          />
          <button 
            onClick={() => triggerCapture(true)}
            className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-gray-600 hover:text-emerald-400 transition-colors"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
