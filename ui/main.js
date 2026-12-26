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
let data = { accounts: [], active: null, unread: {} };
let current = "zalo";
let adding = false;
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

function tab(a) {
  const active = a.id === data.active;
  const name = button([a.name, ...lamp(data.unread[a.id])], () => invoke("select", { id: a.id }));
  name.ariaPressed = active;
  name.title = "Bấm đúp để đổi tên";
  name.ondblclick = () => edit("rename", a);
  const div = document.createElement("div");
  div.className = "tab";
  div.append(name);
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
  const empty = document.querySelector("#empty");
  empty.hidden = of(current).length > 0;
  empty.querySelector("h1").textContent = `Chưa có tài khoản ${label}`;
  empty.querySelector("button").textContent = `Thêm tài khoản ${label}`;
  empty.querySelector("button").onclick = addAccount;
}

function update(next) {
  if (next.active !== data.active) {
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

document.querySelector("#minimize").onclick = () => appWindow.minimize();
document.querySelector("#maximize").onclick = () => appWindow.toggleMaximize();
document.querySelector("#close").onclick = () => appWindow.close();
appWindow.onResized(showMaximized);
showMaximized();

window.__TAURI__.event.listen("state", (e) => update(e.payload));
invoke("state").then(update);
