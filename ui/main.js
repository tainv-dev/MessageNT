const { invoke } = window.__TAURI__.core;
const narrow = matchMedia("(max-width: 815.9px)"); // below this the left column is always folded, see sidebar in main.rs
const appWindow = window.__TAURI__.window.getCurrentWindow();
// Official icons, taken from chat.zalo.me, web.telegram.org and facebook.com.
const services = {
  zalo: { label: "Zalo", icon: "icons/zalo.png" },
  telegram: { label: "Telegram", icon: "icons/telegram.svg" },
  facebook: { label: "Facebook", icon: "icons/facebook.png" },
  web: { label: "Trang web" },
};
// Line icons after lucide (ISC).
const SIDE = '<svg class="line" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M12 4v16"/></svg>';
const line = (paths) => `<svg class="line" viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
const PLUS = line('<path d="M12 5v14M5 12h14"/>');
const MORE = line('<path d="M5 12v.01M12 12v.01M19 12v.01" stroke-width="2.6"/>');
const PHOTO = line('<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.5"/><path d="M21 16l-5-5-9 9"/>');
const CLOSE = line('<path d="M6 6l12 12M18 6L6 18"/>');
const GLOBE = '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c5 5.500 5 12.500 0 18M12 3c-5 5.500-5 12.500 0 18"/>';
// Ready-made pictures. An account without a picture shows the first one.
const glyphs = {
  user: ["Người", '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>'],
  home: ["Nhà", '<path d="M3 11.500l9-8 9 8M6 9.500V21h12V9.500M10 21v-6h4v6"/>'],
  work: ["Công việc", '<rect x="2.500" y="7" width="19" height="13" rx="2.500"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M2.500 12.500h19"/>'],
  shop: ["Cửa hàng", '<path d="M4 8h16l-1.200 13H5.200zM8.500 8V6.500a3.500 3.500 0 0 1 7 0V8"/>'],
  team: ["Nhóm", '<path d="M12 3l9 4.500-9 4.500-9-4.500zM3 12l9 4.500 9-4.500M3 16.500L12 21l9-4.500"/>'],
  heart: ["Trái tim", '<path d="M12 20.500S3 15.200 3 9a4.800 4.800 0 0 1 9-2.300A4.800 4.800 0 0 1 21 9c0 6.200-9 11.500-9 11.500z"/>'],
};
const SUN = line('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.930 4.930l1.410 1.410M17.660 17.660l1.410 1.410M2 12h2M20 12h2M6.340 17.660l-1.410 1.410M19.070 4.930l-1.410 1.410"/>');
const MOON = line('<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>');
const colors = {
  blue: ["Xanh dương", "#5fb0ff", "#2459ee"],
  green: ["Xanh lá", "#6ad391", "#178a4c"],
  amber: ["Vàng cam", "#ffc55c", "#e07a1f"],
  red: ["Đỏ cam", "#ff9f6b", "#e8364f"],
  purple: ["Tím", "#9a86f5", "#5446cf"],
  teal: ["Xanh ngọc", "#3ec6a8", "#12798a"],
  pink: ["Hồng", "#ffa3c4", "#d43a86"],
};
const rows = document.querySelector("#accounts");
let data = { accounts: [], active: null, split: null, unread: {}, tasks: [] };
let adding = false;
let choosing = false; // on the accounts page: picking the app or website for a new account
let problem = ""; // why the typed address was not accepted
let dragging = false;
const switching = new Set(); // ids whose page is opening or closing
let held = null; // the account being dragged in the left column
let editing = null; // on the accounts page: { what: "look" | "remove", account, el }

const of = (service) => data.accounts.filter((a) => a.service === service);
const isSite = (a) => a.service === "web";
const hostOf = (a) => new URL(a.url).host.replace(/^www\./, "");
// The two groups of the left column and the accounts page.
const groups = () => [["chats", "Nhắn tin", data.accounts.filter((a) => !isSite(a))], ["sites", "Trang web", of("web")]];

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
  old.onkeydown = node.onkeydown;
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
function picture(a) {
  if (a.avatar?.startsWith("data:")) return icon(a.avatar);
  if (isSite(a) && !a.avatar && a.icon) return icon(a.icon);
  const box = document.createElement("template");
  box.innerHTML = line(glyphs[a.avatar]?.[1] ?? (isSite(a) ? GLOBE : glyphs.user[1]));
  return box.content.firstChild;
}

// "calendar.google.com" becomes "Calendar", "app.notion.com" and "vi.wikipedia.org" lose their short start.
function siteName(host) {
  const [first, second] = host.split(".").slice(0, -1);
  const name = second && first.length < 4 && !/^(com|net|org|edu|gov|co)$/.test(second) ? second : first || host;
  return name[0].toUpperCase() + name.slice(1);
}

function addSite(typed) {
  let host = "";
  try {
    host = new URL(/^https?:\/\//i.test(typed) ? typed : `https://${typed}`).hostname;
  } catch {} // the app checks the address again and says what is wrong
  return addAccount("web", { name: host ? siteName(host) : "Trang web", url: typed, sleeps: true });
}

