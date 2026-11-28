import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load .env from server directory or project root
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const apiKey = process.env.GEMINI_API_KEY || '';

if (!apiKey || apiKey === 'your_gemini_api_key_here') {
  console.warn('⚠️ [Flashiora Config] GEMINI_API_KEY is not configured yet in server/.env');
}

/**
 * Direct fetch client for Google Gemini 1.5/2.0 Flash REST API
 * (Supports 100% Free Tier: 15 RPM, 1M TPM, 1,500 daily requests)
 */
export async function callGemini({ systemInstruction, prompt, responseSchema, temperature = 0.4 }) {
  if (!apiKey || apiKey === 'your_gemini_api_key_here') {
    throw new Error('GEMINI_API_KEY is missing. Please set it in server/.env to enable live AI responses.');
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey}`;

  const bodyPayload = {
    contents: [
      {
        role: 'user',
        parts: [{ text: prompt }]
      }
    ],
    generationConfig: {
      temperature,
      topK: 40,
      topP: 0.95
    }
  };

  if (systemInstruction) {
    bodyPayload.systemInstruction = {
      parts: [{ text: systemInstruction }]
    };
  }

  if (responseSchema) {
    bodyPayload.generationConfig.responseMimeType = 'application/json';
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(bodyPayload)
  });

  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(`Gemini API Error [${res.status}]: ${errorText}`);
  }

  const data = await res.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';

  if (responseSchema) {
    try {
      return JSON.parse(rawText);
    } catch {
      // Clean possible Markdown fence blocks
      const cleanJson = rawText.replace(/```json/g, '').replace(/```/g, '').trim();
      return JSON.parse(cleanJson);
    }
  }

  return rawText;
}

export default {
  apiKey,
  callGemini
};
