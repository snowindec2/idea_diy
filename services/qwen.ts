import { RelatedWordResponse } from "../types";

const qwenApiKey = process.env.QWEN_API_KEY || 'sk-3642f5e076594fdba6b608ad5c9757ce';
const QWEN_API_URL = 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions';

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
      const isKeyError = errorText.includes("Invalid API key") || errorText.includes("Unauthorized");
      
      if (isKeyError) {
        throw new Error("API_KEY_INVALID");
      }

      if ((isQuotaError || isServerError) && i < maxRetries - 1) {
        console.warn(`Qwen API error (attempt ${i + 1}/${maxRetries}): ${errorText}. Retrying...`);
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

export const getRelatedWords = async (word: string, rootWord?: string, imaginationLevel: number = 70): Promise<RelatedWordResponse[]> => {
  const contextPrompt = rootWord && rootWord !== word 
    ? `当前的核心主题词是 "${rootWord}"，父节点词是 "${word}"。请确保所有联想到的词语都与核心主题词和父节点词保持逻辑关联。` 
    : `这是核心主题词，没有父节点。`;

  // 根据想象力级别调整提示词
  let imaginationPrompt: string;
  if (imaginationLevel < 20) {
    // 保守（10）：极度务实、贴近现实、几乎没有创意延伸
    imaginationPrompt = `你是一个极度务实的创意联想专家。请根据当前词 "${word}"、其父节点词（如果有）以及核心主题词 "${rootWord || word}" 进行保守、实用的发散联想。
    要求：
    1. 联想出 7 到 8 个相关的实用词语，每个词语都应与当前词、父节点词（如果有）和核心主题词有直接、紧密的逻辑关联。
    2. 进行实用性发散：只从实际场景、具体现象、实用概念、常用工具、真实情感、常见行为、社会现实等角度联想。
    3. 严格保持常规思维，注重实用性和逻辑性，绝对避免抽象或超现实的联想。
    4. 可以使用近义词替换，优先选择常用、易懂的概念。`;
  } else if (imaginationLevel < 40) {
    // 常规（30）：务实为主，轻微创意延伸
    imaginationPrompt = `你是一个务实的创意联想专家。请根据当前词 "${word}"、其父节点词（如果有）以及核心主题词 "${rootWord || word}" 进行务实为主、轻微创意的发散联想。
    要求：
    1. 联想出 7 到 8 个相关的词语，每个词语都应与当前词、父节点词（如果有）和核心主题词有直接逻辑关联。
    2. 进行实用性发散：主要从实际场景、具体现象、实用概念、常用工具等角度联想，允许轻微的创意延伸。
    3. 保持常规思维为主，注重实用性和逻辑性，避免过于抽象或超现实的联想。
    4. 鼓励相关的实用概念，适度允许创意延伸。`;
  } else if (imaginationLevel < 60) {
    // 灵活（50）：平衡实用和创意
    imaginationPrompt = `你是一个平衡的创意联想专家。请根据当前词 "${word}"、其父节点词（如果有）以及核心主题词 "${rootWord || word}" 进行平衡的发散联想。
    要求：
    1. 联想出 7 到 8 个相关的词语，每个词语都应与当前词、父节点词（如果有）和核心主题词有逻辑关联，允许适度的创意延伸。
    2. 进行多维度发散：从场景、现象、概念、工具、情感、行为、社会现象等不同角度联想，平衡融入创意元素。
    3. 保持逻辑思维的同时，鼓励适度的跨领域联想和创意比喻。
    4. 避免简单的近义词替换，追求有创意但又实用的概念。`;
  } else if (imaginationLevel < 80) {
    // 创意（70）：创意为主，仍保持逻辑性
    imaginationPrompt = `你是一个有创意的联想专家。请根据当前词 "${word}"、其父节点词（如果有）以及核心主题词 "${rootWord || word}" 进行创意为主的发散联想。
    要求：
    1. 联想出 7 到 8 个相关的创意词语，每个词语都应与当前词、父节点词（如果有）和核心主题词有逻辑关联，允许较多的创意延伸。
    2. 进行多维度发散：从场景、现象、概念、工具、情感、行为、社会现象、艺术比喻等不同角度联想，融入较多创意元素。
    3. 鼓励创意思维，但仍保持基本的逻辑性，避免完全脱离现实的联想。
    4. 追求独特、新颖的概念，避免简单的近义词替换。`;
  } else {
    // 疯狂（90）：大胆、有创意，但不过于超现实
    imaginationPrompt = `你是一个有想象力的创意联想大师。请根据当前词 "${word}"、其父节点词（如果有）以及核心主题词 "${rootWord || word}" 进行大胆、有创意的发散联想。
    要求：
    1. 联想出 7 到 8 个相关的创意词语，每个词语都应与当前词、父节点词（如果有）和核心主题词有逻辑关联，允许大胆的创意延伸。
    2. 进行多维度发散：从场景、现象、概念、工具、情感、行为、社会现象、艺术比喻、象征意义等不同角度联想。
    3. 突破常规思维限制，鼓励跨领域融合和创意比喻，但避免完全脱离现实的超现实联想。
    4. 追求独特、新颖、有想象力的概念，避免简单的近义词替换。`;
  }

  const prompt = `${imaginationPrompt}
  ${contextPrompt}
  要求：
  1. 联想出 7 到 8 个相关的创意词语。
  2. 只需要提供中文，不需要英文翻译。
  3. 返回格式必须为 JSON，直接返回JSON对象，不要包含其他解释或文本。
  4. JSON格式示例：{"words": [{"zh": "词语1"}, {"zh": "词语2"}]}
  5. 参考示例：核心词"打工人"，父节点词"加班"，联想词可以是"深夜梦境加班"、"咖啡因时空隧道"、"办公室流浪猫"、"加班星球"、"摸鱼修仙"、"职场生存游戏"、"工资到账宇宙大爆炸"、"老板监控黑洞"等。`;

  return withRetry(async () => {
    const response = await fetch(QWEN_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${qwenApiKey}`
      },
      body: JSON.stringify({
        model: 'qwen-max',
        messages: [
          { role: 'user', content: prompt }
        ],
        response_format: {
          type: "json_object"
        }
      })
    });

    if (!response.ok) {
      throw new Error(`Qwen API error: ${response.status}`);
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content;
    
    if (!content) {
      throw new Error("Invalid Qwen response format: no content");
    }

    try {
      const parsedData = JSON.parse(content);
      if (Array.isArray(parsedData.words)) {
        return parsedData.words;
      } else {
        console.warn("Qwen API returned unexpected format, using fallback");
        // 如果API返回格式不符合预期，使用基于输入词的动态生成词语作为回退
        return generateFallbackWords(word);
      }
    } catch (e) {
      console.error("Failed to parse Qwen response", e);
      // 解析失败时，使用基于输入词的动态生成词语作为回退
      return generateFallbackWords(word);
    }
  });
};

// 基于输入词动态生成回退词语
function generateFallbackWords(baseWord: string): RelatedWordResponse[] {
  const prefixes = ["创意", "智能", "未来", "数字", "生态", "可持续", "沉浸式", "交互式"];
  const suffixes = ["设计", "体验", "科技", "艺术", "生活", "解决方案", "平台", "系统"];
  
  const fallbackWords: RelatedWordResponse[] = [];
  
  // 生成基于输入词的组合词语
  for (let i = 0; i < 4; i++) {
    const combined = `${prefixes[i]}${baseWord}`;
    fallbackWords.push({ 
      zh: combined, 
      en: "" 
    });
  }
  
  // 生成基于后缀的组合词语
  for (let i = 0; i < 4; i++) {
    const combined = `${baseWord}${suffixes[i]}`;
    fallbackWords.push({ 
      zh: combined, 
      en: "" 
    });
  }
  
  return fallbackWords;
}

export const generateIdeasFromWords = async (words: string[], customPrompt?: string): Promise<{ title: string; content: string }[]> => {
  // 如果提供了自定义提示词，直接使用；否则使用默认提示词
  const prompt = customPrompt || `基于以下词语集合：[${words.join(", ")}]，生成 3 个独特的、具有可落地性的创意方案。
  使用中文书写。
  要求：
  1. 每个创意方案必须包含标题和详细内容。
  2. 方案必须紧密结合提供的所有词语。
  3. 方案必须具有可落地性和创新性。
  4. 返回格式必须为 JSON，直接返回JSON对象，不要包含其他解释或文本。
  5. JSON格式示例：{"ideas": [{"title": "方案1", "content": "方案1的详细内容"}, {"title": "方案2", "content": "方案2的详细内容"}]}`;

  return withRetry(async () => {
    const response = await fetch(QWEN_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${qwenApiKey}`
      },
      body: JSON.stringify({
        model: 'qwen-max',
        messages: [
          { role: 'user', content: prompt }
        ],
        response_format: {
          type: "json_object"
        }
      })
    });

    if (!response.ok) {
      throw new Error(`Qwen API error: ${response.status}`);
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content;
    
    if (!content) {
      throw new Error("Invalid Qwen response format: no content");
    }

    try {
      const parsedData = JSON.parse(content);
      if (Array.isArray(parsedData.ideas)) {
        return parsedData.ideas;
      } else {
        console.warn("Qwen API returned unexpected format for ideas, using fallback");
        // 如果API返回格式不符合预期，使用基于输入词的动态生成方案作为回退
        return generateFallbackIdeas(words);
      }
    } catch (e) {
      console.error("Failed to parse Qwen ideas response", e);
      // 解析失败时，使用基于输入词的动态生成方案作为回退
      return generateFallbackIdeas(words);
    }
  });
};

// 基于输入词动态生成回退创意方案
function generateFallbackIdeas(words: string[]): { title: string; content: string }[] {
  const baseIdeas = [
    {
      title: `${words.join("+")} 整合方案`,
      content: `基于 ${words.join("、")} 等核心元素，打造一个创新的整合解决方案。该方案将结合各元素的优势，创造出独特的用户体验。`
    },
    {
      title: `${words[0]} 驱动的 ${words[1]} 创新`,
      content: `以 ${words[0]} 为核心驱动力，探索 ${words[1]} 领域的创新可能性。通过深入研究用户需求，开发出符合市场趋势的产品或服务。`
    },
    {
      title: `${words.join(" ")} 生态系统`,
      content: `构建一个完整的 ${words.join("、")} 生态系统，促进各元素之间的协同发展。通过资源共享和优势互补，实现可持续的创新增长。`
    }
  ];
  
  return baseIdeas;
}