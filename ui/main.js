const { invoke } = window.__TAURI__.core;
const appWindow = window.__TAURI__.window.getCurrentWindow();
// Official icons, taken from chat.zalo.me, web.telegram.org and facebook.com.
const services = {
  zalo: { label: "Zalo", icon: "icons/zalo.png" },
  telegram: { label: "Telegram", icon: "icons/telegram.svg" },
  facebook: { label: "Facebook", icon: "icons/facebook.png" },
};
const PLUS = '<svg class="line" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
const CROSS = '<svg class="line" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg>';
// lucide (ISC)
const POWER = '<svg class="line" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2v10M18.4 6.6a9 9 0 1 1-12.77.04"/></svg>';
const SIDE = '<svg class="line" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M12 3v18"/></svg>';
// In the order the button steps through them. Icons: lucide (ISC).
const themes = [
  { value: null, label: "Tự động", hint: "Giao diện theo Windows", icon: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>' },
  { value: "light", label: "Sáng", hint: "Giao diện sáng", icon: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.930 4.930l1.410 1.410M17.660 17.660l1.410 1.410M2 12h2M20 12h2M6.340 17.660l-1.410 1.410M19.070 4.930l-1.410 1.410"/>' },
  { value: "dark", label: "Tối", hint: "Giao diện tối", icon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>' },
];
let data = { accounts: [], active: null, split: null, unread: {} };
let current = "zalo";
let adding = false;
let dragging = false;
const switching = new Set(); // ids whose page is opening or closing
let editing = null; // { what: "rename" | "remove", account }

const of = (service) => data.accounts.filter((a) => a.service === service);
const unread = (accounts) => accounts.reduce((sum, a) => sum + (data.unread[a.id] ?? 0), 0);

function icon(src) {
  const img = document.createElement("img");
  img.src = src;
  img.alt = "";
  img.draggable = false;
  return img;
}

function button(content, onclick, className = "") {
  const b = document.createElement("button");
  b.append(...content);
  b.onclick = onclick;
  b.className = className;
  return b;
}

function iconButton(svg, label, onclick) {
  const b = button([], onclick, "icon");
  b.innerHTML = svg;
  b.ariaLabel = b.title = label;
  return b;
}

function lamp(count) {
  if (!count) return [];
  const s = document.createElement("span");
  s.className = "lamp";
  s.textContent = count > 99 ? "99+" : count;
  s.title = `${count} tin chưa đọc`;
  return [s];
}

function openService(service) {
  current = service;
  editing = null;
  const first = of(service).find((a) => a.id === data.active) ?? of(service)[0];
  invoke("select", { id: first?.id ?? null });
  render();
}

function addAccount() {
  if (adding) return; // a double click must not add two accounts
  adding = true;
  const id = crypto.randomUUID().replaceAll("-", "");
  const names = of(current).map((a) => a.name);
  let n = 1;
  while (names.includes(`${services[current].label} ${n}`)) n++;
  invoke("add", { account: { id, service: current, name: `${services[current].label} ${n}` } })
    .catch((e) => alert(e))
    .finally(() => { adding = false; });
}

function edit(what, account) {
  editing = what && { what, account };
  render();
}

function setOn(a, on) {
  if (switching.has(a.id)) return;
  switching.add(a.id);
  invoke("set_on", { id: a.id, on })
    .catch((e) => alert(e))
    .finally(() => switching.delete(a.id));
}

function powerSwitch(a) {
  const b = iconButton(POWER, a.on ? `Tắt ${a.name}: trả RAM, ngừng báo tin` : `Bật ${a.name}`, () => setOn(a, !a.on));
  b.classList.add("power");
  b.setAttribute("role", "switch");
  b.ariaChecked = a.on;
  return b;
}

const pin = (id) => invoke("pin", { id }).catch((e) => alert(e));

function sideButton(a) {
  const pinned = a.id === data.split;
  const b = iconButton(SIDE, pinned ? "Bỏ chia đôi" : "Mở bên phải, cạnh tài khoản khác", () => pin(pinned ? null : a.id));
  b.classList.add("side");
  b.ariaPressed = pinned;
  return b;
}

function tab(a) {
  const active = a.id === data.active;
  const name = button([a.name, ...lamp(data.unread[a.id])], () => invoke("select", { id: a.id }), "name");
  name.ariaPressed = active;
  name.title = "Bấm đúp để đổi tên";
  name.ondblclick = () => edit("rename", a);
  const div = document.createElement("div");
  div.className = "tab";
  div.append(powerSwitch(a), name);
  if (data.accounts.length > 1 && (active || a.id === data.split)) div.append(sideButton(a));
  if (active) div.append(iconButton(CROSS, `Xoá ${a.name}`, () => edit("remove", a)));
  return div;
}

function renameField(a) {
  const input = document.createElement("input");
  input.value = a.name;
  input.maxLength = 40;
  input.ariaLabel = `Tên mới cho ${a.name}`;
  let done = false; // Enter also causes a blur
  const finish = (save) => {
    if (done) return;
    done = true;
    const name = input.value.trim();
    edit(null);
    if (save && name && name !== a.name) invoke("rename", { id: a.id, name }).catch((e) => alert(e));
  };
  input.onblur = () => finish(true);
  input.onkeydown = (e) => {
    if (e.key === "Enter") finish(true);
    if (e.key === "Escape") finish(false);
  };
  return input;
}

function removeQuestion(a) {
  const text = document.createElement("span");
  text.textContent = `Xoá ${a.name}? Dữ liệu đăng nhập trên máy này sẽ mất`;
  const cancel = button(["Huỷ"], () => edit(null), "cancel");
  const remove = button(["Xoá"], () => {
    edit(null);
    invoke("remove", { id: a.id }).catch((e) => alert(e));
  }, "danger");
  const div = document.createElement("div");
  div.className = "question";
  div.role = "alertdialog";
  div.ariaLabel = text.textContent;
  div.onkeydown = (e) => e.key === "Escape" && edit(null);
  div.append(text, cancel, remove);
  return div;
}

function renderAccounts() {
  const row = document.querySelector("#accounts");
  const key = editing ? editing.what + editing.account.id : "";
  // New messages redraw the row; they must not reset what the user is typing.
  if (key && row.dataset.editing === key) return;
  row.dataset.editing = key;
  if (editing?.what === "remove") {
    row.replaceChildren(removeQuestion(editing.account));
    row.querySelector(".cancel").focus();
    return;
  }
  row.replaceChildren(
    ...of(current).map((a) => (editing?.account.id === a.id ? renameField(a) : tab(a))),
    iconButton(PLUS, `Thêm tài khoản ${services[current].label}`, addAccount),
  );
  row.querySelector("input")?.select();
}

function render() {
  const { label } = services[current];
  document.querySelector("#apps").replaceChildren(
    ...Object.entries(services).map(([key, s]) => {
      const b = button([icon(s.icon), s.label, ...lamp(unread(of(key)))], () => openService(key));
      b.ariaPressed = key === current;
      return b;
    }),
  );
  renderAccounts();
  renderTheme();
  renderSides(label);
}

function renderSides(label) {
  const account = (id) => data.accounts.find((a) => a.id === id);
  const [left, right] = [account(data.active), account(data.split)];
  document.body.classList.toggle("split", !!right);
  if (!dragging) document.body.style.setProperty("--ratio", data.ratio ?? 0.5);
  renderBar("#left", left);
  renderBar("#right", right);
  if (right) document.querySelector("#right .bar").append(iconButton(CROSS, "Bỏ chia đôi", () => pin(null)));

  const none = [`Chưa có tài khoản ${label}`, "Đăng nhập một lần, lần sau mở app là vào thẳng", `Thêm tài khoản ${label}`, addAccount];
  renderEmpty("#left", left ? offPage(left) : of(current).length === 0 ? none : null);
  renderEmpty("#right", right ? offPage(right) : null);
}

function renderBar(side, a) {
  const name = document.createElement("span");
  name.textContent = a ? `${services[a.service].label} · ${a.name}` : "";
  document.querySelector(`${side} .bar`).replaceChildren(name);
}

const offPage = (a) => a.on ? null : [
  `${a.name} đang tắt`,
  "Không tốn RAM và không báo tin. Bật lại không cần đăng nhập",
  `Bật ${a.name}`,
  () => setOn(a, true),
];

// Shown where the page would be: no account yet, or the account is off.
function renderEmpty(side, content) {
  const empty = document.querySelector(`${side} .empty`);
  empty.hidden = !content;
  if (!content) return;
  const [title, text, action, onclick] = content;
  empty.querySelector("h1").textContent = title;
  empty.querySelector("p").textContent = text;
  empty.querySelector("button").textContent = action;
  empty.querySelector("button").onclick = onclick;
}

function renderTheme() {
  const i = Math.max(0, themes.findIndex((t) => t.value === (data.theme ?? null)));
  const next = themes[(i + 1) % themes.length];
  const b = document.querySelector("#theme");
  b.innerHTML = `<svg class="line" viewBox="0 0 24 24" aria-hidden="true">${themes[i].icon}</svg>${themes[i].label}`;
  b.ariaLabel = b.title = `${themes[i].hint}. Bấm để đổi sang: ${next.label}`;
  b.onclick = () => invoke("set_theme", { theme: next.value }).catch((e) => alert(e));
}

function update(next) {
  if (next.active !== data.active || next.split !== data.split) {
    current = next.accounts.find((a) => a.id === next.active)?.service ?? current;
    editing = null;
  }
  data = next;
  render();
}

async function showMaximized() {
  const max = await appWindow.isMaximized();
  const b = document.querySelector("#maximize");
  b.ariaLabel = max ? "Thu về cỡ cũ" : "Phóng to";
  b.querySelector("path").setAttribute("d", max ? "M.5 2.500h7v7h-7zM2.500 2.500v-2h7v7h-2" : "M.5.5h9v9h-9z");
}

const divider = document.querySelector("#divider");
let wanted = null; // newest position not sent yet
let sending = false;
// One call at a time and in order, so the pages keep up and an old step never lands after the saved one.
async function setRatio(ratio, save) {
  document.body.style.setProperty("--ratio", ratio);
  wanted = { ratio, save };
  if (sending) return;
  sending = true;
  try {
    while (wanted) {
      const next = wanted;
      wanted = null;
      await invoke("set_ratio", next);
    }
  } finally {
    sending = false;
  }
}
function ratioAt(x) {
  const box = document.querySelector("main").getBoundingClientRect();
  return Math.min(1, Math.max(0, (x - box.left - 4) / (box.width - 8)));
}
divider.onpointerdown = (e) => {
  dragging = true;
  divider.setPointerCapture(e.pointerId);
};
divider.onpointermove = (e) => { if (dragging) setRatio(ratioAt(e.clientX), false); };
divider.onlostpointercapture = () => {
  if (!dragging) return;
  dragging = false;
  setRatio(Number(document.body.style.getPropertyValue("--ratio")), true);
};
divider.ondblclick = () => setRatio(0.5, true);
divider.onkeydown = (e) => {
  const step = { ArrowLeft: -40, ArrowRight: 40 }[e.key];
  if (step) setRatio(ratioAt(divider.getBoundingClientRect().x + 4 + step), true);
};

document.querySelector("#minimize").onclick = () => appWindow.minimize();
document.querySelector("#maximize").onclick = () => appWindow.toggleMaximize();
document.querySelector("#close").onclick = () => appWindow.close();
appWindow.onResized(showMaximized);
showMaximized();

window.__TAURI__.event.listen("state", (e) => update(e.payload));
invoke("state").then(update);
