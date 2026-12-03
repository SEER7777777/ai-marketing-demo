"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  AlertTriangle,
  Bot,
  LoaderCircle,
  MessageCircleQuestion,
  RotateCcw,
} from "lucide-react";
import { AskDialog } from "@/components/ask-dialog";
import { ActionChecklist } from "@/components/center/action-checklist";
import { CostPanel, type CostRunInput } from "@/components/cost-panel";
import { BudgetPanel } from "@/components/center/budget-panel";
import { ScoreCard } from "@/components/center/score-card";
import { DiagnosisRunning, DIAGNOSIS_ANIMATION_MS } from "@/components/result/diagnosis-running";
import { FindingDetail } from "@/components/result/finding-detail";
import { ProfileOnboarding } from "@/components/result/profile-onboarding";
import { ProfileSummary } from "@/components/result/profile-summary";
import { ResultDrawer, type DrawerKind } from "@/components/result/result-drawer";
import { SummaryGrid, type SummaryTile } from "@/components/result/summary-grid";
import { TracePanel } from "@/components/trace-panel";
import { GlossaryPanel } from "@/components/glossary-panel";
import { GuardrailPanel } from "@/components/guardrail-panel";
import { SourcePanel } from "@/components/right/source-panel";
import { TopBar } from "@/components/top-bar";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { AgentRun, PendingQuestion } from "@/lib/agent/types";
import { buildActions } from "@/lib/engine/actions";
import { buildMetricRegistry } from "@/lib/engine/metrics";
import { buildBudgetPlan } from "@/lib/engine/budget";
import { buildStrategies } from "@/lib/engine/strategy";
import { buildScoreCard } from "@/lib/engine/score";
import { countCitations, diagnose } from "@/lib/engine/diagnose";
import { withDerivedRates } from "@/lib/engine/derive";
import { withExtractedSlots } from "@/lib/engine/extract";
import { simulate } from "@/lib/engine/simulate";
import { merchant } from "@/lib/mock";
import type { DiagnosisResult, MerchantProfile } from "@/lib/types";

const STORAGE_KEY = "ai-marketing-copilot:profile:v1";

type ResultSource = "rule" | "single" | "agent";
/** idle=规则版 loading=跑着 awaiting=等商家回答 ok=有结果 failed=降级 */
type RunStatus = "idle" | "loading" | "awaiting" | "ok" | "failed";

/**
 * 视图状态机（取代原来的 5 个 Tab）
 *
 *   onboarding —— 未填画像：只显示表单，右侧什么都没有
 *   running    —— 诊断中：逐步打勾（约 1.7 秒的最短展示）
 *   result     —— 结果页：左画像摘要 + 右并列摘要框
 *
 * 注意：view 只决定**渲染哪一屏**，不影响任何一次 fetch 或引擎调用。
 *      ready 标记「这一轮诊断已经出结果」，由它把 running 推到 result。
 */
type View = "onboarding" | "running" | "result";

/**
 * 读接口响应，把「服务器返回了 HTML」这件事翻译成人能看懂的话。
 *
 * 为什么需要它：直接 `await res.json()` 时，如果服务器吐的是 HTML 错误页，
 * 浏览器只会抛一句 `Unexpected token '<', "<!doctype "... is not valid JSON`。
 * 这句话对使用者毫无信息量 —— 真正的原因（哪个字段崩了、编译失败了）
 * 全被埋在那份 HTML 里，看不到。
 *
 * 所以这里先把正文读成文本，能解析就解析；解析不了就带上状态码和正文片段，
 * 让人一眼看出「不是前端拿错数据，是服务端没正常返回」。
 */
async function readJson<T>(res: Response, tag: string): Promise<T> {
  const text = await res.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    const looksHtml = text.trimStart().startsWith("<");
    const preview = text.replace(/\s+/g, " ").trim().slice(0, 160);
    throw new Error(
      looksHtml
        ? `${tag} 返回了 HTML 而不是 JSON（HTTP ${res.status}）。` +
          `通常是服务端报错或编译失败，请查看终端/日志。正文开头：${preview}`
        : `${tag} 返回的不是合法 JSON（HTTP ${res.status}）。正文开头：${preview}`,
    );
  }
}

