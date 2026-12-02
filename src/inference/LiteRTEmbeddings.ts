/**
 * LangChain Embeddings adapter over the in-browser embedding model (Architecture §6.3).
 * embedQuery → query prefix; embedDocuments → document prefix (prefixes added in the Worker).
 */
import { Embeddings, type EmbeddingsParams } from '@langchain/core/embeddings';
import type { EmbedKind } from './registry';
import { inferenceClient } from './inferenceClient';

export interface EmbeddingClient {
  embed(text: string, kind: EmbedKind): Promise<Float32Array>;
  embedBatch(texts: string[], kind: EmbedKind): Promise<Float32Array[]>;
}

export interface LiteRTEmbeddingsInput extends EmbeddingsParams {
  client?: EmbeddingClient;
}

export class LiteRTEmbeddings extends Embeddings {
  private readonly client: EmbeddingClient;

  constructor(fields: LiteRTEmbeddingsInput = {}) {
    super(fields);
    this.client = fields.client ?? inferenceClient;
  }

  async embedDocuments(texts: string[]): Promise<number[][]> {
    if (!texts.length) return [];
    return (await this.client.embedBatch(texts, 'doc')).map((v) => Array.from(v));
  }

  async embedQuery(text: string): Promise<number[]> {
    return Array.from(await this.client.embed(text, 'query'));
  }
}
