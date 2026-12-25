// The home page: clock, weather, lunar calendar and to-do list. Uses the helpers of main.js.
const $ = (selector) => document.querySelector(selector);
const X = '<svg class="line" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const BELL = `<svg class="line" viewBox="0 0 24 24" aria-hidden="true">${$("#bell svg").innerHTML}</svg>`;
const FRESH = 15 * 60e3; // the weather service has new numbers every 15 minutes
let monthsAhead = 0; // the month shown in the calendar, counted from this one
let weather = null; // { place, at, current, daily }
let loading = false;
let failed = false;
let searches = 0;
let changing = null; // id of the to-do item in the form
let news = []; // newest first
let timer;

// WMO weather codes: [text, drawing, sky]
function describe(code) {
  if (code === 0) return ["Trời quang", "clear", "clear"];
  if (code === 1) return ["Ít mây", "partly", "clear"];
  if (code === 2) return ["Mây rải rác", "partly", "clear"];
  if (code === 3) return ["Nhiều mây", "cloud", "grey"];
  if (code <= 48) return ["Sương mù", "fog", "grey"];
  if (code <= 55) return ["Mưa phùn", "rain", "rain"];
  if ([56, 57, 66, 67].includes(code)) return ["Mưa băng giá", "rain", "rain"];
  if (code <= 65) return [{ 61: "Mưa nhỏ", 63: "Mưa vừa", 65: "Mưa to" }[code] ?? "Mưa", "rain", "rain"];
  if (code <= 77) return ["Tuyết rơi", "snow", "grey"];
  if (code <= 82) return ["Mưa rào", "rain", "rain"];
  if (code <= 86) return ["Mưa tuyết", "snow", "grey"];
  return [code === 95 ? "Dông" : "Dông, mưa đá", "storm", "rain"];
}

function draw(kind, night) {
  const cloud = '<path d="M17 50a11 11 0 0 1-1-21.900 15 15 0 0 1 28.800-3.600A12.800 12.800 0 0 1 47 50z" fill="url(#cloud)"/>';
  const light = night
    ? '<path d="M39 9a20 20 0 1 0 17 29A17 17 0 0 1 39 9z" fill="url(#moon)"/>'
    : '<circle cx="35" cy="29" r="17" fill="url(#sun)"/>';
  const small = `<g transform="translate(25 -2) scale(.72)">${light}</g>`;
  const drops = '<path d="M22 49l-3 8M33 49l-3 8M44 49l-3 8" class="drops" stroke-width="3.500" stroke-linecap="round"/>';
  const up = `<g transform="translate(0 -6)">${cloud}</g>`;
  const parts = {
    clear: light,
    partly: small + cloud,
    cloud,
    fog: `${up}<path d="M14 51h34M20 58h26" class="mist" stroke-width="3.500" stroke-linecap="round"/>`,
    rain: up + drops,
    snow: `${up}<path d="M21 52v.01M32 57v.01M43 52v.01" class="mist" stroke-width="6" stroke-linecap="round"/>`,
    storm: `${up}<path d="M34 39l-8 12h7l-3 10 11-14h-7l4-8z" fill="url(#sun)"/>`,
  };
  return `<svg viewBox="0 0 64 64" aria-hidden="true">${parts[kind]}</svg>`;
}

// The lit part of the moon: its outer edge, and back along the edge of the shadow.
function moon(day) {
  const age = (day - 1) / 29.53;
  const growing = age < 0.5;
  const most = age > 0.25 && age < 0.75; // more than half of it is lit
  const width = Math.abs(Math.cos(2 * Math.PI * age)) * 45;
  return `M50 5A45 45 0 0 ${+growing} 50 95A${width} 45 0 0 ${+(growing === most)} 50 5`;
}

const placeOf = (city) => city && `${city.latitude},${city.longitude}`;

async function loadWeather() {
  const place = placeOf(data.city);
  if (!place || loading) return;
  // performance.now: the age stays right when the clock of the PC is changed.
  if (weather?.place === place && performance.now() - weather.at < FRESH) return;
  loading = true;
  try {
    const query = new URLSearchParams({
      latitude: data.city.latitude,
      longitude: data.city.longitude,
      current: "temperature_2m,apparent_temperature,relative_humidity_2m,is_day,weather_code,wind_speed_10m",
      daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
      timezone: "auto",
      forecast_days: 6,
    });
    const answer = await fetch(`https://api.open-meteo.com/v1/forecast?${query}`, { signal: AbortSignal.timeout(10e3) });
    if (!answer.ok) throw new Error(answer.status);
    const { current, daily } = await answer.json();
    weather = { place, at: performance.now(), current, daily };
    failed = false;
  } catch {
    failed = true; // the clock tries again every minute
  }
  loading = false;
  renderWeather();
  if (placeOf(data.city) !== place) loadWeather(); // another city was chosen meanwhile
}

