/** OpenAI 相容 chat completions client（LiteLLM / vLLM / OpenAI）。
 *  未設定端點或模型時回傳 null，呼叫端以降級模板回應並標記 mode。 */
export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LlmClient {
  readonly model: string;
  chat(
    messages: ChatMessage[],
    options?: { maxTokens?: number; temperature?: number },
  ): Promise<string | null>;
  /** 以 registry 指定模型呼叫（治理路由），其餘行為與 chat 相同。 */
  chatWithModel(
    model: string,
    messages: ChatMessage[],
    options?: { maxTokens?: number; temperature?: number },
  ): Promise<string | null>;
}

const LLM_TIMEOUT_MS = 35000;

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

  const callChat = async (
    targetModel: string,
    messages: ChatMessage[],
    options?: { maxTokens?: number; temperature?: number },
  ): Promise<string | null> => {
    try {
      const response = await fetch(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(input.apiKey ? { authorization: `Bearer ${input.apiKey}` } : {}),
        },
        body: JSON.stringify({
          model: targetModel,
          messages,
          temperature: options?.temperature ?? 0.6,
          max_tokens: options?.maxTokens ?? 4096,
        }),
        signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
      });
      if (!response.ok) {
        const detail = (await response.text().catch(() => '')).slice(0, 300);
        logger(`LLM 非 200（${response.status}）：${detail || '無回應內容'}，改用降級模板`);
        return null;
      }
      const payload = (await response.json()) as {
        choices?: Array<{ message?: { content?: string }; finish_reason?: string }>;
      };
      const choice = payload.choices?.[0];
      const content = choice?.message?.content;
      if (typeof content !== 'string' || content.trim().length === 0) {
        logger(
          `LLM 回應空內容（finish_reason=${choice?.finish_reason ?? 'unknown'}），改用降級模板`,
        );
        return null;
      }
      return content;
    } catch {
      logger('LLM 呼叫失敗，改用降級模板');
      return null;
    }
  };

  return {
    model,
    chat: (messages, options) => callChat(model, messages, options),
    chatWithModel: (targetModel, messages, options) => callChat(targetModel, messages, options),
  };
}