function addAccount(service, site) {
  if (adding) return; // a double click must not add two accounts
  adding = true;
  const id = crypto.randomUUID().replaceAll("-", "");
  const names = of(service).map((a) => a.name);
  let n = 1;
  while (names.includes(`${services[service].label} ${n}`)) n++;
  const used = data.accounts.map(colorOf);
  const all = Object.keys(colors);
  const color = all.find((c) => !used.includes(c)) ?? all[used.length % all.length];
  problem = "";
  return invoke("add", { account: { id, service, name: `${services[service].label} ${n}`, color, ...site } })
    .catch((e) => {
      if (!site) return alert(e);
      problem = e;
      render();
    })
    .finally(() => { adding = false; });
}

function edit(what, account) {
  editing = what && { what, account };
  render();
}

const showPage = (page) => invoke("show_page", { page }).catch((e) => alert(e));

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
  if (data.page || (!data.split && (!open || data.accounts.length < 2))) return [];
  const b = iconButton(SIDE, data.split ? "Bỏ chia đôi" : `Mở ${open.name} ở bên phải`, () => pin(data.split ? null : open.id));
  b.ariaPressed = !!data.split;
  return [b];
}

// The account's picture with the app's icon in the corner. A website shows its own icon, or has it
// in the corner once the user chose another picture.
function tile(a) {
  const corner = isSite(a) ? a.avatar && a.icon : services[a.service].icon;
  const t = element("span", "tile", element("span", "pic", picture(a)), ...(corner ? [icon(corner)] : []));
  t.classList.toggle("plain", isSite(a) && !a.avatar);
  paint(t, colorOf(a));
  return t;
}