export function CopilotShell() {
  const [profile, setProfile] = useState<MerchantProfile>(() => withExtractedSlots(merchant));
  const [activeSourceId, setActiveSourceId] = useState<string | null>(null);
  /**
   * 试算预算（只影响「预算与预期产出」抽屉里的数字）。
   * null = 还没拖过滑块，一律用左侧填的月预算。
   *
   * 为什么不直接改 profile.monthlyBudget：
   *   那是商家自己填的事实。滑块一拖就覆盖它，还会被写进 localStorage，
   *   拖完回不去；而且滑块把值钳在 5000-60000，预算填 3000 或 80000 时
   *   手一碰就被静默改成边界值。试算值和事实必须分开存。
   */
  const [draftBudget, setDraftBudget] = useState<number | null>(null);

  /* ---------- 视图状态（只影响渲染哪一屏） ---------- */
  const [view, setView] = useState<View>("onboarding");
  /** running 屏的最短展示时长是否已经走完（由定时器置真） */
  const [animationDone, setAnimationDone] = useState(false);
  /** 当前打开的抽屉；null = 没开 */
  const [drawer, setDrawer] = useState<DrawerKind | null>(null);
  /** 抽屉里正在看的那个摘要框 */
  const [activeTile, setActiveTile] = useState<SummaryTile | null>(null);

  const [source, setSource] = useState<ResultSource>("rule");
  const [status, setStatus] = useState<RunStatus>("idle");
  const [info, setInfo] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [singleDiagnosis, setSingleDiagnosis] = useState<DiagnosisResult | null>(null);
  const [agentRun, setAgentRun] = useState<AgentRun | null>(null);
  /** 非空 = 弹出提问弹层 */
  const [pending, setPending] = useState<PendingQuestion | null>(null);
  /** 每跑完一次模型调用就换一个 id，成本面板靠它去重 */
  const [costRun, setCostRun] = useState<CostRunInput | null>(null);
  /**
   * 行动清单的勾选状态放在这里，不放进行动面板内部。
   * 原因：Tab 切换会卸载面板组件，状态跟着被清空 —— 勾了几项切去看预算，回来就全丢了。
   */
  const [checkedActions, setCheckedActions] = useState<Record<string, boolean>>({});
  /**
   * 仅用于加载文案：单次模型版不调工具、不查竞品，
   * 借用 Agent 的文案会描述一个并没有发生的过程。
   */
  const [loadingKind, setLoadingKind] = useState<"single" | "agent" | null>(null);
  /**
   * 等待计时：模型调用要 20~60 秒，只有一行 spinner 会让人怀疑是不是卡死了。
   * 只影响显示，不参与任何计算。
   */
  const [runStartedAt, setRunStartedAt] = useState<number | null>(null);
  const [clockTick, setClockTick] = useState(0);

  useEffect(() => {
    if (status !== "loading") return;
    const id = window.setInterval(() => setClockTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [status]);

  const waitedSeconds =
    runStartedAt === null ? 0 : Math.max(0, Math.round((clockTick - runStartedAt) / 1000));


  const hydratedRef = useRef(false);

  /**
   * 上一次已经记进成本面板的 Agent 累计用量。
   * Agent 提问暂停后 usage 会累计着续跑，成本面板必须记「增量」，
   * 所以这里存一个快照，用来和新 usage 相减。新开一次诊断时清零。
   */
  const lastAgentUsageRef = useRef<{
    promptTokens: number;
    completionTokens: number;
    cacheHitTokens: number;
  } | null>(null);

  useEffect(() => {
    if (hydratedRef.current) return;
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      try {
        const saved = JSON.parse(raw) as Partial<MerchantProfile>;
        setProfile((prev) => withExtractedSlots({ ...prev, ...saved }));
      } catch {
        window.localStorage.removeItem(STORAGE_KEY);
      }
    }
    hydratedRef.current = true;
  }, []);

  useEffect(() => {
    if (!hydratedRef.current) return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  }, [profile]);

  const updateProfile = (patch: Partial<MerchantProfile>) =>
    setProfile((prev) => ({ ...prev, ...patch }));

  const clearResults = () => {
    setSource("rule");
    setStatus("idle");
    setInfo("");
    setErrors([]);
    setSingleDiagnosis(null);
    setAgentRun(null);
    setPending(null);
    /* 试算值跟着这一轮结果一起作废：不然改完数据重新诊断，
       抽屉里还挂着上一次拖出来的预算，和新的画像对不上。 */
    setDraftBudget(null);
    /* 视图回落：清空结果就回表单屏，并把抽屉关掉（否则会留一个空抽屉） */
    setAnimationDone(false);
    setDrawer(null);
    setActiveTile(null);
    setView("onboarding");
    /* 用量快照跟着这一轮结果一起作废，下一次 Agent 从零开始记增量 */
    lastAgentUsageRef.current = null;
  };

  const resetProfile = () => {
    window.localStorage.removeItem(STORAGE_KEY);
    setProfile(withExtractedSlots(merchant));
    clearResults();
  };

  const derivedProfile = useMemo(() => withDerivedRates(profile), [profile]);
  const ruleDiagnosis = useMemo(() => diagnose(derivedProfile), [derivedProfile]);

  /**
   * 试算用画像：只把月预算换成试算值，其他字段一律照抄已填数据。
   *
   * 只喂给 budgetPlan / scoreCard / simulation 这三个纯函数。
   * 诊断结论（diagnose）仍然跑在真实 profile 上 ——
   * 这样「拖动滑块」永远不会改写已经生成的结论文字，两边口径不会打架。
   */
  const simProfile = useMemo(
    () =>
      withDerivedRates({
        ...profile,
        monthlyBudget: draftBudget ?? profile.monthlyBudget,
      }),
    [profile, draftBudget],
  );

  /* ---------- 单次模型版 ---------- */
  const runSingle = async () => {
    if (status === "loading") return;
    setStatus("loading");
    setLoadingKind("single");
    setRunStartedAt(Date.now());
    setInfo("");
    setErrors([]);
    setPending(null);
    setSingleDiagnosis(null);
    setAgentRun(null);

    try {
      const res = await fetch("/api/diagnose", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profile: derivedProfile }),
      });
      const data = await readJson<{
        ok: boolean;
        diagnosis?: DiagnosisResult;
        meta?: { model?: string; promptVersion?: string; latencyMs?: number; usage?: unknown };
        errors?: string[];
      }>(res, "单次模型版 /api/diagnose");

      if (data?.ok && data.diagnosis) {
        setSingleDiagnosis(data.diagnosis as DiagnosisResult);
        setSource("single");
        setStatus("ok");
        setInfo(
          `${data.meta?.model ?? "?"}｜${data.meta?.promptVersion ?? "?"}｜${Math.round(
            (data.meta?.latencyMs ?? 0) / 1000,
          )}s`,
        );
        setCostRun({
          id: `single-${Date.now()}`,
          model: (data.meta?.model as string | undefined) ?? null,
          usage: data.meta?.usage ?? null,
        });
      } else {
        setSource("rule");
        setStatus("failed");
        setErrors((data?.errors ?? ["未知错误"]) as string[]);
      }
    } catch (err) {
      setSource("rule");
      setStatus("failed");
      setErrors([err instanceof Error ? err.message : String(err)]);
    }
  };

  /* ---------- Agent 版：统一处理三态 ---------- */
  const handleAgentRun = (run: AgentRun) => {
    setAgentRun(run);
    setInfo(
      `${run.usage.rounds} 轮 · ${run.usage.toolCalls} 次工具 · ${Math.round(
        run.usage.latencyMs / 1000,
      )}s · ${run.usage.totalTokens} tokens`,
    );

    /* 成本记账：不管是暂停、成功还是降级，只要真调过模型就要记。
       三态各 return 一次，所以记账放在这里，一处写、三处都覆盖。

       ⚠ 必须按**增量**记，不能整份 usage 记：
       Agent 提问后暂停再续跑时，续跑的 usage 是在 session.usage 上继续累加的，
       整份记会把暂停前那一段算两遍。lastAgentUsageRef 存上一次记过的快照。 */
    const prev = lastAgentUsageRef.current;
    const now = run.usage;
    const delta = {
      promptTokens: now.promptTokens - (prev?.promptTokens ?? 0),
      completionTokens: now.completionTokens - (prev?.completionTokens ?? 0),
      cacheHitTokens: now.cacheHitTokens - (prev?.cacheHitTokens ?? 0),
    };
    lastAgentUsageRef.current = {
      promptTokens: now.promptTokens,
      completionTokens: now.completionTokens,
      cacheHitTokens: now.cacheHitTokens,
    };

    /* token 有增长才记一笔，避免「0 增长」也往面板里塞一次调用 */
    if (delta.promptTokens > 0 || delta.completionTokens > 0) {
      setCostRun({ id: `agent-${Date.now()}`, model: now.model, usage: delta });
    }

    /* ① 暂停：Agent 要问一个问题 */
    if (run.status === "need_input" && run.pending) {
      setPending(run.pending);
      setStatus("awaiting");
      return;
    }

    setPending(null);

    /* ② 成功 */
    if (run.status === "done") {
      setSource("agent");
      setStatus("ok");
      return;
    }

    /* ③ 降级 */
    setSource("rule");
    setStatus("failed");
    setErrors(run.errors ?? [run.degradedReason ?? "Agent 未产出终稿"]);
  };

  const runAgentMode = async () => {
    if (status === "loading" || status === "awaiting") return;
    setStatus("loading");
    setLoadingKind("agent");
    setRunStartedAt(Date.now());
    setInfo("");
    setErrors([]);
    setPending(null);
    setSingleDiagnosis(null);
    setAgentRun(null);
    /* 全新一轮诊断：上一次的用量快照作废，否则增量会算成负数 */
    lastAgentUsageRef.current = null;

    try {
      const res = await fetch("/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profile: derivedProfile }),
      });
      const data = await readJson<{ ok: boolean; run?: AgentRun; error?: string }>(
        res,
        "Agent 版 /api/agent",
      );

      if (data?.ok && data.run) {
        handleAgentRun(data.run);
      } else {
        setSource("rule");
        setStatus("failed");
        setErrors([data?.error ?? "接口返回异常"]);
      }
    } catch (err) {
      setSource("rule");
      setStatus("failed");
      setErrors([err instanceof Error ? err.message : String(err)]);
    }
  };

  /* ---------- 回答 Agent 的问题（value 为 null = 跳过） ---------- */
  const answerQuestion = async (value: string | null) => {
    const current = pending;
    if (!current) return;

    setPending(null);
    setStatus("loading");
    setRunStartedAt(Date.now());
    setErrors([]);

    try {
      const res = await fetch("/api/agent/resume", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: current.sessionId, value }),
      });
      const data = await readJson<{ ok: boolean; run?: AgentRun; error?: string }>(
        res,
        "Agent 续跑 /api/agent/resume",
      );

      if (data?.ok && data.run) {
        /* 把答案回填进表单：商户会看到那一格被自动填上 */
        if (data.run.profilePatch && Object.keys(data.run.profilePatch).length > 0) {
          updateProfile(data.run.profilePatch);
        }
        handleAgentRun(data.run);
      } else {
        setSource("rule");
        setStatus("failed");
        setErrors([data?.error ?? "续跑失败，请重新诊断"]);
      }
    } catch (err) {
      setSource("rule");
      setStatus("failed");
      setErrors([err instanceof Error ? err.message : String(err)]);
    }
  };

  const selectSource = (sourceId: string) => {
    setActiveSourceId(sourceId);
    setDrawer({ type: "evidence" });
  };

  /* ---------- 视图流转 ---------- */

  /**
   * 进入诊断屏。
   * 规则版是同步纯函数、0.1 秒就出结果，但直接切过去会「闪一下」，
   * 所以统一走 running 屏，由 DIAGNOSIS_ANIMATION_MS 保证最短展示时长。
   */
  const enterRunning = useCallback(() => {
    setAnimationDone(false);
    setView("running");
    setRunStartedAt(Date.now());
  }, []);

  /**
   * 动画计时器：到点就把 animationDone 置真。
   *
   * ⚠ 这里是 setTimeout 的回调里改 state，不是同步改 ——
   *    React 的 set-state-in-effect 规则针对的是「渲染完立刻改 state 触发级联渲染」，
   *    定时器回调不属于那种情况。
   */
  useEffect(() => {
    if (view !== "running" || animationDone) return;

    const timer = window.setTimeout(() => setAnimationDone(true), DIAGNOSIS_ANIMATION_MS);
    return () => window.clearTimeout(timer);
  }, [view, animationDone]);

  /**
   * 「该不该显示结果页」是**推导出来的**，不是又一个 state。
   *
   * 为什么不用 effect + setView：
   *   那样会在一次渲染后同步再改一次 state，触发级联渲染（lint 会直接报错），
   *   而且两个入口（规则版立刻好 / 模型版要等几十秒）得各写一套切屏时序。
   *   推导成纯函数后，条件只有一条：动画跑完 且 没有在等模型。
   */
  const showResult =
    view === "running" && animationDone && status !== "loading" && status !== "awaiting";

  const diagnosis = agentRun?.diagnosis ?? singleDiagnosis ?? ruleDiagnosis;

  /* 审校里标成 data 的问题：必须商家改数据，打回模型也没用 */
  const dataIssues = agentRun?.critique?.issues.filter((issue) => issue.kind === "data") ?? [];
  const citationCounts = useMemo(() => countCitations(diagnosis), [diagnosis]);

  const strategies = useMemo(() => buildStrategies(derivedProfile), [derivedProfile]);
  /* 这三个跟着「试算预算」走：拖滑块时它们实时重算，但结论文字不动 */
  const budgetPlan = useMemo(() => buildBudgetPlan(simProfile), [simProfile]);
  const scoreCard = useMemo(() => buildScoreCard(simProfile), [simProfile]);
  const simulation = useMemo(() => simulate(simProfile), [simProfile]);
  const actions = useMemo(
    () => buildActions(derivedProfile, strategies),
    [derivedProfile, strategies],
  );

  /**
   * 全量 7 个指标（引擎已有出口，不是新算）。
   * 作用：并列摘要框里「月预算 / 目标提升 / 毛利率」这 3 张也能有主数字，
   * 而不是空着 —— diagnosis.metrics 只包含 4 格默认指标。
   */
  const allMetrics = useMemo(() => {
    const registry = buildMetricRegistry(derivedProfile);
    return Object.values(registry);
  }, [derivedProfile]);

  const sourceLabel =
    source === "agent"
      ? "Agent 版（多轮工具循环）"
      : source === "single"
        ? "单次模型版"
        : "规则版（本地计算，0.1 秒）";

  const sourceClass =
    source === "agent"
      ? "bg-brand-ink text-white"
      : source === "single"
        ? "bg-brand-soft text-brand-ink"
        : "bg-slate-100 text-slate-600";

  const loading = status === "loading";
  const awaiting = status === "awaiting";

  /** 抽屉开关：打开时记下是哪张框（关闭时要把焦点还给它） */
  const openTile = (tile: SummaryTile) => {
    setActiveTile(tile);
    setDrawer({ type: "finding", tileKey: tile.key });
  };

  /**
   * 规则版「立即出结果」的入口：进诊断屏 + 清掉上一次的模型结果。
   * 这里没有网络请求，纯粹是把视图推到 running，让动画跑完再揭晓。
   */
  const runRule = () => {
    clearResults();
    enterRunning();
  };

  /**
   * 表单屏的「开始诊断」：先记录已填画像，再进诊断屏。
   * 注意没有调用任何模型接口 —— 默认就是规则版（0.1 秒纯函数），
   * 想让模型跑，仍然要点结果页里的「跑单次模型版 / 用 Agent 重新诊断」，
   * 这两个按钮的行为和替换前完全一致。
   */
  const startDiagnosis = () => {
    enterRunning();
  };

  /** 填入示例数据：走的是 mock 里那份 merchant，不新造数据 */
  const fillDemo = () => {
    setProfile(withExtractedSlots(merchant));
  };

  const drawerOpen = drawer !== null;

  return (
    <div className="min-h-screen bg-canvas">
      <TopBar />

      {/* ═══════════════ 屏 1：未填画像 → 只有表单 ═══════════════ */}
      {view === "onboarding" ? (
        <ProfileOnboarding
          profile={profile}
          onChange={updateProfile}
          onRun={startDiagnosis}
          onFillDemo={fillDemo}
          busy={loading || awaiting}
        />
      ) : null}

      {/* ═══════════════ 屏 2：诊断中（结果就绪后自动让位给屏 3） ═══════════════ */}
      {view === "running" && !showResult ? (
        <DiagnosisRunning
          hint={
            loadingKind === "single"
              ? "单次模型生成通常 20–40 秒，请不要重复点击"
              : loadingKind === "agent"
                ? "Agent 正在查行业基准、看竞品、算指标，通常 20–60 秒"
                : undefined
          }
          waitedSeconds={waitedSeconds}
        />
      ) : null}

      {/* ═══════════════ 屏 3：结果页 ═══════════════ */}
      {showResult ? (
        <main
          className={cn(
            "mx-auto grid max-w-[1440px] gap-3.5 px-3.5 pb-16 pt-4 sm:px-5",
            /* 左栏从 296px 收到 232px：画像只是「刚才填的事实」，
               不该和右侧结论抢版面。收窄后右侧并列框能多出一列宽度。 */
            "lg:grid-cols-[232px_minmax(0,1fr)] lg:gap-4",
          )}
        >
          {/* 左：经营画像摘要（从表单移过来，收窄成只读） */}
          <ProfileSummary profile={derivedProfile} onEdit={clearResults} />

          {/* 右：诊断结果 */}
          <section aria-label="诊断结果" className="min-w-0">
            <div className="flex flex-wrap items-end gap-x-3.5 gap-y-2">
              <h2 className="text-lg font-semibold tracking-tight text-slate-900 sm:text-xl">
                诊断结果
              </h2>
              <p className="mb-0.5 hidden text-[12.5px] text-slate-500 sm:block">
                按严重程度排序 · 点任意一张框看详情
              </p>

              <div className="ml-auto flex flex-wrap gap-1.5">
                {agentRun ? (
                  <Button variant="outline" size="xs" onClick={() => setDrawer({ type: "trace" })}>
                    过程：{agentRun.usage.rounds} 轮
                  </Button>
                ) : null}
                <Button
                  variant="outline"
                  size="xs"
                  onClick={runSingle}
                  disabled={loading || awaiting}
                >
                  跑单次模型版
                </Button>
                <Button
                  variant="default"
                  size="xs"
                  onClick={runAgentMode}
                  disabled={loading || awaiting}
                >
                  用 Agent 重新诊断
                </Button>
                <Button variant="ghost" size="xs" onClick={runRule} aria-label="重跑规则版诊断">
                  <RotateCcw className="size-3.5" aria-hidden />
                  重跑
                </Button>
              </div>
            </div>

            {/* 结果来源 + 状态：原来的信息一条都没少，只是从横条改成一句话 */}
            <div
              className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-slate-500"
              role="status"
              aria-live="polite"
            >
              <span className={cn("rounded-md px-2 py-0.5 font-medium", sourceClass)}>
                {sourceLabel}
              </span>

              {loading ? (
                <span className="inline-flex items-center gap-1.5">
                  <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
                  {info || "正在调用模型，请不要重复点击"}
                </span>
              ) : awaiting ? (
                <span className="inline-flex items-center gap-1.5 text-brand-ink">
                  <MessageCircleQuestion className="size-3.5" aria-hidden />
                  Agent 想问你一个问题，答完它就能继续
                </span>
              ) : status === "failed" ? (
                <span className="inline-flex items-center gap-1.5 text-rose-700">
                  <AlertTriangle className="size-3.5" aria-hidden />
                  已退回规则版：{errors.slice(0, 2).join("；")}
                </span>
              ) : source === "agent" ? (
                <span className="inline-flex items-center gap-1.5">
                  <Bot className="size-3.5" aria-hidden />
                  {info}
                </span>
              ) : status === "ok" ? (
                <span className="inline-flex items-center gap-1.5">
                  <Bot className="size-3.5" aria-hidden />
                  {info}
                </span>
              ) : (
                <span>规则版结果，不花 token。点「用 Agent 重新诊断」可以看模型自己跑一遍。</span>
              )}
            </div>

            {/* 数据矛盾：AI 改措辞治不了，必须商家回去核对 */}
            {dataIssues.length > 0 ? (
              <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12px] text-amber-900">
                <div className="font-medium">
                  你的数据有 {dataIssues.length} 处对不上，先核对再信这份诊断
                </div>
                <ul className="mt-1 space-y-0.5">
                  {dataIssues.map((issue) => (
                    <li key={issue.id}>· {issue.problem}</li>
                  ))}
                </ul>
                <p className="mt-1 text-amber-700">
                  这些是数据本身的问题，改措辞解决不了 —— 改完再点一次「用 Agent 重新诊断」。
                </p>
              </div>
            ) : null}

            {/* 一句话结论 + 两个决策数字 */}
            <div className="tile mt-3.5 border-l-[3px] border border-black/5 border-l-brand p-4 sm:px-5">
              <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
                <div className="min-w-0 flex-1">
                  <div className="font-mono text-[10.5px] uppercase tracking-wider text-slate-500">
                    一句话结论
                  </div>
                  <p className="mt-1 text-[15px] font-semibold leading-relaxed tracking-tight text-slate-900">
                    {diagnosis.headline}
                  </p>
                </div>
                <div className="flex shrink-0 gap-5">
                  <div>
                    <div className="text-xl font-semibold leading-tight tracking-tight text-slate-900 tnum">
                      {diagnosis.problems.length}
                    </div>
                    <div className="text-[11px] text-slate-500">待处理问题</div>
                  </div>
                  <div>
                    <div className="text-xl font-semibold leading-tight tracking-tight text-slate-900 tnum">
                      {diagnosis.opportunities.length}
                    </div>
                    <div className="text-[11px] text-slate-500">可抓机会</div>
                  </div>
                  <div>
                    <div className="text-xl font-semibold leading-tight tracking-tight text-slate-900 tnum">
                      {scoreCard.confidence.percent}%
                    </div>
                    <div className="text-[11px] text-slate-500">诊断可信度</div>
                  </div>
                </div>
              </div>
            </div>

            {/* 并列摘要框 */}
            <div className="mt-3.5">
              <SummaryGrid diagnosis={diagnosis} metrics={allMetrics} onOpen={openTile} />
            </div>

            {/* 其余入口：原来在 Tab 里的东西，现在都是框，点开进抽屉 */}
            <div className="mt-3.5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {(
                [
                  { kind: { type: "actions" } as DrawerKind, label: "行动清单", hint: `${actions.length} 条` },
                  { kind: { type: "budget" } as DrawerKind, label: "预算与模拟", hint: "可拖动" },
                  {
                    kind: { type: "score" } as DrawerKind,
                    label: "7 维评分卡",
                    hint: `${scoreCard.totalScore.toFixed(1)}/5`,
                  },
                  { kind: { type: "guardrail" } as DrawerKind, label: "问 AI", hint: "有边界" },
                ] satisfies { kind: DrawerKind; label: string; hint: string }[]
              ).map((entry) => (
                <button
                  key={entry.label}
                  type="button"
                  onClick={() => setDrawer(entry.kind)}
                  className="tile tile-interactive border border-black/5 px-3 py-2.5 text-left"
                >
                  <span className="block text-[13px] font-medium text-slate-900">{entry.label}</span>
                  <span className="mt-0.5 block text-[11px] text-slate-500">{entry.hint}</span>
                </button>
              ))}
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-slate-500">
              <span>
                数字来自规则引擎的纯函数计算，模型只改写措辞 —— 同一份数据每次诊断结论一致。
              </span>
              <button
                type="button"
                onClick={() => setDrawer({ type: "evidence" })}
                className="text-brand-ink underline underline-offset-2 hover:text-brand"
              >
                查看全部引用来源
              </button>
            </div>

            <div className="mt-3">
              <CostPanel run={costRun} />
            </div>
          </section>
        </main>
      ) : null}

      {/* ═══════════════ 详情抽屉 ═══════════════ */}
      <ResultDrawer
        open={drawerOpen}
        title={drawerTitle(drawer, activeTile)}
        eyebrow={drawerEyebrow(drawer, activeTile)}
        onClose={() => setDrawer(null)}
        footer={
          drawer?.type === "finding" ? (
            <div className="flex flex-wrap items-center gap-2 text-[12px] text-slate-500">
              <span>这条判断对你有用吗？</span>
              <Button variant="outline" size="xs">
                有用
              </Button>
              <Button variant="outline" size="xs">
                不准
              </Button>
            </div>
          ) : undefined
        }
      >
        {drawer?.type === "finding" && activeTile ? (
          <FindingDetail
            tile={activeTile}
            diagnosis={diagnosis}
            actions={actions}
            activeSourceId={activeSourceId}
            onSelectSource={selectSource}
          />
        ) : null}

        {drawer?.type === "actions" ? (
          <ActionChecklist
            actions={actions}
            profile={derivedProfile}
            activeSourceId={activeSourceId}
            onSelectSource={selectSource}
            checked={checkedActions}
            onCheckedChange={setCheckedActions}
          />
        ) : null}

        {drawer?.type === "budget" ? (
          <div className="space-y-3">
            {/* 试算提示条：只要拖过滑块就出现。
                说清三件事：现在按多少试算、你填的预算没被改、结论仍按已填预算生成。 */}
            {draftBudget !== null ? (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] leading-relaxed text-amber-900">
                <span className="font-medium tnum">
                  试算中：月预算 ¥{draftBudget.toLocaleString("zh-CN")}
                </span>
                <span className="text-amber-700">
                  你填的月预算 ¥
                  {profile.monthlyBudget === null
                    ? "（未填）"
                    : profile.monthlyBudget.toLocaleString("zh-CN")}
                  没被改动；下面是按试算值推演的分配与区间，诊断结论仍按已填预算生成。
                </span>
                <Button
                  variant="outline"
                  size="xs"
                  className="ml-auto"
                  onClick={() => setDraftBudget(null)}
                >
                  还原为已填预算
                </Button>
              </div>
            ) : null}

            <BudgetPanel
              plan={budgetPlan}
              simulation={simulation}
              activeSourceId={activeSourceId}
              onSelectSource={selectSource}
              onBudgetChange={(value) => setDraftBudget(value)}
            />
          </div>
        ) : null}

        {drawer?.type === "score" ? (
          <div className="space-y-4">
            <ScoreCard result={scoreCard} />
            <GlossaryPanel />
          </div>
        ) : null}

        {drawer?.type === "guardrail" ? (
          <GuardrailPanel
            profile={derivedProfile}
            activeSourceId={activeSourceId}
            onSelectSource={selectSource}
          />
        ) : null}

        {drawer?.type === "evidence" ? (
          <SourcePanel activeId={activeSourceId} citationCounts={citationCounts} />
        ) : null}

        {drawer?.type === "trace" ? <TracePanel run={agentRun} /> : null}
      </ResultDrawer>

      {/* Agent 提问弹层：行为和替换前完全一致 */}
      {pending ? (
        <AskDialog
          pending={pending}
          busy={loading}
          onAnswer={(value) => void answerQuestion(value)}
          onSkip={() => void answerQuestion(null)}
        />
      ) : null}

      {/* 非结果屏的常驻入口：无论如何都能恢复示例数据 */}
      {!showResult ? (
        <div className="mx-auto max-w-3xl px-3 pb-8 sm:px-4">
          <Button variant="ghost" size="xs" onClick={resetProfile}>
            恢复示例数据
          </Button>
          <span className="ml-2 text-[11.5px] text-slate-500">
            数据只保存在你自己的浏览器里，刷新不会丢。
          </span>
        </div>
      ) : null}
    </div>
  );
}

