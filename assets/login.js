import { ACCOUNTS, GUEST_ACCOUNT, PROJECT } from "./data.js";
import { icon } from "./icons.js";
import {
  appendAudit,
  getSession,
  setSession,
} from "./store.js";

const roleList = document.querySelector("#role-list");
const form = document.querySelector("#sign-in");
const username = document.querySelector("#username");
const password = document.querySelector("#password");
const errorNode = document.querySelector("#login-error");
const submit = document.querySelector("#login-submit");
const showPassword = document.querySelector("#show-password");
const guestEntry = document.querySelector("#guest-entry");
const currentLogin = document.querySelector("#current-login");

document.querySelectorAll("[data-icon]").forEach((node) => {
  node.innerHTML = icon(node.dataset.icon);
});

function selectAccount(account) {
  username.value = account.username;
  password.value = account.password;
  errorNode.textContent = "";
  markSelection();
}

function markSelection() {
  const selected = ACCOUNTS.find(
    (account) =>
      account.username === username.value.trim() &&
      account.password === password.value,
  );
  document.querySelectorAll("[data-account]").forEach((button) => {
    button.setAttribute(
      "aria-pressed",
      String(button.dataset.account === selected?.id),
    );
  });
}

roleList.innerHTML = ACCOUNTS.map(
  (account) => `
    <button
      class="role-option"
      type="button"
      data-account="${account.id}"
      aria-pressed="false"
    >
      <span class="role-avatar ${account.color}">${account.initials}</span>
      <span>
        <strong>${account.label}</strong>
        <small>${account.description}</small>
      </span>
      <span class="role-tick">${icon("check")}</span>
    </button>
  `,
).join("");

roleList.addEventListener("click", (event) => {
  const button = event.target.closest("[data-account]");
  if (!button) return;
  const account = ACCOUNTS.find((item) => item.id === button.dataset.account);
  if (account) selectAccount(account);
});

form.addEventListener("input", () => {
  errorNode.textContent = "";
  markSelection();
});

showPassword.addEventListener("click", () => {
  const visible = password.type === "text";
  password.type = visible ? "password" : "text";
  showPassword.textContent = visible ? "显示" : "隐藏";
  showPassword.setAttribute("aria-pressed", String(!visible));
});

function enterWorkbench(account, type) {
  if (!setSession(account)) {
    errorNode.textContent = "浏览器未允许保存演示登录状态，请检查隐私设置。";
    return;
  }
  appendAudit({
    type: "session",
    title: type === "guest" ? "访客进入工作台" : "演示角色登录",
    summary:
      type === "guest"
        ? "访客以只读模式进入公开演示工作台。"
        : `${account.label} 登录工作台，保持只读操作边界。`,
    actor: account.shortLabel,
    actorRole: account.role,
    steps: [
      { name: "create_demo_session", detail: "建立本机演示会话，不连接真实业务系统" },
      { name: "load_permissions", detail: `加载权限：${account.permissions.join("、")}` },
      { name: "guard_policy", detail: "保持只读、留痕、不代签" },
    ],
  });
  location.href = "./workbench/";
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  errorNode.textContent = "";
  const account = ACCOUNTS.find(
    (item) =>
      item.username === username.value.trim() &&
      item.password === password.value,
  );
  if (!account) {
    errorNode.textContent = "账号或密码不正确，请选择上方演示角色。";
    return;
  }
  submit.disabled = true;
  enterWorkbench(account, "role");
});

guestEntry.addEventListener("click", () => {
  enterWorkbench(GUEST_ACCOUNT, "guest");
});

const existing = getSession();
if (existing) {
  currentLogin.hidden = false;
  currentLogin.innerHTML = `当前账号：<strong>${existing.label}</strong> · <a href="./workbench/">返回工作台</a>`;
} else {
  selectAccount(ACCOUNTS[0]);
}

document.title = `角色登录 · ${PROJECT.shortName}`;
