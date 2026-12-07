import { GoogleGenAI, Type } from "@google/genai";

function runFallback({ buffer, cropHint, fileName, fallbackDiseases }) {
  const lower = `${cropHint} ${fileName}`.toLowerCase();
  let matched = fallbackDiseases[0] || {
    name: "Tomato Late Blight",
    crop: "Tomato",
    severity: "High",
    symptoms: "Dark water-soaked lesions on leaves and stems.",
    treatment: "Remove infected leaves and apply recommended fungicide.",
    prevention: "Avoid overhead watering and keep good air flow.",
  };

  if (fallbackDiseases.length > 0) {
    if (lower.includes("healthy")) matched = fallbackDiseases.find((d) => d.id === "d4") || fallbackDiseases[0];
    else if (lower.includes("rice")) matched = fallbackDiseases.find((d) => d.id === "d3") || fallbackDiseases[0];
    else if (lower.includes("potato")) matched = fallbackDiseases.find((d) => d.id === "d2") || fallbackDiseases[0];
    else if (lower.includes("tomato")) matched = fallbackDiseases.find((d) => d.id === "d1") || fallbackDiseases[0];
    else matched = fallbackDiseases[buffer.length % fallbackDiseases.length];
  }

  return {
    crop: cropHint || matched.crop,
    diseaseName: matched.name,
    confidence: 0.87,
    severity: matched.severity,
    symptoms: matched.symptoms,
    treatment: matched.treatment,
    prevention: matched.prevention,
    source: "fallback-module",
  };
}

export async function analyzeLeafImage({
  buffer,
  mimeType = "image/jpeg",
  cropHint = "",
  fileName = "leaf.jpg",
  fallbackDiseases = [],
}) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.warn("GEMINI_API_KEY not found in .env; using fallback analyzer.");
    return runFallback({ buffer, cropHint, fileName, fallbackDiseases });
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const prompt = `Analyze this plant leaf or fruit image for diseases or pests.${
      cropHint ? ` The user suspects the crop is: ${cropHint}.` : ""
    } Identify the exact plant/crop species, the disease name (or "Healthy" if no disease is visible), confidence score (0.0 to 1.0), severity ("None", "Low", "Medium", or "High"), visible symptoms, actionable treatment steps, and prevention advice.`;

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: [
        {
          inlineData: {
            data: buffer.toString("base64"),
            mimeType,
          },
        },
        prompt,
      ],
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            crop: { type: Type.STRING },
            diseaseName: { type: Type.STRING },
            confidence: { type: Type.NUMBER },
            severity: { type: Type.STRING },
            symptoms: { type: Type.STRING },
            treatment: { type: Type.STRING },
            prevention: { type: Type.STRING },
          },
          required: [
            "crop",
            "diseaseName",
            "confidence",
            "severity",
            "symptoms",
            "treatment",
            "prevention",
          ],
        },
      },
    });

    const result = JSON.parse(response.text);

    return {
      crop: result.crop || cropHint || "Unknown Crop",
      diseaseName: result.diseaseName,
      confidence: Number(result.confidence) || 0.9,
      severity: result.severity || "Medium",
      symptoms: result.symptoms,
      treatment: result.treatment,
      prevention: result.prevention,
      source: "gemini-3.5-flash-lite",
    };
  } catch (error) {
    console.error("Gemini Vision API error, falling back to local rules:", error.message);
    return runFallback({ buffer, cropHint, fileName, fallbackDiseases });
  }
}