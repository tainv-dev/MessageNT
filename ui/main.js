const { invoke } = window.__TAURI__.core;
const narrow = matchMedia("(max-width: 815.9px)"); // below this the left column is always folded, see sidebar in main.rs
const appWindow = window.__TAURI__.window.getCurrentWindow();
// The official icons. Zalo's name cannot be read in a small one, so there it is only the Z.
const services = {
  zalo: { label: "Zalo", icon: "icons/zalo.png", small: "icons/zalo-small.svg" },
  telegram: { label: "Telegram", icon: "icons/telegram.svg" },
  facebook: { label: "Facebook", icon: "icons/facebook.svg" },
  web: { label: "Trang web" },
};
// Line icons after lucide (ISC).
const SIDE = '<svg class="line" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M12 4v16"/></svg>';
const line = (paths) => `<svg class="line" viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
const PLUS = line('<path d="M12 5v14M5 12h14"/>');
const MORE = line('<path d="M5 12v.01M12 12v.01M19 12v.01" stroke-width="2.6"/>');
const PHOTO = line('<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.5"/><path d="M21 16l-5-5-9 9"/>');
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
// Each has the pictures images/<key>-light.webp and -dark.webp: [name, average color of the light one, of the dark one,
// how much the light one is softened behind the left column, the dark one], as little as keeps the text there at a contrast of 4.5.
// images/scenes.webp holds the small pictures, in this order.
const scenes = {
  lake: ["Hồ Gươm", "#d1d5c4", "#112734", 0.4, 0],
  lotus: ["Hoa sen", "#d6d8bd", "#122728", 0, 0],
  terraces: ["Ruộng bậc thang", "#ebdcaf", "#0d3147", 0.1, 0],
  pine: ["Rừng thông", "#b7c5c1", "#112e2f", 0.7, 0],
  sea: ["Bờ biển", "#b4dfd0", "#042431", 0, 0],
  clouds: ["Mây trời", "#e4dde3", "#211b3d", 0, 0],
  aurora: ["Cực quang", "#e2eff6", "#052334", 0, 0.7],
  silk: ["Dải lụa", "#d2dcf9", "#0d124c", 0, 0],
  glass: ["Thuỷ tinh", "#dee6f7", "#122139", 0, 0],
  paper: ["Giấy cắt lớp", "#f2dfce", "#29140d", 0.2, 0.1],
};
const rows = document.querySelector("#accounts");
let data = { accounts: [], active: null, split: null, unread: {}, tasks: [] };
let adding = false;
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

// Facebook and some websites count unread chats in their title. Zalo and Telegram do not: there the
// news that came in since the account was last open count.
function unreadOf({ id }) {
  const seen = !data.page && (id === data.active || id === data.split);
  return data.unread[id] || (seen ? 0 : news.filter((n) => n.id === id).reduce((sum, n) => sum + n.count, 0));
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
  return invoke("add", { account: { id, service, name: `${services[service].label} ${n}`, color, ...site } })
    .then(() => adder.close(), (e) => { problem.textContent = e; })
    .finally(() => { adding = false; });
}

function edit(what, account) {
  editing = what && { what, account };
  render();
}

const clock = (minute) => `${pad(Math.floor(minute / 60))}:${pad(minute % 60)}`;
const minuteOf = (text) => Number(text.slice(0, 2)) * 60 + Number(text.slice(3));

async function showPage(page) {
  if (page && !data.page) {
    // Drawn behind the chat page first, so that one does not leave an empty window.
    update({ ...data, page });
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  }
  invoke("show_page", { page }).catch((e) => alert(e));
}

function setOn(a, on) {
  if (switching.has(a.id)) return;
  switching.add(a.id);
  a.on = on; // at once: opening the page takes a moment
  render();
  invoke("set_on", { id: a.id, on })
    .catch((e) => { a.on = !on; render(); alert(e); })
    .finally(() => switching.delete(a.id));
}

// A line of text with a small switch at its end.
function option(text, hint, on, onclick) {
  const b = button([element("span", "", text), element("i", "")], onclick, "option");
  b.title = hint;
  b.setAttribute("role", "switch");
  b.ariaChecked = on;
  return b;
}

// The daily hours without notifications. The fields read `data` when they change: the elements
// outlive a redraw.
function quietCard() {
  const { quiet } = data;
  const save = (next) => invoke("set_quiet", { quiet: next }).catch((e) => alert(e));
  const field = (key, label) => {
    const f = element("input", "field");
    f.type = "time";
    f.ariaLabel = label;
    f.setAttribute("value", clock(quiet[key]));
    f.onchange = () => { if (f.value) save({ ...data.quiet, [key]: minuteOf(f.value) }); };
    return f;
  };
  const times = quiet ? [element("div", "times", "Từ", field("from", "Bắt đầu lúc"), "đến", field("to", "Kết thúc lúc"))] : [];
  const text = element("p", "", element("b", "", "Không làm phiền mỗi ngày"), "Không hiện thông báo, không kêu. Tin vẫn nằm ở trang chủ, lời nhắc việc vẫn hiện");
  const b = button([document.createElement("span")], () => save(data.quiet ? null : { from: 22 * 60, to: 7 * 60 }), "switch");
  b.ariaLabel = "Không làm phiền mỗi ngày";
  b.setAttribute("role", "switch");
  b.ariaChecked = !!quiet;
  return element("section", "quiet glass", text, ...times, b);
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
  const { icon: big, small } = services[a.service];
  const corner = isSite(a) ? a.avatar && a.icon : small ?? big;
  const t = element("span", "tile", element("span", "pic", picture(a)), ...(corner ? [icon(corner)] : []));
  t.classList.toggle("plain", isSite(a) && !a.avatar);
  paint(t, colorOf(a));
  return t;
}

function accountButton(a) {
  const text = element("span", "text", element("b", "", a.name), ...(a.on && !a.mute ? [] : [element("small", "", a.on ? "Im lặng" : "Đang tắt")]));
  const b = button([tile(a), text, ...lamp(unreadOf(a))], () => invoke("select", { id: a.id }), "row");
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
  const flags = { mute: a.mute, sleeps: a.sleeps };
  const flip = (key) => () => {
    flags[key] = !flags[key];
    draw();
    invoke("set_flags", { id: a.id, ...flags }).catch((e) => alert(e));
  };
  const mute = option("Im lặng", "Không hiện thông báo và không kêu. Tin mới vẫn nằm ở trang chủ", a.mute, flip("mute"));
  const sleeps = option("Tự ngủ khi không xem", "Sau 15 phút không xem, trang tạm dừng để nhẹ máy và không báo tin. Mở lại là chạy tiếp", a.sleeps, flip("sleeps"));
  sleeps.hidden = !isSite(a);
  const remove = button([isSite(a) ? "Xoá trang" : "Xoá tài khoản"], () => edit("remove", a), "danger");
  const done = button(["Xong"], () => { saveName(); edit(null); }, "primary");

  function draw() {
    mute.ariaChecked = flags.mute;
    sleeps.ariaChecked = flags.sleeps;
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
  div.append(name, element("div", "choices", ...swatches), element("div", "choices", ...pictures, photo, file), element("div", "options", mute, sleeps), element("div", "buttons", remove, done));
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
    const add = iconButton(PLUS, key === "sites" ? "Thêm trang web" : "Thêm tài khoản", () => openAdder(key === "sites"));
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

const sceneOf = () => (scenes[data.scene] ? data.scene : "lake");

function sceneCard() {
  const keys = Object.keys(scenes);
  const choices = keys.map((key, i) => {
    const small = element("span", "");
    small.style.backgroundPositionY = `${(i / (keys.length - 1)) * 100}%`;
    const b = button([small, scenes[key][0]], () => invoke("set_scene", { scene: key }).catch((e) => alert(e)));
    b.ariaPressed = key === sceneOf();
    return b;
  });
  return element("section", "scenes glass", element("b", "", "Hình nền"), element("p", "", "Mỗi bộ có ảnh riêng cho nền sáng và nền tối"), element("div", "", ...choices));
}

function element(tag, className, ...content) {
  const e = document.createElement(tag);
  e.className = className;
  e.append(...content);
  return e;
}

function accountCard(a) {
  const count = unreadOf(a);
  const state = !a.on ? "đang tắt" : count ? `${count} tin chưa đọc` : a.mute ? "im lặng" : a.sleeps ? "mở khi cần" : "đang bật";
  const open = button([tile(a), element("b", "", a.name), element("small", "", `${isSite(a) ? hostOf(a) : services[a.service].label}, ${state}`)], () => invoke("select", { id: a.id }), "open");
  open.title = `Mở ${a.name}`;
  const card = element("li", "card", open, powerSwitch(a), iconButton(MORE, `Đổi tên, màu, ảnh hoặc xoá ${a.name}`, () => edit("look", a)));
  card.dataset.key = a.id;
  card.classList.toggle("off", !a.on);
  return card;
}

const adder = document.querySelector("#adder");
const problem = adder.querySelector("[role=alert]");

// The chat pages lie on top of our own, so they leave a hole where the dialog is.
function makeRoom() {
  const { x, y, width, height } = adder.getBoundingClientRect();
  return invoke("set_hole", { hole: adder.open ? [x, y, width, height] : null }).catch((e) => alert(e));
}

function openAdder(site) {
  problem.textContent = "";
  adder.querySelector("input").value = "";
  adder.showModal();
  adder.querySelector(site ? "input" : ".apps button").focus();
  makeRoom();
}

adder.querySelector(".apps").append(...Object.entries(services).filter(([, s]) => s.icon)
  .map(([key, s]) => button([icon(s.icon), s.label], () => addAccount(key))));
adder.querySelector("form").onsubmit = (e) => {
  e.preventDefault();
  const typed = adder.querySelector("input").value.trim();
  if (typed) addSite(typed);
};
adder.querySelector(".close").onclick = () => adder.close();
adder.onclick = (e) => { if (e.target === adder) adder.close(); }; // beside the dialog
adder.onclose = makeRoom;
addEventListener("resize", () => { if (adder.open) makeRoom(); });
// A click on a chat page closes it, but going to another window to copy an address does not.
addEventListener("blur", () => setTimeout(async () => {
  if (adder.open && !document.hasFocus() && await appWindow.isFocused()) adder.close();
}, 100));

function newCard() {
  const start = button([data.accounts.length ? "Thêm tài khoản hoặc trang web" : "Thêm tài khoản đầu tiên"], () => openAdder());
  start.insertAdjacentHTML("afterbegin", PLUS);
  return element("li", "new", start);
}

function downloadCard() {
  const text = element("p", "", element("b", "", "Thư mục tải xuống"), data.downloads || "Đang dùng thư mục Downloads của Windows");
  const b = button(["Đổi thư mục"], () => invoke("pick_downloads").catch((e) => alert(e)));
  return element("section", "quiet folder glass", text, b);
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
    sceneCard(),
    quietCard(),
    downloadCard(),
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
    : ["Chưa có tài khoản", "Đăng nhập một lần, lần sau mở app là vào thẳng", "Thêm tài khoản", () => openAdder()];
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
  b.onclick = () => drawCurtain(dark);
  if (pictures.scene !== sceneOf()) showScene(sceneOf());
}

// The dark theme is a curtain: it falls over the light one, and is pulled up again.
function drawCurtain(dark) {
  const theme = dark ? "light" : "dark";
  const change = document.startViewTransition({
    update: async () => {
      await pictures[theme].decode().catch(() => {}); // now, or the cloth would stutter on its way
      await invoke("set_theme", { theme }).catch((e) => alert(e));
    },
    types: ["curtain", dark ? "rises" : "falls"],
  });
  change.ready.then(() => {
    const cloth = document.documentElement.animate({ clipPath: curtain(innerWidth, innerHeight) }, {
      duration: 1100,
      direction: dark ? "reverse" : "normal",
      fill: "both",
      pseudoElement: `::view-transition-${dark ? "old" : "new"}(root)`,
    });
    change.finished.then(() => cloth.cancel()); // or it would also cut the next curtain
  }, () => {}); // a second click ends the first curtain
}

// Both pictures of a newly chosen set are decoded before they are shown, or the window would be blank for a moment.
let pictures = {};
async function showScene(scene) {
  const first = !pictures.scene;
  const [light, dark] = ["light", "dark"].map((theme) => Object.assign(new Image(), { src: `images/${scene}-${theme}.webp` }));
  pictures = { scene, light, dark };
  const show = () => {
    const style = document.documentElement.style;
    style.setProperty("--day", `url("${light.src}")`);
    style.setProperty("--night", `url("${dark.src}")`);
    ["--day-tone", "--night-tone", "--day-veil", "--night-veil"].forEach((name, i) => style.setProperty(name, scenes[scene][i + 1]));
  };
  if (first) return show();
  await Promise.allSettled([light.decode(), dark.decode()]);
  if (pictures.scene === scene) document.startViewTransition(show); // else another one was chosen meanwhile
}

function update(next) {
  const moved = next.active !== data.active;
  if (data.page === "accounts" && next.page !== "accounts") editing = null;
  document.body.classList.toggle("covered", !data.page);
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
const showNews = (next) => {
  news = next;
  render();
};
window.__TAURI__.event.listen("news", (e) => showNews(e.payload));
invoke("state").then((first) => {
  update(first);
  invoke("news").then(showNews);
  checkReminders();
  setInterval(checkReminders, 10e3);
});
