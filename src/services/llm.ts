export interface LLMConfig {
  provider: 'openai' | 'openrouter' | 'anthropic' | 'gemini' | 'custom';
  apiKey: string;
  baseUrl?: string;
  model: string;
  customInstructions?: string;
}

export interface Attachment {
  id: string;
  name: string;
  type: 'image' | 'video' | 'document';
  url: string;
  base64?: string;
}

export interface ChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export async function* streamCompletion(messages: ChatMessage[], config: LLMConfig, signal: AbortSignal, attachments: Attachment[] = []) {
  if (!config.apiKey && config.provider !== 'custom') {
    throw new Error('API Key is required. Please provide it in settings.');
  }

  // Combine custom instructions with system message
  const finalMessages = [...messages];
  if (config.customInstructions) {
    const sysIdx = finalMessages.findIndex(m => m.role === 'system');
    if (sysIdx !== -1) {
      finalMessages[sysIdx].content += `\n\nUSER CUSTOM INSTRUCTIONS:\n${config.customInstructions}`;
    }
  }

  // OpenAI, OpenRouter, Custom (Ollama, LMStudio, etc) compatible
  if (['openai', 'openrouter', 'custom'].includes(config.provider)) {
    let url = config.baseUrl;
    if (config.provider === 'openai') url = 'https://api.openai.com/v1/chat/completions';
    if (config.provider === 'openrouter') url = 'https://openrouter.ai/api/v1/chat/completions';

    if (!url) throw new Error('Base URL is required for custom provider');

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${config.apiKey}`
    };

    // OpenRouter Specific Headers
    if (config.provider === 'openrouter') {
      headers['HTTP-Referer'] = window.location.href;
      headers['X-Title'] = 'JT7 Autonomous IDE';
    }

    // Build messages with potential image content (for gpt-4o or claude through openrouter)
    const formattedMessages = finalMessages.map(m => {
       if (m.role === 'user' && attachments.length > 0) {
          const content: any[] = [{ type: 'text', text: m.content }];
          attachments.forEach(att => {
             if (att.type === 'image') {
                content.push({
                   type: 'image_url',
                   image_url: { url: `data:image/jpeg;base64,${att.base64}` }
                });
             }
          });
          return { role: m.role, content };
       }
       return m;
    });

    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: config.model,
        messages: formattedMessages,
        stream: true
      }),
      signal
    });

    if (!response.ok) {
      throw new Error(`API Error ${response.status}: ${await response.text()}`);
    }

    const reader = response.body?.getReader();
    const decoder = new TextDecoder('utf-8');
    if (!reader) throw new Error('No response body');

    let buffer = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || ''; // Keep the incomplete line in buffer

      for (const line of lines) {
        if (line.trim().startsWith('data: ')) {
          const data = line.trim().slice(6);
          if (data === '[DONE]') return;
          try {
            const parsed = JSON.parse(data);
            const content = parsed.choices?.[0]?.delta?.content;
            if (content) yield content;
          } catch (e) {
            // Log parse errors for debugging if needed
          }
        }
      }
    }
  } 
  // Native Gemini REST API (SSE mode)
  else if (config.provider === 'gemini') {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${config.model}:streamGenerateContent?key=${config.apiKey}&alt=sse`;
    
    let systemInstruction;
    const geminiMessages = finalMessages.filter(m => {
       if (m.role === 'system') {
           systemInstruction = { parts: [{ text: m.content }] };
           return false;
       }
       return true;
    }).map((m, idx, arr) => {
      const parts: any[] = [{ text: m.content }];
      
      // Attach images to the last user message
      if (m.role === 'user' && idx === arr.length - 1) {
         attachments.forEach(att => {
            if (att.type === 'image') {
               parts.push({
                  inline_data: {
                     mime_type: 'image/jpeg',
                     data: att.base64
                  }
               });
            }
         });
      }

      return {
        role: m.role === 'assistant' ? 'model' : 'user',
        parts
      };
    });

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
         system_instruction: systemInstruction,
         contents: geminiMessages,
      }),
      signal
    });

    if (!response.ok) {
      throw new Error(`Gemini API Error ${response.status}: ${await response.text()}`);
    }

    const reader = response.body?.getReader();
    const decoder = new TextDecoder('utf-8');
    if (!reader) throw new Error('No response body');

    let buffer = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        if (line.trim().startsWith('data: ')) {
          const data = line.trim().slice(6);
          try {
            const parsed = JSON.parse(data);
            const content = parsed.candidates?.[0]?.content?.parts?.[0]?.text;
            if (content) yield content;
          } catch (e) {
            // Ignore incomplete chunks
          }
        }
      }
    }
  } 
  // Anthropic API (Using messages API) - requires proxy or cors workaround in browser, but we provide it for completeness
  else if (config.provider === 'anthropic') {
    throw new Error('Anthropic direct connection blocks browser (CORS). We recommend using Anthropic through OpenRouter instead.');
  }
}
