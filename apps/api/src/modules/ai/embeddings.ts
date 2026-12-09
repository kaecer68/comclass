/** OpenAI 相容 embeddings client（LiteLLM / vLLM / OpenAI）。
 *  未設定環境變數時回傳 null，課綱檢索自動降級為 pg_trgm 詞彙模式。 */
export interface EmbeddingClient {
  readonly model: string;
  embed(text: string): Promise<number[] | null>;
}

export const EMBEDDING_DIMENSIONS = 1024;

export function createEmbeddingClient(input: {
  baseUrl?: string;
  apiKey?: string;
  model?: string;
}): EmbeddingClient | null {
  const baseUrl = input.baseUrl?.trim();
  const model = input.model?.trim();
  if (!baseUrl || !model) return null;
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
          body: JSON.stringify({ model, input: text }),
        });
        if (!response.ok) return null;
        const payload = (await response.json()) as { data?: Array<{ embedding?: number[] }> };
        const vector = payload.data?.[0]?.embedding;
        if (!Array.isArray(vector) || vector.length !== EMBEDDING_DIMENSIONS) return null;
        return vector;
      } catch {
        return null;
      }
    },
  };
}

/** 供 pgvector SQL 使用的字串格式：[0.1,0.2,...] */
export function toVectorLiteral(vector: number[]): string {
  return `[${vector.map((value) => Number(value.toFixed(6))).join(',')}]`;
}
