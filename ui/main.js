const { invoke } = window.__TAURI__.core;
const services = { zalo: "Zalo", telegram: "Telegram", facebook: "Facebook" };
let data = { accounts: [], active: null, unread: {} };
let current = "zalo";

const of = (service) => data.accounts.filter((a) => a.service === service);
const unread = (accounts) => accounts.reduce((sum, a) => sum + (data.unread[a.id] ?? 0), 0);

function button(label, count, pressed, onclick) {
  const b = document.createElement("button");
  b.textContent = count ? `${label} (${count})` : label;
  b.ariaPressed = pressed;
  b.onclick = onclick;
  return b;
}

function openService(service) {
  current = service;
  const first = of(service).find((a) => a.id === data.active) ?? of(service)[0];
  if (first) invoke("select", { id: first.id });
  render();
}

function addAccount() {
  const id = crypto.randomUUID().replaceAll("-", "");
  const name = `${services[current]} ${of(current).length + 1}`;
  invoke("add", { account: { id, service: current, name } }).catch((e) => alert(e));
}

function render() {
  document.querySelector("#apps").replaceChildren(
    ...Object.entries(services).map(([key, label]) =>
      button(label, unread(of(key)), key === current, () => openService(key))),
  );
  document.querySelector("#accounts").replaceChildren(
    ...of(current).map((a) =>
      button(a.name, data.unread[a.id], a.id === data.active, () => invoke("select", { id: a.id }))),
    button("+", 0, false, addAccount),
  );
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
