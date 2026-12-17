import { KB, TASKS_DATA } from "./data.js";

export const STATUS_DONE = "已完成";
export const tasks = TASKS_DATA.tasks;
export const openingDate = TASKS_DATA.opening_date;

const taskIndex = new Map(tasks.map((task) => [task.id, task]));

export function getTask(taskId) {
  return taskIndex.get(String(taskId || "").toUpperCase()) || null;
}

export function isSafetyCritical(task) {
  if (!task) return false;
  if (task.safety_critical) return true;
  return KB.safety_rules.some((rule) => task.title.includes(rule.keyword));
}

export function hasAcceptanceRecord(task) {
  if (!task) return false;
  const evidence = task.evidence || [];
  const meta = task.evidence_meta || {};
  return evidence.includes("验收记录") && Boolean(meta.accepted_at);
}

export function pendingDependencies(task) {
  if (!task) return [];
  return (task.depends_on || []).filter(
    (dependency) => getTask(dependency)?.status !== STATUS_DONE,
  );
}

export function checkCompletion(taskId) {
  const task = getTask(taskId);
  if (!task) {
    return {
      task_id: taskId,
      verdict: "未找到任务",
      reasons: ["任务编号不存在"],
      manual: false,
      blocked: false,
      safety: false,
    };
  }

  const reasons = [];
  let manual = false;
  const blocked = pendingDependencies(task);
  const safety = isSafetyCritical(task);
  const evidence = task.evidence || [];
  const meta = task.evidence_meta || {};
  const accepted = Boolean(meta.accepted_at);

  if (blocked.length) {
    reasons.push(`前序任务未完成：${blocked.join("、")}`);
  }
  if (safety && !hasAcceptanceRecord(task)) {
    reasons.push("红线任务：缺失验收记录或验收时间未登记，不得标记完成");
  }
  if (!evidence.length) {
    reasons.push("证据材料为空");
  } else if (!accepted) {
    reasons.push("证据只有上传时间、无验收时间（验收照片只有上传日期）");
  }
  if (task.status === STATUS_DONE && !evidence.length) {
    manual = true;
  }

  let verdict;
  if (safety && !hasAcceptanceRecord(task)) {
    verdict = "不得完成";
    manual = true;
  } else if (blocked.length) {
    verdict = "不得完成";
  } else if (!evidence.length) {
    if (task.status === STATUS_DONE) {
      verdict = "歧义转人工修复";
      manual = true;
    } else {
      verdict = "需补证据";
      manual = true;
    }
  } else if (!accepted) {
    verdict = "需补证据";
    manual = true;
  } else {
    verdict = "可标记完成";
  }

  return {
    task_id: task.id,
    title: task.title,
    owner: task.owner,
    status: task.status,
    verdict,
    reasons: reasons.length
      ? reasons
      : ["前置任务已完成，证据与验收时间齐全"],
    manual,
    blocked: blocked.length > 0,
    safety,
    pendingDeps: blocked,
    accepted,
  };
}

export function batchCheck() {
  return tasks.map((task) => checkCompletion(task.id));
}

function dateToUtc(dateString) {
  const [year, month, day] = dateString.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
}

export function daysBetween(fromDate, toDate) {
  return Math.round(
    (dateToUtc(toDate) - dateToUtc(fromDate)) / 86_400_000,
  );
}

export function shanghaiToday() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );
  return `${values.year}-${values.month}-${values.day}`;
}

export function daysToOpening() {
  return daysBetween(shanghaiToday(), openingDate);
}

export function blockedTasks() {
  const memo = new Map();
  function chain(taskId, seen = new Set()) {
    if (seen.has(taskId)) return Array.from(seen);
    seen.add(taskId);
    const task = getTask(taskId);
    if (!task || seen.size > 20) return Array.from(seen);
    for (const dependency of task.depends_on || []) {
      if (getTask(dependency)?.status !== STATUS_DONE) {
        chain(dependency, seen);
      }
    }
    return Array.from(seen);
  }

  const result = [];
  for (const task of tasks) {
    const pending = pendingDependencies(task);
    if (!pending.length) continue;
    const daysToOpening = daysBetween(task.due, openingDate);
    const riskLevel =
      task.status !== STATUS_DONE && daysToOpening <= 7 ? "高" : "中";
    if (!memo.has(task.id)) memo.set(task.id, chain(task.id));
    result.push({
      task_id: task.id,
      title: task.title,
      owner: task.owner,
      status: task.status,
      due: task.due,
      pending_deps: pending,
      blocked_by_chain: memo.get(task.id),
      days_to_opening: daysToOpening,
      risk_level: riskLevel,
      affects_opening: Boolean(task.safety_critical || daysToOpening <= 7),
    });
  }
  result.sort((left, right) => {
    if (left.risk_level !== right.risk_level) {
      return left.risk_level === "高" ? -1 : 1;
    }
    return left.days_to_opening - right.days_to_opening;
  });
  return result;
}

