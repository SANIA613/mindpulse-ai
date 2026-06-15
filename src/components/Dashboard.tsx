import React, { useState, useMemo } from "react";
import { 
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell, AreaChart, Area
} from "recharts";
import { Activity, Brain, Clock, AlertTriangle, Filter, Search, User, Mail, Phone, ShieldCheck, Send, Mic } from "lucide-react";
import { motion } from "motion/react";
import MonitoringPanel from "./MonitoringPanel";

interface DashboardProps {
  logs: any[];
  isMonitoring: boolean;
  setIsMonitoring: (val: boolean) => void;
  onDataCaptured: (img?: string, audio?: string, text?: string) => void;
  isAnalyzing: boolean;
  isSpeaking: boolean;
  onSpeakingChange: (val: boolean) => void;
  analysisError?: string | null;
  guardianInfo: {
    guardian_email: string;
    guardian_phone: string;
    notifications_enabled: boolean | number;
  };
  stream: MediaStream | null;
}

const COLORS = ["#10B981", "#3B82F6", "#F59E0B", "#EF4444", "#6366F1"];

const parseDBTimestamp = (tStr: string): Date => {
  if (!tStr) return new Date();
  const formatted = tStr.includes("T") ? tStr : tStr.replace(" ", "T");
  const finished = formatted.endsWith("Z") ? formatted : formatted + "Z";
  return new Date(finished);
};

