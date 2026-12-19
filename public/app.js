const $ = (selector) => document.querySelector(selector);
const path = location.pathname;
const health = path === "/health";
const supplier = path.match(/^\/supplier([AB])/)?.[1];
const offers = !health && !supplier;
const endpoint = offers ? "/api/hotels" : path;
const form = $("#search");
const results = $("#results");
const params = new URLSearchParams(location.search);
const city = form.elements.city;
const min = form.elements.minPrice;
const max = form.elements.maxPrice;
let rows = [];
let current;

$(
  'nav a[href="' + (offers ? "/" : path) + '"] , .health[href="' + path + '"]',
)?.classList.add("active");
$("#label").textContent = health
  ? "Service monitor"
  : supplier
    ? "Hotel inventory"
    : "Hotel comparison";
$("h1").textContent = health
  ? "System health"
  : supplier
    ? "Supplier " + supplier
    : "Find the best stay";
document.title = $("h1").textContent + " · Staywise";
$("#description").textContent = health
  ? "Check availability across both suppliers."
  : supplier
    ? "Browse individual rates before comparison."
    : "Two suppliers. One lowest price for each hotel.";
$("[data-icon=pin]").innerHTML = icon(
  "M12 22S4 14 4 9a8 8 0 1 1 16 0c0 5-8 13-8 13ZM15 9a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
);
$("[data-icon=search]").innerHTML = icon(
  "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6",
);
function icon(d) {
  return (
    '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="' +
    d +
    '"/></svg>'
  );
}
form.hidden = health;
$("#refresh").hidden = !health;
$("#sort").hidden = health;
if (!offers)
  document.querySelectorAll(".price").forEach((el) => (el.hidden = true));
if (health) $(".hero").classList.add("monitor");
city.value = params.get("city")?.replace(/^delhi$/i, "Delhi") || "Delhi";
min.value = params.get("minPrice") || "";
max.value = params.get("maxPrice") || "";

