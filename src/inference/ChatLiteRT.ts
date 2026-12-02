/**
 * LangChain chat model adapter over the in-browser LLM (Architecture §6.3.5).
 * Each call is a fresh conversation in the Worker; aborting the call's signal cancels generation.
 */
import type { CallbackManagerForLLMRun } from '@langchain/core/callbacks/manager';
import { SimpleChatModel, type BaseChatModelParams } from '@langchain/core/language_models/chat_models';
import { AIMessageChunk, type BaseMessage } from '@langchain/core/messages';
import { ChatGenerationChunk } from '@langchain/core/outputs';
import { inferenceClient } from './inferenceClient';

export interface StreamHandle {
  tokens: AsyncIterable<string>;
  result: Promise<{ cancelled: boolean }>;
  cancel(): void;
}

export interface StreamingClient {
  stream(prompt: string, opts: { system?: string; maxOutputTokens?: number }): StreamHandle;
}

export interface ChatLiteRTInput extends BaseChatModelParams {
  client?: StreamingClient;
  maxOutputTokens?: number;
}

const textOf = (m: BaseMessage): string => (typeof m.content === 'string' ? m.content : m.text);

/** System messages become the conversation preface; the rest becomes one prompt. */
export function toPrompt(messages: BaseMessage[]): { system?: string; prompt: string } {
  const system = messages.filter((m) => m.getType() === 'system').map(textOf).join('\n\n');
  const rest = messages.filter((m) => m.getType() !== 'system');
  const prompt =
    rest.length === 1 && rest[0].getType() === 'human'
      ? textOf(rest[0])
      : rest.map((m) => `${m.getType() === 'ai' ? 'Assistant' : 'User'}: ${textOf(m)}`).join('\n\n');
  return { system: system || undefined, prompt };
}

export class ChatLiteRT extends SimpleChatModel {
  private readonly client: StreamingClient;
  readonly maxOutputTokens?: number;

  static lc_name() {
    return 'ChatLiteRT';
  }

  constructor(fields: ChatLiteRTInput = {}) {
    super(fields);
    this.client = fields.client ?? inferenceClient;
    this.maxOutputTokens = fields.maxOutputTokens;
  }

  _llmType(): string {
    return 'litert-lm';
  }

  async _call(messages: BaseMessage[], options: this['ParsedCallOptions'], runManager?: CallbackManagerForLLMRun): Promise<string> {
    let out = '';
    for await (const chunk of this._streamResponseChunks(messages, options, runManager)) out += chunk.text;
    return out;
  }

  async *_streamResponseChunks(
    messages: BaseMessage[],
    options: this['ParsedCallOptions'],
    runManager?: CallbackManagerForLLMRun,
  ): AsyncGenerator<ChatGenerationChunk> {
    const { system, prompt } = toPrompt(messages);
    const handle = this.client.stream(prompt, { system, maxOutputTokens: this.maxOutputTokens });
    const signal = options.signal;
    const onAbort = () => handle.cancel();
    if (signal?.aborted) handle.cancel();
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      for await (const text of handle.tokens) {
        yield new ChatGenerationChunk({ text, message: new AIMessageChunk({ content: text }) });
        await runManager?.handleLLMNewToken(text);
      }
      await handle.result;
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }
  }
}