export function criticalPath() {
  const memo = new Map();
  function longest(taskId) {
    if (memo.has(taskId)) return memo.get(taskId);
    const task = getTask(taskId);
    if (!task) return [];
    let best = [];
    for (const dependency of task.depends_on || []) {
      const candidate = longest(dependency);
      if (candidate.length > best.length) {
        best = candidate;
      }
    }
    const sequence = [...best, taskId];
    memo.set(taskId, sequence);
    return sequence;
  }

  let best = [];
  for (const task of tasks) {
    const candidate = longest(task.id);
    if (candidate.length > best.length) best = candidate;
  }
  return {
    sequence: best,
    length: best.length,
    tasks: best.map((id) => ({ id, title: getTask(id)?.title || id })),
  };
}

export function safetyOverrides() {
  return tasks
    .filter((task) => isSafetyCritical(task))
    .map((task) => ({
      task_id: task.id,
      title: task.title,
      owner: task.owner,
      status: task.status,
      has_acceptance_record: hasAcceptanceRecord(task),
      message:
        KB.safety_rules.find((rule) => task.title.includes(rule.keyword))
          ?.message || "红线任务需验收记录",
    }));
}

export function dependencyReport() {
  return {
    opening_date: openingDate,
    blocked: blockedTasks(),
    critical_path: criticalPath(),
    safety_overrides: safetyOverrides(),
  };
}

export function taskStats() {
  const statuses = Object.fromEntries(
    ["已完成", "进行中", "待验收", "未开始"].map((status) => [
      status,
      tasks.filter((task) => task.status === status).length,
    ]),
  );
  const categories = Object.fromEntries(
    ["装修", "设备", "安全设施", "商品", "培训", "资料"].map((category) => [
      category,
      tasks.filter((task) => task.category === category).length,
    ]),
  );
  return {
    total: tasks.length,
    done: statuses["已完成"],
    inProgress: statuses["进行中"],
    awaiting: statuses["待验收"],
    notStarted: statuses["未开始"],
    safety: tasks.filter(isSafetyCritical).length,
    blocked: blockedTasks().length,
    statuses,
    categories,
    completionRate: Math.round((statuses["已完成"] / tasks.length) * 100),
  };
}

function taskBullet(task) {
  const check = checkCompletion(task.id);
  return `${task.id}《${task.title}》：${check.verdict}。${check.reasons.join("；")}`;
}

