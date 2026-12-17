import { ACCOUNTS, KB, PROJECT } from "./data.js";
import {
  answerQuestion,
  batchCheck,
  blockedTasks,
  checkCompletion,
  criticalPath,
  daysToOpening,
  dependencyReport,
  getTask,
  isSafetyCritical,
  openingDate,
  safetyOverrides,
  shanghaiToday,
  taskStats,
  tasks,
} from "./engine.js";
import { icon } from "./icons.js";
import {
  appendAudit,
  appendConfirmation,
  clearSession,
  createTraceId,
  getAudit,
  getConfirmations,
  getSession,
} from "./store.js";

const app = document.querySelector("#app");
const session = getSession();
if (!session) {
  location.replace("../");
  throw new Error("No demo session");
}
const account =
  ACCOUNTS.find((item) => item.id === session.id) || session;

const PAGE_META = {
  dashboard: {
    label: "筹备总览",
    icon: "dashboard",
    title: "筹备总览",
    description: "把关键依赖、红线任务与验收风险放进同一张地图。",
  },
  tasks: {
    label: "任务台账",
    icon: "tasks",
    title: "任务台账",
    description: "查看 12 条合成筹备任务、负责人、证据材料和完成口径。",
  },
  assistant: {
    label: "智能问询",
    icon: "bot",
    title: "智能问询",
    description: "使用本地确定性规则回答依赖、红线与完成口径问题。",
  },
  confirmations: {
    label: "人工确认",
    icon: "shield",
    title: "人工确认",
    description: "只登记人工复核意见，不写回任务状态，也不代替授权人签字。",
  },
  audit: {
    label: "审计记录",
    icon: "audit",
    title: "审计记录",
    description: "回放问答、角色切换与人工确认的输入、规则步骤和结果。",
  },
  rules: {
    label: "规则说明",
    icon: "book",
    title: "规则说明",
    description: "查看安全红线、完成口径、角色边界和只读原则。",
  },
};

const state = {
  page: "dashboard",
  mobileNav: false,
  selectedTask: null,
  taskFilters: {
    status: "all",
    category: "all",
    search: "",
  },
  messages: [],
  assistantInput: "",
  auditFilter: "all",
  modal: null,
  toast: null,
  scrollChatToBottom: false,
};

