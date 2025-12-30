
import { GoogleGenAI, Type } from "@google/genai";
import { RelatedWordResponse } from "../types";

/**
 * Helper to perform API calls with exponential backoff and specialized error handling
 */
async function withRetry<T>(fn: () => Promise<T>, maxRetries = 3): Promise<T> {
  let delay = 1000;
  for (let i = 0; i < maxRetries; i++) {
    try {
      return await fn();
    } catch (error: any) {
      const errorText = error?.message || "";
      const isQuotaError = errorText.includes("429") || errorText.includes("RESOURCE_EXHAUSTED");
      const isServerError = errorText.includes("500") || errorText.includes("503");
      const isKeyError = errorText.includes("Requested entity was not found");
      
      if (isKeyError) {
        throw new Error("API_KEY_INVALID");
      }

      if ((isQuotaError || isServerError) && i < maxRetries - 1) {
        console.warn(`Gemini API error (attempt ${i + 1}/${maxRetries}): ${errorText}. Retrying...`);
        await new Promise(resolve => setTimeout(resolve, delay));
        delay *= 2;
        continue;
      }
      
      if (isQuotaError) {
        throw new Error("QUOTA_EXHAUSTED");
      }
      
      throw error;
    }
  }
  throw new Error("MAX_RETRIES_REACHED");
}

export const getRelatedWords = async (word: string, rootWord?: string): Promise<RelatedWordResponse[]> => {
  // Always create a new instance to ensure we use the latest selected API key
  // Removed || "" as per SDK guidelines for process.env.API_KEY
  const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
  
  const contextPrompt = rootWord && rootWord !== word 
    ? `请务必确保所有联想到的词语都必须紧紧围绕最核心的主题词 "${rootWord}"。当前点击的词是 "${word}"。` 
    : `这是核心主题词。`;

  const prompt = `你是一个创意联想专家。请根据词语 "${word}" 进行扩散联想。
  ${contextPrompt}
  要求：
  1. 联想出 7 到 8 个相关的创意词语。
  2. 所有的词语必须与核心母题 "${rootWord || word}" 保持逻辑一致。
  3. 只需要提供中文(zh)和对应的英文翻译(en)。
  4. 返回格式必须为 JSON。`;

  return withRetry(async () => {
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            words: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  zh: { type: Type.STRING },
                  en: { type: Type.STRING }
                },
                required: ["zh", "en"],
              },
            },
          },
          required: ["words"],
        },
      },
    });

    try {
      const data = JSON.parse(response.text || "{}");
      return data.words || [];
    } catch (e) {
      console.error("Failed to parse Gemini response", e);
      return [];
    }
  });
};

export const generateIdeasFromWords = async (words: string[]): Promise<{ title: string; content: string }[]> => {
  // Always create a new instance to ensure we use the latest selected API key
  // Removed || "" as per SDK guidelines for process.env.API_KEY
  const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
  
  const prompt = `基于以下词语集合：[${words.join(", ")}]，生成 3 个独特的、具有可落地性的创意方案。
  使用中文书写。`;

  return withRetry(async () => {
    const response = await ai.models.generateContent({
      model: "gemini-3-pro-preview",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            ideas: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  content: { type: Type.STRING }
                },
                required: ["title", "content"],
              },
            },
          },
          required: ["ideas"],
        },
      },
    });

    try {
      const data = JSON.parse(response.text || "{}");
      return data.ideas || [];
    } catch (e) {
      console.error("Failed to parse Gemini synthesis response", e);
      return [];
    }
  });
};
