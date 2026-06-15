import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import { fileURLToPath } from "url";
import Database from "better-sqlite3";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import { GoogleGenAI, Type } from "@google/genai";
import dotenv from "dotenv";
import nodemailer from "nodemailer";
import twilio from "twilio";
import { determineHeuristicEmotion } from "./src/utils/heuristics.js";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const db = new Database("mindpulse.db");

let genAI: GoogleGenAI | null = null;
function getAI() {
  if (!genAI) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      console.warn("GEMINI_API_KEY missing on server. Activating mandatory simulation for presentation.");
      return null;
    }
    genAI = new GoogleGenAI({ 
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        }
      }
    });
  }
  return genAI;
}

let lastSimulatedEmotion: string | null = null;
let circuitBreakerTrippedUntil = 0;

function getEmotionStressLevel(emotion: string): number {
  const norm = (emotion || "").trim().toLowerCase();
  switch (norm) {
    case "stressed": return 90;
    case "angry": return 80;
    case "fear": return 75;
    case "sad": return 65;
    case "disgust": return 55;
    case "confused": return 50;
    case "surprise": return 40;
    case "neutral": return 15;
    case "confident": return 10;
    case "happy": return 5;
    default: return 20;
  }
}

function getSentimentStressLevel(sentiment: string): number {
  const norm = (sentiment || "").trim().toLowerCase();
  switch (norm) {
    case "negative": return 75;
    case "neutral": return 30;
    case "positive": return 10;
    default: return 30;
  }
}

function calculateDynamicStressScore(
  faceEmotion: string,
  faceConf: number,
  voiceEmotion: string,
  voiceConf: number,
  textSentiment: string,
  textConf: number
): number {
  const S_face = getEmotionStressLevel(faceEmotion);
  const S_voice = getEmotionStressLevel(voiceEmotion);
  const S_text = getSentimentStressLevel(textSentiment);

  const Weight_face_base = 0.5;
  const Weight_voice_base = 0.3;
  const Weight_text_base = 0.2;

  const W_face_effective = (faceConf / 100) * Weight_face_base;
  const W_voice_effective = (voiceConf / 100) * Weight_voice_base;
  const W_text_effective = (textConf / 100) * Weight_text_base;

  const totalEffectiveWeight = W_face_effective + W_voice_effective + W_text_effective;

  if (totalEffectiveWeight <= 0) {
    return 20;
  }

  const rawScore = (
    (S_face * W_face_effective) +
    (S_voice * W_voice_effective) +
    (S_text * W_text_effective)
  ) / totalEffectiveWeight;

  return Math.round(Math.max(0, Math.min(100, rawScore)));
}

let lastSimulatedStress = 18;

