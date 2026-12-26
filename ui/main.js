const { invoke } = window.__TAURI__.core;
// Official icons, taken from chat.zalo.me, web.telegram.org and facebook.com.
const services = {
  zalo: { label: "Zalo", icon: "icons/zalo.png" },
  telegram: { label: "Telegram", icon: "icons/telegram.svg" },
  facebook: { label: "Facebook", icon: "icons/facebook.png" },
};
const PLUS = '<svg width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
let data = { accounts: [], active: null, unread: {} };
let current = "zalo";
let adding = false;

const of = (service) => data.accounts.filter((a) => a.service === service);
const unread = (accounts) => accounts.reduce((sum, a) => sum + (data.unread[a.id] ?? 0), 0);

function icon(src) {
  const img = document.createElement("img");
  img.src = src;
  img.alt = "";
  img.draggable = false;
  return img;
}

function button(content, pressed, onclick) {
  const b = document.createElement("button");
  b.append(...content);
  if (pressed !== null) b.ariaPressed = pressed;
  b.onclick = onclick;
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
  const first = of(service).find((a) => a.id === data.active) ?? of(service)[0];
  invoke("select", { id: first?.id ?? null });
  render();
}

function addAccount() {
  if (adding) return; // a double click must not add two accounts
  adding = true;
  const id = crypto.randomUUID().replaceAll("-", "");
  const name = `${services[current].label} ${of(current).length + 1}`;
  invoke("add", { account: { id, service: current, name } })
    .catch((e) => alert(e))
    .finally(() => { adding = false; });
}

function render() {
  const { label } = services[current];
  document.querySelector("#apps").replaceChildren(
    ...Object.entries(services).map(([key, s]) =>
      button([icon(s.icon), s.label, ...lamp(unread(of(key)))], key === current, () => openService(key))),
  );
  const add = button([], null, addAccount);
  add.innerHTML = PLUS;
  add.className = "add";
  add.ariaLabel = add.title = `Thêm tài khoản ${label}`;
  document.querySelector("#accounts").replaceChildren(
    ...of(current).map((a) =>
      button([a.name, ...lamp(data.unread[a.id])], a.id === data.active, () => invoke("select", { id: a.id }))),
    add,
  );
  const empty = document.querySelector("#empty");
  empty.hidden = of(current).length > 0;
  empty.querySelector("h1").textContent = `Chưa có tài khoản ${label}`;
  empty.querySelector("button").textContent = `Thêm tài khoản ${label}`;
  empty.querySelector("button").onclick = addAccount;
}

function update(next) {
  if (next.active !== data.active) {
    current = next.accounts.find((a) => a.id === next.active)?.service ?? current;
  }
  data = next;
  render();
}

window.__TAURI__.event.listen("state", (e) => update(e.payload));
invoke("state").then(update);
