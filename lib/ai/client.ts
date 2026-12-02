/**
 * 大模型调用层
 *
 * 这一层只干一件事：把 messages 发给模型，把原始回复拿回来。
 * 换模型平台时，只改这个文件。
 *
 * 注意：这个文件只在服务器上运行（被 app/api/** 调用），
 * 所以 process.env 里的 Key 不会出现在浏览器里。
 */

/* ==================== 一、类型 ==================== */

/** 模型要求调用的一次工具 */
export interface ToolCall {
  id: string;
  type: "function";
  function: {
    name: string;
    /** 注意：这是 JSON 字符串，不是对象，用之前要 JSON.parse */
    arguments: string;
  };
}

/** 一条对话消息（和 OpenAI 兼容格式一致） */
export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  /** assistant 要调工具时 content 可能是 null，所以允许为 null */
  content: string | null;
  /** 仅 role=tool 时有：回应的是哪一次 tool_call */
  tool_call_id?: string;
  /** 仅 role=assistant 时有：模型要求调用的工具 */
  tool_calls?: ToolCall[];
}

/** 登记给模型的一把工具（OpenAI tools 字段的形状） */
export interface ChatToolSpec {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

/** 一次模型调用的完整结果 */
export interface ChatResult {
  /** 完整的 assistant 消息（含 tool_calls 或 content） */
  message: ChatMessage;
  /** stop = 话说完了；tool_calls = 它想调工具 */
  finishReason: string;
  model: string;
  latencyMs: number;
  usage?: unknown;
}

/** 老接口的结果，/api/diagnose 还在用，保持不变 */
export interface ModelCallResult {
  text: string;
  model: string;
  latencyMs: number;
  usage?: unknown;
}

/* ==================== 二、配置读取 ==================== */

function readEnv() {
  const apiKey = process.env.LLM_API_KEY;
  if (!apiKey) {
    throw new Error("没有读到 LLM_API_KEY。请检查 web/.env.local 是否存在，并重启 pnpm dev。");
  }
  const baseUrl = (process.env.LLM_BASE_URL ?? "https://api.deepseek.com/v1").replace(/\/+$/, "");
  const model = process.env.LLM_MODEL ?? "deepseek-chat";
  const timeoutMs = Number(process.env.LLM_TIMEOUT_MS ?? 60000);
  return { apiKey, baseUrl, model, timeoutMs };
}

/* ==================== 三、底层调用 ==================== */

interface ChatParams {
  messages: ChatMessage[];
  /** 传了工具，模型才有"动手"的选项 */
  tools?: ChatToolSpec[];
  temperature?: number;
  /** 要求平台以 JSON 回话。走工具调用时不要开 */
  jsonMode?: boolean;
}

/**
 * 最底层的调用。所有上层（callModel / 未来的 runner）都走这里。
 *
 * 一个必须知道的细节：tools 和 response_format: json_object
 * 在部分平台上不能同时用，所以这里是 if / else if 二选一。
 */
export async function chat(params: ChatParams): Promise<ChatResult> {
  const { apiKey, baseUrl, model, timeoutMs } = readEnv();

  const body: Record<string, unknown> = {
    model,
    messages: params.messages,
    temperature: params.temperature ?? 0.3,
  };

  if (params.tools && params.tools.length > 0) {
    body.tools = params.tools;
    body.tool_choice = "auto";
  } else if (params.jsonMode) {
    body.response_format = { type: "json_object" };
  }

  /* 超时保护：模型不回应就主动放弃，避免页面一直转圈 */
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = Date.now();

  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`模型平台返回 ${res.status}：${text.slice(0, 300)}`);
    }

    const data = (await res.json()) as {
      choices?: { message?: ChatMessage; finish_reason?: string }[];
      usage?: unknown;
    };

    /* latency 必须在读完响应体之后算。
    fetch 在响应头到达时就 resolve 了，body 还在传 ——
    在 await res.json() 之前取时间，测到的是首字节时间（TTFB），不是总耗时。 */
    const latencyMs = Date.now() - startedAt;

    const choice = data.choices?.[0];
    if (!choice?.message) {
      throw new Error("模型返回里没有 message 字段");
    }

    return {
      message: choice.message,
      finishReason: choice.finish_reason ?? "stop",
      model,
      latencyMs,
      usage: data.usage,
    };
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error(`模型调用超时（超过 ${timeoutMs} 毫秒）`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/* ==================== 四、老接口（保持不变） ==================== */

/**
 * 原来的单次调用，签名和行为完全不变。
 * /api/diagnose 继续用它，作为 A/B 对照的基线。
 */
export async function callModel(system: string, user: string): Promise<ModelCallResult> {
  const result = await chat({
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    jsonMode: true,
  });

  const text = result.message.content ?? "";
  if (!text.trim()) {
    throw new Error("模型返回了空内容");
  }

  return {
    text,
    model: result.model,
    latencyMs: result.latencyMs,
    usage: result.usage,
  };
}