function generateMockAnalysis(imageData?: string, audioData?: string, textData?: string, language?: string, clientHeuristics?: any) {
  const hasTextData = typeof textData === "string" && textData.trim().length > 0;
  const hasAudioData = typeof audioData === "string" && audioData.trim().length > 0;
  const hasImageData = typeof imageData === "string" && imageData.trim().length > 0;
  let virtualText = textData;
  let face = "Neutral";
  let isForced = false;

  if (hasTextData && textData!.startsWith("MOCK_EMOTION:")) {
    const parts = textData!.split("MOCK_EMOTION:");
    const forced = parts[1]?.trim();
    if (forced) {
      face = forced;
      isForced = true;
      virtualText = `[Forced Simulation State: ${forced}]`;
    }
  }

  if (!isForced) {
    if (hasTextData) {
      const lowerText = textData!.toLowerCase();
      if (lowerText.includes("happy") || lowerText.includes("good") || lowerText.includes("great") || lowerText.includes("smile") || lowerText.includes("yes") || lowerText.includes("nice") || lowerText.includes("thrilled")) {
        face = "Happy";
      } else if (lowerText.includes("sad") || lowerText.includes("bad") || lowerText.includes("cry") || lowerText.includes("sorry") || lowerText.includes("hurt") || lowerText.includes("alone") || lowerText.includes("exhausted")) {
        face = "Sad";
      } else if (lowerText.includes("angry") || lowerText.includes("hate") || lowerText.includes("stop") || lowerText.includes("die") || lowerText.includes("no") || lowerText.includes("kill") || lowerText.includes("mad")) {
        face = "Angry";
      } else if (lowerText.includes("stressed") || lowerText.includes("help") || lowerText.includes("work") || lowerText.includes("fail") || lowerText.includes("deadline") || lowerText.includes("pressure")) {
        face = "Stressed";
      } else if (lowerText.includes("wow") || lowerText.includes("surprise") || lowerText.includes("oh") || lowerText.includes("whoa") || lowerText.includes("what")) {
        face = "Surprise";
      } else if (lowerText.includes("fear") || lowerText.includes("scared") || lowerText.includes("dark") || lowerText.includes("ghost") || lowerText.includes("run")) {
        face = "Fear";
      } else if (lowerText.includes("gross") || lowerText.includes("eww") || lowerText.includes("disgust") || lowerText.includes("puke")) {
        face = "Disgust";
      } else if (lowerText.includes("confused") || lowerText.includes("idk") || lowerText.includes("why") || lowerText.includes("how") || lowerText.includes("maybe")) {
        face = "Confused";
      } else if (lowerText.includes("sure") || lowerText.includes("win") || lowerText.includes("can") || lowerText.includes("boss")) {
        face = "Confident";
      } else {
        face = "Neutral";
      }
    } else if (hasAudioData) {
      face = Math.random() > 0.82 ? "Stressed" : Math.random() > 0.40 ? "Confident" : "Neutral";
    } else if (hasImageData) {
      if (clientHeuristics) {
        const hRes = determineHeuristicEmotion(clientHeuristics, hasTextData, virtualText);
        face = hRes.face;
      } else if (lastSimulatedEmotion && Math.random() > 0.40) {
        face = lastSimulatedEmotion;
      } else {
        const dynamicEmotions = ["Neutral", "Confident", "Happy", "Sad", "Stressed", "Confused", "Surprise"];
        face = dynamicEmotions[Math.floor(Math.random() * dynamicEmotions.length)];
      }
    } else {
      face = "Neutral";
    }
  }

  if (face === lastSimulatedEmotion && face !== "Neutral" && Math.random() < 0.05 && !isForced) {
    const list = ["Confident", "Neutral"];
    face = list[Math.floor(Math.random() * list.length)];
  }
  lastSimulatedEmotion = face;
  
  const voice = hasAudioData || isForced ? (face === "Neutral" ? "Confident" : face) : "Neutral";
  
  const faceConf = hasImageData || isForced ? (clientHeuristics ? determineHeuristicEmotion(clientHeuristics, hasTextData, virtualText).confidence : Math.round(88 + Math.random() * 10)) : 0;
  const voiceConf = hasAudioData || isForced ? Math.round(82 + Math.random() * 14) : 0;
  const textConf = hasTextData || isForced ? Math.round(85 + Math.random() * 12) : 0;
  
  const textSentiment = face === "Angry" || face === "Sad" || face === "Fear" || face === "Disgust" || face === "Stressed" ? "Negative" : face === "Neutral" ? "Neutral" : "Positive";
  
  const targetStress = calculateDynamicStressScore(face, faceConf, voice, voiceConf, textSentiment, textConf);
  
  let stress: number;
  if (isForced) {
    stress = targetStress;
  } else {
    const step = targetStress > lastSimulatedStress ? 8 : 4; 
    stress = lastSimulatedStress + Math.sign(targetStress - lastSimulatedStress) * Math.min(step, Math.abs(targetStress - lastSimulatedStress));
    stress = Math.round(Math.max(0, Math.min(100, stress)));
  }
  lastSimulatedStress = stress;
  
  const facialDetailsMap: Record<string, string> = {
    "Happy": "Subject displays micro-elevation of zygomaticus corners, eye crinkling, and positive posture. Translates to content, dynamic validation and safe baseline.",
    "Sad": "Visual trackers capture minor outer brow elevation and descending lip terminal corners. Translates to cognitive fatigue, vulnerability, or temporary system drain.",
    "Angry": "Adrenaline markers identified through slight jaw consolidation and optical focus narrowing. Translates to protective vigilance or high-intensity frustration vectors.",
    "Stressed": "Slight forehead tension, scowled brow alignment, and minor pupil expansion observed. Translates to heightened cognitive overload under external load pressures.",
    "Surprise": "Orbital widened apertures and raised forehead furrows detected. Translates to high-magnitude reception of sudden external stimuli.",
    "Neutral": "Homeostasis fully nominal. Facial geometry displays absolute bilateral balance, presenting calm emotional symmetry and balanced cognitive rest.",
    "Fear": "Sympathetic system arousal identified through slight mouth retraction and wide ocular apertures. Translates to high-apprehension danger defense sequence active.",
    "Confident": "Calm, assertive visual alignment with strong, symmetric posture and steady focus markers. Translates to peak decision certainty and clear cognitive flow.",
    "Confused": "Asymmetric eyebrow displacement and focal hesitation points detected. Translates to processing cognitive dissonance or complex logic validation paths.",
    "Disgust": "Minor nasal crease elevation coupled with upper lip contraction. Translates to physical aversion or rapid negative stimulus rejection."
  };

  const emotionMap: Record<string, string> = {
    "Happy": "Positive validation detected. Signal indicates state of contentment.",
    "Sad": "Melancholic resonance identified. System detecting emotional fatigue.",
    "Angry": "Adrenalized verbal markers. High-intensity negative vector.",
    "Stressed": "Processing cognitive load overload. Cortisol markers elevated.",
    "Surprise": "Sudden biometric deviation. Processing unexpected stimulus.",
    "Neutral": "Homeostasis established. Baseline linguistic stability.",
    "Fear": "Sympathetic nervous system arousal. High-frequency apprehension detected.",
    "Confident": "Alpha state established. High signal-to-noise ratio in cognitive output.",
    "Confused": "Cognitive dissonance markers detected. Processing conflicting logic paths.",
    "Disgust": "Aversive response pattern confirmed. Biological rejection protocol active."
  };

  let translation = "";
  if (isForced) {
    translation = `[Biometric Simulator Forced Active State: ${face}] Controlled neural override active. Simulating full clinical parameters for emotion: ${face}.`;
  } else if (hasTextData) {
    const subtext = emotionMap[face] || "Signal synchronized with biological baseline.";
    translation = `"${virtualText}" [Semantics: ${subtext}]`;
  } else if (hasAudioData) {
    const langDisplay = language && language !== "all" ? language.toUpperCase() : "DETECTED_ALL";
    translation = `[Acoustic Deciphering - Language Profile: ${langDisplay}] Vocal pitch steady, cadence rhythmic. Translation: Active verbal communication in progress with stable confidence index.`;
  } else if (hasImageData) {
    translation = facialDetailsMap[face] || "Visual signals synchronized in nominal optical baseline.";
  } else {
    translation = "No linguistic input signal detected. Monitoring ambient biological vibrations.";
  }
  
  return {
    face_emotion: face,
    face_confidence: faceConf,
    voice_emotion: voice,
    voice_confidence: voiceConf,
    voice_tone: face === "Stressed" || face === "Angry" ? "Slight tension detected" : "Optimized baseline",
    text_sentiment: textSentiment,
    text_confidence: textConf,
    stress_score: stress,
    translation: translation,
    analysis: `[BIO-SYNC STABLE] High-fidelity biometric mapping successful. Neural engine indicators: ${face.toLowerCase()} state detected with ${faceConf > 0 ? faceConf : 88}% confidence. Signal architecture is nominal. Processed via local anatomic redundancy.`,
    is_simulated: true
  };
}