function renderWeather() {
  const { city } = data;
  const known = weather && weather.place === placeOf(city) ? weather : null;
  $("#choose").hidden = !!city;
  $("#outside").hidden = $("#art").hidden = !city;
  $("#forecast").hidden = !known;
  const box = $("#weather");
  const hour = new Date().getHours();
  box.className = hour >= 6 && hour < 18 ? "clear" : "clear night";
  $("#art").innerHTML = draw("clear", hour < 6 || hour >= 18);
  $("#source").textContent = "";
  if (!city) return;
  $("#city span").textContent = city.name;
  $("#retry").hidden = !failed;
  if (!known) {
    $("#degrees").textContent = "–";
    $("#condition").textContent = failed ? "Chưa lấy được thời tiết" : "Đang lấy thời tiết";
    $("#feels").textContent = failed ? "Kiểm tra mạng rồi thử lại" : "";
    return;
  }
  const { current: now, daily } = known;
  const round = (n) => Math.round(n) || 0; // no "-0"
  const [text, kind, sky] = describe(now.weather_code);
  box.className = now.is_day ? sky : `${sky} night`;
  $("#art").innerHTML = draw(kind, !now.is_day);
  $("#degrees").textContent = `${round(now.temperature_2m)}°`;
  $("#condition").textContent = text;
  $("#feels").textContent = `Cảm giác như ${round(now.apparent_temperature)}°, độ ẩm ${round(now.relative_humidity_2m)}%, gió ${round(now.wind_speed_10m)} km/h`;
  $("#source").textContent = `${failed ? "Mất mạng, số liệu cũ" : "Open-Meteo"} lúc ${now.time.slice(11, 16)}`;
  $("#forecast").replaceChildren(...daily.time.map((date, i) => {
    const [text, kind] = describe(daily.weather_code[i]);
    const day = new Date(`${date}T12:00`).getDay();
    const picture = element("span", "");
    picture.innerHTML = draw(kind);
    const rain = daily.precipitation_probability_max[i];
    const item = element("li", "",
      element("b", "", i ? (day ? `Thứ ${day + 1}` : "Chủ nhật") : "Hôm nay"),
      picture,
      element("span", "", `${round(daily.temperature_2m_max[i])}° `, element("small", "", `${round(daily.temperature_2m_min[i])}°`)),
      element("small", "", rain == null ? "" : `Mưa ${rain}%`));
    item.title = text;
    return item;
  }));
}

function pickCity() {
  $("#place input").value = "";
  $("#found").replaceChildren();
  $("#place").showModal();
  $("#place input").focus();
}