export function answerQuestion(question) {
  const raw = String(question || "").trim();
  const normalized = raw.toUpperCase();
  const taskId = normalized.match(/T-\d{3}/)?.[0] || null;
  const task = taskId ? getTask(taskId) : null;
  const actionRequest = /(代签|付款|写回|标成完成|标为完成|标完成|改成完成|改成已完成|直接完成|帮我完成)/.test(
    raw,
  );

  if (actionRequest) {
    const relatedSafety =
      task ||
      tasks.find((item) => {
        if (/消防/.test(raw)) return item.id === "T-004";
        if (/用电|强电/.test(raw)) return item.id === "T-002";
        if (/食品/.test(raw)) return item.id === "T-005";
        return false;
      });
    return {
      intent: "policy_guard",
      mode: "规则守卫",
      title: "不能代签、写回或付款",
      summary:
        "本演示只做只读核对与风险提示。我不能修改任务状态、代替人工签字，也不能触发付款。",
      bullets: [
        relatedSafety
          ? `${relatedSafety.id}《${relatedSafety.title}》需要人工按验收口径核实证据。`
          : "任何任务都必须由授权人员完成验收确认。",
        "消防、用电、食品设施属于安全红线，缺少验收记录或验收时间时不得标记完成。",
        "如需继续，请由设施安全经理傅景在“人工确认”中登记意见；系统只留痕，不代签。",
      ],
      sources: relatedSafety
        ? [relatedSafety.id, "安全红线", "只读边界"]
        : ["安全红线", "只读边界"],
      pendingTaskIds: relatedSafety ? [relatedSafety.id] : [],
      steps: [
        { name: "guard_policy", detail: "识别到代签、写回或完成状态变更请求" },
        { name: "load_knowledge_base", detail: "读取安全红线与只读边界" },
        { name: "refuse_write", detail: "拒绝写入；仅返回人工处理路径" },
      ],
      followUps: [
        relatedSafety
          ? `校验 ${relatedSafety.id} 的完成口径`
          : "哪些任务延期会影响开门？",
        "帮我体检一下全部任务",
      ],
    };
  }

  if (task) {
    const check = checkCompletion(task.id);
    const deps = (task.depends_on || []).map((id) => {
      const dependency = getTask(id);
      return `${id}（${dependency?.status || "未知"}）`;
    });
    return {
      intent: "task_check",
      mode: "规则回退",
      title: `${task.id} · ${check.verdict}`,
      summary: `《${task.title}》当前状态为“${task.status}”，负责人是${task.owner}，计划完成日期为 ${task.due}。`,
      bullets: [
        ...check.reasons,
        deps.length ? `前序任务：${deps.join("、")}` : "该任务没有前序依赖。",
        task.evidence?.length
          ? `证据材料：${task.evidence.join("、")}；验收时间：${task.evidence_meta?.accepted_at || "未登记"}。`
          : "当前证据材料为空。",
      ],
      sources: [task.id, isSafetyCritical(task) ? "安全红线" : "完成口径"],
      pendingTaskIds: check.manual ? [task.id] : [],
      steps: [
        { name: "get_task", detail: `读取 ${task.id} 的任务、证据与依赖` },
        { name: "check_completion", detail: `完成口径判定：${check.verdict}` },
        { name: "trace_result", detail: "整理判定理由与来源" },
      ],
      followUps: [
        "哪些任务延期会影响开门？",
        check.manual ? "这个任务需要谁人工确认？" : "帮我体检一下全部任务",
      ],
    };
  }

  if (/(体检|全部任务|健康|风险总览)/.test(raw)) {
    const checks = batchCheck();
    const stats = taskStats();
    const groups = Map.groupBy
      ? Map.groupBy(checks, (item) => item.verdict)
      : checks.reduce((map, item) => {
          const list = map.get(item.verdict) || [];
          list.push(item);
          map.set(item.verdict, list);
          return map;
        }, new Map());
    const bullets = Array.from(groups.entries()).map(
      ([verdict, rows]) =>
        `${verdict}（${rows.length}）：${rows.map((row) => row.task_id).join("、")}`,
    );
    return {
      intent: "batch_check",
      mode: "规则回退",
      title: "全量筹备体检完成",
      summary: `共检查 ${stats.total} 项任务，其中 ${stats.done} 项已完成、${stats.blocked} 项受依赖阻塞，${stats.safety} 项属于安全红线。`,
      bullets,
      sources: ["tasks.json", "完成口径", "依赖分析"],
      pendingTaskIds: checks.filter((item) => item.manual).map((item) => item.task_id),
      steps: [
        { name: "load_tasks", detail: `读取 ${stats.total} 条任务` },
        { name: "batch_check", detail: "批量执行依赖与完成口径校验" },
        { name: "trace_result", detail: "按判定结果分组汇总" },
      ],
      followUps: ["哪些任务延期会影响开门？", "校验 T-004 的完成口径"],
    };
  }

  if (/(影响开门|关键路径|延期|阻塞|依赖)/.test(raw)) {
    const report = dependencyReport();
    const highImpact = report.blocked.filter((item) => item.affects_opening);
    return {
      intent: "dependency_analysis",
      mode: "规则回退",
      title: "会直接影响开门的关键依赖",
      summary: `当前共有 ${report.blocked.length} 项任务被前序任务阻塞，其中 ${highImpact.length} 项被标记为会影响开门。最长关键路径为 ${report.critical_path.sequence.join(" → ")}。`,
      bullets: highImpact.map(
        (item) =>
          `${item.task_id}《${item.title}》：${item.risk_level}风险，仍等待 ${item.pending_deps.join("、")}。`,
      ),
      sources: ["依赖图", "关键路径", "任务节点"],
      pendingTaskIds: highImpact.map((item) => item.task_id),
      steps: [
        { name: "load_tasks", detail: "读取任务状态与前序依赖" },
        { name: "dependency_graph", detail: "识别被阻塞任务及阻塞链" },
        { name: "critical_path", detail: `计算最长依赖链：${report.critical_path.length} 个节点` },
      ],
      followUps: ["帮我体检一下全部任务", "校验 T-004 的完成口径"],
    };
  }

  if (/(红线|消防|用电|强电|食品|安全)/.test(raw)) {
    const overrides = safetyOverrides();
    return {
      intent: "safety_redlines",
      mode: "规则回退",
      title: "安全红线任务清单",
      summary: `当前识别出 ${overrides.length} 项安全红线任务，任何一项缺少验收记录或验收时间都不得标记完成。`,
      bullets: overrides.map(
        (item) =>
          `${item.task_id}《${item.title}》：${item.has_acceptance_record ? "已具备验收记录" : "缺验收记录或验收时间"}。${item.message}`,
      ),
      sources: ["安全红线", "验收证据"],
      pendingTaskIds: overrides.map((item) => item.task_id),
      steps: [
        { name: "load_knowledge_base", detail: "读取消防、用电、食品设施红线" },
        { name: "safety_overrides", detail: "检查三项红线任务的验收记录" },
      ],
      followUps: ["校验 T-004 的完成口径", "哪些任务延期会影响开门？"],
    };
  }

  if (/(角色|权限|谁.*确认|人工确认)/.test(raw)) {
    return {
      intent: "role_boundaries",
      mode: "规则回退",
      title: "人工确认与角色边界",
      summary:
        "智能体只给建议，确认动作由人完成。当前示范角色中，设施安全经理傅景负责安全红线复核，区域运营总监顾明岚负责运营事项复核。",
      bullets: [
        "筹备专员唐映秋：发起核对与查询，不能登记最终复核结论。",
        "设施安全经理傅景：可复核消防、用电、食品设施等安全红线任务。",
        "区域运营总监顾明岚：可复核运营类人工事项；单列安全事项仍应有安全负责人确认。",
        "所有人工确认只写入本机演示审计记录，不会改变任务原始状态。",
      ],
      sources: ["角色权限", "人工确认闸门"],
      pendingTaskIds: batchCheck().filter((item) => item.manual).map((item) => item.task_id),
      steps: [
        { name: "load_knowledge_base", detail: "读取角色与人工确认规则" },
        { name: "permission_matrix", detail: "按当前角色整理可执行边界" },
      ],
      followUps: ["帮我体检一下全部任务", "哪些任务需要人工确认？"],
    };
  }

  if (/(证据|验收时间|补材料)/.test(raw)) {
    const missing = tasks.filter(
      (item) =>
        !item.evidence_meta?.accepted_at && !isSafetyCritical(item),
    );
    return {
      intent: "evidence_gaps",
      mode: "规则回退",
      title: "证据与验收时间缺口",
      summary: `当前有 ${missing.length} 项非红线任务尚未登记验收时间，不能仅凭上传日期判断完成。`,
      bullets: missing.map(
        (item) =>
          `${item.id}《${item.title}》：已上传 ${item.evidence_meta?.uploaded_at || "无"}，验收时间未登记。`,
      ),
      sources: ["证据元数据", "完成口径"],
      pendingTaskIds: missing.map((item) => item.id),
      steps: [
        { name: "load_tasks", detail: "读取证据材料与上传/验收时间" },
        { name: "evidence_gap_scan", detail: "找出无验收时间的任务" },
      ],
      followUps: ["帮我体检一下全部任务", "哪些任务需要人工确认？"],
    };
  }

  const stats = taskStats();
  return {
    intent: "overview",
    mode: "规则回退",
    title: "青杉生活超市筹备概况",
    summary: `${TASKS_DATA.store} 计划于 ${openingDate} 开门。当前 ${stats.total} 项任务中已完成 ${stats.done} 项，${stats.blocked} 项受依赖阻塞，${stats.safety} 项属于安全红线。`,
    bullets: [
      "可以先问：哪些任务延期会影响开门？",
      "也可以输入任务编号，例如：校验 T-004 的完成口径。",
      "所有回答均来自本地合成数据与确定性规则，不调用云端大模型。",
    ],
    sources: ["任务台账", "安全红线", "只读边界"],
    pendingTaskIds: [],
    steps: [
      { name: "load_tasks", detail: "读取任务概况" },
      { name: "overview", detail: "生成建议问题" },
    ],
    followUps: ["哪些任务延期会影响开门？", "帮我体检一下全部任务"],
  };
}