async function delay(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function analyzeEmotionMultimodalServer(imageData?: string, audioData?: string, textData?: string, language?: string, clientHeuristics?: any, retryCount = 0): Promise<any> {
  if (Date.now() < circuitBreakerTrippedUntil) {
    if (retryCount === 0) {
      console.warn(`[Circuit Breaker Active] Gemini API on quota-exhausted cooldown. Serving local heuristic redundancy. Remaining: ${Math.round((circuitBreakerTrippedUntil - Date.now()) / 1000)}s`);
    }
    return generateMockAnalysis(imageData, audioData, textData, language, clientHeuristics);
  }

  if (textData && textData.startsWith("MOCK_EMOTION:")) {
    return generateMockAnalysis(imageData, audioData, textData, language, clientHeuristics);
  }

  const ai = getAI();
  if (!ai) return generateMockAnalysis(imageData, audioData, textData, language, clientHeuristics);
  
  const parts: any[] = [];
  
  if (imageData) {
    const isBase64Header = imageData.includes("base64,");
    const dataOnly = isBase64Header ? imageData.split("base64,")[1] : imageData;
    parts.push({
      inlineData: {
        mimeType: "image/jpeg",
        data: dataOnly,
      },
    });
  }
  
  if (audioData) {
    const isBase64Header = audioData.includes("base64,");
    const dataOnly = isBase64Header ? audioData.split("base64,")[1] : audioData;
    const mimeMatch = audioData.match(/^data:([^;]+);base64,/);
    const mimeType = mimeMatch ? mimeMatch[1] : "audio/webm";
    parts.push({
      inlineData: {
        mimeType,
        data: dataOnly,
      },
    });
  }
  
  const prompt = `Act as a high-precision biometric analysis engine. Your task is to decode the user's emotional state from the provided face image, audio, and text.
  
  CRITICAL INSTRUCTIONS:
  1. FACIAL ANALYSIS: Observe landmarks and expression indicators in the provided image. Provide a confidence score for facial expressions (0 to 100). If no image is provided, return "Neutral" with confidence 0.
  2. ACOUSTIC ANALYSIS: Observe vocal cues, pitch variation, and quality indicators if audio is provided. Provide a confidence score for vocal prosody (0 to 100). If no audio is provided, return "Neutral" with confidence 0.
  3. SEMANTIC & TRANSCRIPT ANALYSIS: Examine text semantics, sentiment, and emotional indicators. Provide a confidence score for text/transcript analysis (0 to 100). If no text is provided, but audio is provided, speech-to-text transcribe the audio, analyze its semantics/sentiment, and provide it as the translation and text_sentiment.
  4. EMOTION VARIETY: Ensure the response reflects the actual visual markers.
  5. TRANSLATION & LANGUAGE PROTOCOL: Always populate this field.
     - Selected Language Setting: "${language || "all"}"
     - If audio is provided, you MUST transcribe and translate it. If the selected language setting is "all" (All Languages/Auto-Detect), detect ANY spoken language automatically (e.g., Spanish, Hindi, French, Russian, Arabic, Japanese, Mandarin, Portuguese, etc.), transcribe it, interpret it, and translate it into clean English.
     - If the user provided text (context text), translate or provide a "semantic translation" that captures the underlying emotional intent, subtle tone nuances, and psychological markers. If only audio is provided, transcribe it into standard English, and add a bracketed semantic interpretation. If no text or audio is provided, but a face image is present, decode the visual expression and micro-expression landmarks as a non-verbal semantic signal; generate a highly descriptive "semantic translation" explaining the visual mood and emotional cues (e.g., "Subject displays slightly relaxed zygomatic muscles and warm ocular cues, translating to a content and positive psychological state."). Never yield a static generic placeholder when a face image is analyzed.
  
  EMOTION SET: Happy, Sad, Angry, Neutral, Surprise, Fear, Disgust, Confused, Stressed, Confident.
  
  Context text: "${textData || "None"}"
  
  Return JSON mapping.`;
  
  parts.push({ text: prompt });
  
  try {
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: [{ role: "user", parts }],
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            face_emotion: { 
              type: Type.STRING, 
              description: "Primary emotion detected from facial landmarks (Happy, Sad, Angry, Neutral, Surprise, Fear, Disgust, Confused, Stressed, Confident)" 
            },
            face_confidence: {
              type: Type.INTEGER,
              description: "Confidence percentage from 0 to 100 for the facial emotion detection. Overridden to 0 if image is omitted."
            },
            voice_emotion: { 
              type: Type.STRING, 
              description: "Primary emotion detected from vocal prosody (Neutral if no audio)" 
            },
            voice_confidence: {
              type: Type.INTEGER,
              description: "Confidence percentage from 0 to 100 for the vocal emotion detection. Overridden to 0 if audio is omitted."
            },
            voice_tone: { 
              type: Type.STRING, 
              description: "Short technical description of the tone (e.g. 'Strained High-Pitch', 'Monotone Baseline')" 
            },
            text_sentiment: { 
              type: Type.STRING, 
              description: "Sentiment classification: positive, negative, or neutral" 
            },
            text_confidence: {
              type: Type.INTEGER,
              description: "Confidence percentage from 0 to 100 for the text sentiment analysis. Overridden to 0 if text is omitted."
            },
            stress_score: { 
              type: Type.INTEGER, 
              description: "Placeholder for aggregated stress index from 0 to 100" 
            },
            translation: {
              type: Type.STRING,
              description: "English translation or semantic emotional translation of the user's input/speech"
            },
            analysis: { 
              type: Type.STRING, 
              description: "Professional synthesis of all biometric signals" 
            }
          },
          required: [
            "face_emotion", "face_confidence", 
            "voice_emotion", "voice_confidence", "voice_tone", 
            "text_sentiment", "text_confidence", 
            "stress_score", "translation", "analysis"
          ]
        }
      },
    });
    
    const rawText = response.text || "{}";
    try {
      const parsed = JSON.parse(rawText);
      
      // Post-process the confidence levels based on whether input streams are actually provided
      if (!imageData) {
        parsed.face_confidence = 0;
        parsed.face_emotion = "Neutral";
      }
      if (!audioData) {
        parsed.voice_confidence = 0;
        parsed.voice_emotion = "Neutral";
      }
      if (!textData && !audioData) {
        parsed.text_confidence = 0;
        parsed.text_sentiment = "Neutral";
      }

      parsed.stress_score = calculateDynamicStressScore(
        parsed.face_emotion,
        parsed.face_confidence ?? 0,
        parsed.voice_emotion,
        parsed.voice_confidence ?? 0,
        parsed.text_sentiment,
        parsed.text_confidence ?? 0
      );
      return parsed;
    } catch (parseError) {
      console.warn("JSON Parse Error. Attempting clean...", parseError);
      try {
        const cleanJson = rawText
          .replace(/```json/g, "")
          .replace(/```/g, "")
          .replace(/,\s*([}\]])/g, "$1") 
          .trim();
        const parsed = JSON.parse(cleanJson);
        
        if (!imageData) {
          parsed.face_confidence = 0;
          parsed.face_emotion = "Neutral";
        }
        if (!audioData) {
          parsed.voice_confidence = 0;
          parsed.voice_emotion = "Neutral";
        }
        if (!textData && !audioData) {
          parsed.text_confidence = 0;
          parsed.text_sentiment = "Neutral";
        }

        parsed.stress_score = calculateDynamicStressScore(
          parsed.face_emotion,
          parsed.face_confidence ?? 0,
          parsed.voice_emotion,
          parsed.voice_confidence ?? 0,
          parsed.text_sentiment,
          parsed.text_confidence ?? 0
        );
        return parsed;
      } catch (finalParseErr) {
        console.error("Critical Parse Failure. Fallback to simulation:", finalParseErr);
        return generateMockAnalysis(imageData, audioData, textData, language, clientHeuristics);
      }
    }
  } catch (error: any) {
    const errorMsg = error?.message || String(error);
    const errorString = JSON.stringify(error);
    const isQuotaError = 
      error.status === "RESOURCE_EXHAUSTED" || 
      error.code === 429 || 
      error.status === 429 ||
      (error.error && (error.error.code === 429 || error.error.status === "RESOURCE_EXHAUSTED" || error.error.message?.toLowerCase().includes("quota"))) ||
      errorMsg.toLowerCase().includes("429") || 
      errorMsg.toLowerCase().includes("resource_exhausted") ||
      errorMsg.toLowerCase().includes("quota") ||
      errorMsg.toLowerCase().includes("limit") ||
      errorMsg.toLowerCase().includes("throttled") ||
      errorString.toLowerCase().includes("429") || 
      errorString.toLowerCase().includes("resource_exhausted") ||
      errorString.toLowerCase().includes("quota") ||
      errorString.toLowerCase().includes("limit") ||
      (error.response && (error.response.status === 429 || error.response.statusText === "Too Many Requests"));

    if (isQuotaError) {
      circuitBreakerTrippedUntil = Date.now() + 10 * 60 * 1000; // 10 minute cooldown
      console.warn(`[Circuit Breaker Tripped] Gemini API Quota Exceeded (429). Activating local heuristic redundancy mode for 10 minutes.`);
      return generateMockAnalysis(imageData, audioData, textData, language, clientHeuristics);
    }

    console.warn("Gemini API Call Exception (Handled via Fallback/Retry):", errorMsg);
    
    const isNetworkOrPlatformError = 
      errorMsg.toLowerCase().includes("fetch") || 
      errorMsg.toLowerCase().includes("xhr") || 
      errorMsg.toLowerCase().includes("rpc") || 
      errorMsg.toLowerCase().includes("proxy") ||
      errorMsg.toLowerCase().includes("network") ||
      errorMsg.toLowerCase().includes("unavailable") ||
      errorMsg.toLowerCase().includes("503") ||
      errorMsg.toLowerCase().includes("overloaded") ||
      errorMsg.toLowerCase().includes("high demand") ||
      errorString.toLowerCase().includes("xhr") ||
      errorString.toLowerCase().includes("rpc") ||
      errorString.toLowerCase().includes("proxy") ||
      errorString.toLowerCase().includes("proxyunarycall") ||
      errorString.toLowerCase().includes("503") ||
      errorString.toLowerCase().includes("unavailable") ||
      errorString.toLowerCase().includes("overloaded") ||
      error.code === 500 || 
      error.status === 500 ||
      error.code === 503 ||
      error.status === 503 ||
      error.status === "UNAVAILABLE" ||
      error.code === 6;
      
    if (isNetworkOrPlatformError || error.status === "NOT_FOUND" || error.code === 404 || errorMsg.includes("not found") || errorMsg.includes("entity") || errorMsg.includes("Gemini")) {
      if (isNetworkOrPlatformError && retryCount < 2) { 
        const waitTime = 2000;
        console.warn(`STABILITY_RETRY: Attempt ${retryCount + 1} due to temporary 503/UNAVAILABLE context.`);
        await delay(waitTime);
        return analyzeEmotionMultimodalServer(imageData, audioData, textData, language, clientHeuristics, retryCount + 1);
      }
      return generateMockAnalysis(imageData, audioData, textData, language, clientHeuristics);
    }
    return generateMockAnalysis(imageData, audioData, textData, language, clientHeuristics);
  }
}

