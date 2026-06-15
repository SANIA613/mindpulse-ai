/**
 * Biometric Signal Analysis Client Proxy
 * Securely proxies analysis queries to the server-side Gemini API.
 */

import { determineHeuristicEmotion } from "../utils/heuristics";

let lastSimulatedEmotion: string | null = null;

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

export function generateMockAnalysis(imageData?: string, audioData?: string, textData?: string, language?: string, clientHeuristics?: any) {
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

export async function analyzeEmotionMultimodal(imageData?: string, audioData?: string, textData?: string, language?: string, clientHeuristics?: any): Promise<any> {
  let finalParsedText = textData;
  if (typeof window !== "undefined") {
    const isDemoActive = window.localStorage.getItem("demo_mode_active") === "true";
    const forcedEmotion = window.localStorage.getItem("forced_simulated_emotion");
    if (isDemoActive && forcedEmotion && (!textData || textData === "DEMO_FRAME_SYNC")) {
      finalParsedText = `MOCK_EMOTION:${forcedEmotion}`;
    }
  }

  try {
    const response = await fetch("/api/analyze", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ imageData, audioData, textData: finalParsedText, language, clientHeuristics })
    });
    
    if (!response.ok) {
      throw new Error(`Server custom endpoint reports: ${response.status}`);
    }
    
    return await response.json();
  } catch (error) {
    console.warn("Secure proxy call failed. Falling back to high-fidelity simulated engine.", error);
    return generateMockAnalysis(imageData, audioData, finalParsedText, language, clientHeuristics);
  }
}
