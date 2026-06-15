import React, { useState, useEffect, useRef } from "react";
import { Clock, Search, Filter, Brain, Activity, User, MessageSquare, Mic, MicOff, ChevronRight, Calendar } from "lucide-react";
import { motion } from "motion/react";

interface HistoryProps {
  logs: any[];
}

const AudioPlayButton = ({ audioB64 }: { audioB64: string }) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const togglePlay = () => {
    if (isPlaying) {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      }
      setIsPlaying(false);
    } else {
      if (!audioRef.current) {
        audioRef.current = new Audio(audioB64);
        audioRef.current.onended = () => {
          setIsPlaying(false);
        };
      }
      audioRef.current.play().catch(err => {
        console.error("Playback failed:", err);
        setIsPlaying(false);
      });
      setIsPlaying(true);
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
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[8px] font-bold font-mono uppercase transition-all tracking-wider cursor-pointer ${
        isPlaying 
          ? "bg-amber-500/20 text-amber-400 border border-amber-500/40 animate-pulse" 
          : "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 hover:bg-emerald-500/20"
      }`}
    >
      {isPlaying ? (
        <>
          <span className="w-1 h-1 bg-amber-400 rounded-full animate-ping"></span>
          STOP
        </>
      ) : (
        <>
          <Mic className="w-2 h-2 text-emerald-400" />
          PLAY VOICE
        </>
      )}
    </button>
  );
};

const parseDBTimestamp = (tStr: string): Date => {
  if (!tStr) return new Date();
  const formatted = tStr.includes("T") ? tStr : tStr.replace(" ", "T");
  const finished = formatted.endsWith("Z") ? formatted : formatted + "Z";
  return new Date(finished);
};

export default function History({ logs }: HistoryProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [filter, setFilter] = useState("all");

  const filteredLogs = logs.filter(log => {
    const matchesSearch = log.face_emotion.toLowerCase().includes(searchQuery.toLowerCase()) || 
                         (log.details && JSON.parse(log.details).analysis?.toLowerCase().includes(searchQuery.toLowerCase()));
    
    if (filter === "all") return matchesSearch;
    if (filter === "high_stress") return matchesSearch && log.stress_score > 75;
    if (filter === "voice_present") return matchesSearch && log.voice_emotion && log.voice_emotion !== "No voice detected";
    return matchesSearch;
  });

  const getDayLabel = (dateStr: string) => {
    const date = parseDBTimestamp(dateStr);
    const today = new Date();
    if (date.toDateString() === today.toDateString()) return "Today";
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);
    if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  };

  const groupedLogs = filteredLogs.reduce((acc: any, log) => {
    const day = getDayLabel(log.timestamp);
    if (!acc[day]) acc[day] = [];
    acc[day].push(log);
    return acc;
  }, {});

  return (
    <div className="space-y-6">
      {/* Search and Filters */}
      <div className="flex flex-col md:flex-row gap-4 items-center justify-between border-b border-gray-800 pb-6">
        <div className="relative w-full md:w-96">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
          <input 
            type="text" 
            placeholder="Query temporal log database..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-brand-panel border border-gray-800 rounded px-10 py-2.5 text-[11px] font-mono text-gray-300 focus:border-emerald-500/30 outline-none placeholder:text-gray-700 transition-all"
          />
        </div>
        <div className="flex items-center gap-2 w-full md:w-auto overflow-x-auto pb-2 md:pb-0">
          <Filter className="w-3.5 h-3.5 text-gray-500 mr-2 shrink-0" />
          {[
            { id: "all", label: "All_Vectors" },
            { id: "high_stress", label: "Critical_Stress" },
            { id: "voice_present", label: "Acoustic_Signals" }
          ].map(f => (
            <button
              key={f.id}
              onClick={() => setFilter(f.id)}
              className={`px-3 py-1.5 rounded text-[9px] font-bold uppercase tracking-widest transition-all whitespace-nowrap ${
                filter === f.id 
                ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/30" 
                : "text-gray-500 border border-transparent hover:text-gray-300"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Timeline Logs */}
      <div className="space-y-10">
        {Object.entries(groupedLogs).length === 0 ? (
          <div className="h-64 flex flex-col items-center justify-center text-gray-500 border border-dashed border-gray-800 rounded-lg">
             <Calendar className="w-8 h-8 mb-4 opacity-10" />
             <p className="text-[10px] uppercase font-mono tracking-widest">No entries match your search criteria</p>
          </div>
        ) : (
          Object.entries(groupedLogs).map(([day, dayLogs]: any) => (
            <section key={day} className="space-y-4">
              <div className="flex items-center gap-4">
                <span className="text-[10px] font-bold text-gray-600 uppercase tracking-[0.3em] pl-1 whitespace-nowrap">{day}</span>
                <div className="h-px bg-gray-800 w-full" />
              </div>
              
              <div className="grid grid-cols-1 gap-3">
                {dayLogs.map((log: any, idx: number) => {
                  const details = JSON.parse(log.details || '{}');
                  const hasVoice = log.voice_emotion && log.voice_emotion !== "No voice detected";
                  
                  return (
                    <motion.div
                      key={log.id}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: idx * 0.05 }}
                      className="group bg-[#161B22] border border-gray-800 rounded p-4 hover:border-emerald-500/30 transition-all cursor-default"
                    >
                      <div className="flex flex-col md:flex-row md:items-center gap-4">
                        {/* Time & Stress Score */}
                        <div className="flex items-center gap-4 min-w-[140px]">
                           <div className="text-[10px] font-mono text-gray-500 group-hover:text-emerald-400 transition-colors">
                              {parseDBTimestamp(log.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                           </div>
                           <div className={`px-2 py-0.5 rounded text-[9px] font-bold font-mono tracking-tighter ${
                             log.stress_score > 75 ? "bg-red-500/10 text-red-400 border border-red-500/20" : "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                           }`}>
                             STRESS: {Math.round(log.stress_score)}%
                           </div>
                        </div>

                        {/* Analysis Content */}
                        <div className="flex-1 min-w-0">
                           <div className="flex flex-wrap items-center gap-2 mb-2">
                              {/* Face Signal */}
                              <div className="flex items-center gap-1.5 px-2 py-0.5 bg-emerald-500/5 border border-emerald-500/20 rounded">
                                <Brain className="w-2.5 h-2.5 text-emerald-400" />
                                <span className="text-[9px] font-bold text-white uppercase tracking-tighter">FACE: {log.face_emotion}</span>
                              </div>
                              
                              {/* Voice Signal */}
                              {hasVoice ? (
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <div className="flex items-center gap-1.5 px-2 py-0.5 bg-blue-500/5 border border-blue-500/20 rounded">
                                    <Mic className="w-2.5 h-2.5 text-blue-400" />
                                    <span className="text-[9px] font-bold text-blue-400 uppercase tracking-tighter">
                                      VOICE: {log.voice_emotion} {details.voice_tone && `(${details.voice_tone})`}
                                    </span>
                                  </div>
                                  {log.audio_b64 && (
                                    <AudioPlayButton audioB64={log.audio_b64} />
                                  )}
                                </div>
                              ) : (
                                <div className="flex items-center gap-1.5 px-2 py-0.5 bg-gray-800/50 border border-gray-800 rounded opacity-60">
                                  <MicOff className="w-2.5 h-2.5 text-gray-600" />
                                  <span className="text-[9px] font-bold text-gray-600 uppercase tracking-tighter">NO_VOICE</span>
                                </div>
                              )}

                              {/* Text Signal */}
                              {log.text_sentiment !== "No text provided" && (
                                <div className="flex items-center gap-1.5 px-2 py-0.5 bg-purple-500/5 border border-purple-500/20 rounded">
                                  <MessageSquare className="w-2.5 h-2.5 text-purple-400" />
                                  <span className="text-[9px] font-bold text-purple-400 uppercase tracking-tighter">TEXT: {log.text_sentiment}</span>
                                </div>
                              )}

                              {details.is_simulated && (
                                <span className="text-[8px] font-mono text-amber-500 font-bold px-1.5 py-0.5 bg-amber-500/5 border border-amber-500/20 rounded">
                                  [SIMULATED]
                                </span>
                              )}
                           </div>
                           
                           <p className="text-[11px] text-gray-400 leading-relaxed font-sans line-clamp-1 group-hover:line-clamp-none transition-all duration-300 mb-1">
                             {details.analysis || "System signal captured. Baseline established."}
                           </p>
                           {details.translation && (
                             <div className="flex items-start gap-2 mt-2 pt-2 border-t border-gray-800/50">
                               <MessageSquare className="w-3 h-3 text-blue-400/50 mt-0.5 shrink-0" />
                               <p className="text-[10px] text-blue-400 font-sans italic opacity-90 leading-tight">
                                 “{details.translation}”
                               </p>
                             </div>
                           )}
                           {hasVoice && details.voice_tone && (
                             <div className="mt-2 text-[9px] text-blue-300/40 font-mono leading-tight">
                               MFCC signal analysis suggests vocal tension correlating with acoustic {details.voice_tone.toLowerCase()} markers.
                             </div>
                           )}
                        </div>

                        {/* Indicators */}
                        <div className="hidden md:flex flex-col items-end gap-1.5 min-w-[100px]">
                            <div className="flex gap-1">
                               {log.face_emotion && (
                                 <div className="w-1.5 h-1.5 rounded-full bg-emerald-500/40" title="Face Detected" />
                               )}
                               {hasVoice && (
                                 <div className="w-1.5 h-1.5 rounded-full bg-blue-500/40" title="Voice Detected" />
                               )}
                               {log.text_sentiment !== "No text provided" && (
                                 <div className="w-1.5 h-1.5 rounded-full bg-purple-500/40" title="Text Input" />
                               )}
                            </div>
                            <span className="text-[8px] font-mono text-gray-600 uppercase tracking-widest">Secure_Hash</span>
                        </div>
                        
                        <div className="md:hidden flex justify-between items-center pt-2 mt-2 border-t border-gray-800/50">
                           <div className="flex items-center gap-2">
                             <Activity className="w-3 h-3 text-gray-600" />
                             <span className="text-[9px] font-mono text-gray-600 uppercase tracking-widest">Vector_ID: {String(log.id).slice(0, 8)}</span>
                           </div>
                           <ChevronRight className="w-3.5 h-3.5 text-gray-700" />
                        </div>
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            </section>
          ))
        )}
      </div>
    </div>
  );
}