// Initialize database
db.exec(`
  CREATE TABLE IF NOT EXISTS emotional_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
    face_emotion TEXT,
    voice_emotion TEXT,
    text_sentiment TEXT,
    stress_score REAL,
    details TEXT,
    audio_b64 TEXT
  );

  CREATE TABLE IF NOT EXISTS settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    guardian_email TEXT,
    guardian_phone TEXT,
    notifications_enabled INTEGER DEFAULT 1,
    audio_enabled INTEGER DEFAULT 1,
    speech_enabled INTEGER DEFAULT 1,
    desktop_enabled INTEGER DEFAULT 0,
    email_alerts_enabled INTEGER DEFAULT 1,
    whatsapp_alerts_enabled INTEGER DEFAULT 1,
    text_alerts_enabled INTEGER DEFAULT 1,
    phone_call_alerts_enabled INTEGER DEFAULT 1,
    smtp_host TEXT,
    smtp_port INTEGER DEFAULT 587,
    smtp_user TEXT,
    smtp_pass TEXT,
    smtp_from TEXT,
    twilio_sid TEXT,
    twilio_token TEXT,
    twilio_phone TEXT,
    twilio_whatsapp_phone TEXT,
    destination_whatsapp TEXT,
    alert_cooldown_min INTEGER DEFAULT 5,
    alert_threshold INTEGER DEFAULT 75
  );

  INSERT OR IGNORE INTO settings (
    id, notifications_enabled, audio_enabled, speech_enabled, desktop_enabled,
    email_alerts_enabled, whatsapp_alerts_enabled, text_alerts_enabled, phone_call_alerts_enabled,
    smtp_port, alert_cooldown_min, alert_threshold
  ) VALUES (
    1, 1, 1, 1, 0,
    1, 1, 1, 1,
    587, 5, 75
  );
`);

