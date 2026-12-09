/** OpenAI 相容 chat completions client（LiteLLM / vLLM / OpenAI）。
 *  未設定端點或模型時回傳 null，呼叫端以降級模板回應並標記 mode。 */
export interface LlmClient {
  readonly model: string;
  chat(messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>, options?: {
    maxTokens?: number;
    temperature?: number;
  }): Promise<string | null>;
}

const LLM_TIMEOUT_MS = 20000;

export function createLlmClient(input: {
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  logger?: (message: string) => void;
}): LlmClient | null {
  const baseUrl = input.baseUrl?.trim();
  const model = input.model?.trim();
  if (!baseUrl || !model) return null;
  const logger = input.logger ?? ((message: string) => console.warn(message));
  return {
    model,
    async chat(messages, options) {
      try {
        const response = await fetch(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(input.apiKey ? { authorization: `Bearer ${input.apiKey}` } : {}),
          },
          body: JSON.stringify({
            model,
            messages,
            temperature: options?.temperature ?? 0.6,
            max_tokens: options?.maxTokens ?? 1800,
          }),
          signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
        });
        if (!response.ok) {
          logger(`LLM 非 200（${response.status}），改用降級模板`);
          return null;
        }
        const payload = (await response.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const content = payload.choices?.[0]?.message?.content;
        if (typeof content !== 'string' || content.trim().length === 0) {
          logger('LLM 回應空內容，改用降級模板');
          return null;
        }
        return content;
      } catch {
        logger('LLM 呼叫失敗，改用降級模板');
        return null;
      }
    },
  };
}