/* ══════════════ 抽屉标题：从 drawer 状态推出人话 ══════════════ */
function drawerTitle(drawer: DrawerKind | null, tile: SummaryTile | null): string {
  if (!drawer) return "";
  switch (drawer.type) {
    case "finding":
      return tile?.title ?? "诊断详情";
    case "actions":
      return "行动清单";
    case "budget":
      return "预算与预期产出";
    case "score":
      return "7 维评分卡";
    case "guardrail":
      return "问 AI";
    case "evidence":
      return "引用来源";
    case "trace":
      return "Agent 运行过程";
  }
}

function drawerEyebrow(drawer: DrawerKind | null, tile: SummaryTile | null) {
  if (!drawer || drawer.type !== "finding" || !tile) return undefined;
  const label = tile.priority === "high" ? "P0" : tile.priority === "medium" ? "P1" : "P2";
  const cls =
    tile.priority === "high"
      ? "bg-rose-100 text-rose-700"
      : tile.priority === "medium"
        ? "bg-amber-100 text-amber-800"
        : "bg-slate-200 text-slate-700";
  return (
    <>
      <span className={`rounded-[5px] px-1.5 py-0.5 text-[10px] font-semibold ${cls}`}>{label}</span>
      <span className="text-[11px] text-slate-500">{tile.category}</span>
      {tile.kind === "opportunity" ? (
        <span className="rounded-[5px] bg-emerald-100 px-1.5 py-0.5 text-[10px] font-medium text-emerald-800">
          机会
        </span>
      ) : null}
    </>
  );
}