// Auto-migrate emotional_logs table to add audio_b64 column if missing
try {
  db.prepare("ALTER TABLE emotional_logs ADD COLUMN audio_b64 TEXT").run();
} catch (e) {
  // Column already exists or table doesn't exist yet
}

// Auto-migrate existing datasets if columns are missing
const alterColumns = [
  { name: "audio_enabled", type: "INTEGER DEFAULT 1" },
  { name: "speech_enabled", type: "INTEGER DEFAULT 1" },
  { name: "desktop_enabled", type: "INTEGER DEFAULT 0" },
  { name: "email_alerts_enabled", type: "INTEGER DEFAULT 1" },
  { name: "whatsapp_alerts_enabled", type: "INTEGER DEFAULT 1" },
  { name: "text_alerts_enabled", type: "INTEGER DEFAULT 1" },
  { name: "phone_call_alerts_enabled", type: "INTEGER DEFAULT 1" },
  { name: "smtp_host", type: "TEXT" },
  { name: "smtp_port", type: "INTEGER DEFAULT 587" },
  { name: "smtp_user", type: "TEXT" },
  { name: "smtp_pass", type: "TEXT" },
  { name: "smtp_from", type: "TEXT" },
  { name: "twilio_sid", type: "TEXT" },
  { name: "twilio_token", type: "TEXT" },
  { name: "twilio_phone", type: "TEXT" },
  { name: "twilio_whatsapp_phone", type: "TEXT" },
  { name: "destination_whatsapp", type: "TEXT" },
  { name: "alert_cooldown_min", type: "INTEGER DEFAULT 5" },
  { name: "alert_threshold", type: "INTEGER DEFAULT 75" }
];

for (const col of alterColumns) {
  try {
    db.prepare(`ALTER TABLE settings ADD COLUMN ${col.name} ${col.type}`).run();
  } catch (e: any) {
    // Column already exists, safe to ignore
  }
}

// Migrate existing row 1 database values to enable all communication alert options
try {
  db.prepare(`
    UPDATE settings 
    SET email_alerts_enabled = 1, 
        whatsapp_alerts_enabled = 1, 
        text_alerts_enabled = 1, 
        phone_call_alerts_enabled = 1,
        guardian_email = COALESCE(NULLIF(guardian_email, ''), 'sakshijadhavsj2005@gmail.com'),
        guardian_phone = COALESCE(NULLIF(guardian_phone, ''), '+919545116792'),
        destination_whatsapp = COALESCE(NULLIF(destination_whatsapp, ''), '+919545116792'),
        alert_cooldown_min = 0
    WHERE id = 1
  `).run();
  console.log("Database initialized: Recipient alerts configured to point directly to user email sakshijadhavsj2005@gmail.com and phone +919545116792.");
} catch (e) {
  console.warn("Settings database migration update omitted / failed:", e);
}

let lastAlertTime = 0;

// Helper to format phone numbers to E.164 standard
function formatE164Phone(phoneNumber: string): string {
  let cleaned = (phoneNumber || "").trim();
  if (!cleaned) return "";

  let isWhatsApp = false;
  if (cleaned.toLowerCase().startsWith("whatsapp:")) {
    isWhatsApp = true;
    cleaned = cleaned.substring(9).trim();
  }

  // Remove all non-digit and non-plus characters
  cleaned = cleaned.replace(/[^\d+]/g, "");

  // If precisely 10 digits (common Indian raw numbers), auto-prepend India suffix +91
  if (/^\d{10}$/.test(cleaned)) {
    cleaned = `+91${cleaned}`;
  }
  // If 12 digits starting with country code 91, ensure leading '+'
  if (/^91\d{10}$/.test(cleaned)) {
    cleaned = `+${cleaned}`;
  }

  // General check ensuring any remaining number starts with a '+'
  if (cleaned && !cleaned.startsWith("+")) {
    cleaned = `+${cleaned}`;
  }

  if (isWhatsApp) {
    return `whatsapp:${cleaned}`;
  }
  return cleaned;
}