function building(name) {
  const [sky, wall, shade] = {
    "Garden Inn": ["#bce3ec", "#fff0cf", "#bf7041"],
    Holtin: ["#f9d7b4", "#fff6df", "#ad5944"],
    Radison: ["#b8d6e7", "#e6eff3", "#47687d"],
    "Lake Palace": ["#e5d6ef", "#fff0c9", "#966b54"],
  }[name] || ["#aedce6", "#fff", "#698692"];
  const height = name === "Garden Inn" ? 23 : 12;
  let windows = "";
  for (let y = height + 5; y < 48; y += 10)
    for (let x = 26; x < 67; x += 10)
      windows +=
        '<rect x="' + x + '" y="' + y + '" width="5" height="7" rx="1"/>';
  return `<svg viewBox="0 0 96 66" aria-hidden="true">
    <rect width="96" height="66" fill="${sky}"/><circle cx="76" cy="15" r="9" fill="#fff5ce"/>
    <path fill="${shade}" d="M5 65V32h86v33M32 30V8h32v22"/>
    <path fill="${wall}" d="M20 64V${height}h56V64Z"/>
    <g fill="#305061">${windows}<path d="M41 63V50h14v13Z"/></g>
    <path fill="${shade}" d="M34 48h28v5H34Z"/>
    <path fill="#407863" d="M0 66V43Q15 24 21 51Q31 47 34 60H63Q65 47 75 48Q81 27 96 41V66Z"/>
    <path fill="#244e48" d="M0 66V55Q8 45 17 57L41 66M63 66Q79 49 96 55V66"/>
  </svg>`;
}
function element(tag, text, cls) {
  const el = document.createElement(tag);
  el.textContent = text;
  el.className = cls;
  return el;
}
function message(text) {
  results.replaceChildren(element("p", text, "message"));
}
function render() {
  if (!rows.length) return;
  const order = $("#sort").value;
  rows.sort((a, b) =>
    order === "name"
      ? a.name.localeCompare(b.name)
      : (a.price - b.price) * (order === "low" ? 1 : -1),
  );
  const head = element("div", "", "row head");
  const detail = supplier ? "Hotel ID" : "Supplier";
  for (const title of ["Hotel", detail, "Commission", "Price"])
    head.append(element("span", title, ""));
  results.replaceChildren(head);
  for (const row of rows) {
    const item = element("div", "", "row");
    const name = element("div", row.name, "hotel");
    name.insertAdjacentHTML("afterbegin", building(row.name));
    const commission = element("span", row.commissionPct + "%", "detail");
    commission.dataset.label = "Commission";
    const badge = element(
      "span",
      supplier ? row.hotelId : row.supplier,
      "tag " + ((supplier || row.supplier.at(-1)) === "B" ? "b" : ""),
    );
    item.append(
      name,
      badge,
      commission,
      element("span", "₹" + row.price.toLocaleString("en-IN"), "amount"),
    );
    results.append(item);
  }
}
async function load(update = false) {
  current?.abort();
  current = new AbortController();
  const signal = current.signal;
  const query = new URLSearchParams();
  if (!health) query.set("city", city.value.trim().toLowerCase());
  if (offers)
    for (const input of [min, max])
      if (input.value) query.set(input.name, input.value);
  if (update)
    history.replaceState(null, "", path + (health ? "" : "?" + query));
  $("#json").href =
    endpoint + "?" + new URLSearchParams([...query, ["format", "json"]]);
  $("#reset").hidden =
    health || (query.get("city") === "delhi" && query.size === 1);
  $("h2").textContent = health
    ? "Supplier status"
    : (offers ? "Best offers in " : "Inventory in ") + city.value.trim();
  $("#summary").textContent = "Checking availability…";
  rows = [];
  message("Loading…");
  const request = (url) =>
    fetch(url, { signal, headers: { Accept: "application/json" } });
  const status = request("/health")
    .then((r) => r.json())
    .then((data) => {
      if (!signal.aborted)
        $(".health i").className =
          data.supplierA === "up" && data.supplierB === "up" ? "up" : "down";
      return data;
    })
    .catch(() => {
      if (!signal.aborted) $(".health i").className = "down";
    });
  try {
    if (health) {
      const data = await status;
      if (signal.aborted) return;
      if (!data) throw Error();
      results.replaceChildren();
      for (const id of ["A", "B"]) {
        const up = data["supplier" + id] === "up";
        const line = element("div", "", "status");
        const link = element("a", "View inventory ↗", "");
        link.href = "/supplier" + id + "/hotels";
        line.append(
          element("i", "", up ? "up" : "down"),
          element("strong", "Supplier " + id, ""),
          element("span", up ? "Operational" : "Unavailable", ""),
          link,
        );
        results.append(line);
      }
      $("#summary").textContent =
        "Last checked at " + new Date().toLocaleTimeString();
      return;
    }
    const response = await request(endpoint + "?" + query);
    if (!response.ok) throw Error();
    const data = await response.json();
    if (signal.aborted) return;
    rows = data;
    $("#summary").textContent =
      rows.length +
      " hotel" +
      (rows.length === 1 ? "" : "s") +
      (offers ? " · Lowest price per hotel" : " · Supplier " + supplier);
    if (!rows.length)
      message("No hotels found. Try Delhi or clear your filters.");
    else render();
  } catch {
    if (signal.aborted) return;
    $("#summary").textContent = "Unable to load results";
    message("Check supplier health and try again.");
  }
}
form.onsubmit = (event) => {
  event.preventDefault();
  city.setCustomValidity(city.value.trim() ? "" : "Enter a city.");
  max.setCustomValidity(
    min.value && max.value && +min.value > +max.value
      ? "Enter a maximum at least as high as the minimum."
      : "",
  );
  if (form.reportValidity()) load(true);
};
form.oninput = () => {
  city.setCustomValidity("");
  max.setCustomValidity("");
};
$("#reset").onclick = () => {
  form.reset();
  form.oninput();
  load(true);
};
$("#refresh").onclick = () => load();
$("#sort").onchange = render;
load();
