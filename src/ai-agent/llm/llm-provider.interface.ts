// Interface unificada para providers de LLM (OpenAI, Gemini, etc.)

export interface LlmToolFunction {
  name: string;
  description: string;
  parameters: Record<string, any>;
}

export interface LlmTool {
  type: 'function';
  function: LlmToolFunction;
}

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content?: string | null;
  tool_calls?: LlmToolCall[];
  tool_call_id?: string;
}

export interface LlmToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string; // JSON string
  };
}

export interface LlmResponse {
  finishReason: 'stop' | 'tool_calls' | 'length' | 'other';
  content: string | null;
  toolCalls: LlmToolCall[] | null;
  provider?: string;
  model?: string;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
    cacheWriteTokens?: number;
    cacheReadTokens?: number;
  };
}

export interface LlmCallMetadata {
  tenantId?: string;
  clientPhone?: string;
  conversationId?: string;
  intent?: string;
  resourceId?: string;
  threadId?: string;
}

export interface LlmCallOptions {
  messages: LlmMessage[];
  tools: LlmTool[];
  temperature?: number;
  maxTokens?: number;
  allowFallback?: boolean;
  metadata?: LlmCallMetadata;
}

export interface LlmProvider {
  call(options: LlmCallOptions): Promise<LlmResponse>;
}