async function searchCity() {
  const mine = ++searches; // an older, slower answer must not replace a newer one
  const name = $("#place input").value.trim();
  const show = (...nodes) => mine === searches && $("#found").replaceChildren(...nodes);
  if (name.length < 2) return show();
  await new Promise((done) => setTimeout(done, 300)); // wait until the user stops typing
  if (mine !== searches) return;
  try {
    const query = new URLSearchParams({ name, count: 4, language: "vi" });
    const answer = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${query}`, { signal: AbortSignal.timeout(10e3) });
    if (!answer.ok) throw new Error(answer.status);
    const { results = [] } = await answer.json();
    if (!results.length) return show(element("p", "", "Không tìm thấy nơi này"));
    show(...results.map(({ name, admin1, country, latitude, longitude }) => {
      const area = [admin1, country].filter((part) => part && part !== name).join(", ");
      const choice = button([element("b", "", name), element("small", "", area)], () => {
        invoke("set_city", { city: { name, latitude, longitude } }).then(() => $("#place").close(), (e) => alert(e));
      });
      choice.type = "button"; // a submit button would choose the first city, see onsubmit
      return choice;
    }));
  } catch {
    show(element("p", "", "Không tìm được, kiểm tra mạng rồi thử lại"));
  }
}

function renderClock() {
  const now = new Date();
  $("#time").textContent = now.toLocaleTimeString("vi", { hour: "2-digit", minute: "2-digit" });
  $("#date").textContent = now.toLocaleDateString("vi", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const l = lunar(now.getFullYear(), now.getMonth() + 1, now.getDate());
  $("#lunar-day").textContent = l.day;
  $("#lunar-month").textContent = `Tháng ${l.month}${l.leap ? " nhuận" : ""}, năm ${l.name}`;
  $("#lunar path").setAttribute("d", moon(l.day));

  const first = new Date(now.getFullYear(), now.getMonth() + monthsAhead, 1);
  const [year, month] = [first.getFullYear(), first.getMonth()];
  $("#month").textContent = `Tháng ${month + 1}, ${year}`;
  $("#today").hidden = !monthsAhead;
  const blank = (first.getDay() + 6) % 7; // weeks start on Monday
  const days = new Date(year, month + 1, 0).getDate();
  $("#days").replaceChildren(
    ...["T2", "T3", "T4", "T5", "T6", "T7", "CN"].map((name) => element("small", "", name)),
    ...Array.from({ length: blank }, () => element("span", "")),
    ...Array.from({ length: days }, (_, i) => {
      const l = lunar(year, month + 1, i + 1);
      const today = !monthsAhead && i + 1 === now.getDate();
      return element("span", today ? "today" : "", `${i + 1}`, element("small", "", l.day === 1 || !i ? `${l.day}/${l.month}` : `${l.day}`));
    }));
}

function saveTasks(tasks) {
  data.tasks = tasks; // at once, or a second quick change would start from the old list
  renderTasks();
  invoke("set_tasks", { tasks }).catch((e) => alert(e));
}

function renderTasks() {
  const { tasks } = data;
  const left = tasks.filter((t) => !t.done).length;
  $("#left-to-do").textContent = !tasks.length ? "" : left ? `Còn ${left}` : "Xong hết";
  if (changing && !tasks.some((t) => t.id === changing)) editTask(null);
  fill($("#tasks ul"), tasks.map((task) => {
    const change = () => saveTasks(data.tasks.map((t) => (t.id === task.id ? { ...t, done: !t.done } : t)));
    const tick = button([], change, "tick");
    tick.innerHTML = '<svg class="line" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12.500l4 4 8-9"/></svg>';
    tick.setAttribute("role", "checkbox");
    tick.ariaChecked = task.done;
    tick.ariaLabel = task.text;
    const remove = iconButton(X, "Xoá", () => saveTasks(data.tasks.filter((t) => t.id !== task.id)));
    const edit = iconButton(BELL, "Sửa và đặt giờ nhắc", () => editTask(task));
    const text = element("p", "", task.text);
    const when = reminderText(task, new Date());
    if (when) text.append(element("small", task.rung ? "rung" : "", when));
    const item = element("li", "", tick, text, edit, remove);
    item.dataset.key = task.id;
    return item;
  }));
}

// Puts an item into the form above the list; null empties the form for a new one.
function editTask(task) {
  changing = task?.id ?? null;
  $("#tasks .field").value = task?.text ?? "";
  $("#tasks [role=alert]").textContent = "";
  $("#tasks .add path").setAttribute("d", task ? "M6 12.500l4 4 8-9" : "M12 5v14M5 12h14");
  openWhen(!!task, task);
  if (task) $("#tasks .field").focus();
}

// Starts at the item's own time, or at the next full hour.
function openWhen(open, task) {
  $("#when").hidden = !open;
  $("#bell").ariaPressed = open;
  if (!open) return;
  const next = new Date(Date.now() + 36e5);
  const at = (!task?.rung && task?.at) || `${stamp(next).slice(0, 14)}00`;
  const { day, month } = task?.lunar ?? { day: lunarOf(next).day, month: null };
  $("#repeat").value = !task?.lunar ? "once" : month ? "year" : "month";
  $("#on-date").value = at.slice(0, 10);
  $("#on-time").value = at.slice(11);
  $("#on-day").value = day;
  $("#on-month").value = month ?? lunarOf(next).month;
  showWhen();
}

function showWhen() {
  const kind = $("#repeat").value;
  $("#on-date").hidden = kind !== "once";
  $("#on-day").hidden = kind === "once";
  $("#on-month").hidden = kind !== "year";
}

// What the form says about reminding, or a text about what is wrong.
function readWhen(now) {
  if ($("#when").hidden) return { at: null, lunar: null, rung: false };
  const [kind, date, time] = [$("#repeat").value, $("#on-date").value, $("#on-time").value];
  if (!time || (kind === "once" && !date)) return "Chọn đủ ngày và giờ nhắc";
  if (kind === "once") return new Date(`${date}T${time}`) > now ? { at: `${date}T${time}`, lunar: null, rung: false } : "Giờ nhắc này đã qua";
  const lunar = { day: +$("#on-day").value, month: kind === "year" ? +$("#on-month").value : null };
  return { at: nextLunar(lunar, time, now), lunar, rung: false };
}

// Runs all the time, also while the window is hidden or another page is open.
function checkReminders() {
  const now = new Date();
  const { due, tasks } = ring(data.tasks, now);
  if (!due.length) return;
  saveTasks(tasks); // first, or a failing notification would come again and again
  for (const task of due) invoke("remind", { text: task.text, when: `Đã hẹn: ${whenText(task.at, now)}` }).catch((e) => alert(e));
}

function newsTime(at) {
  const [now, then] = [new Date(), new Date(at)];
  const minutes = Math.floor((now - then) / 6e4);
  if (minutes < 1) return "Vừa xong";
  if (minutes < 60) return `${minutes} phút`;
  return now.toDateString() === then.toDateString()
    ? then.toLocaleTimeString("vi", { hour: "2-digit", minute: "2-digit" })
    : `${then.getDate()}/${then.getMonth() + 1}`;
}

function renderNews() {
  const known = news.flatMap((n) => { const a = data.accounts.find((a) => a.id === n.id); return a ? [[n, a]] : []; });
  $("#nothing").hidden = !!known.length;
  $("#seen").hidden = !known.length;
  const { quiet } = data;
  const now = new Date().getHours() * 60 + new Date().getMinutes();
  const hush = quiet && (quiet.from <= quiet.to ? now >= quiet.from && now < quiet.to : now >= quiet.from || now < quiet.to);
  $("#hush").hidden = !hush;
  if (hush) $("#hush").textContent = `Đang không làm phiền đến ${clock(quiet.to)}`;
  fill($("#news ul"), known.map(([n, a]) => {
    const text = element("span", "words",
      element("b", "", n.title || a.name), element("time", "", newsTime(n.at)),
      element("small", "", n.count > 1 ? `${n.count} tin. ${n.body}` : n.body));
    const open = button([tile(a), text], () => invoke("open_news", { id: n.id, key: n.key }).catch((e) => alert(e)), "entry");
    open.title = `Mở ${a.name}`;
    const item = element("li", "", open);
    item.dataset.key = `${n.id} ${n.title}`;
    return item;
  }));
}

function renderHome() {
  clearTimeout(timer);
  $("#home").hidden = data.page !== "home";
  if (data.page !== "home") {
    monthsAhead = 0;
    return;
  }
  renderClock();
  renderTasks();
  renderNews();
  renderWeather();
  loadWeather();
  timer = setTimeout(renderHome, 60e3 - Date.now() % 60e3); // when the minute changes
}

const turn = (to) => { monthsAhead = to; renderClock(); };
$("#before").onclick = () => turn(monthsAhead - 1);
$("#after").onclick = () => turn(monthsAhead + 1);
$("#today").onclick = () => turn(0);
$("#city").onclick = $("#choose").onclick = pickCity;
$("#retry").onclick = loadWeather;
$("#place input").oninput = searchCity;
$("#place .close").onclick = () => $("#place").close();
$("#place").onclick = (e) => { if (e.target === $("#place")) $("#place").close(); }; // beside the dialog
$("#place").onclose = () => { searches++; }; // an answer on its way must not show next time
$("#place form").onsubmit = (e) => { e.preventDefault(); $("#found button")?.click(); };
$("#tasks form").onsubmit = (e) => {
  e.preventDefault();
  const text = $("#tasks .field").value.trim();
  if (!text) return;
  const when = readWhen(new Date());
  if (typeof when === "string") {
    $("#tasks [role=alert]").textContent = when;
    return;
  }
  const id = changing;
  editTask(null);
  saveTasks(id
    ? data.tasks.map((t) => (t.id === id ? { ...t, text, ...when } : t))
    : [{ id: crypto.randomUUID(), text, done: false, ...when }, ...data.tasks]);
};
$("#tasks form").onkeydown = (e) => { if (e.key === "Escape") editTask(null); };
$("#bell").onclick = () => openWhen($("#when").hidden, data.tasks.find((t) => t.id === changing));
$("#repeat").onchange = showWhen;
$("#on-day").append(...Array.from({ length: 30 }, (_, i) => new Option(lunarDay(i + 1), i + 1)));
$("#on-month").append(...Array.from({ length: 12 }, (_, i) => new Option(`tháng ${i + 1}`, i + 1)));
$("#seen").onclick = () => invoke("clear_news").catch((e) => alert(e));
editTask(null);
