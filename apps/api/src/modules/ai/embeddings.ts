/** OpenAI 相容 embeddings client（LiteLLM / vLLM / OpenAI）。
 *  未設定端點或模型時回傳 null，課綱檢索自動降級為 pg_trgm 詞彙模式。 */
export interface EmbeddingClient {
  readonly model: string;
  embed(text: string): Promise<number[] | null>;
}

export const EMBEDDING_DIMENSIONS = 1024;
const EMBEDDING_TIMEOUT_MS = 5000;

export function createEmbeddingClient(input: {
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  logger?: (message: string) => void;
}): EmbeddingClient | null {
  const baseUrl = input.baseUrl?.trim();
  const model = input.model?.trim();
  if (!baseUrl || !model) return null;
  const logger = input.logger ?? ((message: string) => console.warn(message));
  return {
    model,
    async embed(text) {
      try {
        const response = await fetch(`${baseUrl.replace(/\/$/, '')}/embeddings`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(input.apiKey ? { authorization: `Bearer ${input.apiKey}` } : {}),
          },
          body: JSON.stringify({ model, input: text, dimensions: EMBEDDING_DIMENSIONS }),
          signal: AbortSignal.timeout(EMBEDDING_TIMEOUT_MS),
        });
        if (!response.ok) {
          logger(`embeddings 非 200（${response.status}），課綱檢索降級詞彙模式`);
          return null;
        }
        const payload = (await response.json()) as { data?: Array<{ embedding?: number[] }> };
        const vector = payload.data?.[0]?.embedding;
        if (!Array.isArray(vector) || vector.length !== EMBEDDING_DIMENSIONS) {
          logger(
            `embeddings 維度不符（取得 ${Array.isArray(vector) ? vector.length : 'n/a'}，預期 ${EMBEDDING_DIMENSIONS}），降級詞彙模式`,
          );
          return null;
        }
        return vector;
      } catch {
        logger('embeddings 呼叫失敗，課綱檢索降級詞彙模式');
        return null;
      }
    },
  };
}

/** 供 pgvector SQL 使用的字串格式：[0.1,0.2,...]（呼叫端以參數綁定 + ::vector 轉型） */
export function toVectorLiteral(vector: number[]): string {
  return `[${vector.map((value) => Number(value.toFixed(6))).join(',')}]`;
}