export default function Dashboard({ 
  logs, 
  isMonitoring, 
  setIsMonitoring, 
  onDataCaptured, 
  isAnalyzing,
  isSpeaking,
  onSpeakingChange,
  analysisError,
  guardianInfo,
  stream
}: DashboardProps) {
  const [emotionFilter, setEmotionFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [triggerManualSync, setTriggerManualSync] = useState(0);

  const activeLogDetails = useMemo(() => {
    if (!logs[0]) return null;
    try {
      return typeof logs[0].details === "string" ? JSON.parse(logs[0].details) : logs[0].details;
    } catch {
      return null;
    }
  }, [logs]);

  const fusionConfidence = useMemo(() => {
    if (!activeLogDetails) return 92.5;
    const convals: number[] = [
      activeLogDetails.face_confidence,
      activeLogDetails.voice_confidence,
      activeLogDetails.text_confidence
    ].filter(v => v !== undefined && v > 0);
    if (convals.length === 0) return 90.0;
    const sum = convals.reduce((a, b) => a + b, 0);
    return Math.round((sum / convals.length) * 10) / 10;
  }, [activeLogDetails]);

  const chartData = [...logs].reverse().map(log => ({
    time: parseDBTimestamp(log.timestamp).toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    avg_stress: Math.round(log.stress_score * 10) / 10,
    emotion: log.face_emotion
  }));

  const filteredLogs = useMemo(() => {
    return logs.filter(log => {
      const matchesEmotion = emotionFilter === "all" || log.face_emotion.toLowerCase() === emotionFilter.toLowerCase();
      const matchesSearch = log.details?.toLowerCase().includes(searchQuery.toLowerCase()) || 
                           log.text_sentiment?.toLowerCase().includes(searchQuery.toLowerCase());
      return matchesEmotion && matchesSearch;
    });
  }, [logs, emotionFilter, searchQuery]);

  const criticalLogs = useMemo(() => {
    return logs.filter(log => log.stress_score > 85);
  }, [logs]);

  const emotionCounts = logs.reduce((acc: any, log) => {
    acc[log.face_emotion] = (acc[log.face_emotion] || 0) + 1;
    return acc;
  }, {});

  const pieData = Object.entries(emotionCounts).map(([name, value]) => ({ name, value }));

  const currentStress = logs[0]?.stress_score || 0;

  const weeklySummary = useMemo(() => {
    // Current date context or standard dynamic Date
    const now = new Date();
    
    // Generate dates for the past 7 days in chronological order
    const past7Days = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      return d;
    }).reverse();

    // Map each day's logs and calculate the averages
    const daysData = past7Days.map(date => {
      const dateString = date.toISOString().split("T")[0]; // YYYY-MM-DD
      const label = date.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
      const dayName = date.toLocaleDateString([], { weekday: "short" });
      
      const dayLogs = logs.filter(log => {
        try {
          const logDate = parseDBTimestamp(log.timestamp);
          return logDate.toISOString().split("T")[0] === dateString;
        } catch {
          return false;
        }
      });

      const avgStress = dayLogs.length > 0
        ? Math.round(dayLogs.reduce((sum, l) => sum + l.stress_score, 0) / dayLogs.length)
        : null;

      return {
        dateString,
        label,
        dayName,
        avgStress,
        count: dayLogs.length
      };
    });

    // Filtering all logs that lie within the 7-day window
    const sevenDaysAgo = new Date(now);
    sevenDaysAgo.setDate(now.getDate() - 7);

    const logsInPast7Days = logs.filter(log => {
      try {
        const logDate = parseDBTimestamp(log.timestamp);
        return logDate >= sevenDaysAgo && logDate <= now;
      } catch {
        return false;
      }
    });

    const averageStress = logsInPast7Days.length > 0
      ? Math.round(logsInPast7Days.reduce((sum, l) => sum + l.stress_score, 0) / logsInPast7Days.length)
      : null;

    const daysWithData = daysData.filter(d => d.avgStress !== null);
    const highestDay = daysWithData.length > 0
      ? [...daysWithData].sort((a, b) => (b.avgStress ?? 0) - (a.avgStress ?? 0))[0]
      : null;
    const lowestDay = daysWithData.length > 0
      ? [...daysWithData].sort((a, b) => (a.avgStress ?? 0) - (b.avgStress ?? 0))[0]
      : null;

    return {
      daysData,
      averageStress,
      highestDay,
      lowestDay,
      totalCount: logsInPast7Days.length
    };
  }, [logs]);

  const handleManualCapture = () => {
    if (!isMonitoring) {
      alert("Initialize stream first.");
      return;
    }
    setTriggerManualSync(prev => prev + 1);
  };

  const CustomTooltip = ({ active, payload, label }: any) => {
    if (active && payload && payload.length) {
      return (
        <div className="bg-[#161B22] border border-gray-700 p-3 rounded shadow-2xl font-mono">
          <p className="text-[10px] text-gray-500 mb-1">{payload[0].payload.time}</p>
          <p className="text-xs font-bold text-emerald-400">Stress: {payload[0].value}%</p>
          <p className="text-[9px] text-gray-400 mt-1 uppercase tracking-tighter">Status: {payload[0].payload.emotion}</p>
        </div>
      );
    }
    return null;
  };

  return (
    <div className="space-y-6">
      {/* Live Integration Layer */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Camera & Live Status */}
        <div className="lg:col-span-4 space-y-4">
          <div className="relative group">
            <div className="absolute -inset-0.5 bg-gradient-to-r from-emerald-500/20 to-blue-500/20 rounded-xl blur opacity-75 group-hover:opacity-100 transition duration-1000 group-hover:duration-200"></div>
            <div className="relative">
              <MonitoringPanel 
                onDataCaptured={onDataCaptured}
                isMonitoring={isMonitoring}
                onToggleMonitoring={setIsMonitoring}
                onSpeakingChange={onSpeakingChange}
                analysisError={analysisError}
                triggerManualSync={triggerManualSync}
                stream={stream}
              />
            </div>
          </div>

          <div className="bg-brand-panel p-4 rounded border border-gray-800 flex flex-col gap-3">
             <div className="flex items-center justify-between">
                <span className="text-[9px] font-bold text-gray-500 uppercase tracking-widest flex items-center gap-1.5">
                   <ShieldCheck className="w-3 h-3 text-emerald-400" />
                   Guardian Endpoint
                </span>
                {guardianInfo.notifications_enabled ? (
                   <span className="text-[8px] bg-emerald-500/10 text-emerald-400 px-1.5 py-0.5 rounded border border-emerald-500/20 uppercase font-mono">Alerts_On</span>
                ) : (
                   <span className="text-[8px] bg-red-500/10 text-red-400 px-1.5 py-0.5 rounded border border-red-500/20 uppercase font-mono">Alerts_Off</span>
                )}
             </div>
             <div className="space-y-2">
                <div className="flex items-center gap-3">
                   <Mail className="w-3.5 h-3.5 text-gray-600" />
                   <span className="text-[10px] font-mono text-gray-300 truncate">{guardianInfo.guardian_email || "NOT_CONFIGURED"}</span>
                </div>
                <div className="flex items-center gap-3">
                   <Phone className="w-3.5 h-3.5 text-gray-600" />
                   <span className="text-[10px] font-mono text-gray-300">{guardianInfo.guardian_phone || "NOT_CONFIGURED"}</span>
                </div>
             </div>
          </div>
        </div>

        {/* Right: Live Metrics & Analysis */}
        <div className="lg:col-span-8 space-y-4">
           {/* Live Metrics Row */}
           <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <motion.div 
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                className="bg-[#161B22] border border-gray-800 rounded p-6 flex flex-col justify-between h-[116px]"
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[10px] font-bold text-gray-500 uppercase tracking-widest">Real-Time Stress</span>
                  <Activity className="w-3.5 h-3.5 text-emerald-400" />
                </div>
                <div className="flex items-center gap-4">
                  <div className="relative w-16 h-16">
                     <svg className="w-full h-full transform -rotate-90">
                        <circle cx="32" cy="32" r="28" fill="transparent" stroke="#1F2937" strokeWidth="6" />
                        <circle 
                          cx="32" cy="32" r="28" fill="transparent" 
                          stroke={currentStress > 75 ? "#EF4444" : "#10B981"} 
                          strokeWidth="6" 
                          strokeDasharray={175.9} 
                          strokeDashoffset={175.9 - (175.9 * currentStress) / 100}
                          strokeLinecap="round"
                          className="transition-all duration-1000 ease-out"
                        />
                     </svg>
                     <div className="absolute inset-0 flex items-center justify-center">
                        <span className="text-sm font-mono font-bold text-white leading-none">{currentStress.toFixed(0)}</span>
                     </div>
                  </div>
                  <div>
                    <h3 className={`text-lg font-mono font-bold uppercase ${currentStress > 75 ? "text-red-400" : "text-emerald-400"}`}>
                      {currentStress > 75 ? "Alert" : "Stable"}
                    </h3>
                    <p className="text-[9px] text-gray-500 font-mono italic uppercase tracking-tighter mt-0.5">Threshold: 80%</p>
                  </div>
                </div>
              </motion.div>

              <motion.div 
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.1 }}
                className="bg-[#161B22] border border-gray-800 rounded p-6 flex flex-col justify-between h-[116px]"
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[10px] font-bold text-gray-500 uppercase tracking-widest">Facial Mapping</span>
                  <Brain className="w-3.5 h-3.5 text-blue-400" />
                </div>
                <div className="flex items-center gap-4">
                  <div className={`w-12 h-12 rounded-lg flex items-center justify-center ${isMonitoring ? "bg-emerald-500/10 border border-emerald-500/20" : "bg-gray-800/30 border border-gray-700/30"}`}>
                    <User className={`w-6 h-6 ${isMonitoring ? "text-emerald-400" : "text-gray-600"}`} />
                  </div>
                  <div>
                    <h3 className="text-lg font-mono font-bold text-white capitalize">{logs[0]?.face_emotion || "---"}</h3>
                    <p className="text-[9px] text-gray-500 uppercase mt-0.5">Primary Expression</p>
                  </div>
                </div>
              </motion.div>
           </div>

           {/* Cognitive Signal Translation & Decoder */}
           <div className="bg-[#161B22] border border-gray-800 rounded overflow-hidden relative group">
              <div className="px-6 py-3 border-b border-gray-800/50 bg-black/20 flex items-center justify-between">
                 <div className="flex items-center gap-3">
                    <div className={`w-2 h-2 rounded-full animate-pulse shadow-[0_0_8px] ${JSON.parse(logs[0]?.details || '{}').is_simulated ? "bg-amber-500 shadow-amber-500" : "bg-emerald-500 shadow-[#10b981]"}`} />
                    <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest leading-none">
                      Cognitive Signal Translation 
                      {JSON.parse(logs[0]?.details || '{}').is_simulated && <span className="ml-2 text-amber-500">[SIMULATION]</span>}
                    </span>
                 </div>
                 <div className="flex items-center gap-3">
                    {isSpeaking && (
                      <motion.div 
                        initial={{ opacity: 0, x: 10 }}
                        animate={{ opacity: 1, x: 0 }}
                        className="flex items-center gap-2 bg-blue-500/10 px-2 py-0.5 rounded border border-blue-500/20"
                      >
                         <div className="flex gap-0.5">
                            {[0.4, 0.7, 0.3, 0.9].map((h, i) => (
                              <motion.div 
                                key={i}
                                animate={{ height: [4, 10, 6, 8] }}
                                transition={{ repeat: Infinity, duration: 0.5, delay: i * 0.1 }}
                                className="w-0.5 bg-blue-400"
                              />
                            ))}
                         </div>
                         <span className="text-[8px] font-mono text-blue-400 font-bold">MFCC_LOCK</span>
                      </motion.div>
                    )}
                    <button 
                      onClick={handleManualCapture}
                      className="px-2 py-1 bg-emerald-500/5 hover:bg-emerald-500/10 border border-emerald-500/20 rounded text-[9px] font-mono text-emerald-400 uppercase flex items-center gap-2 transition-all"
                    >
                      <Send className="w-3 h-3" />
                      Sync_Capture
                    </button>
                 </div>
              </div>

              <div className="p-6 grid grid-cols-1 md:grid-cols-12 gap-6">
                {/* Decoder Matrix */}
                <div className="md:col-span-4 space-y-4">
                  <div className="space-y-1.5">
                    <div className="flex justify-between items-center text-[8px] font-mono text-gray-500 uppercase">
                      <span>Visual_Matrix (Weight: 50%)</span>
                      <span className="text-emerald-400">
                        {logs[0]?.face_emotion || "Idle"}
                        {logs[0] && ` (${activeLogDetails?.face_confidence !== undefined ? activeLogDetails.face_confidence : 85}%)`}
                      </span>
                    </div>
                    <div className="h-1 bg-gray-800 rounded-full overflow-hidden">
                       <motion.div 
                        initial={{ width: 0 }}
                        animate={{ 
                          width: logs[0] 
                            ? `${activeLogDetails?.face_confidence !== undefined ? activeLogDetails.face_confidence : 85}%` 
                            : "20%" 
                        }}
                        className="h-full bg-emerald-500/50" 
                       />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex justify-between items-center text-[8px] font-mono text-gray-500 uppercase">
                      <span>Acoustic_Vector (Weight: 30%)</span>
                      <span className="text-blue-400">
                        {logs[0]?.voice_emotion || "No Signal"}
                        {logs[0] && ` (${activeLogDetails?.voice_confidence !== undefined ? activeLogDetails.voice_confidence : 60}%)`}
                      </span>
                    </div>
                    <div className="h-1 bg-gray-800 rounded-full overflow-hidden">
                       <motion.div 
                        initial={{ width: 0 }}
                        animate={{ 
                          width: logs[0] 
                            ? `${activeLogDetails?.voice_confidence !== undefined ? activeLogDetails.voice_confidence : 60}%` 
                            : "10%" 
                        }}
                        className="h-full bg-blue-500/50" 
                       />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex justify-between items-center text-[8px] font-mono text-gray-500 uppercase">
                      <span>Linguistic_Flux (Weight: 20%)</span>
                      <span className="text-indigo-400">
                        {logs[0]?.text_sentiment || "Wait"}
                        {logs[0] && ` (${activeLogDetails?.text_confidence !== undefined ? activeLogDetails.text_confidence : 70}%)`}
                      </span>
                    </div>
                    <div className="h-1 bg-gray-800 rounded-full overflow-hidden">
                       <motion.div 
                        initial={{ width: 0 }}
                        animate={{ 
                          width: logs[0] 
                            ? `${activeLogDetails?.text_confidence !== undefined ? activeLogDetails.text_confidence : 70}%` 
                            : "30%" 
                        }}
                        className="h-full bg-indigo-500/50" 
                       />
                    </div>
                  </div>
                </div>

                {/* Analysis Breakdown */}
                <div className="md:col-span-8 flex flex-col justify-center">
                  {logs[0] ? (
                    <div className="space-y-4">
                       <div className="space-y-2">
                          <div className="flex items-center gap-2">
                             <Send className="w-3.5 h-3.5 text-blue-400" />
                             <span className="text-[10px] font-bold text-gray-500 uppercase tracking-widest">Semantic Translation</span>
                          </div>
                          <p className="text-sm text-gray-300 font-sans leading-relaxed italic border-l-2 border-blue-500/30 pl-4 py-1">
                            “{activeLogDetails?.translation || "Decoding linguistic intent..."}”
                          </p>
                       </div>
                       
                       <div className="space-y-2">
                          <div className="flex items-center gap-2">
                             <Activity className="w-3.5 h-3.5 text-emerald-400" />
                             <span className="text-[10px] font-bold text-gray-500 uppercase tracking-widest">Biological Synthesis</span>
                          </div>
                          <p className="text-[11px] text-gray-400 font-sans leading-relaxed border-l-2 border-emerald-500/30 pl-4 py-1">
                            {activeLogDetails?.analysis || "Synthesizing biometric signals..."}
                          </p>
                       </div>

                       <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-[9px] font-mono text-gray-600 uppercase">
                          <span>
                            FUSION_CONFIDENCE: <span className="text-emerald-400 font-bold">{fusionConfidence}%</span>
                          </span>
                          <span>|</span>
                          <span>
                            LATENCY: <span className="text-gray-400">{activeLogDetails?.is_simulated ? "7MS" : "284MS"}</span>
                          </span>
                          <span>|</span>
                          <span>
                            ALGORITHM: <span className="text-blue-400 font-bold">BIOMETRIC_FUSION (50:30:20)</span>
                          </span>
                       </div>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center h-full py-4 opacity-50 space-y-3">
                       <div className="flex gap-2">
                          <div className="w-1.5 h-1.5 bg-gray-600 rounded-full animate-bounce" style={{ animationDelay: '0s' }} />
                          <div className="w-1.5 h-1.5 bg-gray-600 rounded-full animate-bounce" style={{ animationDelay: '0.2s' }} />
                          <div className="w-1.5 h-1.5 bg-gray-600 rounded-full animate-bounce" style={{ animationDelay: '0.4s' }} />
                       </div>
                       <span className="text-[10px] text-gray-600 font-mono uppercase tracking-[0.3em]">Synchronizing Translation Engines</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Decorative elements */}
              <div className="absolute top-0 right-0 w-32 h-32 bg-emerald-500/5 rounded-full blur-3xl pointer-events-none" />
              <div className="absolute bottom-0 left-0 w-24 h-24 bg-blue-500/5 rounded-full blur-2xl pointer-events-none" />
           </div>
        </div>
      </div>

      <div className="h-px bg-gray-800/50 w-full" />

      {/* Critical Alerts Grid */}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}
        className="bg-[#1a0b0d] border border-red-950/80 rounded-lg p-5 shadow-2xl relative overflow-hidden group"
      >
        {/* Glow decoration */}
        <div className="absolute top-0 right-0 w-36 h-36 bg-red-600/5 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-0 w-24 h-24 bg-red-800/5 rounded-full blur-2xl pointer-events-none" />

        <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-red-950/60 pb-3.5 mb-4 gap-2">
          <div className="flex items-center gap-2.5">
            <div className="relative">
              <span className="absolute inline-flex h-2.5 w-2.5 rounded-full bg-red-500 opacity-75 animate-ping" />
              <AlertTriangle className="w-5 h-5 text-red-500 relative" />
            </div>
            <div>
              <h3 className="text-xs font-bold text-red-400 uppercase tracking-widest font-mono flex items-center gap-2">
                Critical Alerts Grid
                {criticalLogs.length > 0 && (
                  <span className="text-[9px] bg-red-500 text-black font-bold px-1.5 py-0.5 rounded-full animate-pulse">
                    {criticalLogs.length} TRIGGERED
                  </span>
                )}
              </h3>
              <p className="text-[9px] text-gray-500 font-mono uppercase tracking-lighter mt-0.5">
                Biometric safety envelope anomalies exceeding 85% stress limit
              </p>
            </div>
          </div>
          <span className="text-[8.5px] font-mono text-red-400/60 border border-red-950/80 bg-red-950/20 px-2 py-0.5 rounded uppercase self-start sm:self-center">
            Active Warning Sentinel
          </span>
        </div>

        {criticalLogs.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {criticalLogs.slice(0, 6).map((log, index) => {
              let parsedDetails: any = {};
              try {
                parsedDetails = typeof log.details === "string" ? JSON.parse(log.details) : log.details;
              } catch {
                parsedDetails = {};
              }

              return (
                <div 
                  key={log.id || index}
                  className="bg-[#0f0506] border border-red-950/30 rounded p-4 relative overflow-hidden hover:border-red-500/30 transition-all duration-300 shadow-md group/card flex flex-col justify-between"
                >
                  <div className="absolute top-0 bottom-0 left-0 w-[3px] bg-red-600" />
                  
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[9px] font-mono font-bold text-red-400 uppercase tracking-wider bg-red-950/40 px-1.5 py-0.5 rounded border border-red-500/10">
                        {log.face_emotion ? log.face_emotion.toUpperCase() : "STRESS_SPIKE"} DETECTED
                      </span>
                      <div className="flex items-center gap-1.5 font-mono text-[9px] text-gray-500">
                        <Clock className="w-3 h-3 text-red-500/60" />
                        <span>{parseDBTimestamp(log.timestamp).toLocaleTimeString([], { hour12: false })}</span>
                      </div>
                    </div>

                    <div className="flex items-baseline gap-2 mt-2 mb-3">
                      <span className="text-xl font-mono font-black text-red-500 tracking-tight">
                        {Math.round(log.stress_score)}%
                      </span>
                      <span className="text-[8.5px] font-mono font-bold text-gray-500 uppercase">STRESS OVERLOAD</span>
                    </div>

                    <div className="space-y-2 text-[10px] bg-black/40 p-2.5 rounded border border-red-950/20 mb-2">
                      <div className="text-[9px] font-mono text-gray-500 uppercase tracking-widest flex items-center gap-1">
                        <span className="w-1 h-1 bg-red-500 rounded-full" /> Semantics:
                      </div>
                      <p className="text-gray-300 font-sans italic leading-relaxed">
                        “{parsedDetails.translation || "No verbal payload recorded. Subject emotional spike flagged."}”
                      </p>
                    </div>

                    {parsedDetails.analysis && (
                      <div className="text-[9.5px] font-sans text-red-400/80 leading-normal pl-2 border-l border-red-900/45 py-0.5 mb-2">
                        {parsedDetails.analysis}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-red-950/20 text-[8px] font-mono text-gray-600 uppercase tracking-wider mt-2">
                    <span>INDEX: #{index + 1}</span>
                    <span className="text-red-500/70 font-bold">CRITICAL THRESHOLD EXCEEDED</span>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="bg-[#050b07] border border-emerald-950/30 rounded p-6 flex flex-col sm:flex-row items-center gap-4 text-center sm:text-left transition-all duration-500">
            <div className="w-10 h-10 rounded-full bg-emerald-950/40 border border-emerald-500/20 flex items-center justify-center text-emerald-400 shadow-[0_0_12px_rgba(16,185,129,0.1)]">
              <ShieldCheck className="w-5 h-5 animate-pulse" />
            </div>
            <div>
              <h4 className="text-xs font-bold text-emerald-400 font-mono uppercase tracking-wider">
                System Status Nominal • Baseline Cleared
              </h4>
              <p className="text-[10px] text-gray-500 font-sans mt-0.5 leading-relaxed">
                No telemetry logs exceed the critical 85% safety baseline. Cognitive load, visual landmarks, and acoustic vector matrices are performing within comfortable, stable biological bounds. Continuous monitoring active.
              </p>
            </div>
          </div>
        )}
      </motion.div>

      <div className="h-px bg-gray-800/50 w-full" />

      {/* Analytics Layer */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* We reuse the stats here or replace them */}
        <motion.div 
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-brand-panel p-4 rounded border border-gray-800"
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] font-bold text-gray-500 uppercase tracking-widest">Stress Index (Avg)</span>
            <Activity className="w-3 h-3 text-emerald-400" />
          </div>
          <div className="flex items-baseline gap-2">
            <h3 className="text-2xl font-mono font-bold text-white">
              {(logs.reduce((acc, l) => acc + l.stress_score, 0) / (logs.length || 1)).toFixed(0)}%
            </h3>
            <span className="text-[10px] font-bold uppercase text-gray-500">Historical Avg</span>
          </div>
        </motion.div>

        <motion.div 
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          className="bg-brand-panel p-4 rounded border border-gray-800"
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] font-bold text-gray-500 uppercase tracking-widest">Primary Emotion</span>
            <Brain className="w-3 h-3 text-blue-400" />
          </div>
          <h3 className="text-xl font-mono font-bold text-white capitalize">{logs[0]?.face_emotion || "Standby"}</h3>
          <p className="text-[10px] text-gray-500 uppercase mt-1">Real-time analysis active</p>
        </motion.div>

        <motion.div 
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2 }}
          className="bg-brand-panel p-4 rounded border border-gray-800"
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] font-bold text-gray-500 uppercase tracking-widest">Data Streams</span>
            <Clock className="w-3 h-3 text-gray-400" />
          </div>
          <h3 className="text-2xl font-mono font-bold text-indigo-400">{logs.length}</h3>
          <p className="text-[10px] text-gray-500 uppercase mt-1">Packets Received</p>
        </motion.div>
      </div>

      {/* Weekly Summary Card */}
      <div className="bg-[#161B22] border border-gray-800 rounded p-6 shadow-xl relative overflow-hidden">
        <div className="absolute top-0 right-0 w-32 h-32 bg-emerald-500/5 rounded-full blur-3xl pointer-events-none" />
        
        <div className="flex flex-col md:flex-row items-baseline md:items-center justify-between border-b border-gray-800/50 pb-4 mb-5 gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-2.5 h-2.5 bg-emerald-500 rounded-full animate-pulse" />
            <h3 className="text-xs font-bold text-white uppercase tracking-widest font-mono">
              Weekly Stress Summary
            </h3>
          </div>
          <span className="text-[9px] font-mono text-gray-500 uppercase">
            Window: {weeklySummary.daysData[0].label} – {weeklySummary.daysData[6].label}
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          
          {/* Large Display Metric */}
          <div className="lg:col-span-3 bg-black/40 border border-gray-900 rounded p-4 flex flex-col items-center justify-center text-center relative">
            <span className="text-[8px] font-bold font-mono text-gray-500 uppercase tracking-widest block mb-2">7-Day Rolling Avg</span>
            
            <div className="relative py-2">
              <span className="text-4xl font-mono font-bold text-white">
                {weeklySummary.averageStress !== null ? `${weeklySummary.averageStress}%` : "---" }
              </span>
            </div>

            <p className="text-[9.5px] font-mono text-gray-400 mt-1 uppercase">
              {weeklySummary.averageStress === null 
                ? "No telemetry logs recorded" 
                : weeklySummary.averageStress > 75 
                  ? "Heightened Stress Profile" 
                  : weeklySummary.averageStress > 50 
                    ? "Moderate Cognitive Load" 
                    : "Stable Basal Balance"
              }
            </p>
          </div>

          {/* Day-by-Day Visualizer */}
          <div className="lg:col-span-6 space-y-3">
            <span className="text-[8.5px] font-bold font-mono text-gray-500 uppercase tracking-widest block">Daily Cognitive Load Baselines</span>
            
            <div className="grid grid-cols-7 gap-1.5 md:gap-2">
              {weeklySummary.daysData.map((d, idx) => (
                <div key={idx} className="bg-black/20 border border-gray-950 p-2 rounded flex flex-col items-center justify-between text-center min-h-[90px]">
                  <span className="text-[8.5px] font-mono font-bold text-gray-500 uppercase">{d.dayName}</span>
                  
                  <div className="h-10 w-3 bg-gray-900/60 rounded-full relative overflow-hidden my-1">
                    {d.avgStress !== null ? (
                      <div 
                        className={`absolute bottom-0 left-0 right-0 rounded-full ${
                          d.avgStress > 75 ? "bg-red-500" : d.avgStress > 50 ? "bg-amber-500" : "bg-emerald-500"
                        }`}
                        style={{ height: `${d.avgStress}%` }}
                      />
                    ) : (
                      <div className="absolute inset-0 bg-transparent border-t border-dashed border-gray-800" />
                    )}
                  </div>

                  <span className={`text-[8.5px] font-mono font-bold ${
                    d.avgStress !== null 
                      ? (d.avgStress > 75 ? "text-red-400" : d.avgStress > 50 ? "text-amber-400" : "text-emerald-400") 
                      : "text-gray-600"
                  }`}>
                    {d.avgStress !== null ? `${d.avgStress}%` : "Idle"}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Insights / Meta breakdown */}
          <div className="lg:col-span-3 space-y-3 font-mono text-[9.5px] text-gray-400">
            <span className="text-[8.5px] font-bold text-gray-500 uppercase tracking-widest block pb-1 border-b border-gray-900">Weekly Diagnostics</span>
            
            <div className="flex justify-between">
              <span>Active Log Count:</span>
              <span className="text-white font-bold">{weeklySummary.totalCount} packets</span>
            </div>

            <div className="flex justify-between">
              <span>Highest Stress Peak:</span>
              <span className="text-red-400 font-bold">
                {weeklySummary.highestDay?.avgStress !== null && weeklySummary.highestDay?.avgStress !== undefined 
                  ? `${weeklySummary.highestDay.avgStress}% (${weeklySummary.highestDay.dayName})` 
                  : "N/A"
                }
              </span>
            </div>

            <div className="flex justify-between">
              <span>Lowest Stress Basal:</span>
              <span className="text-emerald-400 font-bold">
                {weeklySummary.lowestDay?.avgStress !== null && weeklySummary.lowestDay?.avgStress !== undefined 
                  ? `${weeklySummary.lowestDay.avgStress}% (${weeklySummary.lowestDay.dayName})` 
                  : "N/A"
                }
              </span>
            </div>

            <div className="pt-2 border-t border-gray-900 flex justify-between">
              <span>Guardian Syncs:</span>
              <span className="text-indigo-400 font-bold">Verified Logs Active</span>
            </div>
          </div>

        </div>
      </div>

      {/* Main Graph */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-brand-panel p-5 rounded border border-gray-800 h-[320px] flex flex-col shadow-[0_4px_20px_rgba(0,0,0,0.4)]">
          <div className="flex items-center justify-between mb-4 border-b border-gray-800 pb-2">
            <h3 className="text-[11px] font-bold text-gray-400 uppercase tracking-widest">
              Biometric Stress Timeline
            </h3>
            <div className="flex items-center gap-4 text-[9px] font-mono">
               <div className="flex items-center gap-1.5">
                  <div className="w-2 h-2 rounded-full bg-emerald-500/20 border border-emerald-500/50" />
                  <span className="text-gray-500">Normal</span>
               </div>
               <div className="flex items-center gap-1.5">
                  <div className="w-2 h-2 rounded-full bg-red-500/20 border border-red-500/50" />
                  <span className="text-gray-500">Peak</span>
               </div>
            </div>
          </div>
          <div className="flex-1 min-h-0">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData}>
                <defs>
                  <linearGradient id="colorStress" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10B981" stopOpacity={0.2}/>
                    <stop offset="95%" stopColor="#10B981" stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#1F2937" />
                <XAxis 
                  dataKey="time" 
                  axisLine={false} 
                  tickLine={false} 
                  tick={{ fontSize: 10, fill: '#6B7280', fontFamily: 'JetBrains Mono' }} 
                />
                <YAxis hide domain={[0, 100]} />
                <Tooltip content={<CustomTooltip />} />
                <Area 
                  type="monotone" 
                  dataKey="avg_stress" 
                  stroke="#10B981" 
                  strokeWidth={2} 
                  fillOpacity={1} 
                  fill="url(#colorStress)" 
                  animationDuration={1500}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-brand-panel p-5 rounded border border-gray-800 h-[320px] flex flex-col">
          <h3 className="text-[11px] font-bold text-gray-400 uppercase mb-4 border-b border-gray-800 pb-2 tracking-widest">
            Emotion Distribution
          </h3>
          <div className="flex-1 min-h-0 flex items-center">
             <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={pieData}
                  innerRadius={50}
                  outerRadius={70}
                  paddingAngle={5}
                  dataKey="value"
                >
                  {pieData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip 
                  contentStyle={{ backgroundColor: '#161B22', borderRadius: '4px', border: '1px solid #374151', fontSize: '10px', fontFamily: 'JetBrains Mono' }}
                  itemStyle={{ fontSize: '10px' }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2">
            {pieData.map((entry, index) => (
              <div key={entry.name} className="flex items-center gap-2">
                <div className="w-1.5 h-1.5 rounded-sm" style={{ backgroundColor: COLORS[index % COLORS.length] }} />
                <span className="text-[10px] text-gray-400 capitalize font-mono leading-none">{entry.name}</span>
                <span className="text-[10px] text-gray-500 font-mono ml-auto">{entry.value}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* History Table */}
      <div className="bg-brand-panel rounded border border-gray-800 overflow-hidden">
        <div className="px-5 py-3 border-b border-gray-800 bg-[#1C2128] flex flex-wrap items-center justify-between gap-4">
          <h3 className="text-[11px] font-bold text-gray-400 uppercase tracking-widest">Bio-Signal Event Log</h3>
          
          <div className="flex items-center gap-3">
            <div className="relative flex items-center">
              <Search className="absolute left-2 w-3 h-3 text-gray-600" />
              <input 
                type="text" 
                placeholder="SEARCH SIGNALS..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="bg-black border border-gray-800 rounded px-7 py-1 text-[9px] font-mono text-emerald-400 focus:outline-none focus:border-emerald-500/50 w-40"
              />
            </div>
            
            <div className="flex items-center gap-2 bg-black border border-gray-800 rounded px-2 py-1">
              <Filter className="w-3 h-3 text-gray-600" />
              <select 
                value={emotionFilter}
                onChange={(e) => setEmotionFilter(e.target.value)}
                className="bg-transparent text-[9px] font-mono text-gray-400 focus:outline-none uppercase appearance-none cursor-pointer"
              >
                <option value="all">ALL_EMOTIONS</option>
                {/* Dynamically get distinct emotions from current logs for filter */}
                {Array.from(new Set(logs.map(l => l.face_emotion))).map(emotion => (
                  <option key={emotion} value={emotion}>{emotion.toUpperCase()}</option>
                ))}
              </select>
            </div>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left font-mono text-[10px]">
            <thead>
              <tr className="bg-[#1C2128] text-gray-500 uppercase border-b border-gray-800">
                <th className="px-5 py-2 font-bold whitespace-nowrap">Timestamp</th>
                <th className="px-5 py-2 font-bold">Face_Lnd</th>
                <th className="px-5 py-2 font-bold">Voice_Tne</th>
                <th className="px-5 py-2 font-bold">Txt_Snt</th>
                <th className="px-5 py-2 font-bold">Stress_Idx</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800">
              {filteredLogs.slice(0, 15).map((log) => (
                <tr key={log.id} className="hover:bg-gray-800/50 transition-colors">
                  <td className="px-5 py-2 text-gray-500 whitespace-nowrap">
                    {parseDBTimestamp(log.timestamp).toLocaleTimeString([], { hour12: false })}
                  </td>
                  <td className="px-5 py-2 text-emerald-400 uppercase">{log.face_emotion}</td>
                  <td className="px-5 py-2 text-blue-400 uppercase">{log.voice_emotion}</td>
                  <td className="px-5 py-2 text-gray-300 uppercase">{log.text_sentiment}</td>
                  <td className="px-5 py-2">
                    <div className="flex items-center gap-2">
                      <div className="w-12 bg-gray-800 h-1 rounded-full overflow-hidden">
                        <div 
                          className={`h-full ${log.stress_score > 75 ? "bg-red-500 shadow-[0_0_4px_#ef4444]" : "bg-emerald-500"}`}
                          style={{ width: `${log.stress_score}%` }}
                        />
                      </div>
                      <span className={`font-bold ${log.stress_score > 75 ? "text-red-400" : "text-emerald-400"}`}>
                        {Math.round(log.stress_score)}%
                      </span>
                    </div>
                  </td>
                </tr>
              ))}
              {filteredLogs.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-gray-600 font-mono text-[10px]">NO_MATCHING_SIGNALS_DETECTED</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
