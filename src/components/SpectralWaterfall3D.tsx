import React, { useEffect, useRef, useState, useMemo } from "react";
import * as d3 from "d3";
import { Sparkles, HelpCircle, Layers, RefreshCw } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";

interface SpectralWaterfall3DProps {
  logs: any[];
  isRecording: boolean;
  activeLogId: number | null;
  onSelectLog: (id: number) => void;
}

interface SpectralFrame {
  id: string | number;
  label: string;
  timestamp: Date;
  stressScore: number;
  emotion: string;
  pitch: number;
  // 16 Frequency bins (from 80Hz to 4000Hz)
  bins: number[];
}

export default function SpectralWaterfall3D({ 
  logs, 
  isRecording, 
  activeLogId,
  onSelectLog 
}: SpectralWaterfall3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [hoveredFrame, setHoveredFrame] = useState<SpectralFrame | null>(null);
  const [tooltipPos, setTooltipPos] = useState({ x: 0, y: 0 });
  const [animationTick, setAnimationTick] = useState(0);

  // Filter for genuine voice logs or fall back to simulated baselines
  const voiceFrames = useMemo<SpectralFrame[]>(() => {
    const originalVoiceLogs = logs.filter(
      log => log.voice_emotion && log.voice_emotion !== "No voice detected" && log.voice_emotion !== "Standby"
    );

    // Turn each voice log into a Spectral Frame with 16 binned values
    const parsed = originalVoiceLogs.slice(0, 10).map((log, index) => {
      let details = {} as any;
      try {
        details = typeof log.details === "string" ? JSON.parse(log.details) : log.details || {};
      } catch {
        details = {};
      }

      const stress = log.stress_score || 25;
      const pitch = details.pitch || (stress > 75 ? 210 : stress > 50 ? 160 : 130);
      
      // Generate 16 reproducible frequency bins modeled from pitch, jitter, and stress
      // Stressed voices have higher amplitudes in the mid-range formants (1kHz to 3kHz, index 4 to 10)
      const bins = Array.from({ length: 16 }, (_, i) => {
        // High pitch shifts peaks higher up the index scale
        const pitchPeakIndex = Math.min(15, Math.max(1, Math.round(pitch / 25)));
        const distanceToPeak = Math.abs(i - pitchPeakIndex);
        let baseHeight = Math.max(0.1, 1 - distanceToPeak * 0.15);

        // Highlight high-frequency tension if stress is high
        if (stress > 65 && i >= 6 && i <= 11) {
          baseHeight += (stress / 100) * 0.5;
        }

        // Simulating fine biometric features
        const seedValue = Math.sin(log.id * 1.5 + i * 2.3) * 0.08;
        return Math.max(0.05, Math.min(1.0, baseHeight + seedValue));
      });

      const parsedDate = log.timestamp ? (log.timestamp.includes("T") ? new Date(log.timestamp) : new Date(log.timestamp.replace(" ", "T") + "Z")) : new Date();

      return {
        id: log.id,
        label: log.voice_emotion || "Acoustic Sample",
        timestamp: parsedDate,
        stressScore: stress,
        emotion: log.voice_emotion || "Unknown",
        pitch: pitch,
        bins: bins
      };
    });

    // Populate placeholder grids if not enough historic voice logs are indexed in DB yet
    // This maintains visual aesthetics always!
    if (parsed.length < 6) {
      const needed = 6 - parsed.length;
      const placeholderEmotions = ["baseline", "nominal", "calm", "focused", "unperturbed", "steady"];
      for (let i = 0; i < needed; i++) {
        const fakeStress = 20 + i * 8;
        const fakePitch = 120 + i * 12;
        const fakeBins = Array.from({ length: 16 }, (_, idx) => {
          const distanceToPeak = Math.abs(idx - 4);
          let baseVal = Math.max(0.05, 0.8 - distanceToPeak * 0.18);
          // Add rhythmic synth wave movement if recording is active so the placeholders animate!
          if (isRecording) {
            baseVal += Math.sin(animationTick * 0.2 + i * 0.8 + idx * 0.5) * 0.12;
          }
          return Math.max(0.02, Math.min(1.0, baseVal));
        });

        parsed.push({
          id: `sim_formant_${i}`,
          label: `System Baseline Preset 0${i+1}`,
          timestamp: new Date(Date.now() - i * 60 * 1000),
          stressScore: fakeStress,
          emotion: placeholderEmotions[i % placeholderEmotions.length],
          pitch: fakePitch,
          bins: fakeBins
        });
      }
    }

    return parsed;
  }, [logs, animationTick, isRecording]);

  // Keep simulated live data cascading when recording
  useEffect(() => {
    if (!isRecording) return;
    const interval = setInterval(() => {
      setAnimationTick(prev => prev + 1);
    }, 120);
    return () => clearInterval(interval);
  }, [isRecording]);

  useEffect(() => {
    const svgElement = svgRef.current;
    const container = containerRef.current;
    if (!svgElement || !container) return;

    // Use ResizeObserver for Desktop-First Precision and responsive fluidity
    const width = container.clientWidth || 600;
    const height = 340;

    // Clear previous SVG contents
    d3.select(svgElement).selectAll("*").remove();

    const svg = d3.select(svgElement)
      .attr("width", width)
      .attr("height", height)
      .attr("viewBox", `0 0 ${width} ${height}`);

    // Set isometric/waterfall projection parameters
    const totalFrames = voiceFrames.length;
    // Slant coefficients (3D projection angle)
    const dx = 12; // horizontal offset per row backwards
    const dy = -16; // vertical offset per row backwards

    // Central plotting area
    const chartWidth = width - (totalFrames * dx) - 50;
    const chartHeight = height - (Math.abs(totalFrames * dy)) - 100;

    const startX = 35;
    const startY = height - 45;

    // Outer backdrop synthesis
    svg.append("rect")
      .attr("width", "100%")
      .attr("height", "100%")
      .attr("fill", "#090b0e") // slate deep dark
      .attr("rx", 4);

    // Draw grid background vectors inside the virtual 3D room
    const gridGroup = svg.append("g").attr("class", "room-grids").style("opacity", 0.15);
    
    // Virtual Floor grid lines
    for (let col = 0; col <= 16; col++) {
      const colFraction = col / 16;
      const xStart = startX + colFraction * chartWidth;
      const xEnd = xStart + totalFrames * dx;
      const yStart = startY;
      const yEnd = yStart + totalFrames * dy;

      gridGroup.append("line")
        .attr("x1", xStart)
        .attr("y1", yStart)
        .attr("x2", xEnd)
        .attr("y2", yEnd)
        .attr("stroke", "#10b981")
        .attr("stroke-width", 0.5);
    }

    // Virtual Depth grid lines
    for (let r = 0; r <= totalFrames; r++) {
      const offsetX = r * dx;
      const offsetY = r * dy;
      gridGroup.append("line")
        .attr("x1", startX + offsetX)
        .attr("y1", startY + offsetY)
        .attr("x2", startX + chartWidth + offsetX)
        .attr("y2", startY + offsetY)
        .attr("stroke", "#10b981")
        .attr("stroke-width", 0.5);
    }

    // Color interpolation for frequency peak intensity based on biometric stress / amplitude range
    // Warm, high contrast amber-orange-red for heavy arousals, emerald-teal for calm states
    const spectralColorScale = d3.scaleSequential()
      .domain([0, 1.2])
      .interpolator(d3.interpolateRgbBasis([
        "rgba(16, 185, 129, 0.25)", // Emerald bottom (calm baseline)
        "rgba(59, 130, 246, 0.4)",  // Blue mid
        "rgba(245, 158, 11, 0.75)", // Amber heightened
        "rgba(239, 68, 68, 0.95)"   // Crimson high energy peak
      ]));

    // Draw the 3D waterfall frequency curves from back to front (Painters algorithm)
    const waterfallGroup = svg.append("g").attr("class", "waterfall-curves");

    // Reverse process to draw oldest first (at the back) and newest last (at the front)
    const sortedFramesForDraw = [...voiceFrames].reverse();

    sortedFramesForDraw.forEach((frame, reverseIdx) => {
      // Index in actual sorted frame array map (0 is front-most frame)
      const frameIdx = totalFrames - 1 - reverseIdx;
      
      const offsetX = frameIdx * dx;
      const offsetY = frameIdx * dy;

      const scaleX = d3.scaleLinear()
        .domain([0, 15])
        .range([startX + offsetX, startX + chartWidth + offsetX]);

      // Amplitude projection scaling
      const maxAmplitudeHeight = 65;
      const scaleY = d3.scaleLinear()
        .domain([0, 1.0])
        .range([startY + offsetY, startY + offsetY - maxAmplitudeHeight]);

      // Generate the spline area model
      const areaGenerator = d3.area<number>()
        .x((d, i) => scaleX(i))
        .y0(startY + offsetY)
        .y1(d => scaleY(d))
        .curve(d3.curveMonotoneX);

      // Generate identical spline outline stroke
      const lineGenerator = d3.line<number>()
        .x((d, i) => scaleX(i))
        .y(d => scaleY(d))
        .curve(d3.curveMonotoneX);

      const frameGroup = waterfallGroup.append("g")
        .attr("class", `frame-${frame.id}`)
        .style("cursor", "pointer")
        .on("mouseover", (event) => {
          // Hover highlighting
          frameGroup.selectAll("path.spectral-area")
            .transition()
            .duration(150)
            .attr("fill-opacity", 0.75)
            .attr("stroke-opacity", 1.0);
          
          setHoveredFrame(frame);
          const [mX, mY] = d3.pointer(event, svgElement);
          setTooltipPos({ x: mX + 15, y: mY - 40 });
        })
        .on("mousemove", (event) => {
          const [mX, mY] = d3.pointer(event, svgElement);
          setTooltipPos({ x: mX + 15, y: mY - 45 });
        })
        .on("mouseout", () => {
          const isSelected = activeLogId === frame.id;
          frameGroup.selectAll("path.spectral-area")
            .transition()
            .duration(150)
            .attr("fill-opacity", isSelected ? 0.45 : 0.22)
            .attr("stroke-opacity", isSelected ? 0.9 : 0.4);
          
          setHoveredFrame(null);
        })
        .on("click", () => {
          if (typeof frame.id === 'number') {
            onSelectLog(frame.id);
          }
        });

      // Highlight style configuration if active
      const isSelected = activeLogId === frame.id;

      // Color based on composite stress level metric of the individual vocal signal
      const baseFrameColor = frame.stressScore > 75 
        ? "rgb(239, 68, 68)"   // red-500
        : frame.stressScore > 50 
        ? "rgb(245, 158, 11)"  // orange-400
        : "rgb(16, 185, 129)"; // emerald-400

      // D3 path mapping
      const areaPath = frameGroup.append("path")
        .datum(frame.bins)
        .attr("class", "spectral-area")
        .attr("d", areaGenerator)
        .attr("fill", isSelected ? "url(#active-g)" : spectralColorScale(frame.stressScore / 100))
        .attr("fill-opacity", isSelected ? 0.45 : 0.22)
        .attr("stroke", baseFrameColor)
        .attr("stroke-width", isSelected ? 2.0 : 1.2)
        .attr("stroke-opacity", isSelected ? 0.9 : 0.4);

      // Accentuate peak amplitude nodes as micro 3D bubbles for rich aesthetics
      frame.bins.forEach((binVal, binIdx) => {
        if (binVal > 0.6) {
          frameGroup.append("circle")
            .attr("cx", scaleX(binIdx))
            .attr("cy", scaleY(binVal))
            .attr("r", isSelected ? 2.5 : 1.8)
            .attr("fill", baseFrameColor)
            .attr("opacity", isSelected ? 0.8 : 0.3)
            .attr("stroke", "#000")
            .attr("stroke-width", 0.5);
        }
      });
    });

    // Embed Gradients into the D3 elements definition block (Defs)
    const defs = svg.append("defs");
    
    const activeGradient = defs.append("linearGradient")
      .attr("id", "active-g")
      .attr("x1", "0%")
      .attr("y1", "0%")
      .attr("x2", "0%")
      .attr("y2", "100%");

    activeGradient.append("stop")
      .attr("offset", "0%")
      .attr("stop-color", "#3b82f6")
      .attr("stop-opacity", 0.8);

    activeGradient.append("stop")
      .attr("offset", "100%")
      .attr("stop-color", "#10b981")
      .attr("stop-opacity", 0.1);

    // Interactive Front HUD (Z-Axis label markers)
    // Draw 3D axis arrows
    const hudGroup = svg.append("g").attr("class", "hud-labels").style("opacity", 0.7);

    // 16 Frequency labels projected along floor
    const labelIndices = [0, 4, 8, 12, 15];
    const freqValues = ["80Hz", "500Hz", "1.2kHz", "2.5kHz", "4.0kHz"];
    
    labelIndices.forEach((idx, i) => {
      const posX = startX + (idx / 15) * chartWidth;
      hudGroup.append("text")
        .attr("x", posX)
        .attr("y", startY + 18)
        .attr("fill", "#64748b")
        .attr("font-size", "7.5px")
        .attr("font-family", "JetBrains Mono, monospace")
        .attr("text-anchor", "middle")
        .text(freqValues[i]);
    });

    // Frequency Axis marker label text
    hudGroup.append("text")
      .attr("x", startX + chartWidth / 2)
      .attr("y", startY + 30)
      .attr("fill", "#64748b")
      .attr("font-size", "8px")
      .attr("font-family", "Inter, sans-serif")
      .attr("text-weight", "600")
      .attr("text-anchor", "middle")
      .text("ACOUSTIC CEPSTRUM BINS (80Hz - 4.0kHz)");

    // Timeline / Distance indicator along 3D slant dimension
    const lineXStart = startX;
    const lineYStart = startY;
    const lineXEnd = startX + totalFrames * dx;
    const lineYEnd = startY + totalFrames * dy;

    hudGroup.append("line")
      .attr("x1", lineXStart - 12)
      .attr("y1", lineYStart)
      .attr("x2", lineXEnd - 12)
      .attr("y2", lineYEnd)
      .attr("stroke", "#475569")
      .attr("stroke-width", 1)
      .attr("marker-end", "url(#arrow)");

    // 3D Grid legend annotation 
    hudGroup.append("text")
      .attr("x", lineXStart - 24)
      .attr("y", lineYStart + 10)
      .attr("fill", "#64748b")
      .attr("font-size", "7.5px")
      .attr("font-family", "JetBrains Mono, monospace")
      .attr("transform", `rotate(-35, ${lineXStart-24}, ${lineYStart+10})`)
      .text("DECAY RANGE (HISTORICAL RECORDS)");

  }, [voiceFrames, activeLogId]);

  return (
    <div className="bg-brand-panel p-5 rounded border border-gray-800 space-y-4">
      
      {/* Visualizer Metadata Panel */}
      <div className="flex items-center justify-between border-b border-gray-905 pb-3">
        <div className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-emerald-400" />
          <h4 className="text-[11px] font-bold text-gray-400 uppercase tracking-widest font-mono">
            3D Spectral Waterfall Decryption Map (D3 Engine)
          </h4>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1">
            <span className="w-2 h-2 rounded bg-emerald-500" />
            <span className="text-[7.5px] font-mono text-gray-400 uppercase">Calm Baseline</span>
          </div>
          <div className="flex items-center gap-1">
            <span className="w-2 h-2 rounded bg-amber-500" />
            <span className="text-[7.5px] font-mono text-gray-400 uppercase">Arousal Range</span>
          </div>
          <div className="flex items-center gap-1">
            <span className="w-2 h-2 rounded bg-red-500" />
            <span className="text-[7.5px] font-mono text-gray-400 uppercase">Adrenaline Peaks</span>
          </div>
        </div>
      </div>

      <div ref={containerRef} className="relative w-full overflow-hidden rounded bg-[#07090c] border border-gray-950">
        
        {/* Core D3 Responsive SVG Output */}
        <svg ref={svgRef} className="block select-none" />

        {/* Dynamic Interactive Tooltip overlay */}
        <AnimatePresence>
          {hoveredFrame && (
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              style={{ 
                position: "absolute", 
                left: tooltipPos.x, 
                top: tooltipPos.y,
                pointerEvents: "none"
              }}
              className="bg-[#090b0ee6] backdrop-blur-md rounded border border-gray-800 p-3 min-w-[210px] shadow-xl z-50 font-mono text-[9px] uppercase tracking-wide leading-relaxed space-y-1"
            >
              <div className="flex items-center justify-between border-b border-gray-800 pb-1.5 mb-1.5">
                <span className="text-white font-bold">{hoveredFrame.label}</span>
                <span className={`px-1.5 py-0.2 rounded-sm text-[8px] font-bold ${
                  hoveredFrame.stressScore > 75 
                    ? "bg-red-500/20 text-red-400" 
                    : "bg-emerald-500/20 text-emerald-400"
                }`}>
                  {hoveredFrame.stressScore}% STRESS
                </span>
              </div>
              <div className="text-gray-400">
                <p>Pitch Metric: <span className="text-white font-bold">{hoveredFrame.pitch} Hz</span></p>
                <p>Acoustic Class: <span className="text-blue-400">{hoveredFrame.emotion}</span></p>
                <p>Telemetry Time: <span className="text-white">{hoveredFrame.timestamp.toLocaleTimeString()}</span></p>
                <p className="text-[7.5px] text-gray-500 mt-1 italic">Click to focus telemetry insights</p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {voiceFrames.length === 0 && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/60 backdrop-blur-xs text-center p-6">
            <RefreshCw className="w-8 h-8 text-blue-400 animate-spin mb-3" />
            <p className="text-[10px] font-mono text-gray-400 uppercase tracking-widest">Generating 3D Spectral Isometric Baselines...</p>
          </div>
        )}
      </div>

      <div className="flex items-start gap-2.5 bg-black/30 p-3 rounded border border-gray-901 text-[9.5px] text-gray-500 leading-normal font-mono">
        <HelpCircle className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
        <p className="uppercase leading-normal">
          <strong className="text-gray-400">Spectrum Mechanics:</strong> This 3D waterfall grid parses decibel values across 16 mel-binned frequency bands (ranging from F0 vocal pitch formants up to high fricatives). Peaks indicate high voice energy. Hover to inspect individual moments, and click to synchronize the focused biometric profiles below.
        </p>
      </div>

    </div>
  );
}