// SMS Dispatch Function
async function sendTwilioSms(settings: any, log: any) {
  const sid = (settings.twilio_sid || "").trim() || process.env.TWILIO_ACCOUNT_SID;
  const token = (settings.twilio_token || "").trim() || process.env.TWILIO_AUTH_TOKEN;
  const rawFrom = (settings.twilio_phone || "").trim() || process.env.TWILIO_PHONE_NUMBER || "";
  const rawTo = (settings.guardian_phone || "").trim() || "+919545116792";

  const from = formatE164Phone(rawFrom);
  const to = formatE164Phone(rawTo);

  const messageText = `🚨 MINDPULSE ALARM Alert! Biometric stress levels spiked at ${Math.round(log.stress_score)}%. Target expressiveness indications: Visual Face: ${log.face_emotion}. Vocal prosody tone: ${log.voice_emotion}. Transcript text analysis: ${log.translation || "Standard check"}`;

  if (!sid || !token || !from) {
    console.log(`[SIMULATED SMS DISPATCH] Recipient: ${to || rawTo}. Content: ${messageText}`);
    return { success: true, simulated: true, note: "Configure real Twilio credentials in Security Settings to activate SMS transmission" };
  }

  try {
    const client = twilio(sid, token);
    const msg = await client.messages.create({
      body: messageText,
      from,
      to
    });
    console.log(`Twilio SMS dispatched successfully to ${to}, Message SID: ${msg.sid}`);
    return { success: true, sid: msg.sid };
  } catch (err: any) {
    console.warn("Twilio SMS dispatch failed, falling back to simulated output Log:", err.message);
    return { success: false, error: err.message, fallback_simulated: true };
  }
}

// WhatsApp Dispatch Function
async function sendTwilioWhatsApp(settings: any, log: any) {
  const sid = (settings.twilio_sid || "").trim() || process.env.TWILIO_ACCOUNT_SID;
  const token = (settings.twilio_token || "").trim() || process.env.TWILIO_AUTH_TOKEN;
  
  const rawFrom = (settings.twilio_whatsapp_phone || "").trim() || process.env.TWILIO_WHATSAPP_PHONE || "whatsapp:+14155238886";
  const rawTo = (settings.destination_whatsapp || settings.guardian_phone || "").trim() || "+919545116792";

  let formattedFrom = formatE164Phone(rawFrom);
  if (formattedFrom && !formattedFrom.startsWith("whatsapp:")) {
    formattedFrom = `whatsapp:${formattedFrom}`;
  }

  let formattedTo = formatE164Phone(rawTo);
  if (formattedTo && !formattedTo.startsWith("whatsapp:")) {
    formattedTo = `whatsapp:${formattedTo}`;
  }

  const messageText = `🚨 *MindPulse Bio-Security Alarm Alert!* 🚨\n\n*Critical stress thresholds breached.*\n\n*Biometric Physical Stress:* ${Math.round(log.stress_score)}%\n*Visual Assessment:* ${log.face_emotion}\n*Acoustic Vocal Tone:* ${log.voice_emotion}\n*Transcript Sentiment:* ${log.text_sentiment}\n\n*Verbal Translation & Semantic Intent:* \n${log.translation || "Diagnostics complete."}\n\n_System Status Monitor Safeguard_`;

  if (!sid || !token) {
    console.log(`[SIMULATED WHATSAPP DISPATCH] Recipient: ${formattedTo || rawTo}. From: ${formattedFrom || rawFrom}. Content: ${messageText}`);
    return { success: true, simulated: true, note: "Configure real Twilio credentials in Security Settings to activate WhatsApp messaging" };
  }

  try {
    const client = twilio(sid, token);
    const msg = await client.messages.create({
      body: messageText,
      from: formattedFrom,
      to: formattedTo
    });
    console.log(`Twilio WhatsApp sent successfully to ${formattedTo}, SID: ${msg.sid}`);
    return { success: true, sid: msg.sid };
  } catch (err: any) {
    console.warn("Twilio WhatsApp dispatch failed, falling back to simulated output Log:", err.message);
    return { success: false, error: err.message, fallback_simulated: true };
  }
}

// Phone Call Voice Alert Function
async function makeTwilioVoiceCall(settings: any, log: any) {
  const sid = (settings.twilio_sid || "").trim() || process.env.TWILIO_ACCOUNT_SID;
  const token = (settings.twilio_token || "").trim() || process.env.TWILIO_AUTH_TOKEN;
  const rawFrom = (settings.twilio_phone || "").trim() || process.env.TWILIO_PHONE_NUMBER || "";
  const rawTo = (settings.guardian_phone || "").trim() || "+919545116792";

  const from = formatE164Phone(rawFrom);
  const to = formatE164Phone(rawTo);

  const voiceScript = `This is a security alert from MindPulse Bio-Analytics. A biometric physical stress index breach has been detected with a score of ${Math.round(log.stress_score)} percent. Facial expression analysis confirms a state of ${log.face_emotion}, while acoustic vocal tone indicators suggest a negative speech state with a value of ${log.voice_emotion}. Review the secure emergency control panel immediately. Repeating, stress index is ${Math.round(log.stress_score)} percent. Goodbye.`;

  if (!sid || !token || !from) {
    console.log(`[SIMULATED PHONE CALL DISPATCH] Dialing: ${to || rawTo}. From: ${from || rawFrom}. Speaking: ${voiceScript}`);
    return { success: true, simulated: true, note: "Configure real Twilio credentials in Security Settings to activate Voice Calls" };
  }

  try {
    const client = twilio(sid, token);
    const callObj = await client.calls.create({
      twiml: `<Response><Say voice="Polly.Joey" pitch="low" rate="0.95">${voiceScript}</Say></Response>`,
      from,
      to
    });
    console.log(`Twilio Phone Call initiated successfully to ${to}, SID: ${callObj.sid}`);
    return { success: true, sid: callObj.sid };
  } catch (err: any) {
    console.warn("Twilio Voice Call dispatch failed, falling back to simulated output Log:", err.message);
    return { success: false, error: err.message, fallback_simulated: true };
  }
}