function accountButton(a) {
  const text = element("span", "text", element("b", "", a.name), ...(a.on ? [] : [element("small", "", "Đang tắt")]));
  const b = button([tile(a), text, ...lamp(data.unread[a.id])], () => invoke("select", { id: a.id }), "row");
  const [left, right] = data.page ? [] : [a.id === data.active, a.id === data.split];
  b.dataset.key = a.id;
  b.ariaPressed = !!(left || right);
  b.classList.toggle("open-left", !!left);
  b.classList.toggle("open-right", !!right);
  b.classList.toggle("off", !a.on);
  b.title = `${a.name}, ${isSite(a) ? hostOf(a) : services[a.service].label}${right ? ", đang mở bên phải" : ""}. Bấm đúp để đổi tên, màu và ảnh, kéo để đổi chỗ`;
  b.ondblclick = () => { edit("look", a); showPage("accounts"); };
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
  const photo = iconButton(PHOTO, "Chọn ảnh từ máy", () => file.click());
  // Without a chosen picture an account shows the first one, and a website its own icon.
  const usual = isSite(a) ? "site" : "user";
  const pictures = Object.entries({ [usual]: ["Biểu tượng của trang", GLOBE], ...glyphs }).filter(([key]) => !isSite(a) || key !== "user").map(([key, [label, paths]]) => {
    const b = iconButton(line(paths), label, () => save({ avatar: key === "site" ? null : key }));
    b.dataset.glyph = key;
    return b;
  });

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
  const remove = button([isSite(a) ? "Xoá trang" : "Xoá tài khoản"], () => edit("remove", a), "danger");
  const done = button(["Xong"], () => { saveName(); edit(null); }, "primary");

  function draw() {
    for (const b of swatches) b.ariaPressed = b.dataset.color === look.color;
    const photographed = !!look.avatar?.startsWith("data:");
    for (const b of pictures) b.ariaPressed = !photographed && b.dataset.glyph === (look.avatar ?? usual);
    photo.ariaPressed = photographed;
    if (photographed) photo.replaceChildren(picture(look));
    else photo.innerHTML = PHOTO;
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
  div.append(name, element("div", "choices", ...swatches), element("div", "choices", ...pictures, photo, file), element("div", "buttons", remove, done));
  return div;
}

function removeQuestion(a) {
  const text = element("p", "", element("b", "", `Xoá ${a.name}?`), "Dữ liệu đăng nhập trên máy này sẽ mất");
  const cancel = button(["Huỷ"], () => edit(null), "cancel");
  const remove = button(["Xoá"], () => {
    edit(null);
    invoke("remove", { id: a.id }).catch((e) => alert(e));
  }, "primary");
  const div = document.createElement("div");
  div.className = "question";
  div.role = "alertdialog";
  div.ariaLabel = `Xoá ${a.name}`;
  div.onkeydown = (e) => { if (e.key === "Escape") edit(null); };
  div.append(text, element("div", "buttons", cancel, remove));
  return div;
}

function renderAccounts() {
  if (held?.moving) return; // a redraw would take the row out of the user's hand
  fill(rows, groups().map(([key, label, list]) => {
    const add = iconButton(PLUS, key === "sites" ? "Thêm trang web" : "Thêm tài khoản", () => {
      choosing = true;
      showPage("accounts").then(() => focusNew(key === "sites"));
    });
    const group = element("div", "group", element("div", "label", label, add), element("div", "rows", ...list.map(accountButton)));
    group.dataset.key = key;
    return group;
  }));
  const open = rows.querySelector(".open-left");
  const thumb = document.querySelector("#thumb");
  thumb.style.opacity = open ? 1 : 0;
  if (open) thumb.style.transform = `translateY(${open.offsetTop}px)`;
  fill(document.querySelector("#side"), sideButton());
}

function element(tag, className, ...content) {
  const e = document.createElement(tag);
  e.className = className;
  e.append(...content);
  return e;
}

function accountCard(a) {
  const count = data.unread[a.id];
  const state = !a.on ? "đang tắt" : count ? `${count} tin chưa đọc` : isSite(a) ? "mở khi cần" : "đang bật";
  const open = button([tile(a), element("b", "", a.name), element("small", "", `${isSite(a) ? hostOf(a) : services[a.service].label}, ${state}`)], () => invoke("select", { id: a.id }), "open");
  open.title = `Mở ${a.name}`;
  const card = element("li", "card", open, powerSwitch(a), iconButton(MORE, `Đổi tên, màu, ảnh hoặc xoá ${a.name}`, () => edit("look", a)));
  card.dataset.key = a.id;
  card.classList.toggle("off", !a.on);
  return card;
}

function choose(open) {
  choosing = open;
  problem = "";
  render();
  if (open) focusNew();
  else document.querySelector(".new button")?.focus();
}

function focusNew(site) {
  const first = document.querySelector(site ? ".pick .field" : ".pick button");
  first?.scrollIntoView({ block: "center" });
  first?.focus();
}

function newCard() {
  const first = !data.accounts.length;
  if (!choosing && !first) {
    const start = button(["Thêm tài khoản hoặc trang web"], () => choose(true));
    start.insertAdjacentHTML("afterbegin", PLUS);
    return element("li", "new", start);
  }
  const apps = Object.entries(services).filter(([, s]) => s.icon).map(([key, s]) => button([icon(s.icon), s.label], () => addAccount(key)));
  const address = element("input", "field");
  address.placeholder = "Hoặc dán địa chỉ trang web";
  address.ariaLabel = "Địa chỉ trang web";
  address.spellcheck = false;
  const add = button([], null, "add");
  add.innerHTML = PLUS;
  add.ariaLabel = add.title = "Thêm trang web";
  const form = element("form", "", address, add);
  form.onsubmit = (e) => {
    e.preventDefault();
    if (address.value.trim()) addSite(address.value.trim());
  };
  const text = element("p", problem ? "problem" : "", problem || "Thêm tài khoản của app nào?");
  text.role = "status";
  const card = element("li", "pick", text, element("div", "", ...apps), form);
  if (!first) card.append(iconButton(CLOSE, "Huỷ", () => choose(false)));
  card.onkeydown = (e) => { if (e.key === "Escape" && !first) choose(false); };
  return card;
}

// While it is open, redraws get an empty stand-in: moving the real one would take the focus away.
function editCard() {
  const { what, account } = editing;
  const key = what + account.id;
  if (!editing.el) {
    editing.el = element("li", "card editor", what === "look" ? lookEditor(account) : removeQuestion(account));
    editing.el.dataset.key = key;
    const field = editing.el.querySelector(".rename, .cancel");
    requestAnimationFrame(() => { field.focus(); field.select?.(); });
    return editing.el;
  }
  const standIn = element("li", "card editor");
  standIn.dataset.key = key;
  return standIn;
}

function renderPage() {
  const page = document.querySelector("#page");
  page.hidden = data.page !== "accounts";
  document.querySelector("main").hidden = !!data.page;
  if (page.hidden) return;
  const intro = element("p", "", "Tắt mục chưa cần để nhẹ máy, lúc tắt sẽ không báo tin. Bật lại là dùng tiếp, không phải đăng nhập.");
  const cards = groups().flatMap(([, , list]) => list).map((a) => (editing?.account.id === a.id ? editCard() : accountCard(a)));
  fill(page, [
    element("div", "intro", element("div", "", element("h1", "", "Tài khoản và trang web"), intro), icon("icons/bubbles.svg")),
    element("ul", "", ...cards, newCard()),
  ]);
}

function render() {
  const slim = data.slim || narrow.matches;
  document.body.classList.toggle("slim", slim);
  const fold = document.querySelector("#fold");
  fold.hidden = narrow.matches;
  fold.ariaLabel = fold.title = slim ? "Mở rộng cột trái" : "Thu gọn cột trái";
  fold.onclick = () => invoke("set_slim", { slim: !data.slim }).catch((e) => alert(e));
  for (const b of document.querySelectorAll("aside [data-page]")) {
    const open = data.page === b.dataset.page;
    b.ariaPressed = open;
    b.onclick = () => showPage(open ? null : b.dataset.page);
  }
  renderAccounts();
  renderPage();
  renderHome();
  renderTheme();
  renderSides();
}

function renderSides() {
  const account = (id) => data.accounts.find((a) => a.id === id);
  const [left, right] = [account(data.active), account(data.split)];
  document.body.classList.toggle("split", !!right);
  if (!dragging) document.body.style.setProperty("--ratio", data.ratio ?? 0.5);

  const none = data.accounts.length
    ? ["Chưa mở mục nào", "Chọn một mục ở cột bên trái"]
    : ["Chưa có tài khoản", "Đăng nhập một lần, lần sau mở app là vào thẳng", "Thêm tài khoản", () => showPage("accounts")];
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
  const dark = data.theme === "dark";
  const b = document.querySelector("#theme");
  b.innerHTML = `${dark ? MOON : SUN}<span>${dark ? "Nền tối" : "Nền sáng"}</span>`;
  b.ariaLabel = b.title = dark ? "Đổi sang nền sáng" : "Đổi sang nền tối";
  b.onclick = () => invoke("set_theme", { theme: dark ? "light" : "dark" }).catch((e) => alert(e));
}

function update(next) {
  const moved = next.active !== data.active;
  if (data.page === "accounts" && next.page !== "accounts") {
    editing = null;
    choosing = false;
  }
  data = next;
  render();
  if (moved) rows.querySelector(".open-left")?.scrollIntoView({ block: "nearest" });
}

async function showMaximized() {
  const max = await appWindow.isMaximized();
  const b = document.querySelector("#maximize");
  b.ariaLabel = max ? "Thu về cỡ cũ" : "Phóng to";
  b.querySelector("path").setAttribute("d", max ? "M.5 2.500h7v7h-7zM2.500 2.500v-2h7v7h-2" : "M.5.5h9v9h-9z");
}

const STEP = 46; // a row of the left column and the gap below it

// Rows move only within their group; `row` goes to the place of the group's row `to`.
function moveAccount(row, to) {
  const at = (key) => data.accounts.findIndex((a) => a.id === key);
  const place = at(row.parentElement.children[to].dataset.key);
  const [account] = data.accounts.splice(at(row.dataset.key), 1);
  data.accounts.splice(place, 0, account);
  render();
  return invoke("move_account", { id: account.id, place }).catch((e) => alert(e));
}

rows.onpointerdown = (e) => {
  const row = e.target.closest(".row");
  if (!row || e.button) return;
  const from = [...row.parentElement.children].indexOf(row);
  row.setPointerCapture(e.pointerId); // now, or a quick jerk leaves the row before the first move
  held = { row, from, to: from, y: e.clientY + rows.parentElement.scrollTop, by: 0, moving: false };
};
rows.onpointermove = (e) => {
  if (!held) return;
  const by = e.clientY + rows.parentElement.scrollTop - held.y;
  if (!held.moving) {
    if (Math.abs(by) < 6) return; // still a click
    held.moving = true;
    held.row.classList.add("held");
  }
  const { from } = held;
  const all = [...held.row.parentElement.children];
  held.by = Math.min((all.length - 1 - from) * STEP, Math.max(-from * STEP, by));
  const to = held.to = from + Math.round(held.by / STEP);
  const shift = (i) => i === from ? held.by : i > from && i <= to ? -STEP : i < from && i >= to ? STEP : 0;
  all.forEach((r, i) => { r.style.transform = `translateY(${shift(i)}px)`; });
  const open = all.findIndex((r) => r.classList.contains("open-left"));
  const thumb = document.querySelector("#thumb");
  thumb.style.transition = open === from ? "none" : "";
  if (open >= 0) thumb.style.transform = `translateY(${all[open].offsetTop + shift(open)}px)`;
  // A long list scrolls slowly while the row is held at its edge.
  const edge = rows.parentElement.getBoundingClientRect();
  if (e.clientY > edge.bottom - 24) rows.parentElement.scrollTop += 6;
  if (e.clientY < edge.top + 24) rows.parentElement.scrollTop -= 6;
};
rows.onpointerup = rows.onpointercancel = rows.onlostpointercapture = (e) => {
  const drop = held;
  held = null;
  if (!drop?.moving) return;
  const { row, from, to, by } = drop;
  const thumb = document.querySelector("#thumb");
  // The rows already stand where they belong: change the order without moving them again.
  rows.parentElement.classList.add("still");
  thumb.style.transition = "";
  for (const r of row.parentElement.children) r.style.transform = "";
  row.classList.remove("held");
  const place = e.type === "pointercancel" ? from : to;
  if (place !== from) moveAccount(row, place);
  else render();
  rows.offsetWidth; // applies the new order before the transitions come back
  rows.parentElement.classList.remove("still");
  const settle = by - (place - from) * STEP;
  row.animate([{ transform: `translateY(${settle}px)` }, { transform: "none" }], { duration: 200, easing: "ease-out" });
  // The browser sends a click right after the drop. It must not open the account.
  const stop = (c) => c.stopPropagation();
  rows.addEventListener("click", stop, { capture: true, once: true });
  setTimeout(() => rows.removeEventListener("click", stop, { capture: true }));
};
rows.onkeydown = async (e) => {
  const step = e.altKey && { ArrowUp: -1, ArrowDown: 1 }[e.key];
  const row = e.target.closest(".row");
  if (!step || !row) return;
  e.preventDefault();
  const all = [...row.parentElement.children];
  const to = all.indexOf(row) + step;
  if (!all[to]) return;
  moveAccount(row, to);
  row.focus(); // moving an element takes its focus away
};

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

const percent = (n) => (n === null ? "–" : `${Math.round(n)}%`);
window.__TAURI__.event.listen("usage", ({ payload: { ram, cpu, gpu } }) => {
  const mb = ram / 2 ** 20;
  const size = mb < 1000 ? `${Math.round(mb)} MB` : `${(mb / 1024).toLocaleString("vi", { maximumFractionDigits: 1 })} GB`;
  const fields = document.querySelectorAll("#usage dd");
  [size, percent(cpu), percent(gpu)].forEach((text, i) => { fields[i].textContent = text; });
});
window.__TAURI__.event.listen("state", (e) => update(e.payload));
invoke("state").then(update);
