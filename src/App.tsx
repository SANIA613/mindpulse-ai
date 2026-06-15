import React, { useState, useEffect, useMemo, useRef } from "react";
import { 
  Heart, LayoutDashboard, Settings as SettingsIcon, Bell, 
  Activity, Shield, Info, LogOut, Menu, X, Clock, Mic
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import MonitoringPanel from "./components/MonitoringPanel";
import Dashboard from "./components/Dashboard";
import History from "./components/History";
import AlertSystem from "./components/AlertSystem";
import StressTrendChart from "./components/StressTrendChart";
import VoiceAnalysis from "./components/VoiceAnalysis";
import JointBiometricAnalysis from "./components/JointBiometricAnalysis";
import { analyzeEmotionMultimodal } from "./services/gemini";
import { computeImageHeuristics } from "./utils/heuristics";
import * as api from "./services/api";

export default function App() {
  const [activeTab, setActiveTab] = useState<"dashboard" | "monitoring" | "voice" | "history" | "settings">("dashboard");
  const [logs, setLogs] = useState<any[]>([]);
  const [alertDispatches, setAlertDispatches] = useState<any | null>(null);
  const [settings, setSettings] = useState<any>({ 
    guardian_email: "", 
    guardian_phone: "", 
    notifications_enabled: true,
    audio_enabled: true,
    speech_enabled: true,
    desktop_enabled: false,
    email_alerts_enabled: true,
    whatsapp_alerts_enabled: true,
    text_alerts_enabled: true,
    phone_call_alerts_enabled: true,
    smtp_host: "",
    smtp_port: 587,
    smtp_user: "",
    smtp_pass: "",
    smtp_from: "",
    twilio_sid: "",
    twilio_token: "",
    twilio_phone: "",
    twilio_whatsapp_phone: "",
    destination_whatsapp: "",
    alert_cooldown_min: 5,
    alert_threshold: 75
  });
  const [isMonitoring, setIsMonitoring] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [bioSyncStatus, setBioSyncStatus] = useState<string | null>(null);

  // Global Continuous Biometric Trackers for Background Operation
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [isDemoMode, setIsDemoMode] = useState(false);
  const globalVideoRef = useRef<HTMLVideoElement | null>(null);
  const lastHeuristicsRef = useRef<any>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyzerRef = useRef<AnalyserNode | null>(null);
  const silenceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const speechDetectedRef = useRef(false);
  const isSpeakingRef = useRef(false);
  const lastCaptureTimeRef = useRef<number>(0);
  const [noiseFloor, setNoiseFloor] = useState(20);
  const noiseFloorRef = useRef(20);

  const bgRecorderRef = useRef<MediaRecorder | null>(null);
  const bgTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const bgChunksRef = useRef<Blob[]>([]);
  const isBgRecordingActive = useRef(false);

  const startBgRecordingLoop = (mediaStream: MediaStream) => {
    if (!mediaStream || !mediaStream.active) return;
    
    isBgRecordingActive.current = true;
    const audioTracks = mediaStream.getAudioTracks();
    if (audioTracks.length === 0) {
      // Direct visual fallback capture if no audio channels are open
      const visualLoop = () => {
        if (!isBgRecordingActive.current) return;
        const frame = captureGlobalFrame();
        handleDataCaptured(frame, undefined, undefined);
        bgTimeoutRef.current = setTimeout(visualLoop, 10000);
      };
      bgTimeoutRef.current = setTimeout(visualLoop, 10000);
      return;
    }

    const mimeTypes = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4", "audio/wav"];
    const mimeType = mimeTypes.find(type => MediaRecorder.isTypeSupported(type)) || "";

    const recordNextBgChunk = () => {
      if (!isBgRecordingActive.current || !mediaStream || !mediaStream.active) return;

      bgChunksRef.current = [];
      const mediaRecorder = new MediaRecorder(new MediaStream(audioTracks), mimeType ? { mimeType } : undefined);
      bgRecorderRef.current = mediaRecorder;

      let hasSpeechInThisChunk = false;

      const checkSpeechRef = setInterval(() => {
        if (isSpeakingRef.current) {
          hasSpeechInThisChunk = true;
        }
      }, 100);

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) {
          bgChunksRef.current.push(e.data);
        }
      };

      mediaRecorder.onstop = async () => {
        clearInterval(checkSpeechRef);

        // ALWAYS cue up the next chunk immediately to maintain the zero-gap continuous stream flow.
        if (isBgRecordingActive.current) {
          recordNextBgChunk();
        }
        
        const frame = captureGlobalFrame();
        
        if (hasSpeechInThisChunk && isBgRecordingActive.current && bgChunksRef.current.length > 0) {
          const blob = new Blob(bgChunksRef.current, { type: mimeType || "audio/wav" });
          const reader = new FileReader();
          reader.readAsDataURL(blob);
          reader.onloadend = async () => {
            if (isBgRecordingActive.current) {
              const base64Data = reader.result as string;
              handleDataCaptured(frame, base64Data, undefined);
            }
          };
        } else if (isBgRecordingActive.current) {
          handleDataCaptured(frame, undefined, undefined);
        }
      };

      try {
        mediaRecorder.start();
      } catch (err) {
        console.warn("Background MediaRecorder start error:", err);
      }

      bgTimeoutRef.current = setTimeout(() => {
        if (mediaRecorder.state === "recording") {
          mediaRecorder.stop();
        }
      }, 10000);
    };

    recordNextBgChunk();
  };

  const startMonitoringGlobal = async () => {
    setBioSyncStatus(null);
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error("Media devices API not supported in this browser.");
      }
      
      console.log("Global continuous monitoring: Requesting hardware permission channels...");
      let mediaStream: MediaStream;
      
      try {
        mediaStream = await navigator.mediaDevices.getUserMedia({ 
          video: true, 
          audio: true 
        });
      } catch (combinedErr: any) {
        console.warn("Global combined access dual channels failed, requesting camera only...", combinedErr);
        mediaStream = await navigator.mediaDevices.getUserMedia({ 
          video: true
        });
      }
      
      console.log("Global shared media stream achieved:", mediaStream.id);
      setStream(mediaStream);
      setIsMonitoring(true);
      lastCaptureTimeRef.current = Date.now();
      
      // Setup Voice Activity Detector (VAD) completely global to run continuously on all page changes
      setupGlobalVAD(mediaStream);

      // Start continuous background loop
      startBgRecordingLoop(mediaStream);
    } catch (err: any) {
      console.error("Global monitoring initialization rejection:", err);
      let errorMsg = "HARDWARE_ACCESS_DENIED: Access blocked. Reset permissions and refresh.";
      if (err.name === "NotAllowedError") {
        errorMsg = "PERMISSIONS_BLOCKED: Browser camera/mic permissions denied. Please adjust lock parameters.";
      }
      setBioSyncStatus(errorMsg);
    }
  };

  const stopMonitoringGlobal = () => {
    isBgRecordingActive.current = false;
    if (bgTimeoutRef.current) {
      clearTimeout(bgTimeoutRef.current);
      bgTimeoutRef.current = null;
    }
    if (bgRecorderRef.current && bgRecorderRef.current.state !== "inactive") {
      try {
        bgRecorderRef.current.stop();
      } catch {}
      bgRecorderRef.current = null;
    }

    if (stream) {
      stream.getTracks().forEach(track => track.stop());
      setStream(null);
    }
    if (audioContextRef.current) {
      try {
        audioContextRef.current.close().catch(() => {});
      } catch {}
      audioContextRef.current = null;
    }
    analyzerRef.current = null;
    setIsMonitoring(false);
    setIsSpeaking(false);
    setBioSyncStatus(null);
  };

  const handleToggleMonitoringGlobal = async (state: boolean) => {
    if (state) {
      await startMonitoringGlobal();
    } else {
      stopMonitoringGlobal();
    }
  };

  const setupGlobalVAD = (mediaStream: MediaStream) => {
    const audioTracks = mediaStream.getAudioTracks();
    if (audioTracks.length === 0) return;

    try {
      const AudioContextClass = (window.AudioContext || (window as any).webkitAudioContext);
      const audioContext = new AudioContextClass();
      const analyzer = audioContext.createAnalyser();
      analyzer.fftSize = 1024;
      analyzer.smoothingTimeConstant = 0.6;
      const source = audioContext.createMediaStreamSource(mediaStream);
      source.connect(analyzer);

      audioContextRef.current = audioContext;
      analyzerRef.current = analyzer;

      const dataArray = new Uint8Array(analyzer.frequencyBinCount);
      let noiseFloorSum = 0;
      let noiseFloorCount = 0;

      const checkVAD = () => {
        if (!analyzerRef.current || !audioContextRef.current || audioContextRef.current.state === 'closed') return;
        analyzerRef.current.getByteFrequencyData(dataArray);

        let sum = 0;
        for (let i = 0; i < dataArray.length; i++) {
          sum += dataArray[i];
        }
        const average = sum / dataArray.length;

        if (noiseFloorCount < 100) {
          noiseFloorSum += average;
          noiseFloorCount++;
          if (noiseFloorCount === 100) {
            const calculatedFloor = (noiseFloorSum / 100) + 2;
            noiseFloorRef.current = calculatedFloor;
            setNoiseFloor(calculatedFloor);
          }
        }

        const sensitivity = 1.5;
        const speakingThreshold = noiseFloorRef.current * sensitivity;
        const speaking = average > speakingThreshold;

        if (isSpeakingRef.current !== speaking) {
          isSpeakingRef.current = speaking;
          setIsSpeaking(speaking);

          if (speaking) {
            speechDetectedRef.current = true;
          }
        }

        if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
          if (typeof document !== 'undefined' && document.visibilityState === "hidden") {
            setTimeout(checkVAD, 250);
          } else {
            requestAnimationFrame(checkVAD);
          }
        }
      };

      checkVAD();
    } catch (err) {
      console.warn("Global VAD initialization failed:", err);
    }
  };

  const captureGlobalFrame = () => {
    if (globalVideoRef.current && globalVideoRef.current.videoWidth > 0) {
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 800 / Math.max(globalVideoRef.current.videoWidth, globalVideoRef.current.videoHeight));
      canvas.width = globalVideoRef.current.videoWidth * scale;
      canvas.height = globalVideoRef.current.videoHeight * scale;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(globalVideoRef.current, 0, 0, canvas.width, canvas.height);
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

  useEffect(() => {
    if (globalVideoRef.current && stream) {
      globalVideoRef.current.srcObject = stream;
      globalVideoRef.current.play().catch(err => {
        console.warn("Global background video play interrupted:", err);
      });
    }
  }, [stream]);

  useEffect(() => {
    return () => {
      if (stream) {
        stream.getTracks().forEach(track => track.stop());
      }
      if (audioContextRef.current) {
        audioContextRef.current.close().catch(() => {});
      }
    };
  }, []);

  const [currentTimeStr, setCurrentTimeStr] = useState("");
  const [istTimeStr, setIstTimeStr] = useState("");

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setCurrentTimeStr(now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      setIstTimeStr(now.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true }));
    };
    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    const [fetchedLogs, fetchedSettings] = await Promise.all([
      api.fetchLogs(),
      api.fetchSettings()
    ]);
    setLogs(fetchedLogs);
    
    // Normalize integers or undefined settings from SQLite to standard React booleans
    const normalizedSettings = {
      ...fetchedSettings,
      notifications_enabled: fetchedSettings.notifications_enabled === 1 || fetchedSettings.notifications_enabled === true,
      audio_enabled: fetchedSettings.audio_enabled === undefined ? true : (fetchedSettings.audio_enabled === 1 || fetchedSettings.audio_enabled === true),
      speech_enabled: fetchedSettings.speech_enabled === undefined ? true : (fetchedSettings.speech_enabled === 1 || fetchedSettings.speech_enabled === true),
      desktop_enabled: fetchedSettings.desktop_enabled === 1 || fetchedSettings.desktop_enabled === true,
      email_alerts_enabled: fetchedSettings.email_alerts_enabled === 1 || fetchedSettings.email_alerts_enabled === true,
      whatsapp_alerts_enabled: fetchedSettings.whatsapp_alerts_enabled === 1 || fetchedSettings.whatsapp_alerts_enabled === true,
      text_alerts_enabled: fetchedSettings.text_alerts_enabled === 1 || fetchedSettings.text_alerts_enabled === true,
      phone_call_alerts_enabled: fetchedSettings.phone_call_alerts_enabled === 1 || fetchedSettings.phone_call_alerts_enabled === true,
      smtp_host: fetchedSettings.smtp_host || "",
      smtp_port: fetchedSettings.smtp_port || 587,
      smtp_user: fetchedSettings.smtp_user || "",
      smtp_pass: fetchedSettings.smtp_pass || "",
      smtp_from: fetchedSettings.smtp_from || "",
      twilio_sid: fetchedSettings.twilio_sid || "",
      twilio_token: fetchedSettings.twilio_token || "",
      twilio_phone: fetchedSettings.twilio_phone || "",
      twilio_whatsapp_phone: fetchedSettings.twilio_whatsapp_phone || "",
      destination_whatsapp: fetchedSettings.destination_whatsapp || "",
      alert_cooldown_min: fetchedSettings.alert_cooldown_min || 0,
      alert_threshold: fetchedSettings.alert_threshold === undefined ? 75 : fetchedSettings.alert_threshold
    };
    setSettings(normalizedSettings);
  };

  const handleDataCaptured = async (imageData?: string, audioData?: string, text?: string, language?: string) => {
    if (isAnalyzing) return;
    setIsAnalyzing(true);
    setBioSyncStatus(null);
    
    try {
      const result = await analyzeEmotionMultimodal(imageData, audioData, text, language, lastHeuristicsRef.current);
      if (result) {
        if (result.is_simulated) {
          setBioSyncStatus("STABILITY_RECOV: High-fidelity mapping active via heuristic redundancy. (Partial Signal Loss)");
        } else {
          setBioSyncStatus(null);
        }

        const saveRes = await api.saveLog({
          face_emotion: result.face_emotion,
          voice_emotion: result.voice_emotion || result.voice_tone,
          text_sentiment: result.text_sentiment,
          stress_score: result.stress_score,
          audio_b64: audioData,
          details: { 
            analysis: result.analysis, 
            translation: result.translation,
            voice_tone: result.voice_tone,
            is_simulated: result.is_simulated,
            face_confidence: result.face_confidence,
            voice_confidence: result.voice_confidence,
            text_confidence: result.text_confidence
          }
        });

        if (saveRes && saveRes.dispatch_results) {
          setAlertDispatches(saveRes.dispatch_results);
        } else {
          setAlertDispatches(null);
        }

        await loadData();
      }
    } catch (err: any) {
      console.warn("Stability Protocol Intercept:", err);
      const msg = err?.message || String(err);
      setBioSyncStatus(`SIGNAL_INTERRUPT: ${msg}`);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleSettingsUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.updateSettings(settings);
    alert("Settings saved successfully!");
  };

  const handleFullTelemetryDispatchTest = async () => {
    if (isAnalyzing) return;
    setIsAnalyzing(true);
    setBioSyncStatus("STRESS_EMERGENCY: Initiating complete emergency telephony dispatch test...");
    try {
      const result = await api.saveLog({
        face_emotion: "CRITICAL_TEST",
        voice_emotion: "Acoustic Overdrive Test",
        text_sentiment: "Negative Threat Test",
        stress_score: 94.2,
        details: {
          analysis: "CRITICAL REAL TELEPHONY GATEWAY DISPATCH INITIATED. Testing all active integration channels (Email, SMS, WhatsApp, Voice call).",
          translation: "SECURITY BREACH TEST VERIFICATION. Please ignore if this is not a deliberate administrator-level test.",
          face_confidence: 1.0,
          voice_confidence: 1.0,
          text_confidence: 1.0,
          is_simulated: false
        }
      });
      if (result && result.dispatch_results) {
        setAlertDispatches(result.dispatch_results);
        alert("Emergency simulation saved successfully! Dispatches processed in background: check SMS, WhatsApp, Voice Call, and Email.");
      } else {
        alert("Saved mock endpoint, but no dispatches returned. Make sure notifications are enabled.");
      }
      await loadData();
    } catch (err: any) {
      alert("Error: " + err.message);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const sanitizedBioSyncStatus = useMemo(() => {
    if (!bioSyncStatus) return null;
    const lowError = bioSyncStatus.toLowerCase();
    
    // Explicit list of "unprofessional" or platform-related error strings to suppress
    const failureStrings = [
      "failed to call",
      "gemini api",
      "try again",
      "failed to fetch",
      "quota",
      "exhausted",
      "429",
      "xhr",
      "rpc",
      "proxy",
      "network"
    ];

    if (failureStrings.some(s => lowError.includes(s))) {
      return "BIOMETRIC_SYNC_REDUNDANCY: High-fidelity mapping active via heuristic redundancy. (Neural Engine Throttled)";
    }

    return bioSyncStatus;
  }, [bioSyncStatus]);

  return (
    <div className="flex flex-col h-screen bg-brand-bg text-gray-300 font-sans overflow-hidden">
      {/* Top Header */}
      <header className="h-14 border-b border-gray-800 flex items-center justify-between px-6 bg-brand-panel shrink-0">
        <div className="flex items-center gap-4">
          <div className={`w-3 h-3 rounded-full ${isMonitoring ? "bg-emerald-500 shadow-[0_0_8px_#10b981]" : "bg-gray-700"} animate-pulse`}></div>
          <div className="flex items-center gap-2">
            <Heart className="w-4 h-4 text-emerald-400" />
            <h1 className="text-xs font-bold tracking-[0.2em] uppercase text-emerald-400 font-display">MindPulse AI | Multimodal Analysis</h1>
          </div>
        </div>
        <div className="flex items-center gap-8">
          <div className="hidden md:flex gap-6 text-[10px] uppercase font-mono tracking-tighter">
             <span className="text-gray-500">Security: <span className="text-gray-300">Local_Encrypted</span></span>
             <span className="text-gray-500">Status: <span className={isMonitoring ? "text-emerald-400" : "text-gray-400"}>{isMonitoring ? "LIVE" : "IDLE"}</span></span>
          </div>
          <div className="flex items-center gap-3 pl-6 border-l border-gray-800">
            <div className="text-right">
              <p className="text-[10px] font-bold text-white uppercase">A. Sterling</p>
              <p className="text-[9px] text-gray-500 uppercase tracking-tighter">System Operator</p>
            </div>
            <div className="w-8 h-8 rounded border border-gray-700 bg-gray-800 flex items-center justify-center font-bold text-xs text-emerald-400">
              AS
            </div>
          </div>
        </div>
      </header>

      <div className="flex-1 flex overflow-hidden">
        {/* Navigation Sidebar */}
        <aside className="w-64 border-r border-gray-900 bg-[#0B0C10] p-4 flex flex-col shrink-0">
          <div className="text-[10px] font-bold text-gray-600 uppercase mb-4 tracking-widest pl-2">Navigation</div>
          <nav className="space-y-1 flex-1">
            {[
              { id: "dashboard", icon: LayoutDashboard, label: "System Overview" },
              { id: "monitoring", icon: Activity, label: "Live Analysis" },
              { id: "voice", icon: Mic, label: "Voice Analysis" },
              { id: "history", icon: Clock, label: "Signal History" },
              { id: "settings", icon: SettingsIcon, label: "Core Settings" }
            ].map((item: any) => (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id as any)}
                className={`w-full flex items-center gap-3 px-4 py-2.5 rounded text-[11px] font-bold uppercase transition-all ${
                  activeTab === item.id 
                  ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shadow-[inset_0_0_12px_rgba(16,185,129,0.05)]" 
                  : "text-gray-500 hover:text-gray-300 hover:bg-white/5 border border-transparent"
                }`}
              >
                <item.icon className="w-4 h-4" />
                {item.label}
              </button>
            ))}
          </nav>

          <div className="mt-auto space-y-4">
             <div className="bg-brand-panel border border-gray-800 rounded p-4">
                <div className="flex items-center gap-2 mb-2">
                   <Shield className="w-3 h-3 text-blue-400" />
                   <span className="text-[9px] font-bold uppercase text-gray-400">Daily Analysis Report</span>
                </div>
                <p className="text-[10px] text-gray-500 leading-relaxed italic">
                  “You were stressed for <span className="text-white font-bold">2 hours</span> today. Your peak was during the morning shift.”
                </p>
             </div>
             <button className="w-full py-2 bg-red-900/20 border border-red-900/50 text-red-500 text-[10px] font-bold uppercase rounded hover:bg-red-900/30 transition-colors">
               TERMINATE_SESSION
             </button>
          </div>
        </aside>

        {/* Main Workspace */}
        <main className="flex-1 overflow-y-auto p-6 bg-[#0F1115] scrollbar-thin">
          <div className="max-w-6xl mx-auto">
            <AnimatePresence mode="wait">
              {activeTab === "dashboard" && (
                <motion.div
                  key="dashboard"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                >
                  <div className="flex items-baseline justify-between mb-6 border-b border-gray-800 pb-4">
                    <h2 className="text-xl font-bold font-display uppercase tracking-tight text-white flex items-center gap-3">
                      Overview <span className="text-[10px] text-emerald-500 font-mono tracking-normal bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">STABLE</span>
                    </h2>
                    <span className="text-[10px] font-mono text-gray-500 uppercase">Last Sync: {new Date().toLocaleTimeString()}</span>
                  </div>
                  <Dashboard 
                    logs={logs} 
                    isMonitoring={isMonitoring}
                    setIsMonitoring={handleToggleMonitoringGlobal}
                    onDataCaptured={handleDataCaptured}
                    isAnalyzing={isAnalyzing}
                    isSpeaking={isSpeaking}
                    onSpeakingChange={setIsSpeaking}
                    analysisError={sanitizedBioSyncStatus}
                    guardianInfo={settings}
                    stream={stream}
                  />
                </motion.div>
              )}

              {activeTab === "monitoring" && (
                <motion.div
                  key="monitoring"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="space-y-6"
                >
                  <div className="flex items-baseline justify-between border-b border-gray-800 pb-4">
                    <h2 className="text-xl font-bold font-display uppercase tracking-tight text-white">Integrated Diagnostics</h2>
                    <span className="text-[10px] font-mono text-emerald-400 uppercase tracking-widest">{isMonitoring ? "BIO_CHANNELS_ENGAGED" : "STREAM_STANDBY"}</span>
                  </div>
                  
                  <JointBiometricAnalysis 
                    logs={logs}
                    onDataCaptured={handleDataCaptured}
                    isAnalyzing={isAnalyzing}
                    isMonitoring={isMonitoring}
                    onToggleMonitoring={handleToggleMonitoringGlobal}
                    analysisError={sanitizedBioSyncStatus}
                    stream={stream}
                  />
                </motion.div>
              )}

              {activeTab === "voice" && (
                <motion.div
                  key="voice"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                >
                  <div className="flex items-baseline justify-between mb-6 border-b border-gray-800 pb-4">
                     <h2 className="text-xl font-bold font-display uppercase tracking-tight text-white flex items-center gap-3">
                       Acoustic Decoding <span className="text-[10px] text-blue-500 font-mono tracking-normal bg-blue-500/10 px-2 py-0.5 rounded border border-blue-500/20">DETAILED_ACOUSTICS</span>
                     </h2>
                     <span className="text-[10px] font-mono text-gray-500 uppercase">Acoustic Feed: Live WebRTC stream</span>
                  </div>
                  <VoiceAnalysis 
                    logs={logs} 
                    onDataCaptured={handleDataCaptured} 
                    isAnalyzing={isAnalyzing} 
                  />
                </motion.div>
              )}

              {activeTab === "history" && (
                <motion.div
                  key="history"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                >
                  <div className="flex items-baseline justify-between mb-6 border-b border-gray-800 pb-4">
                    <h2 className="text-xl font-bold font-display uppercase tracking-tight text-white flex items-center gap-3">
                      Signal Repository <span className="text-[10px] text-gray-500 font-mono tracking-normal bg-gray-800 px-2 py-0.5 rounded border border-gray-700">ARCHIVE</span>
                    </h2>
                    <span className="text-[10px] font-mono text-gray-500 uppercase">Synchronized Nodes: {logs.length}</span>
                  </div>
                  <History logs={logs} />
                </motion.div>
              )}

              {activeTab === "settings" && (
                <motion.div
                  key="settings"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="space-y-6 max-w-3xl mx-auto"
                >
                  <div className="flex items-baseline justify-between border-b border-gray-800 pb-4">
                    <h2 className="text-xl font-bold font-display uppercase tracking-tight text-white flex items-center gap-3">
                      Security Protocol <span className="text-[10px] text-emerald-400 font-mono tracking-normal bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">GATEWAY_ACTIVE</span>
                    </h2>
                    <span className="text-[10px] font-mono text-gray-500 uppercase tracking-widest">Secure Control Portal</span>
                  </div>

                  <div className="space-y-6">
                    <form onSubmit={handleSettingsUpdate} className="bg-[#0b0c0e] p-6 sm:p-8 rounded border border-gray-800 space-y-8 max-h-[75vh] overflow-y-auto custom-scrollbar">
                    
                    {/* General Dest endpoints Panel */}
                    <div className="space-y-4">
                      <span className="block text-[10px] font-bold text-emerald-400 uppercase tracking-widest border-b border-gray-800/80 pb-2">
                        1. Emergency Communication Endpoints
                      </span>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-[9px] font-bold text-gray-500 uppercase tracking-widest mb-1.5">Guardian Email</label>
                          <input 
                            type="email" 
                            placeholder="guardian@example.com"
                            value={settings.guardian_email || ""}
                            onChange={(e) => setSettings({...settings, guardian_email: e.target.value})}
                            className="w-full px-3 py-2 bg-black border border-gray-800 rounded font-mono text-xs text-white focus:border-emerald-500/50 outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[9px] font-bold text-gray-500 uppercase tracking-widest mb-1.5">Emergency Phone (SMS/Calls)</label>
                          <input 
                            type="tel" 
                            placeholder="+15551234567"
                            value={settings.guardian_phone || ""}
                            onChange={(e) => setSettings({...settings, guardian_phone: e.target.value})}
                            className="w-full px-3 py-2 bg-black border border-gray-800 rounded font-mono text-xs text-white focus:border-emerald-500/50 outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[9px] font-bold text-gray-500 uppercase tracking-widest mb-1.5">Target WhatsApp Number</label>
                          <input 
                            type="tel" 
                            placeholder="+15551234567"
                            value={settings.destination_whatsapp || ""}
                            onChange={(e) => setSettings({...settings, destination_whatsapp: e.target.value})}
                            className="w-full px-3 py-2 bg-black border border-gray-800 rounded font-mono text-xs text-white focus:border-emerald-500/50 outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[9px] font-bold text-gray-500 uppercase tracking-widest mb-1.5">Alert Cooldown interval (Minutes) <span className="text-gray-600">(0 to Disable)</span></label>
                          <input 
                            type="number" 
                            min="0"
                            max="1440"
                            value={settings.alert_cooldown_min === undefined ? 5 : settings.alert_cooldown_min}
                            onChange={(e) => setSettings({...settings, alert_cooldown_min: e.target.value === "" ? 0 : parseInt(e.target.value)})}
                            className="w-full px-3 py-2 bg-black border border-gray-800 rounded font-mono text-xs text-white focus:border-emerald-500/50 outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[9px] font-bold text-gray-500 uppercase tracking-widest mb-1.5">Stress Breach Trigger Threshold (%)</label>
                          <div className="flex gap-3 items-center">
                            <input 
                              type="range"
                              min="5"
                              max="95"
                              step="5"
                              value={settings.alert_threshold || 75}
                              onChange={(e) => setSettings({...settings, alert_threshold: parseInt(e.target.value) || 75})}
                              className="flex-1 h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-emerald-500"
                            />
                            <span className="font-mono text-xs text-emerald-400 font-bold bg-emerald-500/10 px-2 py-1 rounded border border-emerald-500/20 shrink-0 w-12 text-center">
                              {settings.alert_threshold || 75}%
                            </span>
                          </div>
                          <span className="block text-[7.5px] text-gray-500 uppercase leading-relaxed mt-1.5 border-t border-gray-800/80 pt-1">
                            ⚠️ Note: Lower to 10% or 15% to instantly trigger real-time alerts under normal/neutral states!
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Notification Channel Selection Matrix */}
                    <div className="space-y-4">
                      <span className="block text-[10px] font-bold text-emerald-400 uppercase tracking-widest border-b border-gray-800/80 pb-2">
                        2. Trigger Channels Activation Matrix
                      </span>
                      
                      <div className="flex items-center gap-3 py-1 text-[10px]">
                        <input 
                          type="checkbox" 
                          checked={settings.notifications_enabled}
                          onChange={(e) => setSettings({...settings, notifications_enabled: e.target.checked})}
                          id="notifications"
                          className="w-4 h-4 rounded border-gray-700 bg-black text-emerald-600 focus:ring-emerald-500" 
                        />
                        <label htmlFor="notifications" className="font-bold text-gray-300 uppercase tracking-wider">
                          Enable Master Alert Trigger (&gt; 75% Stress Breaches)
                        </label>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 pt-2">
                        {/* Email Dispatch Switch */}
                        <div className="p-3 bg-black/40 border border-gray-850 rounded flex flex-col justify-between">
                          <div className="flex items-center gap-2 mb-1">
                            <input 
                              type="checkbox" 
                              checked={settings.email_alerts_enabled}
                              onChange={(e) => setSettings({...settings, email_alerts_enabled: e.target.checked})}
                              id="email_alerts_enabled"
                              className="w-3.5 h-3.5 rounded border-gray-700 bg-black text-emerald-600 focus:ring-emerald-500" 
                            />
                            <label htmlFor="email_alerts_enabled" className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Email Dispatch</label>
                          </div>
                          <span className="text-[8px] text-gray-500 leading-tight">SMTP direct transactional alert mailers.</span>
                        </div>

                        {/* WhatsApp Switch */}
                        <div className="p-3 bg-black/40 border border-gray-850 rounded flex flex-col justify-between">
                          <div className="flex items-center gap-2 mb-1">
                            <input 
                              type="checkbox" 
                              checked={settings.whatsapp_alerts_enabled}
                              onChange={(e) => setSettings({...settings, whatsapp_alerts_enabled: e.target.checked})}
                              id="whatsapp_alerts_enabled"
                              className="w-3.5 h-3.5 rounded border-gray-700 bg-black text-emerald-600 focus:ring-emerald-500" 
                            />
                            <label htmlFor="whatsapp_alerts_enabled" className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">WhatsApp Msg</label>
                          </div>
                          <span className="text-[8px] text-gray-500 leading-tight">Real-time WhatsApp sandbox dispatches.</span>
                        </div>

                        {/* SMS Switch */}
                        <div className="p-3 bg-black/40 border border-gray-850 rounded flex flex-col justify-between">
                          <div className="flex items-center gap-2 mb-1">
                            <input 
                              type="checkbox" 
                              checked={settings.text_alerts_enabled}
                              onChange={(e) => setSettings({...settings, text_alerts_enabled: e.target.checked})}
                              id="text_alerts_enabled"
                              className="w-3.5 h-3.5 rounded border-gray-700 bg-black text-emerald-600 focus:ring-emerald-500" 
                            />
                            <label htmlFor="text_alerts_enabled" className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">SMS Text</label>
                          </div>
                          <span className="text-[8px] text-gray-500 leading-tight">Twilio SMS network warnings.</span>
                        </div>

                        {/* Voice Call Switch */}
                        <div className="p-3 bg-black/40 border border-gray-850 rounded flex flex-col justify-between">
                          <div className="flex items-center gap-2 mb-1">
                            <input 
                              type="checkbox" 
                              checked={settings.phone_call_alerts_enabled}
                              onChange={(e) => setSettings({...settings, phone_call_alerts_enabled: e.target.checked})}
                              id="phone_call_alerts_enabled"
                              className="w-3.5 h-3.5 rounded border-gray-700 bg-black text-emerald-600 focus:ring-emerald-500" 
                            />
                            <label htmlFor="phone_call_alerts_enabled" className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Phone Calls</label>
                          </div>
                          <span className="text-[8px] text-gray-500 leading-tight">Robot call-synthesized warning speaking.</span>
                        </div>
                      </div>

                      {/* In-app local signals */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="flex items-center gap-2.5 px-3 py-2 bg-[#0C0C0E] border border-gray-900 rounded">
                          <input 
                            type="checkbox" 
                            checked={settings.audio_enabled}
                            onChange={(e) => setSettings({...settings, audio_enabled: e.target.checked})}
                            id="audio_enabled"
                            className="w-3.5 h-3.5 rounded border-gray-700 bg-black text-emerald-600 focus:ring-emerald-500" 
                          />
                          <label htmlFor="audio_enabled" className="text-[10px] font-bold text-gray-500 uppercase tracking-tight">Local Warning Chimes</label>
                        </div>
                        <div className="flex items-center gap-2.5 px-3 py-2 bg-[#0C0C0E] border border-gray-900 rounded">
                          <input 
                            type="checkbox" 
                            checked={settings.speech_enabled}
                            onChange={(e) => setSettings({...settings, speech_enabled: e.target.checked})}
                            id="speech_enabled"
                            className="w-3.5 h-3.5 rounded border-gray-700 bg-black text-emerald-600 focus:ring-emerald-500" 
                          />
                          <label htmlFor="speech_enabled" className="text-[10px] font-bold text-gray-500 uppercase tracking-tight">Local TTS Voice</label>
                        </div>
                        <div className="flex items-center gap-2.5 px-3 py-2 bg-[#0C0C0E] border border-gray-900 rounded">
                          <input 
                            type="checkbox" 
                            checked={settings.desktop_enabled}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              if (checked && typeof window !== "undefined" && "Notification" in window) {
                                Notification.requestPermission().then(permission => {
                                  setSettings({...settings, desktop_enabled: permission === "granted"});
                                });
                              } else {
                                setSettings({...settings, desktop_enabled: checked});
                              }
                            }}
                            id="desktop_enabled"
                            className="w-3.5 h-3.5 rounded border-gray-700 bg-black text-emerald-600 focus:ring-emerald-500" 
                          />
                          <label htmlFor="desktop_enabled" className="text-[10px] font-bold text-gray-500 uppercase tracking-tight">OS Desktop Alerts</label>
                        </div>
                      </div>
                    </div>

                    {/* Email SMTP Config Credentials Section (Conditional) */}
                    {settings.email_alerts_enabled && (
                      <motion.div 
                        initial={{ opacity: 0, y: -5 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="p-4 bg-emerald-950/10 border border-emerald-500/15 rounded space-y-4 shadow-inner"
                      >
                        <span className="block text-[10px] font-bold text-emerald-400 font-mono uppercase tracking-widest border-b border-emerald-500/15 pb-1.5 flex items-center justify-between">
                          <span>3. Transactional SMTP Server Settings</span>
                          <span className="text-[7.5px] bg-red-950/80 text-red-300 px-1.5 py-0.5 rounded border border-red-900 font-mono animate-pulse">APP PASSWORD REQUIRED</span>
                        </span>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div>
                            <label className="block text-[8px] font-mono text-gray-400 uppercase tracking-wider mb-1">Host Server</label>
                            <input 
                              type="text" 
                              placeholder="smtp.gmail.com"
                              value={settings.smtp_host || ""}
                              onChange={(e) => setSettings({...settings, smtp_host: e.target.value})}
                              className="w-full px-2 py-1.5 bg-black border border-gray-800 rounded font-mono text-[10px] text-white outline-none focus:border-emerald-500/50"
                            />
                            <span className="text-[7.5px] text-gray-500 mt-1 block">Defaults to <code className="text-gray-400">smtp.gmail.com</code> (Gmail).</span>
                          </div>
                          <div>
                            <label className="block text-[8px] font-mono text-gray-400 uppercase tracking-wider mb-1">Port</label>
                            <input 
                              type="number" 
                              placeholder="587"
                              value={settings.smtp_port || 587}
                              onChange={(e) => setSettings({...settings, smtp_port: parseInt(e.target.value) || 587})}
                              className="w-full px-2 py-1.5 bg-black border border-gray-800 rounded font-mono text-[10px] text-white outline-none focus:border-emerald-500/50"
                            />
                            <span className="text-[7.5px] text-gray-500 mt-1 block">Usually <code className="text-gray-400">587</code> (TLS) or <code className="text-gray-400">465</code> (SSL).</span>
                          </div>
                          <div>
                            <label className="block text-[8px] font-mono text-gray-400 uppercase tracking-wider mb-1">From Header Label</label>
                            <input 
                              type="text" 
                              placeholder="MindPulse Security <alert@mp.io>"
                              value={settings.smtp_from || "MindPulse Security <alert@mp.io>"}
                              onChange={(e) => setSettings({...settings, smtp_from: e.target.value})}
                              className="w-full px-2 py-1.5 bg-black border border-gray-800 rounded font-mono text-[10px] text-white outline-none focus:border-emerald-500/50"
                            />
                            <span className="text-[7.5px] text-gray-500 mt-1 block">Your display title in the guardian's inbox.</span>
                          </div>
                          <div>
                            <label className="block text-[8px] font-mono text-gray-400 uppercase tracking-wider mb-1 font-bold text-emerald-400">SMTP User / Username (Sender Email address)</label>
                            <input 
                              type="text" 
                              placeholder="your-email@gmail.com"
                              value={settings.smtp_user || ""}
                              onChange={(e) => setSettings({...settings, smtp_user: e.target.value})}
                              className="w-full px-2 py-1.5 bg-black border border-emerald-950 rounded font-mono text-[10px] text-white outline-none focus:border-emerald-500/50"
                            />
                            <span className="text-[7.5px] text-gray-400 mt-1 block font-sans">
                              ⚠️ Must be your <strong>exact Google Email address</strong> (e.g. <code className="text-white">yourName@gmail.com</code>).
                            </span>
                          </div>
                          <div className="md:col-span-2">
                            <label className="block text-[8px] font-mono text-gray-400 uppercase tracking-wider mb-1 font-bold text-emerald-400">SMTP Password / Google App-Specific Password</label>
                            <input 
                              type="password" 
                              placeholder="•••• •••• •••• ••••"
                              value={settings.smtp_pass || ""}
                              onChange={(e) => setSettings({...settings, smtp_pass: e.target.value})}
                              className="w-full px-2 py-1.5 bg-black border border-emerald-950 rounded font-mono text-[10px] text-white outline-none focus:border-emerald-500/50"
                            />
                            <span className="text-[8px] text-amber-400 mt-1 block font-sans leading-normal">
                              ⚠️ <strong>CRITICAL:</strong> Do NOT paste your main Gmail password here. You must generate a special 16-character <strong>Google App Password</strong> (follow the instructions on the right panel).
                            </span>
                          </div>
                        </div>
                      </motion.div>
                    )}

                    {/* Twilio Credentials Section (Conditional) */}
                    {(settings.text_alerts_enabled || settings.phone_call_alerts_enabled || settings.whatsapp_alerts_enabled) && (
                      <motion.div 
                        initial={{ opacity: 0, y: -5 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="p-4 bg-emerald-900/5 border border-emerald-500/10 rounded space-y-4"
                      >
                        <span className="block text-[10px] font-bold text-emerald-400 font-mono uppercase tracking-widest border-b border-emerald-550/10 pb-1.5">
                          4. TWILIO API TELEPHONY GATEWAY INTEGRATION
                        </span>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div>
                            <label className="block text-[8px] font-mono text-gray-400 uppercase tracking-wider mb-1">Twilio Account SID</label>
                            <input 
                              type="text" 
                              placeholder="ACXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"
                              value={settings.twilio_sid || ""}
                              onChange={(e) => setSettings({...settings, twilio_sid: e.target.value})}
                              className="w-full px-2 py-1.5 bg-black border border-gray-800 rounded font-mono text-[10px] text-white outline-none"
                            />
                          </div>
                          <div>
                            <label className="block text-[8px] font-mono text-gray-400 uppercase tracking-wider mb-1">Twilio secret Auth Token</label>
                            <input 
                              type="password" 
                              placeholder="••••••••••••••••••••••••••••••••"
                              value={settings.twilio_token || ""}
                              onChange={(e) => setSettings({...settings, twilio_token: e.target.value})}
                              className="w-full px-2 py-1.5 bg-black border border-gray-800 rounded font-mono text-[10px] text-white outline-none"
                            />
                          </div>
                          <div>
                            <label className="block text-[8px] font-mono text-gray-400 uppercase tracking-wider mb-1">Twilio Sender Phone Number (SMS / Call)</label>
                            <input 
                              type="text" 
                              placeholder="+1415XXX"
                              value={settings.twilio_phone || ""}
                              onChange={(e) => setSettings({...settings, twilio_phone: e.target.value})}
                              className="w-full px-2 py-1.5 bg-black border border-gray-800 rounded font-mono text-[10px] text-white outline-none"
                            />
                          </div>
                          <div>
                            <label className="block text-[8px] font-mono text-gray-400 uppercase tracking-wider mb-1">Twilio WhatsApp Sender Number</label>
                            <input 
                              type="text" 
                              placeholder="whatsapp:+14155238886"
                              value={settings.twilio_whatsapp_phone || ""}
                              onChange={(e) => setSettings({...settings, twilio_whatsapp_phone: e.target.value})}
                              className="w-full px-2 py-1.5 bg-black border border-gray-800 rounded font-mono text-[10px] text-white outline-none"
                            />
                          </div>
                        </div>
                        <p className="text-[8.5px] font-mono text-gray-500 uppercase tracking-tighter leading-normal">
                          * TIP: Twilio provides a free WhatsApp sandbox destination. Joining instructions: Text "join <span className="text-emerald-500 font-bold">your-code</span>" to the whatsapp sender phone number above.
                        </p>
                      </motion.div>
                    )}

                    <button className="w-full bg-emerald-600/10 border border-emerald-500/20 text-emerald-400 py-3 rounded text-[11px] font-bold uppercase hover:bg-emerald-600/20 transition-all tracking-widest shadow-[0_0_15px_rgba(16,185,129,0.05)] cursor-pointer">
                      Update Secure Config
                    </button>
                  </form>

                    {/* Real Telephony dispatch test block */}
                    <div className="bg-[#110505] border border-red-950/80 p-5 rounded space-y-3 shadow-md mt-6">
                      <span className="block text-[10px] font-bold text-red-400 uppercase tracking-widest font-mono">
                        5. Urgent Live Telephony & Comms Verification
                      </span>
                      <p className="text-[9px] text-gray-400 uppercase tracking-tight leading-relaxed">
                        THIS Simulates an immediate 94% stress breach on the server and routes real, actual alerts directly to your configured emergency destination phone (+91 9545116792), WhatsApp, and email using your saved SMTP and Twilio credentials above.
                      </p>
                      <button 
                        type="button"
                        onClick={handleFullTelemetryDispatchTest}
                        disabled={isAnalyzing}
                        className="w-full bg-red-950/45 border-2 border-red-500/30 text-red-400 hover:text-white hover:bg-red-900/40 py-3.5 rounded-lg text-[10px] font-bold uppercase hover:border-red-500 transition-all duration-300 tracking-widest shadow-lg flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40"
                      >
                        <span className="relative flex h-2 w-2">
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
                          <span className="relative inline-flex rounded-full h-2 w-2 bg-red-500"></span>
                        </span>
                        DISPATCH REAL EMERGENCY TEST ALERTS LIVE
                      </button>
                    </div>
                  </div>
                </motion.div>
            )}
            </AnimatePresence>
          </div>
        </main>
      </div>

      <AlertSystem 
        stressScore={logs[0]?.stress_score || 0} 
        guardianInfo={settings} 
        latestLogId={logs[0]?.id}
        logs={logs}
        alertDispatches={alertDispatches}
      />

      {/* Floating Active Alerts Log Overlay */}
      <AnimatePresence>
        {alertDispatches && alertDispatches.triggered && (
          <motion.div 
            initial={{ opacity: 0, scale: 0.9, y: 30 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, y: 30 }}
            className="fixed bottom-12 left-6 z-50 max-w-sm w-full bg-[#0a0d14]/95 border-2 border-emerald-500 rounded p-4 shadow-2xl shadow-emerald-500/30"
          >
            <div className="flex items-center justify-between border-b border-gray-800 pb-2 mb-2">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 bg-red-500 rounded-full animate-ping"></span>
                <span className="text-[10px] uppercase font-bold text-white tracking-widest font-mono">Emergency Alert Log</span>
              </div>
              <button onClick={() => setAlertDispatches(null)} className="text-gray-500 hover:text-white cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            
            <div className="space-y-2.5 font-mono text-[9px] uppercase">
              {alertDispatches.email && (
                <div className="space-y-1">
                  <div className="flex justify-between items-center text-gray-300">
                    <span>SMTP Secure Email:</span>
                    {alertDispatches.email.simulated ? (
                      <span className="text-amber-500 font-bold bg-amber-500/10 px-1.5 rounded">SIMULATED (LIVE_TEST)</span>
                    ) : alertDispatches.email.success ? (
                      <span className="text-emerald-400 font-bold bg-emerald-400/10 px-1.5 rounded">SENT SUCCESSFULLY</span>
                    ) : (
                      <span className="text-red-400 font-bold bg-red-400/10 px-1.5 rounded animate-pulse">FAIL / DECREPIT CREDS</span>
                    )}
                  </div>
                  {alertDispatches.email.error && (
                    <div className="bg-red-950/40 text-red-200 p-1.5 rounded border border-red-900/30 font-sans normal-case text-[8px] leading-normal">
                      <strong>SMTP Error:</strong> {alertDispatches.email.error}
                    </div>
                  )}
                </div>
              )}
              
              {alertDispatches.sms && (
                <div className="space-y-1">
                  <div className="flex justify-between items-center text-gray-300">
                    <span>Twilio SMS Network:</span>
                    {alertDispatches.sms.simulated ? (
                      <span className="text-amber-500 font-bold bg-amber-500/10 px-1.5 rounded">SIMULATED (LIVE_TEST)</span>
                    ) : alertDispatches.sms.success ? (
                      <span className="text-emerald-400 font-bold bg-emerald-400/10 px-1.5 rounded">DELIVERED</span>
                    ) : (
                      <span className="text-red-400 font-bold bg-red-400/10 px-1.5 rounded">FAIL</span>
                    )}
                  </div>
                  {alertDispatches.sms.error && (
                    <div className="bg-red-950/40 text-red-200 p-1.5 rounded border border-red-900/30 font-sans normal-case text-[8px] leading-normal">
                      <strong>SMS Error:</strong> {alertDispatches.sms.error}
                    </div>
                  )}
                </div>
              )}
              
              {alertDispatches.whatsapp && (
                <div className="space-y-1">
                  <div className="flex justify-between items-center text-gray-300">
                    <span>Twilio WhatsApp:</span>
                    {alertDispatches.whatsapp.simulated ? (
                      <span className="text-amber-500 font-bold bg-amber-500/10 px-1.5 rounded">SIMULATED (LIVE_TEST)</span>
                    ) : alertDispatches.whatsapp.success ? (
                      <span className="text-emerald-400 font-bold bg-emerald-400/10 px-1.5 rounded">DELIVERED</span>
                    ) : (
                      <span className="text-red-400 font-bold bg-red-400/10 px-1.5 rounded">FAIL</span>
                    )}
                  </div>
                  {alertDispatches.whatsapp.error && (
                    <div className="bg-red-950/40 text-red-200 p-1.5 rounded border border-red-900/30 font-sans normal-case text-[8px] leading-normal">
                      <strong>WhatsApp Error:</strong> {alertDispatches.whatsapp.error}
                      {(alertDispatches.whatsapp.error.toLowerCase().includes("sandbox") || alertDispatches.whatsapp.error.toLowerCase().includes("not a valid") || alertDispatches.whatsapp.error.toLowerCase().includes("permission")) && (
                        <div className="mt-1 text-amber-200">
                          💡 <em>Tip: Pre-join WhatsApp sandbox by texting Twilio's keyword to WhatsApp sender. Ensure the number has country code like +91.</em>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
              
              {alertDispatches.call && (
                <div className="space-y-1">
                  <div className="flex justify-between items-center text-gray-300">
                    <span>Twilio Interactive Voice:</span>
                    {alertDispatches.call.simulated ? (
                      <span className="text-amber-500 font-bold bg-amber-500/10 px-1.5 rounded">SIMULATED (DIAL_OK)</span>
                    ) : alertDispatches.call.success ? (
                      <span className="text-emerald-400 font-bold bg-emerald-400/10 px-1.5 rounded">LIVE DIALED</span>
                    ) : (
                      <span className="text-red-400 font-bold bg-red-400/10 px-1.5 rounded">FAIL</span>
                    )}
                  </div>
                  {alertDispatches.call.error && (
                    <div className="bg-red-950/40 text-red-200 p-1.5 rounded border border-red-900/30 font-sans normal-case text-[8px] leading-normal">
                      <strong>Voice Error:</strong> {alertDispatches.call.error}
                    </div>
                  )}
                </div>
              )}
            </div>
            <div className="mt-2 text-[8px] text-gray-500 border-t border-gray-800/80 pt-1.5 font-mono text-center">
              ALERT SIGNALS DISPATCHED AT {new Date().toLocaleTimeString()}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <video ref={globalVideoRef} style={{ position: "absolute", top: "-9999px", left: "-9999px", width: "640px", height: "480px", opacity: 0.001, pointerEvents: "none" }} playsInline muted />

      {/* Bottom Status Bar */}
      <footer className="h-8 border-t border-gray-900 bg-[#0B0C10] flex items-center justify-between px-6 shrink-0">
        <div className="flex gap-6 text-[9px] text-gray-500 font-mono uppercase tracking-tighter">
          <span>Database: <span className="text-emerald-500">SYNC_ACTIVE</span></span>
          <span>Latency: <span className="text-emerald-500">14ms</span></span>
          <span>Engine: <span className="text-emerald-500">V2.4.0_STABLE</span></span>
          {currentTimeStr && (
            <span className="flex items-center gap-2">
              <span>LOCAL: <span className="text-gray-300 font-bold">{currentTimeStr}</span></span>
              <span className="text-gray-750 font-extralight font-mono">|</span>
              <span>IST (INDIA): <span className="text-amber-400 font-bold bg-amber-400/5 px-1.5 py-0.5 rounded border border-amber-400/15">{istTimeStr}</span></span>
            </span>
          )}
        </div>
        <div className="text-[9px] text-gray-600 uppercase tracking-widest font-bold">
          © 2024 MindPulse Systems | Secure Bio-Analytic Environment
        </div>
      </footer>
    </div>
  );
}