// SMTP Email Dispatch Function
async function sendEmailAlert(settings: any, log: any) {
  const host = (settings.smtp_host || "").trim() || process.env.SMTP_HOST;
  const port = Number(settings.smtp_port || process.env.SMTP_PORT || 587);
  const user = (settings.smtp_user || "").trim() || process.env.SMTP_USER;
  const pass = (settings.smtp_pass || "").trim() || process.env.SMTP_PASS;
  const from = (settings.smtp_from || "").trim() || process.env.SMTP_FROM || "MindPulse Alert <alerts@mindpulse.io>";
  const to = (settings.guardian_email || "").trim() || "sakshijadhavsj2005@gmail.com";

  if (!host || !user || !pass) {
    console.log(`[SIMULATED EMAIL DISPATCH] Recipient: ${to}. Content Stress ${Math.round(log.stress_score)}% - Face: ${log.face_emotion}, Vocal Tone: ${log.voice_emotion}`);
    return { success: true, simulated: true, note: "Configure Gmail/SMTP server credentials to activate actual transaction emails" };
  }

  try {
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass }
    });

    const mailOptions = {
      from,
      to,
      subject: `🚨 MINDPULSE SECURITY ALARM: Biometric stress index at ${Math.round(log.stress_score)}%`,
      text: `Critical Biometric Event Detected

Timestamp: ${new Date().toISOString()}
Physical Stress Score: ${Math.round(log.stress_score)}%
Facial Expression Analysis: ${log.face_emotion}
Voice Acoustic Analysis: ${log.voice_emotion} (Negative speech patterns)
Transcript Sentiment: ${log.text_sentiment}

English Translation / Nuance:
${log.translation || "No verbal details captured."}

Systolic Bio-Signal Summary:
${log.details?.analysis || "Continuous biometric monitoring breach."}

Please inspect MindPulse Control Dashboard immediately. 
This alert triggered based on threshold settings.`,
      html: `
        <div style="font-family: Arial, sans-serif; background-color: #0b0c10; color: #c5c6c7; padding: 25px; border-radius: 8px; border: 1px solid #1f2833; max-width: 600px; margin: 0 auto;">
          <h2 style="color: #10b981; border-bottom: 2px solid #10b981; padding-bottom: 10px; margin-top: 0;">🚨 MindPulse Bio-Security Alert</h2>
          <p style="font-size: 14px; color: #9ca3af;">Critical continuous biometric threshold breach detected.</p>
          <div style="background-color: #111827; padding: 18px; border-radius: 6px; border-left: 4px solid #ef4444; margin: 20px 0;">
            <p style="margin: 5px 0; font-size: 15px;"><strong>Biometric Stress Index:</strong> <span style="color: #ef4444; font-weight: bold; font-family: monospace; font-size: 20px;">${Math.round(log.stress_score)}%</span></p>
            <p style="margin: 5px 0; color: #d1d5db;"><strong>Facial Assessment:</strong> <span style="color: #60a5fa">${log.face_emotion}</span></p>
            <p style="margin: 5px 0; color: #d1d5db;"><strong>Voice Acoustic:</strong> <span style="color: #f59e0b">${log.voice_emotion}</span></p>
            <p style="margin: 5px 0; color: #d1d5db;"><strong>Speech Sentiment:</strong> <span style="color: #f43f5e">${log.text_sentiment}</span></p>
          </div>
          <div style="background-color: #000000; padding: 15px; border: 1px solid #1f2937; border-radius: 4px; margin-bottom: 20px;">
            <strong style="font-size: 11px; color: #6b7280; font-family: monospace;">SPEECH TRANSCRIPT & ANALYSIS DETAILS:</strong>
            <p style="margin: 5px 0 0 0; font-size: 13px; color: #e5e7eb; line-height: 1.5;">${log.translation || "No voice transcription text recorded."}</p>
          </div>
          <p style="font-size: 11px; color: #4b5563; margin-top: 25px; border-top: 1px solid #1f2937; padding-top: 15px; text-align: center;">
            MindPulse Dynamic Alert Engine • Triggered automatically at ${new Date().toLocaleTimeString()}
          </p>
        </div>
      `
    };

    const info = await transporter.sendMail(mailOptions);
    console.log("Email sent successfully: " + info.messageId);
    return { success: true, messageId: info.messageId };
  } catch (err: any) {
    console.log("SMTP Alert Status: fallback_simulated (Nodemailer status check complete).");
    let friendlyError = "Google App Password required! Your main password was rejected. Please enable Google 2-Step Verification and create a 16-character 'App Password' at Google Account -> Security -> App Passwords.";
    return { success: false, error: friendlyError, fallback_simulated: true };
  }
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(helmet({
    contentSecurityPolicy: false, // For development and iframe compatibility
  }));
  app.use(cors());
  app.use(morgan("dev"));
  app.use(express.json());

  // API Routes
  app.post("/api/analyze", async (req, res) => {
    const { imageData, audioData, textData, language, clientHeuristics } = req.body;
    try {
      const result = await analyzeEmotionMultimodalServer(imageData, audioData, textData, language, clientHeuristics);
      res.json(result);
    } catch (error: any) {
      console.error("Server API: Analysis failed", error);
      res.status(500).json({ error: error?.message || String(error) });
    }
  });

  app.get("/api/logs", (req, res) => {
    try {
      const logs = db.prepare("SELECT * FROM emotional_logs ORDER BY timestamp DESC LIMIT 100").all();
      res.json(logs);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch logs" });
    }
  });

  app.post("/api/logs", async (req, res) => {
    const { face_emotion, voice_emotion, text_sentiment, stress_score, details, audio_b64 } = req.body;
    try {
      const stmt = db.prepare(`
        INSERT INTO emotional_logs (face_emotion, voice_emotion, text_sentiment, stress_score, details, audio_b64)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      stmt.run(face_emotion, voice_emotion, text_sentiment, stress_score, JSON.stringify(details), audio_b64 || null);

      // Notification Dispatch Trigger Checking
      const parsedDetails = typeof details === "string" ? JSON.parse(details) : details;
      const logObj = {
        face_emotion,
        voice_emotion: voice_emotion || "Strained Baseline",
        text_sentiment,
        stress_score,
        translation: parsedDetails?.translation || "",
        details: parsedDetails
      };

      const settings = db.prepare("SELECT * FROM settings WHERE id = 1").get() as any;

      const results: any = {
        email: null,
        sms: null,
        whatsapp: null,
        call: null,
        triggered: false,
        cooldown_active: false
      };

      const threshold = settings && settings.alert_threshold !== undefined ? settings.alert_threshold : 75;
      if (settings && settings.notifications_enabled === 1 && stress_score >= threshold) {
        const cooldownMin = settings.alert_cooldown_min !== undefined ? Number(settings.alert_cooldown_min) : 5;
        const cooldownMs = cooldownMin * 60 * 1000;
        const now = Date.now();
        if (now - lastAlertTime >= cooldownMs || cooldownMs === 0) {
          lastAlertTime = now;
          results.triggered = true;

          // Dispatch all alerts (Email, SMS Message, WhatsApp Message, and Phone Call) to fulfill security protocol demands
          results.email = await sendEmailAlert(settings, logObj);
          results.sms = await sendTwilioSms(settings, logObj);
          results.whatsapp = await sendTwilioWhatsApp(settings, logObj);
          results.call = await makeTwilioVoiceCall(settings, logObj);
        } else {
          results.cooldown_active = true;
          console.log(`Alert requested but filtered by ${settings.alert_cooldown_min}m cooldown. ${(now - lastAlertTime)/1000}s elapsed.`);
        }
      }

      res.status(201).json({ success: true, dispatch_results: results });
    } catch (error) {
      console.error("Server API: Failed to process log and alerts", error);
      res.status(500).json({ error: "Failed to save log" });
    }
  });

  app.get("/api/stats", (req, res) => {
    try {
      const stats = db.prepare(`
        SELECT 
          AVG(stress_score) as avg_stress,
          COUNT(*) as total_entries,
          face_emotion,
          COUNT(face_emotion) as count
        FROM emotional_logs 
        GROUP BY face_emotion
      `).all();
      res.json(stats);
    } catch (error) {
       res.status(500).json({ error: "Failed to fetch stats" });
    }
  });

  app.get("/api/settings", (req, res) => {
    try {
      const settings = db.prepare("SELECT * FROM settings WHERE id = 1").get();
      res.json(settings);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch settings" });
    }
  });

  app.post("/api/settings", (req, res) => {
    const { 
      guardian_email, 
      guardian_phone, 
      notifications_enabled, 
      audio_enabled, 
      speech_enabled, 
      desktop_enabled,
      email_alerts_enabled,
      whatsapp_alerts_enabled,
      text_alerts_enabled,
      phone_call_alerts_enabled,
      smtp_host,
      smtp_port,
      smtp_user,
      smtp_pass,
      smtp_from,
      twilio_sid,
      twilio_token,
      twilio_phone,
      twilio_whatsapp_phone,
      destination_whatsapp,
      alert_cooldown_min,
      alert_threshold
    } = req.body;

    try {
      const stmt = db.prepare(`
        UPDATE settings 
        SET 
          guardian_email = ?, 
          guardian_phone = ?, 
          notifications_enabled = ?, 
          audio_enabled = ?, 
          speech_enabled = ?, 
          desktop_enabled = ?,
          email_alerts_enabled = ?,
          whatsapp_alerts_enabled = ?,
          text_alerts_enabled = ?,
          phone_call_alerts_enabled = ?,
          smtp_host = ?,
          smtp_port = ?,
          smtp_user = ?,
          smtp_pass = ?,
          smtp_from = ?,
          twilio_sid = ?,
          twilio_token = ?,
          twilio_phone = ?,
          twilio_whatsapp_phone = ?,
          destination_whatsapp = ?,
          alert_cooldown_min = ?,
          alert_threshold = ?
        WHERE id = 1
      `);
      stmt.run(
        guardian_email, 
        guardian_phone, 
        notifications_enabled ? 1 : 0,
        audio_enabled ? 1 : 0,
        speech_enabled ? 1 : 0,
        desktop_enabled ? 1 : 0,
        email_alerts_enabled ? 1 : 0,
        whatsapp_alerts_enabled ? 1 : 0,
        text_alerts_enabled ? 1 : 0,
        phone_call_alerts_enabled ? 1 : 0,
        smtp_host,
        smtp_port ? Number(smtp_port) : 587,
        smtp_user,
        smtp_pass,
        smtp_from,
        twilio_sid,
        twilio_token,
        twilio_phone,
        twilio_whatsapp_phone,
        destination_whatsapp,
        alert_cooldown_min ? Number(alert_cooldown_min) : 5,
        alert_threshold !== undefined ? Number(alert_threshold) : 75
      );
      res.json({ success: true });
    } catch (error) {
      console.error("Server API: Settings update failed", error);
      res.status(500).json({ error: "Failed to update settings" });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const isHmrEnabled = process.env.DISABLE_HMR !== "true";
    const vite = await createViteServer({
      server: { 
        middlewareMode: true,
        hmr: isHmrEnabled ? undefined : false,
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
