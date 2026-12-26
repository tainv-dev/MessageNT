const { invoke } = window.__TAURI__.core;
const narrow = matchMedia("(max-width: 815.9px)"); // below this the left column is always folded, see sidebar in main.rs
const appWindow = window.__TAURI__.window.getCurrentWindow();
// Official icons, taken from chat.zalo.me, web.telegram.org and facebook.com.
const services = {
  zalo: { label: "Zalo", icon: "icons/zalo.png" },
  telegram: { label: "Telegram", icon: "icons/telegram.svg" },
  facebook: { label: "Facebook", icon: "icons/facebook.png" },
};
// lucide (ISC)
const SIDE = '<svg class="line" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M12 4v16"/></svg>';
const TRASH = '<svg class="line" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>';
const USER = '<svg class="line" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>';
const PENCIL = '<svg class="line" viewBox="0 0 24 24" aria-hidden="true"><path d="M21.17 6.83a2.82 2.82 0 0 0-4-4L4 16l-2 6 6-2zM15 5l4 4"/></svg>';
// In the order the button steps through them. Icons: lucide (ISC).
const themes = [
  { value: null, label: "Theo Windows", hint: "Giao diện theo Windows", icon: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>' },
  { value: "light", label: "Nền sáng", hint: "Giao diện sáng", icon: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.930 4.930l1.410 1.410M17.660 17.660l1.410 1.410M2 12h2M20 12h2M6.340 17.660l-1.410 1.410M19.070 4.930l-1.410 1.410"/>' },
  { value: "dark", label: "Nền tối", hint: "Giao diện tối", icon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>' },
];
const colors = {
  blue: ["Xanh dương", "#5fb0ff", "#2459ee"],
  green: ["Xanh lá", "#6ad391", "#178a4c"],
  amber: ["Vàng cam", "#ffc55c", "#e07a1f"],
  red: ["Đỏ cam", "#ff9f6b", "#e8364f"],
  purple: ["Tím", "#9a86f5", "#5446cf"],
  teal: ["Xanh ngọc", "#3ec6a8", "#12798a"],
  pink: ["Hồng", "#ffa3c4", "#d43a86"],
};
let data = { accounts: [], active: null, split: null, unread: {} };
let adding = false;
let dragging = false;
const switching = new Set(); // ids whose page is opening or closing
let editing = null; // on the accounts page: { what: "look" | "remove", account, el }

const of = (service) => data.accounts.filter((a) => a.service === service);
const sorted = () => Object.keys(services).flatMap(of); // as shown in the left column

function icon(src) {
  const img = document.createElement("img");
  img.src = src;
  img.alt = "";
  img.draggable = false;
  return img;
}

const same = (a, b) =>
  a.nodeName === b.nodeName && a.classList?.[0] === b.classList?.[0] && a.dataset?.key === b.dataset?.key;

// Shows `nodes` in `parent` but keeps the elements that are already there, so a running
// transition and the keyboard focus survive a redraw.
function fill(parent, nodes) {
  const old = [...parent.childNodes];
  const result = nodes.map((node) => {
    const i = old.findIndex((o) => same(o, node));
    return i < 0 ? node : patch(old.splice(i, 1)[0], node);
  });
  old.forEach((o) => o.remove());
  result.forEach((node, i) => {
    if (parent.childNodes[i] !== node) parent.insertBefore(node, parent.childNodes[i] ?? null);
  });
}

function patch(old, node) {
  if (old === editing?.el) return old; // the user is typing in it
  if (old.nodeType === Node.TEXT_NODE) {
    if (old.data !== node.data) old.data = node.data;
    return old;
  }
  for (const { name } of [...old.attributes]) if (!node.hasAttribute(name)) old.removeAttribute(name);
  for (const { name, value } of node.attributes) {
    if (old.getAttribute(name) === value) continue;
    if (name === "style") old.style.cssText = value; // the CSP blocks setAttribute("style")
    else old.setAttribute(name, value);
  }
  old.onclick = node.onclick;
  old.ondblclick = node.ondblclick;
  fill(old, [...node.childNodes]);
  return old;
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

// Accounts added before colors existed get one from their id, so it never changes by itself.
const colorOf = (a) => (colors[a.color] ? a.color : Object.keys(colors)[parseInt(a.id.slice(0, 2), 16) % 7]);
function paint(el, color) {
  el.style.setProperty("--from", colors[color][1]);
  el.style.setProperty("--to", colors[color][2]);
}
const picture = (a) => (a.avatar ? [icon(a.avatar)] : []);

function addAccount(service) {
  if (adding) return; // a double click must not add two accounts
  adding = true;
  const id = crypto.randomUUID().replaceAll("-", "");
  const names = of(service).map((a) => a.name);
  let n = 1;
  while (names.includes(`${services[service].label} ${n}`)) n++;
  const used = data.accounts.map(colorOf);
  const all = Object.keys(colors);
  const color = all.find((c) => !used.includes(c)) ?? all[used.length % all.length];
  invoke("add", { account: { id, service, name: `${services[service].label} ${n}`, color } })
    .catch((e) => alert(e))
    .finally(() => { adding = false; });
}

function edit(what, account) {
  editing = what && { what, account };
  render();
}

const manage = (open) => invoke("manage", { open }).catch((e) => alert(e));

function setOn(a, on) {
  if (switching.has(a.id)) return;
  switching.add(a.id);
  invoke("set_on", { id: a.id, on })
    .catch((e) => alert(e))
    .finally(() => switching.delete(a.id));
}

function powerSwitch(a) {
  const b = button([document.createElement("span")], () => setOn(a, !a.on), "switch");
  b.ariaLabel = `Bật ${a.name}`;
  b.title = a.on ? "Tắt để trả RAM, tài khoản sẽ ngừng báo tin" : "Bật để nhận tin";
  b.setAttribute("role", "switch");
  b.ariaChecked = a.on;
  return b;
}

const pin = (id) => invoke("pin", { id }).catch((e) => alert(e));

function sideButton() {
  const open = data.accounts.find((a) => a.id === data.active);
  if (data.managing || (!data.split && (!open || data.accounts.length < 2))) return [];
  const b = iconButton(SIDE, data.split ? "Bỏ chia đôi" : `Mở ${open.name} ở bên phải`, () => pin(data.split ? null : open.id));
  b.ariaPressed = !!data.split;
  return [b];
}

// The account's picture with the app's icon in the corner.
function tile(a) {
  const pic = element("span", "pic", ...picture(a));
  if (!a.avatar) pic.innerHTML = USER;
  const t = element("span", "tile", pic, icon(services[a.service].icon));
  paint(t, colorOf(a));
  return t;
}

function accountButton(a) {
  const text = element("span", "text", element("b", "", a.name), element("small", "", a.on ? services[a.service].label : "Đang tắt"));
  const b = button([tile(a), text, ...lamp(data.unread[a.id])], () => invoke("select", { id: a.id }), "row");
  const [left, right] = data.managing ? [] : [a.id === data.active, a.id === data.split];
  b.dataset.key = a.id;
  b.ariaPressed = !!(left || right);
  b.classList.toggle("open-left", !!left);
  b.classList.toggle("open-right", !!right);
  b.classList.toggle("off", !a.on);
  b.title = `${a.name}${right ? ", đang mở bên phải" : ""}. Bấm đúp để đổi tên, màu và ảnh`;
  b.ondblclick = () => { edit("look", a); manage(true); };
  return b;
}

async function shrink(file) {
  const image = await createImageBitmap(file);
  const size = Math.min(image.width, image.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const c = canvas.getContext("2d");
  c.imageSmoothingQuality = "high";
  c.drawImage(image, (image.width - size) / 2, (image.height - size) / 2, size, size, 0, 0, 64, 64);
  return canvas.toDataURL("image/webp", 0.9);
}

// Color and picture are saved at once, so the change shows where it will be used. The name is saved on leaving the field.
function lookEditor(a) {
  const look = { name: a.name, color: colorOf(a), avatar: a.avatar };
  const save = (change) => {
    Object.assign(look, change);
    draw();
    invoke("customize", { id: a.id, ...look }).catch((e) => alert(e));
  };

  const file = document.createElement("input");
  file.type = "file";
  file.accept = "image/png,image/jpeg,image/webp,image/gif,image/bmp";
  file.hidden = true;
  file.onchange = async () => {
    try {
      save({ avatar: await shrink(file.files[0]) });
    } catch {
      alert("Không đọc được ảnh này. Hãy chọn ảnh PNG, JPG hoặc WebP");
    }
    file.value = ""; // so the same file can be picked again
  };
  const choose = button([], () => file.click());
  choose.ariaLabel = choose.title = "Chọn ảnh đại diện";

  const name = document.createElement("input");
  name.className = "rename";
  name.value = a.name;
  name.maxLength = 40;
  name.ariaLabel = `Tên của ${a.name}`;
  const saveName = () => {
    const value = name.value.trim();
    if (value && value !== look.name) save({ name: value });
  };
  name.onblur = saveName;

  const swatches = Object.entries(colors).map(([key, [label]]) => {
    const b = button([], () => save({ color: key }), "swatch");
    b.ariaLabel = b.title = label;
    b.dataset.color = key;
    paint(b, key);
    return b;
  });
  const clear = button(["Bỏ ảnh"], () => save({ avatar: null }));
  const done = button(["Xong"], () => { saveName(); edit(null); }, "done");

  function draw() {
    choose.replaceChildren(...(look.avatar ? picture(look) : ["Chọn ảnh"]));
    for (const b of swatches) b.ariaPressed = b.dataset.color === look.color;
    clear.hidden = !look.avatar;
  }
  draw();

  const div = document.createElement("div");
  div.className = "look";
  div.role = "group";
  div.ariaLabel = `Tên, màu và ảnh của ${a.name}`;
  div.onkeydown = (e) => {
    if (e.key === "Escape") name.value = look.name;
    if (e.key === "Escape" || (e.key === "Enter" && e.target === name)) done.click();
  };
  div.append(name, ...swatches, choose, file, clear, done);
  return div;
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
  const list = sorted();
  fill(document.querySelector("#accounts"), list.map(accountButton));
  const at = data.managing ? -1 : list.findIndex((a) => a.id === data.active);
  const thumb = document.querySelector("#thumb");
  thumb.style.opacity = at < 0 ? 0 : 1;
  if (at >= 0) thumb.style.transform = `translateY(${at * 62}px)`; // a row and the gap below it
  fill(document.querySelector("#side"), sideButton());
}

function element(tag, className, ...content) {
  const e = document.createElement(tag);
  e.className = className;
  e.append(...content);
  return e;
}

function accountRow(a) {
  const state = element("small", "", a.on ? "Đang bật" : "Đang tắt");
  const open = button([tile(a), element("span", "who", a.name, state), ...lamp(data.unread[a.id])], () => invoke("select", { id: a.id }), "open");
  open.title = `Mở ${a.name}`;
  const row = element("li", "account", open,
    iconButton(PENCIL, `Đổi tên, màu và ảnh của ${a.name}`, () => edit("look", a)),
    iconButton(TRASH, `Xoá ${a.name}`, () => edit("remove", a)),
    powerSwitch(a));
  row.dataset.key = a.id;
  return row;
}

// While it is open, redraws get an empty stand-in: moving the real one would take the focus away.
function editRow() {
  const { what, account } = editing;
  const key = what + account.id;
  if (!editing.el) {
    editing.el = element("li", "editor", what === "look" ? lookEditor(account) : removeQuestion(account));
    editing.el.dataset.key = key;
    const field = editing.el.querySelector(".rename, .cancel");
    requestAnimationFrame(() => { field.focus(); field.select?.(); });
    return editing.el;
  }
  const standIn = element("li", "editor");
  standIn.dataset.key = key;
  return standIn;
}

function renderPage() {
  const page = document.querySelector("#page");
  page.hidden = !data.managing;
  document.querySelector("main").hidden = data.managing;
  if (!data.managing) return;
  const on = data.accounts.filter((a) => a.on).length;
  fill(page, [
    element("h1", "", "Tài khoản"),
    element("p", "", `${on} đang bật, ${data.accounts.length - on} đang tắt. Tài khoản tắt không tốn RAM và không báo tin`),
    ...Object.entries(services).map(([key, s]) => {
      const rows = of(key).map((a) => (editing?.account.id === a.id ? editRow() : accountRow(a)));
      const group = element("section", "group",
        element("h2", "", icon(s.icon), s.label, button(["Thêm tài khoản"], () => addAccount(key))),
        rows.length ? element("ul", "", ...rows) : element("p", "", "Chưa có tài khoản"));
      group.dataset.key = key;
      return group;
    }),
  ]);
}

function render() {
  const slim = data.slim || narrow.matches;
  document.body.classList.toggle("slim", slim);
  const fold = document.querySelector("#fold");
  fold.hidden = narrow.matches;
  fold.ariaLabel = fold.title = slim ? "Mở rộng cột trái" : "Thu gọn cột trái";
  fold.onclick = () => invoke("set_slim", { slim: !data.slim }).catch((e) => alert(e));
  const m = document.querySelector("#manage");
  m.ariaPressed = !!data.managing;
  m.onclick = () => manage(!data.managing);
  renderAccounts();
  renderPage();
  renderTheme();
  renderSides();
}

function renderSides() {
  const account = (id) => data.accounts.find((a) => a.id === id);
  const [left, right] = [account(data.active), account(data.split)];
  document.body.classList.toggle("split", !!right);
  if (!dragging) document.body.style.setProperty("--ratio", data.ratio ?? 0.5);

  const none = data.accounts.length
    ? ["Chưa mở tài khoản nào", "Chọn một tài khoản ở cột bên trái"]
    : ["Chưa có tài khoản", "Đăng nhập một lần, lần sau mở app là vào thẳng", "Thêm tài khoản", () => manage(true)];
  renderEmpty("#left", left ? offPage(left) : none);
  renderEmpty("#right", right ? offPage(right) : null);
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
  empty.querySelector("button").hidden = !action;
  empty.querySelector("button").textContent = action;
  empty.querySelector("button").onclick = onclick;
}

function renderTheme() {
  const i = Math.max(0, themes.findIndex((t) => t.value === (data.theme ?? null)));
  const next = themes[(i + 1) % themes.length];
  const b = document.querySelector("#theme");
  b.innerHTML = `<svg class="line" viewBox="0 0 24 24" aria-hidden="true">${themes[i].icon}</svg><span>${themes[i].label}</span>`;
  b.ariaLabel = b.title = `${themes[i].hint}. Bấm để đổi sang: ${next.label}`;
  b.onclick = () => invoke("set_theme", { theme: next.value }).catch((e) => alert(e));
}

function update(next) {
  const moved = next.active !== data.active;
  if (data.managing && !next.managing) editing = null;
  data = next;
  render();
  if (moved) document.querySelector("#accounts .open-left")?.scrollIntoView({ block: "nearest" });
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
  return Math.min(1, Math.max(0, (x - box.left - 5) / (box.width - 10)));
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
  if (step) setRatio(ratioAt(divider.getBoundingClientRect().x + 5 + step), true);
};

document.querySelector("#minimize").onclick = () => appWindow.minimize();
document.querySelector("#maximize").onclick = () => appWindow.toggleMaximize();
document.querySelector("#close").onclick = () => appWindow.close();
narrow.onchange = render;
appWindow.onResized(showMaximized);
showMaximized();

window.__TAURI__.event.listen("state", (e) => update(e.payload));
invoke("state").then(update);
