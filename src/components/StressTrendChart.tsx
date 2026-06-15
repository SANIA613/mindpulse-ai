import React, { useMemo } from "react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";
import { Activity, TrendingUp, AlertCircle, Clock } from "lucide-react";
import { motion } from "motion/react";

const parseDBTimestamp = (tStr: string): Date => {
  if (!tStr) return new Date();
  const formatted = tStr.includes("T") ? tStr : tStr.replace(" ", "T");
  const finished = formatted.endsWith("Z") ? formatted : formatted + "Z";
  return new Date(finished);
};

interface LogItem {
  id: number;
  timestamp: string;
  face_emotion: string;
  voice_emotion: string;
  text_sentiment: string;
  stress_score: number;
}

interface StressTrendChartProps {
  logs: LogItem[];
}

export default function StressTrendChart({ logs }: StressTrendChartProps) {
  // Filter for last 24 hours
  const filteredData = useMemo(() => {
    const now = Date.now();
    const twentyFourHoursAgo = now - 24 * 60 * 60 * 1000;

    const last24hLogs = logs.filter((log) => {
      const logTime = parseDBTimestamp(log.timestamp).getTime();
      return logTime >= twentyFourHoursAgo;
    });

    // Fallback: If no logs in the last 24 hours, use up to 15 of the latest logs
    // to prevent showing an entirely empty panel for a freshly loaded database.
    const logsToProcess = last24hLogs.length > 0 ? last24hLogs : logs.slice(0, 15);

    // Sort chronologically (oldest to newest)
    return [...logsToProcess]
      .sort((a, b) => parseDBTimestamp(a.timestamp).getTime() - parseDBTimestamp(b.timestamp).getTime())
      .map((log) => ({
        timestamp: parseDBTimestamp(log.timestamp).getTime(),
        timeLabel: parseDBTimestamp(log.timestamp).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
        fullTime: parseDBTimestamp(log.timestamp).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        }),
        dateLabel: parseDBTimestamp(log.timestamp).toLocaleDateString([], {
          month: "short",
          day: "numeric",
        }),
        stress: Math.round(log.stress_score * 10) / 10,
        face_emotion: log.face_emotion,
        voice_emotion: log.voice_emotion || "Standby",
      }));
  }, [logs]);

  // Statistics over the last 24 hours (or display subset)
  const stats = useMemo(() => {
    if (filteredData.length === 0) {
      return { avg: 0, peak: 0, count: 0, isFallback: false };
    }
    const sum = filteredData.reduce((acc, curr) => acc + curr.stress, 0);
    const avg = Math.round((sum / filteredData.length) * 10) / 10;
    const peak = Math.max(...filteredData.map((d) => d.stress));
    
    // Check if the source is indeed in the last 24 hours
    const now = Date.now();
    const twentyFourHoursAgo = now - 24 * 60 * 60 * 1000;
    const real24hCount = logs.filter(
      (log) => parseDBTimestamp(log.timestamp).getTime() >= twentyFourHoursAgo
    ).length;

    return {
      avg,
      peak,
      count: filteredData.length,
      isFallback: real24hCount === 0 && logs.length > 0,
    };
  }, [filteredData, logs]);

  const CustomTooltip = ({ active, payload }: any) => {
    if (active && payload && payload.length) {
      const data = payload[0].payload;
      const isExtreme = data.stress > 80;
      return (
        <div className="bg-[#0F1115]/95 border border-gray-800 p-3 rounded shadow-2xl font-mono text-left max-w-[220px] backdrop-blur-md">
          <div className="flex items-center justify-between gap-4 mb-1.5 border-b border-gray-800 pb-1">
            <span className="text-[9px] text-gray-500">{data.dateLabel}</span>
            <span className="text-[9px] text-emerald-400 font-bold">{data.fullTime}</span>
          </div>
          <div className="space-y-1">
            <div className="flex justify-between items-center">
              <span className="text-[10px] text-gray-400">Stress Index:</span>
              <span
                className={`text-xs font-bold font-mono ${
                  isExtreme ? "text-red-400 animate-pulse" : "text-emerald-400"
                }`}
              >
                {data.stress}%
              </span>
            </div>
            <div className="flex justify-between items-center gap-4">
              <span className="text-[9px] text-gray-500">Visual Hint:</span>
              <span className="text-[9px] text-gray-300 capitalize truncate max-w-[100px]">{data.face_emotion}</span>
            </div>
            <div className="flex justify-between items-center gap-4">
              <span className="text-[9px] text-gray-500">Acoustic:</span>
              <span className="text-[9px] text-gray-300 capitalize truncate max-w-[120px]">{data.voice_emotion}</span>
            </div>
          </div>
        </div>
      );
    }
    return null;
  };

  return (
    <div className="bg-brand-panel p-5 rounded border border-gray-800 relative overflow-hidden flex flex-col h-[340px] shadow-[0_4px_20px_rgba(0,0,0,0.4)]">
      {/* Background radial effects */}
      <div className="absolute top-0 right-0 w-32 h-32 bg-emerald-500/5 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-0 left-0 w-24 h-24 bg-blue-500/5 rounded-full blur-2xl pointer-events-none" />

      {/* Header section */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between border-b border-gray-800/60 pb-3 mb-4 gap-3">
        <div className="flex items-center gap-2.5">
          <div className="p-1.5 bg-emerald-500/10 border border-emerald-500/20 rounded text-emerald-400">
            <TrendingUp className="w-3.5 h-3.5" />
          </div>
          <div>
            <h3 className="text-[11px] font-bold text-gray-300 uppercase tracking-widest leading-none mb-1">
              Historical Stress Trend <span className="text-emerald-500/80 font-mono text-[9px] lowercase tracking-tighter">(last 24h)</span>
            </h3>
            <p className="text-[9px] text-gray-500 font-mono uppercase tracking-normal">
              Continuous chronological mapping
            </p>
          </div>
        </div>

        {/* Quick Micro Stats Grid */}
        <div className="flex items-center gap-4 text-right">
          <div className="px-2.5 py-1 bg-black/30 border border-gray-850 rounded flex items-center gap-2">
            <div className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-ping" />
            <div className="text-left">
              <span className="block text-[7px] text-gray-500 font-mono uppercase leading-tight">Average</span>
              <span className="block text-xs font-mono font-bold text-emerald-400">{stats.avg}%</span>
            </div>
          </div>
          <div className="px-2.5 py-1 bg-black/30 border border-gray-850 rounded flex items-center gap-2">
            <div className="w-1.5 h-1.5 bg-red-500 rounded-full" />
            <div className="text-left">
              <span className="block text-[7px] text-gray-500 font-mono uppercase leading-tight">Peak</span>
              <span className="block text-xs font-mono font-bold text-red-400">{stats.peak}%</span>
            </div>
          </div>
          <div className="px-2.5 py-1 bg-black/30 border border-gray-850 rounded flex items-center gap-2">
            <Clock className="w-3 h-3 text-blue-400" />
            <div className="text-left">
              <span className="block text-[7px] text-gray-500 font-mono uppercase leading-tight">Packets</span>
              <span className="block text-xs font-mono font-bold text-blue-400">{stats.count}</span>
            </div>
          </div>
        </div>
      </div>

      {stats.isFallback && (
        <div className="mb-2 bg-amber-500/5 border border-amber-500/10 rounded px-2.5 py-1.5 flex items-center gap-2">
          <AlertCircle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
          <span className="text-[8px] font-mono text-amber-400 uppercase tracking-normal leading-normal">
            No bio-recordings found within the strict 24h interval. Displaying historical session logs as fallback reference.
          </span>
        </div>
      )}

      {/* Recharts Container */}
      <div className="flex-1 min-h-0 w-full relative">
        {filteredData.length === 0 ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
            <Activity className="w-8 h-8 text-gray-700 animate-pulse mb-3" />
            <p className="text-[10px] font-mono uppercase tracking-widest text-gray-500">
              No bio-telemetry registered in database.
            </p>
            <p className="text-[9px] text-gray-600 font-sans mt-1">
              Activate the Live Analysis stream to record and chart cognitive signals dynamically.
            </p>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={filteredData}
              margin={{ top: 5, right: 5, left: -25, bottom: 5 }}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke="#1F2937"
                opacity={0.4}
              />
              <XAxis
                dataKey="timeLabel"
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 9, fill: "#4B5563", fontFamily: "JetBrains Mono" }}
              />
              <YAxis
                domain={[0, 100]}
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 9, fill: "#4B5563", fontFamily: "JetBrains Mono" }}
                tickFormatter={(val) => `${val}%`}
              />
              <Tooltip content={<CustomTooltip />} />
              <Line
                type="monotone"
                dataKey="stress"
                stroke="#10B981"
                strokeWidth={2}
                dot={{
                  r: 3,
                  stroke: "#10B981",
                  strokeWidth: 1,
                  fill: "#0F1115",
                }}
                activeDot={{
                  r: 5,
                  stroke: "#10B981",
                  strokeWidth: 2,
                  fill: "#10B981",
                }}
                animationDuration={1200}
              />
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}
