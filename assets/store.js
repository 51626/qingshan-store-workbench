const SESSION_KEY = "qingshan_workbench_session_v1";
const AUDIT_KEY = "qingshan_workbench_audit_v1";
const CONFIRMATION_KEY = "qingshan_workbench_confirmations_v1";

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function createTraceId(prefix = "QS") {
  const bytes = new Uint8Array(4);
  if (globalThis.crypto?.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }
  const token = Array.from(bytes, (byte) =>
    byte.toString(16).padStart(2, "0"),
  )
    .join("")
    .toUpperCase();
  return `${prefix}-${token}`;
}

export function getSession() {
  return readJson(SESSION_KEY, null);
}

export function setSession(account) {
  return writeJson(SESSION_KEY, {
    ...account,
    loginAt: new Date().toISOString(),
  });
}

export function clearSession() {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // The demo remains usable when storage is unavailable.
  }
}

export function getAudit() {
  const records = readJson(AUDIT_KEY, null);
  if (Array.isArray(records)) {
    return records;
  }
  const seeded = [
    {
      id: createTraceId("LOG"),
      traceId: createTraceId("TRACE"),
      type: "system",
      title: "演示规则引擎就绪",
      summary: "已加载 12 条合成任务、3 条安全红线与 5 条完成口径。",
      actor: "系统",
      actorRole: "本地规则引擎",
      timestamp: new Date().toISOString(),
      steps: [
        { name: "load_tasks", detail: "读取 12 条合成筹备任务" },
        { name: "load_knowledge_base", detail: "加载红线、完成口径与角色边界" },
        { name: "guard_policy", detail: "保持只读、不写回、不代签" },
      ],
    },
  ];
  writeJson(AUDIT_KEY, seeded);
  return seeded;
}

export function appendAudit(entry) {
  const records = getAudit();
  const record = {
    id: createTraceId("LOG"),
    traceId: entry.traceId || createTraceId("TRACE"),
    timestamp: new Date().toISOString(),
    ...entry,
  };
  records.push(record);
  writeJson(AUDIT_KEY, records.slice(-200));
  return record;
}

export function getConfirmations() {
  const records = readJson(CONFIRMATION_KEY, []);
  return Array.isArray(records) ? records : [];
}

export function appendConfirmation(entry) {
  const records = getConfirmations();
  const record = {
    id: createTraceId("CONF"),
    timestamp: new Date().toISOString(),
    ...entry,
  };
  records.push(record);
  writeJson(CONFIRMATION_KEY, records.slice(-200));
  return record;
}