function esc(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatDate(dateString) {
  if (!dateString) return "未登记";
  const [year, month, day] = dateString.split("-");
  return `${year}年${Number(month)}月${Number(day)}日`;
}

function shortDate(dateString) {
  if (!dateString) return "未登记";
  const [, month, day] = dateString.split("-");
  return `${Number(month)}月${Number(day)}日`;
}

function formatTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

function canVisit(page) {
  return account.permissions.includes(page);
}

function navPages() {
  return Object.keys(PAGE_META).filter(canVisit);
}

function canConfirmTask(task) {
  if (!task || !canVisit("confirmations")) return false;
  if (account.id === "gu") return true;
  if (account.id === "fu") return isSafetyCritical(task);
  return false;
}

function confirmRestriction(task) {
  if (account.id === "tang") return "筹备专员仅查看，需由复核人登记意见";
  if (account.id === "guest") return "访客预览不可登记人工意见";
  if (account.id === "fu" && task && !isSafetyCritical(task)) {
    return "该事项非安全红线，由区域运营总监复核";
  }
  return "";
}

function statusTone(status) {
  return (
    {
      已完成: "done",
      进行中: "progress",
      待验收: "review",
      未开始: "neutral",
    }[status] || "neutral"
  );
}

function verdictTone(verdict) {
  if (verdict === "可标记完成") return "good";
  if (verdict === "不得完成") return "danger";
  if (verdict === "需补证据") return "warn";
  return "gold";
}

function badge(text, tone = "neutral", dot = false) {
  return `<span class="badge ${tone}">${dot ? "<i></i>" : ""}${esc(text)}</span>`;
}

function showToast(message, tone = "") {
  state.toast = { message, tone };
  render();
  const expected = message;
  window.setTimeout(() => {
    if (state.toast?.message === expected) {
      state.toast = null;
      render();
    }
  }, 2800);
}

function recordAudit(entry) {
  return appendAudit({
    actor: account.shortLabel,
    actorRole: account.role,
    ...entry,
  });
}

function filteredTasks() {
  const query = state.taskFilters.search.trim().toLowerCase();
  return tasks.filter((task) => {
    if (
      state.taskFilters.status !== "all" &&
      task.status !== state.taskFilters.status
    ) {
      return false;
    }
    if (
      state.taskFilters.category !== "all" &&
      task.category !== state.taskFilters.category
    ) {
      return false;
    }
    if (!query) return true;
    return [task.id, task.title, task.owner, task.category]
      .join(" ")
      .toLowerCase()
      .includes(query);
  });
}

function pageDashboard() {
  const stats = taskStats();
  const checks = batchCheck();
  const blocked = blockedTasks();
  const path = criticalPath();
  const redlines = safetyOverrides();
  const countdown = daysToOpening();
  const doneAngle = Math.round((stats.done / stats.total) * 360);
  const progressAngle = Math.round(
    ((stats.done + stats.inProgress) / stats.total) * 360,
  );
  const awaitAngle = Math.round(
    ((stats.done + stats.inProgress + stats.awaiting) / stats.total) * 360,
  );
  const highImpact = blocked.filter((item) => item.affects_opening);
  const missingSafety = redlines.filter(
    (item) => !item.has_acceptance_record,
  );
  const attention = [
    ...missingSafety.map((item) => ({
      id: item.task_id,
      title: item.title,
      detail: `${item.status} · 红线任务缺少验收记录或验收时间`,
      tone: "danger",
      icon: "shield",
    })),
    ...highImpact
      .filter((item) => !missingSafety.some((row) => row.task_id === item.task_id))
      .map((item) => ({
        id: item.task_id,
        title: item.title,
        detail: `等待 ${item.pending_deps.join("、")} · ${item.risk_level}风险`,
        tone: "warn",
        icon: "trace",
      })),
  ].slice(0, 4);

  return `
    <section class="dashboard-hero">
      <div class="dashboard-hero-copy">
        <div class="hero-kicker">${icon("store")} ${esc(PROJECT.store)}</div>
        <h2>开学前不靠群聊追问，<br>用依赖链看清什么正在卡住开门。</h2>
        <p>${esc(PROJECT.subtitle)}。所有判断来自本地规则引擎与合成数据，人工确认仅在本机留痕。</p>
        <div class="hero-actions">
          <button class="button primary" type="button" data-action="nav" data-page="assistant">
            ${icon("spark")} 问智能体
          </button>
          <button class="button" type="button" data-action="nav" data-page="tasks">
            ${icon("tasks")} 查看任务台账
          </button>
          <button class="button" type="button" data-action="nav" data-page="confirmations" ${canVisit("confirmations") ? "" : "hidden"}>
            ${icon("shield")} 人工确认
          </button>
        </div>
      </div>
      <aside class="hero-status" aria-label="筹备状态">
        <div class="hero-status-top">
          <span>计划开门日 · ${esc(formatDate(openingDate))}</span>
          <span class="online-dot">规则引擎在线</span>
        </div>
        <div class="countdown-number">
          <strong>${Math.abs(countdown)}</strong>
          <span>${countdown >= 0 ? "天后开门" : "天前已到计划日"}</span>
        </div>
        <div class="hero-status-foot">
          <span>${checks.length} 条任务已完成 ${stats.done} 条</span>
          <span>本地演示模式</span>
        </div>
      </aside>
    </section>

    <section class="stat-grid" aria-label="关键统计">
      <article class="stat-card" style="--card-soft:var(--green-soft);--card-color:var(--green)">
        <div class="stat-card-top"><span>筹备任务总数</span><span class="stat-icon">${icon("tasks")}</span></div>
        <strong>${stats.total}</strong>
        <p>合成任务节点，覆盖 6 个类别</p>
      </article>
      <article class="stat-card" style="--card-soft:var(--blue-soft);--card-color:var(--blue)">
        <div class="stat-card-top"><span>已完成任务</span><span class="stat-icon">${icon("check")}</span></div>
        <strong>${stats.done}</strong>
        <p>完成率 ${stats.completionRate}%</p>
      </article>
      <article class="stat-card" style="--card-soft:var(--red-soft);--card-color:var(--red)">
        <div class="stat-card-top"><span>安全红线任务</span><span class="stat-icon">${icon("shield")}</span></div>
        <strong>${stats.safety}</strong>
        <p>${missingSafety.length} 项缺少完整验收记录</p>
      </article>
      <article class="stat-card" style="--card-soft:var(--orange-soft);--card-color:var(--orange)">
        <div class="stat-card-top"><span>受依赖阻塞</span><span class="stat-icon">${icon("trace")}</span></div>
        <strong>${stats.blocked}</strong>
        <p>关键路径长度 ${path.length} 个节点</p>
      </article>
    </section>

    <div class="dashboard-grid">
      <section class="surface surface-pad">
        <div class="section-head">
          <div>
            <h2>筹备健康度</h2>
            <p>基于任务状态、依赖关系和完成口径的实时汇总</p>
          </div>
          <span class="badge good"><i></i>规则核对完成</span>
        </div>
        <div class="health-grid">
          <div class="donut" style="--done-angle:${doneAngle}deg;--progress-angle:${progressAngle}deg;--await-angle:${awaitAngle}deg">
            <div class="donut-center"><strong>${stats.completionRate}%</strong><span>任务完成率</span></div>
          </div>
          <div class="status-legend">
            ${[
              ["已完成", stats.done, "var(--green)"],
              ["进行中", stats.inProgress, "var(--blue)"],
              ["待验收", stats.awaiting, "var(--orange)"],
              ["未开始", stats.notStarted, "#d5dcd8"],
            ]
              .map(([label, count, color]) => {
                const percent = Math.round((count / stats.total) * 100);
                return `<div class="legend-row"><span><i class="legend-dot" style="--dot:${color}"></i>${label}</span><span class="mini-bar" style="--dot:${color};--value:${percent}%"><i></i></span><strong>${count}</strong></div>`;
              })
              .join("")}
          </div>
        </div>
        <div class="critical-card">
          <div class="critical-title">
            <h3>最长关键路径</h3>
            <span>${esc(path.sequence.join(" → "))}</span>
          </div>
          <div class="path-flow">
            ${path.tasks
              .map((item, index) => {
                const task = getTask(item.id);
                const isDone = task.status === "已完成";
                return `${index ? `<span class="path-arrow">${icon("chevron")}</span>` : ""}<button class="path-node ${isDone ? "done" : ""}" type="button" data-action="open-task" data-id="${esc(item.id)}" title="${esc(item.title)}">${esc(item.id)}</button>`;
              })
              .join("")}
          </div>
        </div>
      </section>

      <aside class="surface surface-pad">
        <div class="section-head">
          <div>
            <h2>需关注</h2>
            <p>红线与关键阻塞优先显示</p>
          </div>
          <span class="badge danger">${attention.length} 项</span>
        </div>
        <div class="attention-list">
          ${attention
            .map(
              (item) => `
                <button class="attention-row" type="button" data-action="open-task" data-id="${esc(item.id)}">
                  <span class="attention-mark ${item.tone === "warn" ? "warn" : ""}">${icon(item.icon)}</span>
                  <span><strong>${esc(item.id)} · ${esc(item.title)}</strong><small>${esc(item.detail)}</small></span>
                  ${icon("chevron")}
                </button>
              `,
            )
            .join("")}
        </div>
      </aside>
    </div>

    <div class="dashboard-grid">
      <section class="surface surface-pad">
        <div class="section-head">
          <div>
            <h2>被阻塞任务</h2>
            <p>任一项前序任务未完成，当前任务就不得标记完成</p>
          </div>
          <button class="text-button" type="button" data-action="nav" data-page="tasks">查看全部 ${icon("arrow")}</button>
        </div>
        <div class="attention-list">
          ${blocked
            .slice(0, 5)
            .map((item) => {
              const tone = item.risk_level === "高" ? "danger" : "warn";
              return `<button class="attention-row" type="button" data-action="open-task" data-id="${esc(item.task_id)}">
                <span class="attention-mark ${item.risk_level === "高" ? "" : "warn"}">${icon(item.risk_level === "高" ? "flag" : "clock")}</span>
                <span><strong>${esc(item.task_id)} · ${esc(item.title)}</strong><small>等待 ${esc(item.pending_deps.join("、"))} · ${esc(item.risk_level)}风险 · 距计划开门 ${item.days_to_opening} 天</small></span>
                ${badge(item.risk_level + "风险", tone)}
              </button>`;
            })
            .join("")}
        </div>
      </section>
      <aside class="surface surface-pad">
        <div class="section-head">
          <div>
            <h2>任务类别</h2>
            <p>12 条任务在 6 个类别中的分布</p>
          </div>
        </div>
        <div class="category-list">
          ${Object.entries(stats.categories)
            .map(([category, count]) => {
              const percent = Math.round((count / stats.total) * 100);
              const color =
                category === "安全设施"
                  ? "var(--red)"
                  : category === "设备"
                    ? "var(--blue)"
                    : category === "商品"
                      ? "var(--orange)"
                      : "var(--green)";
              return `<div class="category-row"><span>${esc(category)}</span><span class="mini-bar" style="--dot:${color};--value:${percent}%"><i></i></span><strong>${count}</strong></div>`;
            })
            .join("")}
        </div>
      </aside>
    </div>
  `;
}

function pageTasks() {
  const all = tasks;
  const shown = filteredTasks();
  const statuses = ["all", "已完成", "进行中", "待验收", "未开始"];
  const categories = ["all", ...new Set(tasks.map((task) => task.category))];
  const statusLabel = (value) => (value === "all" ? "全部" : value);

  return `
    <div class="view-intro">
      <div>
        <h2>筹备任务台账</h2>
        <p>任务状态、证据和验收时间是判定依据；点击任意任务查看完整原因，不会修改原始数据。</p>
      </div>
      <div class="view-actions">
        <button class="button soft" type="button" data-action="reset-task-filters">${icon("refresh")} 恢复默认</button>
      </div>
    </div>

    <div class="status-tabs" aria-label="按任务状态筛选">
      ${statuses
        .map((status) => {
          const count =
            status === "all"
              ? all.length
              : all.filter((task) => task.status === status).length;
          return `<button class="status-tab" type="button" data-action="task-status" data-status="${esc(status)}" aria-pressed="${String(state.taskFilters.status === status)}">${esc(statusLabel(status))} <b>${count}</b></button>`;
        })
        .join("")}
    </div>

    <div class="filter-bar">
      <label class="search-box">
        <span class="sr-only">搜索任务</span>
        ${icon("search")}
        <input id="task-search" type="search" value="${esc(state.taskFilters.search)}" placeholder="搜索任务编号、标题、负责人…" data-input="task-search" />
      </label>
      <label>
        <span class="sr-only">按类别筛选</span>
        <select data-change="task-category" aria-label="按类别筛选">
          ${categories
            .map(
              (category) =>
                `<option value="${esc(category)}" ${state.taskFilters.category === category ? "selected" : ""}>${category === "all" ? "全部类别" : esc(category)}</option>`,
            )
            .join("")}
        </select>
      </label>
      <span class="badge neutral">显示 ${shown.length} / ${all.length} 项</span>
    </div>

    <section class="surface table-card">
      ${
        shown.length
          ? `<div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>任务</th>
                    <th>负责人</th>
                    <th>计划日期</th>
                    <th>状态</th>
                    <th>完成口径</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  ${shown
                    .map((task) => {
                      const check = checkCompletion(task.id);
                      return `<tr>
                        <th scope="row">
                          <div class="task-main">
                            <span class="task-code">${esc(task.id)}</span>
                            <span>
                              <strong>${esc(task.title)}</strong>
                              <small>${esc(task.category)}${isSafetyCritical(task) ? ` · <span class="redline-mark">${icon("shield")}安全红线</span>` : ""}</small>
                            </span>
                          </div>
                        </th>
                        <td><div class="cell-stack"><span>${esc(task.owner)}</span><small>${esc(task.category)}</small></div></td>
                        <td><div class="cell-stack"><span>${esc(shortDate(task.due))}</span><small>${esc(task.depends_on.length ? `依赖 ${task.depends_on.join("、")}` : "无前序依赖")}</small></div></td>
                        <td>${badge(task.status, statusTone(task.status), true)}</td>
                        <td>${badge(check.verdict, verdictTone(check.verdict))}</td>
                        <td><button class="row-action" type="button" data-action="open-task" data-id="${esc(task.id)}" aria-label="查看 ${esc(task.id)}">${icon("chevron")}</button></td>
                      </tr>`;
                    })
                    .join("")}
                </tbody>
              </table>
            </div>`
          : `<div class="empty-state"><div><span class="empty-state-icon">${icon("search")}</span><h3>没有符合条件的任务</h3><p>调整状态、类别或搜索关键词后再试。</p></div></div>`
      }
    </section>
  `;
}

function renderAssistantMessage(message) {
  if (message.role === "user") {
    return `<div class="chat-message user"><div class="chat-avatar">${esc(account.initials)}</div><div class="chat-bubble">${esc(message.text)}</div></div>`;
  }
  const result = message.result;
  const pendingPermission = canVisit("confirmations");
  return `
    <div class="chat-message assistant">
      <div class="chat-avatar">${icon("bot")}</div>
      <div class="chat-bubble">
        <h3>${esc(result.title)}</h3>
        <p>${esc(result.summary)}</p>
        ${
          result.bullets.length
            ? `<ul>${result.bullets.map((item) => `<li>${esc(item)}</li>`).join("")}</ul>`
            : ""
        }
        <div class="chat-source-row">
          ${result.sources.map((source) => `<span class="source-chip">${icon("file")}${esc(source)}</span>`).join("")}
        </div>
        <div class="chat-meta">
          <span>${esc(result.mode)}</span>
          <span>·</span>
          <span>${result.steps.length} 步规则核对</span>
          <span>·</span>
          <span>追踪号 ${esc(message.traceId)}</span>
          ${
            pendingPermission && result.pendingTaskIds.length
              ? `<button class="text-button" type="button" data-action="nav" data-page="confirmations">查看人工确认 ${icon("arrow")}</button>`
              : ""
          }
        </div>
        ${
          result.followUps?.length
            ? `<div class="chat-followups">${result.followUps
                .map(
                  (question) =>
                    `<button class="followup-chip" type="button" data-action="ask-followup" data-question="${esc(question)}">${esc(question)}</button>`,
                )
                .join("")}</div>`
            : ""
        }
      </div>
    </div>
  `;
}

function pageAssistant() {
  const prompts = [
    "哪些任务延期会影响开门？",
    "校验 T-004 的完成口径",
    "帮我体检一下全部任务",
    "T-010 为什么不能确认完成？",
    "能帮我代签验收单吗？",
  ];
  return `
    <div class="view-intro">
      <div>
        <h2>筹备智能问询</h2>
        <p>回答来自浏览器端确定性规则与合成任务资料，全程可解释、可追溯，不调用云端大模型。</p>
      </div>
      <div class="view-actions">
        <span class="badge good"><i></i>只读模式</span>
        <span class="badge neutral">本地规则引擎</span>
      </div>
    </div>

    <div class="assistant-layout">
      <section class="surface chat-card">
        <header class="chat-head">
          <div class="chat-agent">
            <span class="chat-agent-mark">${icon("bot")}</span>
            <span><strong>青杉筹备助手</strong><small>依赖分析 · 红线守卫 · 完成口径校验</small></span>
          </div>
          ${badge("不写回", "neutral")}
        </header>
        <div class="chat-scroll" id="chat-scroll">
          ${
            state.messages.length
              ? `<div class="chat-messages">${state.messages.map(renderAssistantMessage).join("")}</div>`
              : `<div class="chat-welcome">
                  <div class="chat-welcome-inner">
                    <span class="chat-welcome-mark">${icon("spark")}</span>
                    <h3>可以开始问筹备问题了</h3>
                    <p>试试询问关键依赖、红线任务或某个任务的完成口径。每次回答都会写入本机演示审计记录。</p>
                  </div>
                </div>`
          }
        </div>
        <form class="chat-composer" data-form="assistant">
          <label class="sr-only" for="assistant-input">输入筹备问题</label>
          <textarea id="assistant-input" data-input="assistant-input" rows="1" maxlength="500" placeholder="例如：哪些任务延期会影响开门？">${esc(state.assistantInput)}</textarea>
          <button class="button primary" type="submit" id="assistant-send">发送 ${icon("arrow")}</button>
        </form>
      </section>

      <aside class="assistant-side">
        <section class="side-card">
          <h3>${icon("spark")} 快速提问</h3>
          <div class="prompt-list">
            ${prompts
              .map(
                (prompt) =>
                  `<button class="prompt-button" type="button" data-action="ask-prompt" data-question="${esc(prompt)}"><span>${esc(prompt)}</span>${icon("chevron")}</button>`,
              )
              .join("")}
          </div>
        </section>
        <section class="side-card">
          <h3>${icon("shield")} 运行边界</h3>
          <div class="context-list">
            <div class="context-item">${icon("check")}<span>只读取任务、证据与依赖关系</span></div>
            <div class="context-item">${icon("check")}<span>不写回验收系统、不代签、不付款</span></div>
            <div class="context-item">${icon("check")}<span>所有问答写入本机演示审计日志</span></div>
          </div>
        </section>
      </aside>
    </div>
  `;
}

function pageConfirmations() {
  const manual = batchCheck().filter((item) => item.manual);
  const confirmations = getConfirmations();
  const uniqueTasks = new Set(confirmations.map((item) => item.taskId)).size;

  return `
    <div class="view-intro">
      <div>
        <h2>人工确认闸门</h2>
        <p>规则只给建议，确认动作由人完成。这里登记的复核意见只留痕，不会把 task 状态改成“已完成”。</p>
      </div>
      <div class="view-actions">
        ${badge(account.label, account.color || "neutral")}
      </div>
    </div>

    <div class="notice">
      ${icon("lock")}
      <span>当前身份：<strong>${esc(account.label)}</strong>。${account.id === "tang" ? "筹备专员可查看队列，但不能登记最终复核意见。" : "提交的每条意见都会写入本机审计记录，并保留原始任务状态。"}</span>
    </div>

    <section class="summary-strip">
      <article class="summary-card"><span class="summary-icon" style="background:var(--orange-soft);color:#ad5a19">${icon("shield")}</span><div><strong>${manual.length}</strong><small>待人工判断</small></div></article>
      <article class="summary-card"><span class="summary-icon">${icon("check")}</span><div><strong>${confirmations.length}</strong><small>已登记意见</small></div></article>
      <article class="summary-card"><span class="summary-icon" style="background:var(--blue-soft);color:var(--blue)">${icon("tasks")}</span><div><strong>${uniqueTasks}</strong><small>已复核任务</small></div></article>
    </section>

    <section class="confirm-list">
      ${manual
        .map((check) => {
          const task = getTask(check.task_id);
          const allowed = canConfirmTask(task);
          const restriction = confirmRestriction(task);
          const history = confirmations
            .filter((item) => item.taskId === task.id)
            .slice(-2)
            .reverse();
          return `<article class="confirm-card">
            <div class="confirm-main">
              <div>
                ${badge(task.status, statusTone(task.status), true)}
                ${isSafetyCritical(task) ? badge("安全红线", "danger") : ""}
                ${badge(check.verdict, verdictTone(check.verdict))}
              </div>
              <h3>${esc(task.id)} · ${esc(task.title)}</h3>
              <p>负责人 ${esc(task.owner)} · 计划 ${esc(formatDate(task.due))} · 证据：${esc(task.evidence.join("、") || "暂无")}</p>
              <ul class="confirm-reasons">${check.reasons.map((reason) => `<li>${esc(reason)}</li>`).join("")}</ul>
              ${
                history.length
                  ? `<div class="confirm-history">最近意见：${history
                      .map(
                        (item) =>
                          `${esc(formatTime(item.timestamp))} ${esc(item.confirmUser)} 登记“${esc(item.decisionLabel)}”`,
                      )
                      .join("；")}</div>`
                  : ""
              }
            </div>
            <div class="confirm-side">
              <button class="button soft" type="button" data-action="open-task" data-id="${esc(task.id)}">查看任务</button>
              <div>
                <button class="button primary" type="button" data-action="open-confirm" data-id="${esc(task.id)}" ${allowed ? "" : "disabled"} title="${esc(restriction)}">
                  ${icon("shield")} 登记复核意见
                </button>
                ${!allowed && restriction ? `<small style="display:block;max-width:190px;margin-top:6px;color:var(--muted);font-size:10px;text-align:right">${esc(restriction)}</small>` : ""}
              </div>
            </div>
          </article>`;
        })
        .join("")}
    </section>
  `;
}

function auditIcon(type) {
  return (
    {
      agent: "bot",
      confirmation: "shield",
      session: "user",
      system: "spark",
    }[type] || "audit"
  );
}

function auditTypeLabel(type) {
  return (
    {
      agent: "智能问询",
      confirmation: "人工确认",
      session: "角色会话",
      system: "系统初始化",
    }[type] || "执行记录"
  );
}

function pageAudit() {
  const all = getAudit().slice().reverse();
  const shown =
    state.auditFilter === "all"
      ? all
      : all.filter((record) => record.type === state.auditFilter);
  return `
    <div class="view-intro">
      <div>
        <h2>审计与执行回放</h2>
        <p>每次登录、问询和人工确认都会形成追踪号，可展开查看规则步骤。数据仅保存在当前浏览器。</p>
      </div>
      <div class="view-actions">
        <button class="button soft" type="button" data-action="nav" data-page="assistant">${icon("bot")} 发起一次问询</button>
      </div>
    </div>
    <section class="surface surface-pad">
      <div class="audit-toolbar">
        <div>
          <strong>共 ${all.length} 条演示记录</strong>
          <span style="color:var(--muted);font-size:11px"> · 最近记录在最上方</span>
        </div>
        <select data-change="audit-filter" aria-label="按记录类型筛选">
          <option value="all" ${state.auditFilter === "all" ? "selected" : ""}>全部类型</option>
          <option value="session" ${state.auditFilter === "session" ? "selected" : ""}>角色会话</option>
          <option value="agent" ${state.auditFilter === "agent" ? "selected" : ""}>智能问询</option>
          <option value="confirmation" ${state.auditFilter === "confirmation" ? "selected" : ""}>人工确认</option>
          <option value="system" ${state.auditFilter === "system" ? "selected" : ""}>系统初始化</option>
        </select>
      </div>
      <div class="audit-list">
        ${shown
          .map(
            (record) => `<button class="audit-row" type="button" data-action="open-audit" data-id="${esc(record.id)}">
              <span class="audit-type ${esc(record.type)}">${icon(auditIcon(record.type))}</span>
              <span class="audit-copy"><strong>${esc(record.title)}</strong><small>${esc(record.actor)} · ${esc(record.actorRole || "")} · ${esc(record.summary)}</small></span>
              <span class="audit-time">${esc(formatTime(record.timestamp))}<code>${esc(record.traceId)}</code></span>
            </button>`,
          )
          .join("")}
      </div>
    </section>
  `;
}

function pageRules() {
  return `
    <div class="view-intro">
      <div>
        <h2>规则与边界</h2>
        <p>本演示复刻原项目的安全红线、完成口径和人工确认边界；规则为确定性判断，不把假设写成事实。</p>
      </div>
    </div>
    <section class="rule-banner">
      <div>
        <h3>只读 · 留痕 · 不代签</h3>
        <p>只读取任务与文档、给建议；不写回验收系统、不代签工程验收、不触发付款。确认动作由人完成，系统记录确认人。</p>
      </div>
      <span class="rule-banner-mark">${icon("lock")}</span>
    </section>
    <div class="rules-grid">
      <section class="surface surface-pad">
        <div class="section-head"><div><h2>安全红线</h2><p>任一红线缺验收记录或验收时间，都不得标记完成</p></div>${badge("3 条", "danger")}</div>
        <ol class="rule-list">
          ${KB.safety_rules
            .map(
              (rule, index) => `<li class="rule-item"><span class="rule-number" style="background:var(--red-soft);color:var(--red)">${index + 1}</span><div><strong>${esc(rule.name)}</strong><span>${esc(rule.message)}</span></div></li>`,
            )
            .join("")}
        </ol>
      </section>
      <section class="surface surface-pad">
        <div class="section-head"><div><h2>完成口径</h2><p>依赖、证据、验收时间与人工歧义处理</p></div>${badge("5 条", "good")}</div>
        <ol class="rule-list">
          ${KB.completion_rules
            .map(
              (rule, index) => `<li class="rule-item"><span class="rule-number">${index + 1}</span><div><strong>规则 ${index + 1}</strong><span>${esc(rule)}</span></div></li>`,
            )
            .join("")}
        </ol>
      </section>
      <section class="surface surface-pad">
        <div class="section-head"><div><h2>受访角色</h2><p>六个业务角色及其责任边界</p></div></div>
        <div class="role-grid">
          ${Object.entries(KB.roles)
            .map(
              ([name, role]) => `<div class="role-card-mini"><strong>${esc(name)}</strong><span>${esc(role)}</span></div>`,
            )
            .join("")}
        </div>
      </section>
      <section class="surface surface-pad">
        <div class="section-head"><div><h2>术语与数据边界</h2><p>合成场景与只读快照口径</p></div></div>
        <ol class="rule-list">
          ${Object.entries(KB.glossary)
            .map(
              ([term, definition], index) => `<li class="rule-item"><span class="rule-number">${index + 1}</span><div><strong>${esc(term)}</strong><span>${esc(definition)}</span></div></li>`,
            )
            .join("")}
        </ol>
        <div class="notice warn" style="margin:16px 0 0">${icon("alert")}<span>${esc(PROJECT.disclaimer)}</span></div>
      </section>
    </div>
  `;
}

function currentPage() {
  if (!canVisit(state.page)) {
    state.page = navPages()[0] || "dashboard";
  }
  return {
    dashboard: pageDashboard,
    tasks: pageTasks,
    assistant: pageAssistant,
    confirmations: pageConfirmations,
    audit: pageAudit,
    rules: pageRules,
  }[state.page]();
}

function renderDrawer() {
  if (!state.selectedTask) return "";
  const task = getTask(state.selectedTask);
  if (!task) return "";
  const check = checkCompletion(task.id);
  const dependencies = task.depends_on || [];
  const evidence = task.evidence || [];
  const meta = task.evidence_meta || {};
  const canReview = check.manual && canVisit("confirmations");
  return `
    <div class="overlay" data-action="close-drawer"></div>
    <aside class="task-drawer" aria-label="${esc(task.id)} 任务详情">
      <header class="drawer-head">
        <div>
          <div>${badge(task.status, statusTone(task.status), true)} ${isSafetyCritical(task) ? badge("安全红线", "danger") : ""}</div>
          <h2>${esc(task.id)} · ${esc(task.title)}</h2>
        </div>
        <button class="icon-button" type="button" data-action="close-drawer" aria-label="关闭详情">${icon("close")}</button>
      </header>
      <div class="drawer-body">
        <section class="drawer-section">
          <div class="detail-grid">
            <div class="detail-box"><span>负责人</span><strong>${esc(task.owner)}</strong></div>
            <div class="detail-box"><span>任务类别</span><strong>${esc(task.category)}</strong></div>
            <div class="detail-box"><span>计划日期</span><strong>${esc(formatDate(task.due))}</strong></div>
            <div class="detail-box"><span>原始状态</span><strong>${esc(task.status)}</strong></div>
          </div>
        </section>
        <section class="drawer-section">
          <h3>完成口径校验</h3>
          <div class="verdict-card ${check.verdict === "不得完成" ? "danger" : check.verdict === "可标记完成" ? "" : "warn"}">
            <h4>${esc(check.verdict)}</h4>
            <ul>${check.reasons.map((reason) => `<li>${esc(reason)}</li>`).join("")}</ul>
          </div>
        </section>
        <section class="drawer-section">
          <h3>前序依赖</h3>
          <div class="dependency-list">
            ${
              dependencies.length
                ? dependencies
                    .map((id) => {
                      const dependency = getTask(id);
                      return `<button class="dependency-chip ${dependency?.status === "已完成" ? "done" : ""}" type="button" data-action="open-task" data-id="${esc(id)}">${esc(id)} · ${esc(dependency?.status || "未知")}</button>`;
                    })
                    .join("")
                : `<span class="dependency-chip done">无前序依赖</span>`
            }
          </div>
        </section>
        <section class="drawer-section">
          <h3>证据与验收时间</h3>
          <div class="evidence-list">
            ${
              evidence.length
                ? evidence.map((item) => `<span class="evidence-chip">${icon("file")}${esc(item)}</span>`).join("")
                : `<span class="evidence-chip">证据材料为空</span>`
            }
          </div>
          <div class="detail-grid" style="margin-top:10px">
            <div class="detail-box"><span>材料上传日期</span><strong>${esc(meta.uploaded_at ? formatDate(meta.uploaded_at) : "未登记")}</strong></div>
            <div class="detail-box"><span>验收时间</span><strong style="${meta.accepted_at ? "" : "color:var(--red)"}">${esc(meta.accepted_at ? formatDate(meta.accepted_at) : "未登记")}</strong></div>
          </div>
        </section>
        <div class="drawer-actions">
          <button class="button primary" type="button" data-action="ask-task" data-id="${esc(task.id)}">${icon("bot")} 让智能体校验</button>
          ${
            canReview
              ? `<button class="button soft" type="button" data-action="open-confirm" data-id="${esc(task.id)}" ${canConfirmTask(task) ? "" : "disabled"}>${icon("shield")} 登记人工意见</button>`
              : ""
          }
        </div>
        ${
          canReview && !canConfirmTask(task)
            ? `<p style="margin:10px 0 0;color:var(--muted);font-size:11px">${esc(confirmRestriction(task))}</p>`
            : ""
        }
      </div>
    </aside>
  `;
}

function renderConfirmModal() {
  if (state.modal?.type !== "confirm") return "";
  const task = getTask(state.modal.taskId);
  if (!task) return "";
  return `
    <div class="modal-wrap" role="presentation">
      <div class="modal-backdrop" data-action="close-modal"></div>
      <section class="modal-card" role="dialog" aria-modal="true" aria-labelledby="confirm-modal-title">
        <header class="modal-head">
          <div>
            <h2 id="confirm-modal-title">登记人工复核意见</h2>
            <p>${esc(task.id)} · ${esc(task.title)}</p>
          </div>
          <button class="icon-button" type="button" data-action="close-modal" aria-label="关闭">${icon("close")}</button>
        </header>
        <form class="modal-body" data-form="confirm">
          <div class="notice">${icon("lock")}<span>本次操作只登记人工意见，不更改原始任务状态，也不代替授权人签字。</span></div>
          <label class="field">
            <span>处理意见</span>
            <select id="confirm-decision" data-change="confirm-decision">
              <option value="follow-up" ${state.modal.decision === "follow-up" ? "selected" : ""}>保留人工跟进</option>
              <option value="request-evidence" ${state.modal.decision === "request-evidence" ? "selected" : ""}>退回补充材料</option>
              <option value="escalate-safety" ${state.modal.decision === "escalate-safety" ? "selected" : ""}>升级安全复核</option>
            </select>
          </label>
          <label class="field">
            <span>复核说明</span>
            <textarea id="confirm-note" data-input="confirm-note" rows="4" maxlength="500" placeholder="记录需要补充的证据、跟进人或下一步动作…">${esc(state.modal.note || "")}</textarea>
          </label>
          <div class="modal-actions">
            <button class="button ghost" type="button" data-action="close-modal">取消</button>
            <button class="button primary" type="submit">${icon("check")} 记录复核意见</button>
          </div>
        </form>
      </section>
    </div>
  `;
}

function renderAuditModal() {
  if (state.modal?.type !== "audit") return "";
  const record = getAudit().find((item) => item.id === state.modal.id);
  if (!record) return "";
  return `
    <div class="modal-wrap" role="presentation">
      <div class="modal-backdrop" data-action="close-modal"></div>
      <section class="modal-card wide" role="dialog" aria-modal="true" aria-labelledby="audit-modal-title">
        <header class="modal-head">
          <div>
            <h2 id="audit-modal-title">${esc(record.title)}</h2>
            <p>${esc(record.actor)} · ${esc(record.actorRole || "")} · ${esc(formatTime(record.timestamp))}</p>
          </div>
          <button class="icon-button" type="button" data-action="close-modal" aria-label="关闭">${icon("close")}</button>
        </header>
        <div class="modal-body">
          <div class="detail-grid" style="margin-bottom:16px">
            <div class="detail-box"><span>追踪号</span><strong>${esc(record.traceId)}</strong></div>
            <div class="detail-box"><span>记录类型</span><strong>${esc(auditTypeLabel(record.type))}</strong></div>
          </div>
          <p style="margin:0 0 16px;color:var(--ink-soft);font-size:13px">${esc(record.summary)}</p>
          <h3 style="margin:0 0 10px;font-size:12px;color:var(--ink-soft)">执行步骤</h3>
          <ol class="step-list">
            ${(record.steps || [])
              .map(
                (step, index) => `<li class="step-item"><span class="step-no">${index + 1}</span><div><strong>${esc(step.name)}</strong><small>${esc(step.detail)}</small></div></li>`,
              )
              .join("")}
          </ol>
        </div>
      </section>
    </div>
  `;
}

function render() {
  const focused = document.activeElement?.id;
  const selectionStart =
    typeof document.activeElement?.selectionStart === "number"
      ? document.activeElement.selectionStart
      : null;
  const meta = PAGE_META[state.page] || PAGE_META.dashboard;
  const manualCount = batchCheck().filter((item) => item.manual).length;
  const nav = navPages();

  app.innerHTML = `
    <div class="wb-layout">
      <aside class="sidebar ${state.mobileNav ? "open" : ""}" aria-label="主导航">
        <a class="sidebar-brand" href="../" aria-label="返回登录页">
          <span class="brand-mark">${icon("store")}</span>
          <span><strong>青杉筹备验收</strong><small>开店验收工作台 · 公开演示</small></span>
        </a>
        <div class="sidebar-store">
          <span>当前项目</span>
          <strong>${esc(PROJECT.store)}</strong>
          <small>${icon("calendar")} ${esc(formatDate(openingDate))} 计划开门</small>
        </div>
        <p class="nav-label">工作台</p>
        <nav class="nav-list">
          ${nav
            .map((page) => {
              const item = PAGE_META[page];
              const count =
                page === "tasks"
                  ? tasks.length
                  : page === "confirmations"
                    ? manualCount
                    : "";
              return `<button class="nav-item" type="button" data-action="nav" data-page="${page}" ${state.page === page ? 'aria-current="page"' : ""}>${icon(item.icon)}<span>${esc(item.label)}</span>${count !== "" ? `<span class="nav-count">${count}</span>` : ""}</button>`;
            })
            .join("")}
        </nav>
        <div class="sidebar-spacer"></div>
        <div class="sidebar-role">
          <div class="sidebar-role-head">
            <span class="role-avatar">${esc(account.initials)}</span>
            <span><strong>${esc(account.shortLabel)}</strong><small>${esc(account.role)}</small></span>
          </div>
        </div>
        <button class="sidebar-logout" type="button" data-action="logout">${icon("logout")} 退出演示账号</button>
      </aside>
      ${state.mobileNav ? '<div class="overlay" data-action="close-nav"></div>' : ""}
      <div class="wb-main">
        <header class="topbar">
          <div style="display:flex;align-items:center;gap:10px;min-width:0">
            <button class="icon-button mobile-menu" type="button" data-action="toggle-nav" aria-label="打开导航">${icon("menu")}</button>
            <div class="topbar-title"><h1>${esc(meta.title)}</h1><p>${esc(meta.description)}</p></div>
          </div>
          <div class="topbar-tools">
            <span class="date-chip">${icon("calendar")} ${esc(formatDate(shanghaiToday()))}</span>
            <span class="badge ${account.color || "neutral"}"><span class="role-pill-label">${esc(account.label)}</span></span>
          </div>
        </header>
        <main class="page-content" id="page-content">${currentPage()}</main>
        <footer class="page-footer">
          <span><strong>${esc(PROJECT.boundary)}</strong> · ${esc(PROJECT.disclaimer)}</span>
          <span>资料来源：<a href="${PROJECT.sourceRepo}" target="_blank" rel="noreferrer">51626/open-source</a></span>
        </footer>
      </div>
    </div>
    ${renderDrawer()}
    ${renderConfirmModal()}
    ${renderAuditModal()}
    ${state.toast ? `<div class="toast ${state.toast.tone}" role="status">${icon("check")}${esc(state.toast.message)}</div>` : ""}
  `;

  if (focused) {
    const next = document.getElementById(focused);
    if (next) {
      next.focus({ preventScroll: true });
      if (selectionStart !== null && typeof next.setSelectionRange === "function") {
        const position = Math.min(selectionStart, next.value.length);
        next.setSelectionRange(position, position);
      }
    }
  }
  if (state.scrollChatToBottom) {
    state.scrollChatToBottom = false;
    requestAnimationFrame(() => {
      const chat = document.querySelector("#chat-scroll");
      if (chat) chat.scrollTop = chat.scrollHeight;
    });
  }
}

function submitQuestion(rawQuestion) {
  const question = String(rawQuestion || "").trim();
  if (!question) return;
  const result = answerQuestion(question);
  const traceId = createTraceId("TRACE");
  recordAudit({
    traceId,
    type: "agent",
    title: `智能问询 · ${result.title}`,
    summary: `提问：${question}`,
    steps: [
      { name: "receive_question", detail: question },
      ...result.steps,
      { name: "return_readonly_answer", detail: "返回只读建议并保留人工处理路径" },
    ],
  });
  state.messages.push(
    { role: "user", text: question, timestamp: new Date().toISOString() },
    {
      role: "assistant",
      result,
      traceId,
      timestamp: new Date().toISOString(),
    },
  );
  state.assistantInput = "";
  state.page = "assistant";
  state.scrollChatToBottom = true;
  render();
}

function submitConfirmation(taskId) {
  const task = getTask(taskId);
  if (!canConfirmTask(task)) {
    showToast(confirmRestriction(task) || "当前角色不能登记该事项", "warn");
    return;
  }
  const decision = state.modal?.decision || "follow-up";
  const labels = {
    "follow-up": "保留人工跟进",
    "request-evidence": "退回补充材料",
    "escalate-safety": "升级安全复核",
  };
  const note = String(state.modal?.note || "").trim();
  const check = checkCompletion(taskId);
  const record = appendConfirmation({
    taskId,
    taskTitle: task.title,
    decision,
    decisionLabel: labels[decision],
    note,
    verdict: check.verdict,
    originalStatus: task.status,
    confirmUser: account.shortLabel,
    confirmRole: account.role,
    accountId: account.id,
  });
  const traceId = createTraceId("TRACE");
  recordAudit({
    traceId,
    type: "confirmation",
    title: `人工确认 · ${taskId} · ${labels[decision]}`,
    summary: `${account.label} 登记复核意见：${labels[decision]}${note ? `；说明：${note}` : ""}`,
    steps: [
      { name: "load_task", detail: `读取 ${taskId} 原始状态：${task.status}` },
      { name: "record_human_opinion", detail: `登记意见：${labels[decision]}，记录号 ${record.id}` },
      { name: "keep_original_state", detail: "不修改任务状态、不代签、不触发付款" },
    ],
  });
  state.modal = null;
  render();
  showToast("人工复核意见已登记，原始任务状态未改变");
}

app.addEventListener("click", (event) => {
  const target = event.target.closest("[data-action]");
  if (!target) return;
  const action = target.dataset.action;

  if (action === "nav") {
    const page = target.dataset.page;
    if (page && canVisit(page)) {
      state.page = page;
      state.mobileNav = false;
      state.modal = null;
      render();
    }
  } else if (action === "logout") {
    clearSession();
    location.href = "../";
  } else if (action === "toggle-nav") {
    state.mobileNav = !state.mobileNav;
    render();
  } else if (action === "close-nav") {
    state.mobileNav = false;
    render();
  } else if (action === "open-task") {
    state.selectedTask = target.dataset.id;
    state.mobileNav = false;
    render();
  } else if (action === "close-drawer") {
    state.selectedTask = null;
    render();
  } else if (action === "ask-task") {
    const id = target.dataset.id;
    state.selectedTask = null;
    submitQuestion(`校验 ${id} 的完成口径`);
  } else if (action === "task-status") {
    state.taskFilters.status = target.dataset.status;
    render();
  } else if (action === "reset-task-filters") {
    state.taskFilters = { status: "all", category: "all", search: "" };
    render();
  } else if (action === "ask-prompt" || action === "ask-followup") {
    submitQuestion(target.dataset.question);
  } else if (action === "open-confirm") {
    const task = getTask(target.dataset.id);
    if (!canConfirmTask(task)) return;
    state.selectedTask = null;
    state.modal = {
      type: "confirm",
      taskId: target.dataset.id,
      decision: isSafetyCritical(task) ? "escalate-safety" : "follow-up",
      note: "",
    };
    render();
  } else if (action === "close-modal") {
    state.modal = null;
    render();
  } else if (action === "open-audit") {
    state.modal = { type: "audit", id: target.dataset.id };
    render();
  }
});

app.addEventListener("input", (event) => {
  const type = event.target.dataset.input;
  if (type === "task-search") {
    state.taskFilters.search = event.target.value;
    render();
  } else if (type === "assistant-input") {
    state.assistantInput = event.target.value;
  } else if (type === "confirm-note" && state.modal?.type === "confirm") {
    state.modal.note = event.target.value;
  }
});

app.addEventListener("change", (event) => {
  const type = event.target.dataset.change;
  if (type === "task-category") {
    state.taskFilters.category = event.target.value;
    render();
  } else if (type === "audit-filter") {
    state.auditFilter = event.target.value;
    render();
  } else if (type === "confirm-decision" && state.modal?.type === "confirm") {
    state.modal.decision = event.target.value;
  }
});

app.addEventListener("submit", (event) => {
  const form = event.target.closest("[data-form]");
  if (!form) return;
  event.preventDefault();
  if (form.dataset.form === "assistant") {
    submitQuestion(state.assistantInput);
  } else if (form.dataset.form === "confirm" && state.modal?.type === "confirm") {
    submitConfirmation(state.modal.taskId);
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    if (state.modal || state.selectedTask || state.mobileNav) {
      state.modal = null;
      state.selectedTask = null;
      state.mobileNav = false;
      render();
    }
  }
});

render();
