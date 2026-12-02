/* Job Workflow UI — single-page app over the local Python server (ui/server.py). No build step. */
"use strict";

/* ================================================================ utilities */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const fileUrl = (path, download) => `/api/file?path=${encodeURIComponent(path)}${download ? "&download=1" : ""}`;
const ICON = {
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M7 5l12 7-12 7z"/></svg>',
  stop: '<svg viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="1"/></svg>',
  ext: '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/></svg>',
  down: '<svg viewBox="0 0 24 24"><path d="M12 4v12M6 11l6 6 6-6M4 20h16"/></svg>',
  folder: '<svg viewBox="0 0 24 24"><path d="M3 6h7l2 2h9v11H3z"/></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  save: '<svg viewBox="0 0 24 24"><path d="M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M5 12l5 5 9-10"/></svg>',
  refresh: '<svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/></svg>',
  inbox: '<svg viewBox="0 0 24 24"><path d="M4 13l3-8h10l3 8v6H4zM4 13h5l1 2h4l1-2h5"/></svg>',
};

async function api(url, opts = {}) {
  const init = { headers: {} };
  if (opts.body !== undefined) {
    init.method = "POST";
    init.headers["Content-Type"] = "application/json";
    init.headers["X-JobFit-UI"] = "1";
    init.body = JSON.stringify(opts.body);
  }
  const res = await fetch(url, init);
  let data = null;
  try { data = await res.json(); } catch { /* not JSON */ }
  if (!res.ok && !opts.allowError) throw new Error((data && (data.error || data.message)) || `${res.status} ${res.statusText}`);
  return opts.allowError ? { status: res.status, data } : data;
}

function toast(msg, kind = "", ms = 4200) {
  const el = document.createElement("div");
  el.className = `toast ${kind}`;
  el.textContent = msg;
  $("#toasts").append(el);
  setTimeout(() => el.remove(), ms);
}

async function copyText(text, btn) {
  try { await navigator.clipboard.writeText(text); }
  catch { const ta = Object.assign(document.createElement("textarea"), { value: text }); document.body.append(ta); ta.select(); document.execCommand("copy"); ta.remove(); }
  if (btn) { const o = btn.textContent; btn.textContent = "Copied"; setTimeout(() => (btn.textContent = o), 1200); }
}

function fmtDate(iso) {
  if (!iso) return "";
  const d = new Date(iso.length === 10 ? iso + "T00:00:00" : iso);
  return isNaN(d) ? iso : d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}
const monthLabel = (ym) => new Date(ym + "-01T00:00:00").toLocaleDateString(undefined, { year: "numeric", month: "long" });

function bandClass(band) {
  const b = (band || "").toLowerCase();
  if (b.startsWith("strong")) return "strong";
  if (b.startsWith("good")) return "good";
  if (b.startsWith("moderate")) return "moderate";
  if (b) return "weak";
  return "na";
}
function scorePill(a) {
  if (a.score == null) return `<span class="pill na">${a.reviewed ? "—" : "n/a"}</span>`;
  if (a.evaluable === false) return `<span class="pill na" title="Not evaluable">Not evaluable</span>`;
  return `<span class="pill ${bandClass(a.band)}" title="${esc(a.band)}">${Math.round(a.score)}%</span>`;
}
function docIcons(a) {
  return `<span class="doc-icons">
    <span class="${a.has_resume ? "on" : ""}" title="Tailored resume">CV</span>
    <span class="${a.has_kit ? "on" : ""}" title="Application kit">KIT</span>
    <span class="${a.prep ? "on" : ""}" title="Interview prep">PREP</span>
    <span class="${a.guide ? "on" : ""}" title="Learning guide">GUIDE</span></span>`;
}

/* ================================================================ markdown */
function slugify(s, used) {
  let base = s.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-") || "section";
  let id = base, i = 2;
  while (used.has(id)) id = `${base}-${i++}`;
  used.add(id);
  return id;
}
function resolvePath(base, href) {
  try { return decodeURIComponent(new URL(href, "http://x/" + base).pathname.slice(1)); } catch { return href; }
}

/** Render Markdown into `el`; returns the headings [{id, text, level}]. */
function renderMd(el, text, { basePath = "", idPrefix = "" } = {}) {
  el.classList.add("md");
  el.innerHTML = DOMPurify.sanitize(marked.parse(text || "", { gfm: true }), { ADD_ATTR: ["target"] });
  const used = new Set();
  const heads = $$("h1, h2, h3, h4", el).map((h) => {
    h.id = idPrefix + slugify(h.textContent, used);
    return { id: h.id, text: h.textContent, level: +h.tagName[1] };
  });
  $$("pre", el).forEach((pre) => {
    const b = Object.assign(document.createElement("button"), { className: "copy-btn", textContent: "Copy", type: "button" });
    b.onclick = () => copyText(pre.innerText.replace(/\nCopy$/, ""), b);
    pre.append(b);
  });
  $$("a[href]", el).forEach((a) => {
    const href = a.getAttribute("href");
    if (/^(https?:|mailto:)/i.test(href)) { a.target = "_blank"; a.rel = "noopener"; return; }
    if (href.startsWith("#")) {
      a.onclick = (e) => { e.preventDefault(); const t = document.getElementById(idPrefix + decodeURIComponent(href.slice(1))); t && t.scrollIntoView({ behavior: "smooth" }); };
      return;
    }
    const target = resolvePath(basePath, href.split("#")[0]);
    const doc = (store.docs?.sources || []).find((s) => s.path === target);
    if (doc) a.href = `#/docs?doc=${doc.id}`;
    else { a.href = fileUrl(target); a.target = "_blank"; a.rel = "noopener"; }
  });
  // highlight the [add: …] / [research: …] blanks left for the user to fill in
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const hits = [];
  while (walker.nextNode()) if (/\[(add|research):[^\]]*\]/i.test(walker.currentNode.nodeValue) && !walker.currentNode.parentElement.closest("code,pre")) hits.push(walker.currentNode);
  hits.forEach((node) => {
    const span = document.createElement("span");
    span.innerHTML = esc(node.nodeValue).replace(/\[(add|research):[^\]]*\]/gi, (m) => `<mark class="blank">${m}</mark>`);
    node.replaceWith(...span.childNodes);
  });
  return heads;
}

function tocHtml(heads, { title = "On this page", minLevel = 2, maxLevel = 3 } = {}) {
  const items = heads.filter((h) => h.level >= minLevel && h.level <= maxLevel);
  if (items.length < 2) return "";
  return `<div class="toc-title">${esc(title)}</div>` + items.map((h) => `<a href="#" data-target="${esc(h.id)}" class="l${h.level}">${esc(h.text)}</a>`).join("");
}
function wireToc(toc, scroller) {
  $$("a[data-target]", toc).forEach((a) => (a.onclick = (e) => { e.preventDefault(); document.getElementById(a.dataset.target)?.scrollIntoView({ behavior: "smooth" }); }));
  const links = $$("a[data-target]", toc);
  if (!links.length) return;
  const obs = new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      if (en.isIntersecting) { links.forEach((l) => l.classList.toggle("active", l.dataset.target === en.target.id)); }
    });
  }, { root: scroller, rootMargin: "0px 0px -75% 0px" });
  links.forEach((l) => { const t = document.getElementById(l.dataset.target); t && obs.observe(t); });
}

/* ================================================================ store */
const store = { apps: null, overview: null, docs: null, filters: {} };

async function loadOverview(force = false) {
  if (store.overview && !force) return store.overview;
  store.overview = await api("/api/overview");
  store.apps = store.overview.applications;
  updateNav();
  return store.overview;
}
function updateNav() {
  const apps = store.apps || [];
  $("#nav-apps").textContent = apps.filter((a) => a.reviewed).length || "";
  $("#nav-prep").textContent = apps.filter((a) => a.prep).length || "";
  $("#nav-guides").textContent = apps.filter((a) => a.guide).length || "";
  const st = store.overview?.status || [];
  const bad = st.filter((c) => !c.ok && c.level === "error").length, warn = st.filter((c) => !c.ok && c.level === "warn").length;
  $("#sidebar-foot").innerHTML = st.length ? `<a href="#/docs?section=setup" style="color:inherit;text-decoration:none">
    <span class="dot ${bad ? "error" : warn ? "warn" : "ok"}"></span>${bad ? `${bad} setup problem${bad > 1 ? "s" : ""}` : warn ? `${warn} optional item${warn > 1 ? "s" : ""} not set up` : "Setup complete"}</a>
    <button class="btn sm ghost" id="quit" style="display:block;margin-top:6px;padding-left:0;color:var(--faint)">Stop the UI</button>` : "";
  $("#quit") && ($("#quit").onclick = quitUi);
}

async function quitUi() {
  if (!confirm("Stop the UI? It closes in the background; open it again any time from the Job Workflow shortcut.")) return;
  try { await api("/api/shutdown", { body: {} }); }
  catch (e) { toast(e.message, "bad"); return; }
  document.body.innerHTML = `<div class="empty" style="margin-top:20vh"><strong>The UI is stopped</strong>You can close this tab. Open it again from the “Job Workflow” shortcut on your desktop or Start menu.</div>`;
}

/* ================================================================ runs (real skills via Claude Code) */
const Run = {
  job: null, events: [], es: null, listeners: new Set(),
  get running() { return this.job?.status === "running"; },
  async start(action, input = "", confirmReplace = false) {
    const job = await api("/api/run", { body: { action, input, confirm_replace: confirmReplace } });
    this.attach(job);
    return job;
  },
  attach(job) {
    this.es?.close();
    this.job = job; this.events = []; this.live = job.status === "running";
    this.notify({ t: "reset" });
    this.es = new EventSource(`/api/job/stream?id=${job.id}&from=0`);
    this.es.onmessage = (m) => {
      const ev = JSON.parse(m.data);
      if (ev.seq < this.events.length) return;           // replay after a reconnect
      this.events.push(ev);
      // a review folder is written each time `jobfit build` reports STATUS: done: show it right away
      if (this.live && ev.t === "tool_result" && /STATUS: done/.test(ev.text || "")) pageDashboard.refresh?.();
      if (ev.t === "end") {
        this.es.close(); this.job.status = ev.status;
        if (!this.live) { this.notify(ev); return; }
        if (pageDashboard.refresh) pageDashboard.refresh();
        else loadOverview(true).then(() => { if (["applications", "interview-prep", "learning-guides"].includes(currentRoute())) route(); });
        if (ev.status === "done") toast("Run finished.", "good");
        else if (ev.status === "failed") toast("The run ended with an error. See the log.", "bad");
      }
      this.notify(ev);
    };
    this.es.onerror = () => { if (this.job?.status !== "running") this.es.close(); };
  },
  async stop() { if (this.job) await api("/api/stop", { body: { id: this.job.id } }); },
  notify(ev) { this.listeners.forEach((fn) => fn(ev)); updateRunChip(); },
};
function updateRunChip() {
  const chip = $("#run-chip");
  if (!Run.job) { chip.hidden = true; return; }
  chip.hidden = false;
  const s = Run.job.status;
  chip.innerHTML = `<span class="dot ${s === "running" ? "run" : s === "done" ? "ok" : "error"}"></span><span>${s === "running" ? "Running" : s === "done" ? "Finished" : s === "stopped" ? "Stopped" : "Failed"}: ${esc(Run.job.title)}</span>`;
  chip.onclick = () => (location.hash = "#/dashboard");
}

async function startRun(action, input = "", confirmReplace = false) {
  try {
    await Run.start(action, input, confirmReplace);
    if (currentRoute() !== "dashboard") location.hash = "#/dashboard";
    setTimeout(() => $("#console")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    return true;
  } catch (e) { toast(e.message, "bad", 7000); return false; }
}

/** Live log of the current/last run. */
function mountConsole(host) {
  host.innerHTML = `<div class="console" id="console">
      <div class="console-head"><span class="dot" id="c-dot"></span><span class="title" id="c-title">No run yet</span><span class="spacer"></span>
        <span class="faint" id="c-meta"></span>
        <button class="btn sm danger" id="c-stop" hidden>${ICON.stop}Stop</button></div>
      <div class="console-body" id="c-body"><div class="empty"><strong>Nothing running</strong>Runs started from this app appear here with live progress.</div></div></div>`;
  const body = $("#c-body", host);
  const toolEls = new Map();
  let todoEl = null;
  const head = () => {
    const j = Run.job; if (!j) return;
    $("#c-title", host).textContent = j.title;
    $("#c-dot", host).className = `dot ${j.status === "running" ? "run" : j.status === "done" ? "ok" : "error"}`;
    $("#c-stop", host).hidden = j.status !== "running";
    $("#c-meta", host).textContent = j.status === "running" ? "running…" : j.status;
  };
  $("#c-stop", host).onclick = async () => { if (confirm("Stop this run? Anything half-written stays in inbox/ and can be finished later.")) { await Run.stop(); toast("Stopping…"); } };
  const add = (ev) => {
    if (ev.t === "reset") { body.innerHTML = ""; toolEls.clear(); todoEl = null; head(); return; }
    const stick = body.scrollHeight - body.scrollTop - body.clientHeight < 40;
    const row = document.createElement("div");
    switch (ev.t) {
      case "start":
        row.className = "ev info";
        row.innerHTML = `<span class="ico">$</span><div class="body"><code>${esc(ev.command)}</code>${(ev.notes || []).map((n) => `<div class="note warn" style="margin-top:6px">${esc(n)}</div>`).join("")}</div>`;
        break;
      case "info": row.className = "ev info"; row.innerHTML = `<span class="ico">i</span><div class="body">${esc(ev.text)}</div>`; break;
      case "text": {
        row.className = "ev text"; row.innerHTML = `<span class="ico">✦</span><div class="body"></div>`;
        renderMd($(".body", row), ev.text);
        break;
      }
      case "tool": {
        if (ev.name === "TodoWrite" && ev.todos) {
          const html = `<ul class="todos">${ev.todos.map((t) => `<li class="${esc(t.status)}">${esc(t.content)}</li>`).join("")}</ul>`;
          if (todoEl) { $(".body", todoEl).innerHTML = `<span class="name">Plan</span>${html}`; return; }
          row.className = "ev tool"; row.innerHTML = `<span class="ico">☰</span><div class="body"><span class="name">Plan</span>${html}</div>`;
          todoEl = row; break;
        }
        row.className = "ev tool";
        row.innerHTML = `<span class="ico">▸</span><div class="body"><span class="name">${esc(ev.name)}</span>${esc(ev.label)}<span class="res"></span></div>`;
        toolEls.set(ev.id, row);
        break;
      }
      case "tool_result": {
        const t = toolEls.get(ev.id);
        if (t && ev.text && !$(".todos", t)) {
          $(".res", t).innerHTML = `<details${ev.is_error ? " open" : ""}><summary>${ev.is_error ? "error" : "output"} (${ev.text.split("\n").length} lines)</summary><pre>${esc(ev.text)}</pre></details>`;
          if (ev.is_error) $(".ico", t).style.color = "var(--bad)";
        }
        return;
      }
      case "stderr": row.className = "ev stderr"; row.innerHTML = `<span class="ico">!</span><div class="body">${esc(ev.text)}</div>`; break;
      case "error": row.className = "ev err"; row.innerHTML = `<span class="ico">✕</span><div class="body">${esc(ev.text)}</div>`; break;
      case "result": {
        row.className = `ev result${ev.is_error ? " bad" : ""}`;
        const meta = [ev.duration_ms ? `${Math.round(ev.duration_ms / 1000)} s` : "", ev.turns ? `${ev.turns} turns` : "", ev.cost != null ? `$${ev.cost.toFixed(2)} (plan usage)` : ""].filter(Boolean).join(" · ");
        row.innerHTML = `<span class="ico">${ev.is_error ? "✕" : "✓"}</span><div class="body"><div class="res-md"></div><div class="faint" style="font-size:12px;margin-top:6px">${esc(meta)}</div>
          ${ev.denied?.length ? `<div class="note warn" style="margin-top:8px">Blocked tool requests (not pre-approved for unattended runs): ${esc([...new Set(ev.denied)].join(", "))}. Run the skill in Claude Code if it needs them.</div>` : ""}</div>`;
        renderMd($(".res-md", row), ev.text || "(no summary)");
        break;
      }
      case "outputs": {
        if (!ev.apps.length && !ev.prep.length && !ev.guides.length) {
          row.className = "ev info"; row.innerHTML = `<span class="ico">i</span><div class="body">No new files in applications/.${ev.inbox?.length ? ` ${ev.inbox.length} posting(s) still waiting in inbox/.` : ""}</div>`;
          break;
        }
        row.className = "ev outputs";
        const parts = [];
        if (ev.apps.length) parts.push(`<div style="font-weight:600">New reviews (${ev.apps.length})</div><div class="new-apps">${ev.apps.map((a) => `<a class="new-app" href="#/applications?open=${encodeURIComponent(a.folder)}">${scorePill(a)}<span style="flex:1"><b>${esc(a.title)}</b> <span class="muted">· ${esc(a.company)}</span></span><span class="faint">${esc(a.decision || "")}</span>${a.has_resume ? '<span class="pill good">resume</span>' : ""}</a>`).join("")}</div>`);
        if (ev.prep.length) parts.push(`<div style="font-weight:600;margin-top:8px">New interview prep</div>${ev.prep.map((f) => `<a class="new-app" href="#/applications?open=${encodeURIComponent(f)}&tab=interview-prep">${esc(f)}</a>`).join("")}`);
        if (ev.guides.length) parts.push(`<div style="font-weight:600;margin-top:8px">New learning guides</div>${ev.guides.map((f) => `<a class="new-app" href="#/applications?open=${encodeURIComponent(f)}&tab=learning-guide">${esc(f)}</a>`).join("")}`);
        row.innerHTML = `<span class="ico"></span><div class="body">${parts.join("")}</div>`;
        break;
      }
      case "end": head(); return;
      default: return;
    }
    body.append(row);
    if (stick) body.scrollTop = body.scrollHeight;
  };
  if (Run.job) { body.innerHTML = ""; Run.events.forEach(add); head(); }
  Run.listeners.add(add);
  return () => Run.listeners.delete(add);
}

/* ================================================================ router */
let cleanup = [];
const currentRoute = () => (location.hash.replace(/^#\/?/, "").split("?")[0] || "dashboard");
const routeParams = () => new URLSearchParams(location.hash.split("?")[1] || "");
const ROUTES = {};   // filled in at boot, once every page function exists
let lastRoute = null;

async function route() {
  const name = ROUTES[currentRoute()] ? currentRoute() : "dashboard";
  if (lastRoute === "master" && name !== "master" && Master.dirty && !confirm("You have unsaved changes in the master file. Leave without saving?")) {
    history.replaceState(null, "", "#/master"); return;
  }
  const sameRoute = name === lastRoute;
  lastRoute = name;
  $$("#nav a").forEach((a) => a.classList.toggle("active", a.dataset.route === name));
  if (sameRoute && name !== "dashboard" && name !== "master" && $("#view").dataset.route === name) {
    // only the query changed (e.g. ?open=): keep the page, re-sync the drawer
    ROUTES[name].sync?.();
    return;
  }
  cleanup.forEach((f) => f()); cleanup = [];
  closeDrawer(true);
  const main = $("#view");
  main.dataset.route = name;
  const view = document.createElement("div");
  view.innerHTML = `<div class="loading"><span class="spinner"></span>Loading…</div>`;
  main.replaceChildren(view);
  main.scrollTop = 0;
  try { await ROUTES[name](view); }
  catch (e) { view.innerHTML = `<div class="error-box">Could not load this page: ${esc(e.message)}</div>`; }
}
window.addEventListener("hashchange", route);

/* ================================================================ filters (shared by 3 pages) */
function filterBar(scope, items, { extras = "", placeholder = "Search role, company, location…" } = {}) {
  const f = (store.filters[scope] ||= { q: "", title: "", company: "", date: "", deep: false, band: "", docs: "", sort: "date", dir: -1 });
  const uniq = (key) => [...new Set(items.map((a) => a[key]).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const months = [...new Set(items.map((a) => a.date.slice(0, 7)))].sort().reverse();
  const days = [...new Set(items.map((a) => a.date))].sort().reverse();
  const opt = (v, label, cur) => `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${esc(label)}</option>`;
  return `<div class="filters" data-scope="${scope}">
    <div class="search">${ICON.search}<input class="input" type="search" name="q" placeholder="${esc(placeholder)}" value="${esc(f.q)}" aria-label="Keyword search"></div>
    <select class="input" name="title" aria-label="Job position">${opt("", "All positions", f.title)}${uniq("title").map((t) => opt(t, t, f.title)).join("")}</select>
    <select class="input" name="company" aria-label="Company">${opt("", "All companies", f.company)}${uniq("company").map((t) => opt(t, t, f.company)).join("")}</select>
    <select class="input" name="date" aria-label="Date">${opt("", "Any date", f.date)}${opt("last7", "Last 7 days", f.date)}${opt("last30", "Last 30 days", f.date)}
      <optgroup label="Month">${months.map((m) => opt("m:" + m, monthLabel(m), f.date)).join("")}</optgroup>
      <optgroup label="Day">${days.map((d) => opt("d:" + d, fmtDate(d), f.date)).join("")}</optgroup></select>
    ${extras}
    <label class="check"><input type="checkbox" name="deep"${f.deep ? " checked" : ""}> Search inside documents</label>
    <button class="btn sm ghost" name="reset" type="button">Reset</button>
  </div>`;
}

function wireFilters(root, scope, onChange) {
  const f = store.filters[scope];
  const bar = $(".filters", root);
  let hits = null;
  const deepSearch = debounce(async () => {
    if (f.deep && f.q.trim()) {
      const s = { applications: "applications", prep: "prep", guides: "guides" }[scope];
      try { hits = new Set(await api(`/api/search?scope=${s}&q=${encodeURIComponent(f.q)}`)); } catch { hits = null; }
    } else hits = null;
    onChange(hits);
  }, 250);
  bar.addEventListener("input", (e) => {
    const el = e.target; if (!el.name) return;
    f[el.name] = el.type === "checkbox" ? el.checked : el.value;
    if (el.name === "q" || el.name === "deep") { if (!f.deep) { hits = null; onChange(null); } deepSearch(); }
    else onChange(hits);
  });
  $("[name=reset]", bar).onclick = () => {
    Object.assign(f, { q: "", title: "", company: "", date: "", deep: false, band: "", docs: "" });
    $$("input,select", bar).forEach((el) => (el.type === "checkbox" ? (el.checked = false) : (el.value = "")));
    hits = null; onChange(null);
  };
  if (f.deep && f.q) deepSearch();
}

function applyFilters(items, f, hits) {
  const now = new Date(); now.setHours(0, 0, 0, 0);
  const daysAgo = (d) => (now - new Date(d + "T00:00:00")) / 864e5;
  const terms = f.q.toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter((a) => {
    if (f.title && a.title !== f.title) return false;
    if (f.company && a.company !== f.company) return false;
    if (f.date === "last7" && daysAgo(a.date) > 7) return false;
    if (f.date === "last30" && daysAgo(a.date) > 30) return false;
    if (f.date.startsWith("m:") && !a.date.startsWith(f.date.slice(2))) return false;
    if (f.date.startsWith("d:") && a.date !== f.date.slice(2)) return false;
    if (f.band && (f.band === "na" ? a.score != null && a.evaluable !== false : a.band !== f.band || a.evaluable === false)) return false;
    if (f.docs === "resume" && !a.has_resume) return false;
    if (f.docs === "prep" && !a.prep) return false;
    if (f.docs === "guide" && !a.guide) return false;
    if (f.docs === "noresume" && a.has_resume) return false;
    if (terms.length) {
      if (f.deep && hits) return hits.has(a.folder);
      const blob = [a.title, a.company, a.location, a.folder, a.decision, a.band, a.role_summary].join(" ").toLowerCase();
      if (!terms.every((t) => blob.includes(t))) return false;
    }
    return true;
  });
}
const emptyFiltered = (what) => `<div class="empty"><strong>No ${what} match these filters</strong>Try a different keyword, or press Reset.</div>`;

/* ================================================================ page 1: dashboard */
async function pageDashboard(view) {
  const ov = await loadOverview(true);
  const gmail = ov.status.find((c) => c.key === "gmail");
  const cli = ov.status.find((c) => c.key === "claude");
  view.innerHTML = `
    <div class="page-head"><div><h1>Dashboard</h1><p>Add job postings, scan your inbox, and follow each run live. Runs use the same <code>/review-jobs</code> skill as Claude Code.</p></div>
      <div class="row"><span class="faint" id="d-updated" style="font-size:12.5px"></span><button class="btn" id="d-refresh" title="Reload counts, inbox and latest reviews from disk">${ICON.refresh}Refresh</button></div></div>
    <div class="stats" id="d-stats"></div>
    ${cli && !cli.ok ? `<div class="error-box" style="margin-bottom:16px">${esc(cli.label)}: ${esc(cli.detail)}</div>` : ""}
    <div class="dash-grid">
      <div class="stack">
        <section class="card">
          <h2>Add job postings</h2>
          <p class="sub">Paste one or more job links (one per line), or the full text of a job description. Separate several pasted descriptions with a line containing only <code>---</code>.</p>
          <textarea class="input" id="intake" rows="9" placeholder="https://company.com/careers/12345&#10;https://www.linkedin.com/jobs/view/…&#10;&#10;— or paste the whole job description here —"></textarea>
          <div class="row" style="margin-top:10px"><span class="faint" id="intake-hint"></span><span class="spacer"></span>
            <button class="btn primary" id="intake-go">${ICON.play}Review postings</button></div>
        </section>
        <div id="console-host"></div>
      </div>
      <div class="stack">
        <section class="card">
          <h2>Scan your inbox</h2>
          <p class="sub">Runs <code>/review-jobs</code> with no input: it fetches new emails under the Gmail label <b>${esc(ov.gmail_label)}</b>, skips duplicates, then reviews and scores each new posting.</p>
          ${gmail && !gmail.ok ? `<div class="note warn" style="margin-bottom:10px">${esc(gmail.detail)} Postings already in inbox/ are still reviewed.</div>` : ""}
          <button class="btn primary" id="scan-go">${ICON.inbox}Run review-jobs skill</button>
        </section>
        <section class="card">
<div id="d-inbox"></div></section>
        <section class="card">
          <div class="row"><h2>Latest reviews</h2><span class="spacer"></span><a href="#/applications" class="faint">All applications →</a></div>
          <div id="d-latest"></div></section>
      </div>
    </div>`;
  cleanup.push(mountConsole($("#console-host")));
  const fill = (o) => {
    const apps = o.applications.filter((a) => a.reviewed);
    const last7 = apps.filter((a) => (Date.now() - new Date(a.date + "T00:00:00")) / 864e5 <= 7).length;
    $("#d-stats").innerHTML = `
      <div class="stat"><div class="label">Jobs reviewed</div><div class="value">${apps.length}</div><div class="hint">${last7} in the last 7 days</div></div>
      <div class="stat"><div class="label">Tailored resumes</div><div class="value">${apps.filter((a) => a.has_resume).length}</div><div class="hint">score ≥ ${o.threshold}%</div></div>
      <div class="stat"><div class="label">Interview preps</div><div class="value">${apps.filter((a) => a.prep).length}</div><div class="hint">cheatsheets written</div></div>
      <div class="stat"><div class="label">Learning guides</div><div class="value">${apps.filter((a) => a.guide).length}</div><div class="hint">gap guides written</div></div>
      <div class="stat"><div class="label">Waiting in inbox/</div><div class="value">${o.inbox.length}</div><div class="hint">queued, not yet reviewed</div></div>`;
    $("#d-inbox").innerHTML = `<div class="row"><h2>Waiting in inbox/</h2><span class="spacer"></span><span class="faint">${o.inbox.length} item(s)</span></div>
      ${o.inbox.length ? `<ul class="mini-list">${o.inbox.map((i) => `<li><div class="grow"><div class="title">${esc(i.subject || i.id)}</div><div class="faint" style="font-size:12px">${esc(i.source)} · ${fmtDate(i.created)}</div></div>
        <span class="pill ${i.analysis ? "good" : "na"}">${i.analysis ? "analysed" : "queued"}</span></li>`).join("")}</ul>` : `<p class="muted" style="margin:8px 0 0">Empty: every queued posting has been reviewed.</p>`}`;
    const seen = fill.known || new Set(apps.map((a) => a.folder));
    $("#d-latest").innerHTML = apps.length ? `<ul class="mini-list">${apps.slice(0, 8).map((a) => `<li><a class="grow" href="#/applications?open=${encodeURIComponent(a.folder)}"><div class="title">${esc(a.title)}${seen.has(a.folder) ? "" : ' <span class="pill good">new</span>'}</div><div class="faint" style="font-size:12px">${esc(a.company)} · ${fmtDate(a.date)}</div></a>${scorePill(a)}</li>`).join("")}</ul>` : `<div class="empty"><strong>No reviews yet</strong>Paste a posting on the left to start.</div>`;
    fill.known = seen;
    $("#d-updated").textContent = `Updated ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
  };
  const refresh = async () => {
    const b = $("#d-refresh"); if (!b) return;
    b.disabled = true; b.classList.add("busy");
    try { fill(await loadOverview(true)); }
    catch (e) { toast(`Could not refresh: ${e.message}`, "bad"); }
    finally { b.disabled = false; b.classList.remove("busy"); }
  };
  fill(ov);
  $("#d-refresh").onclick = refresh;
  pageDashboard.refresh = refresh;
  cleanup.push(() => { pageDashboard.refresh = null; });
  const ta = $("#intake"), hint = $("#intake-hint");
  const describe = () => {
    const blocks = ta.value.split(/^\s*(?:-{3,}|={3,})\s*$/m).map((b) => b.split("\n").map((l) => l.trim()).filter(Boolean)).filter((b) => b.length);
    let urls = 0, texts = 0;
    blocks.forEach((b) => (b.every((l) => /^https?:\/\/\S+$/.test(l)) ? (urls += b.length) : texts++));
    hint.textContent = urls + texts ? [urls ? `${urls} link${urls > 1 ? "s" : ""}` : "", texts ? `${texts} pasted description${texts > 1 ? "s" : ""}` : ""].filter(Boolean).join(" + ") + " detected" : "";
    $("#intake-go").disabled = !(urls + texts) || Run.running;
  };
  ta.addEventListener("input", describe); describe();
  const syncButtons = () => { $("#scan-go").disabled = Run.running || (cli && !cli.ok); describe(); };
  const unsub = (() => { const fn = () => syncButtons(); Run.listeners.add(fn); return () => Run.listeners.delete(fn); })();
  cleanup.push(unsub); syncButtons();
  $("#intake-go").onclick = async () => { if (await startRun("intake", ta.value)) ta.value = ""; describe(); };
  $("#scan-go").onclick = () => startRun("review-jobs");
}

/* ================================================================ page 2: applications */
async function pageApplications(view) {
  await loadOverview();
  const apps = store.apps.filter((a) => a.reviewed);
  const others = store.apps.filter((a) => !a.reviewed);
  const bands = [...new Set(apps.map((a) => a.band).filter(Boolean))];
  const f = (store.filters.applications ||= { q: "", title: "", company: "", date: "", deep: false, band: "", docs: "", sort: "date", dir: -1 });
  const opt = (v, l, cur) => `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${esc(l)}</option>`;
  const extras = `<select class="input" name="band" aria-label="Fit band">${opt("", "Any fit", f.band)}${bands.map((b) => opt(b, b, f.band)).join("")}${opt("na", "Not evaluable", f.band)}</select>
    <select class="input" name="docs" aria-label="Documents">${opt("", "Any documents", f.docs)}${opt("resume", "With tailored resume", f.docs)}${opt("noresume", "Report only", f.docs)}${opt("prep", "With interview prep", f.docs)}${opt("guide", "With learning guide", f.docs)}</select>`;
  view.innerHTML = `
    <div class="page-head"><div><h1>Applications</h1><p>Every reviewed job in <code>applications/</code>. Click a row to preview its fit report, resume, application kit and other files.</p></div>
      <button class="btn" id="refresh">Refresh</button></div>
    ${filterBar("applications", apps, { extras })}
    <div class="result-count" id="count"></div>
    <div id="list"></div>
    ${others.length ? `<div class="section-title">Other folders</div><div class="table-wrap"><table class="list"><tbody>${others.map((a) => `<tr data-folder="${esc(a.folder)}"><td class="role">${esc(a.title)}</td><td class="muted">${a.files.length} file(s)</td><td class="muted nowrap">${fmtDate(a.date)}</td></tr>`).join("")}</tbody></table></div>` : ""}`;
  const cols = [["date", "Date"], ["title", "Position"], ["company", "Company"], ["score", "Fit"], ["decision", "Recommendation"], ["", "Documents"]];
  let hits = null;
  const render = (h = hits) => {
    hits = h;
    const rows = applyFilters(apps, f, hits).sort((a, b) => {
      const k = f.sort; const av = a[k] ?? -1, bv = b[k] ?? -1;
      return (typeof av === "number" ? av - bv : String(av).localeCompare(String(bv))) * f.dir || b.folder.localeCompare(a.folder);
    });
    $("#count").innerHTML = `${rows.length} of ${apps.length} applications${f.deep && f.q && hits ? " · searched inside documents" : ""}`;
    if (!rows.length) { $("#list").innerHTML = `<div class="table-wrap">${emptyFiltered("applications")}</div>`; return; }
    $("#list").innerHTML = `<div class="table-wrap"><table class="list"><thead><tr>${cols.map(([k, l]) => `<th${k === "score" ? ' class="num"' : ""}>${k ? `<button data-sort="${k}">${l}${f.sort === k ? (f.dir > 0 ? " ↑" : " ↓") : ""}</button>` : l}</th>`).join("")}</tr></thead>
      <tbody>${rows.map((a) => `<tr data-folder="${esc(a.folder)}" class="${routeParams().get("open") === a.folder ? "selected" : ""}">
        <td class="nowrap muted">${fmtDate(a.date)}</td>
        <td class="role">${esc(a.title)}${a.location ? `<div class="faint" style="font-size:12px;font-weight:400">${esc(a.location)}</div>` : ""}</td>
        <td>${esc(a.company)}</td><td class="num">${scorePill(a)}</td><td class="muted">${esc(a.decision)}</td><td>${docIcons(a)}</td></tr>`).join("")}</tbody></table></div>`;
  };
  view.addEventListener("click", (e) => {
    const s = e.target.closest("[data-sort]");
    if (s) { const k = s.dataset.sort; f.dir = f.sort === k ? -f.dir : (k === "date" || k === "score" ? -1 : 1); f.sort = k; render(); return; }
    const tr = e.target.closest("tr[data-folder]");
    if (tr) location.hash = `#/applications?open=${encodeURIComponent(tr.dataset.folder)}`;
  });
  $("#refresh").onclick = async () => { await loadOverview(true); route(); };
  wireFilters(view, "applications", render);
  render();
  pageApplications.sync = () => { $$("tr[data-folder]").forEach((tr) => tr.classList.toggle("selected", tr.dataset.folder === routeParams().get("open"))); syncDrawerFromHash(); };
  syncDrawerFromHash();
}
const syncDrawerFromHash = () => {
  const p = routeParams(), folder = p.get("open");
  if (folder) openAppDrawer(folder, p.get("tab") || ""); else closeDrawer(true);
};
pageApplications.sync = syncDrawerFromHash;

/* ---------------------------------------------------------------- drawer + file preview */
const TAB_ORDER = ["fit-report", "resume", "application-kit", "interview-prep", "learning-guide", "job-posting", "analysis", "attachment"];
const TAB_LABEL = { "fit-report": "Fit report", resume: "Resume (PDF)", "application-kit": "Application kit", "interview-prep": "Interview prep", "learning-guide": "Learning guide", "job-posting": "Job posting", analysis: "analysis.json" };
let drawerState = null;

function closeDrawer(silent) {
  if (!drawerState) return;
  document.removeEventListener("keydown", drawerState.onKey);
  $("#drawer-root").innerHTML = "";
  drawerState = null;
  if (!silent) {
    const p = routeParams(); p.delete("open"); p.delete("tab");
    const q = p.toString();
    history.replaceState(null, "", `#/${currentRoute()}${q ? "?" + q : ""}`);
    ROUTES[currentRoute()]?.sync?.();
  }
}

function openAppDrawer(folder, tab) {
  const a = (store.apps || []).find((x) => x.folder === folder);
  if (!a) { toast(`Folder not found: ${folder}`, "bad"); return; }
  if (drawerState?.folder === folder) { if (tab && tab !== drawerState.tab) drawerState.show(tab); return; }
  const files = [...a.files].sort((x, y) => TAB_ORDER.indexOf(x.kind) - TAB_ORDER.indexOf(y.kind) || x.name.localeCompare(y.name));
  const tabs = (a.reviewed && files.some((x) => x.kind === "analysis") ? [{ key: "overview", label: "Overview" }] : [])
    .concat(files.map((x) => {
      const unique = x.kind !== "attachment" && files.filter((y) => y.kind === x.kind).length === 1;
      return { key: unique ? x.kind : x.name, label: unique ? TAB_LABEL[x.kind] : x.name, file: x };
    }));
  const root = $("#drawer-root");
  root.innerHTML = `<div class="drawer-backdrop"></div>
    <aside class="drawer" role="dialog" aria-label="${esc(a.title)}">
      <div class="drawer-head">
        <div class="top"><div style="flex:1;min-width:0"><h2>${esc(a.title)}</h2>
          <div class="meta"><span>${esc(a.company)}</span>${a.location ? `<span>· ${esc(a.location)}</span>` : ""}<span>· ${fmtDate(a.date)}</span>${scorePill(a)}${a.decision ? `<span class="muted">${esc(a.decision)}</span>` : ""}</div></div>
          <button class="btn sm ghost" id="d-close" aria-label="Close">${ICON.close}</button></div>
        <div class="tabs" role="tablist">${tabs.map((t) => `<button role="tab" data-key="${esc(t.key)}">${esc(t.label)}</button>`).join("")}</div>
      </div>
      <div class="drawer-tools" id="d-tools"></div>
      <div class="drawer-body" id="d-body"></div>
    </aside>`;
  const onKey = (e) => { if (e.key === "Escape") closeDrawer(); };
  document.addEventListener("keydown", onKey);
  $(".drawer-backdrop", root).onclick = () => closeDrawer();
  $("#d-close", root).onclick = () => closeDrawer();
  const show = (key) => {
    const t = tabs.find((x) => x.key === key) || tabs[0];
    if (!t) { $("#d-body").innerHTML = `<div class="empty"><strong>This folder is empty</strong></div>`; return; }
    drawerState.tab = t.key;
    $$(".tabs button", root).forEach((b) => b.classList.toggle("active", b.dataset.key === t.key));
    const p = routeParams(); p.set("open", folder); p.set("tab", t.key);
    history.replaceState(null, "", `#/${currentRoute()}?${p}`);
    renderPreview(a, t);
  };
  drawerState = { folder, tab: null, onKey, show };
  $$(".tabs button", root).forEach((b) => (b.onclick = () => show(b.dataset.key)));
  show(tab || (currentRoute() === "interview-prep" && a.prep ? "interview-prep" : currentRoute() === "learning-guides" && a.guide ? "learning-guide" : tabs[0]?.key));
}

async function renderPreview(a, t) {
  const body = $("#d-body"), tools = $("#d-tools");
  body.innerHTML = `<div class="loading" style="padding:30px 24px"><span class="spinner"></span>Loading…</div>`;
  const f = t.file;
  const folderPath = a.path;
  const actions = [];
  if (f) {
    actions.push(`<span class="faint" style="font-family:var(--mono);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(f.name)}</span><span class="spacer"></span>`);
    actions.push(`<a class="btn sm" href="${fileUrl(f.path)}" target="_blank" rel="noopener">${ICON.ext}Open in new tab</a>`);
    actions.push(`<a class="btn sm" href="${fileUrl(f.path, true)}">${ICON.down}Download</a>`);
    actions.push(`<button class="btn sm" data-open="${esc(f.path)}">Open with default app</button>`);
  } else {
    actions.push(`<span class="faint">Summary of analysis.json</span><span class="spacer"></span>`);
    if (a.reviewed && a.evaluable !== false) {
      actions.push(`<button class="btn sm" data-skill="interview-prep">${a.prep ? "Rebuild" : "Create"} interview prep</button>`);
      actions.push(`<button class="btn sm" data-skill="learn-gaps">${a.guide ? "Rebuild" : "Create"} learning guide</button>`);
    }
  }
  actions.push(`<button class="btn sm" data-open="${esc(folderPath)}">${ICON.folder}Folder</button>`);
  tools.innerHTML = actions.join("");
  $$("[data-open]", tools).forEach((b) => (b.onclick = async () => { try { await api("/api/open", { body: { path: b.dataset.open } }); } catch (e) { toast(e.message, "bad"); } }));
  $$("[data-skill]", tools).forEach((b) => (b.onclick = () => runDocSkill(b.dataset.skill, a)));
  try {
    if (!f) return renderOverview(body, a);
    const ext = f.ext;
    if (ext === ".pdf") { body.innerHTML = `<iframe src="${fileUrl(f.path)}#view=FitH" title="${esc(f.name)}"></iframe>`; return; }
    if (ext === ".html" || ext === ".htm") { body.innerHTML = `<iframe sandbox="allow-scripts allow-popups allow-modals" src="${fileUrl(f.path)}" title="${esc(f.name)}"></iframe>`; return; }
    if ([".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"].includes(ext)) { body.innerHTML = `<div class="pad"><img src="${fileUrl(f.path)}" alt="${esc(f.name)}"></div>`; return; }
    if (ext === ".docx") {
      if (!window.mammoth) throw new Error("The Word viewer is still loading; try again in a moment.");
      const buf = await (await fetch(fileUrl(f.path))).arrayBuffer();
      const res = await mammoth.convertToHtml({ arrayBuffer: buf });
      body.innerHTML = `<div class="pad"><div class="md">${DOMPurify.sanitize(res.value) || "<p class='muted'>(No text in this document.)</p>"}</div></div>`;
      return;
    }
    if (ext === ".doc") {
      body.innerHTML = `<div class="empty"><strong>Old Word format (.doc)</strong>Browsers can't display this format. Use “Open with default app” above, or download it.</div>`;
      return;
    }
    const res = await fetch(fileUrl(f.path));
    if (!res.ok) throw new Error(`Could not read the file (${res.status}).`);
    const text = await res.text();
    if (ext === ".md") {
      body.innerHTML = `<div class="reader-layout"><nav class="toc"></nav><article></article></div>`;
      const heads = renderMd($("article", body), text, { basePath: f.path, idPrefix: "d-" });
      $(".toc", body).innerHTML = tocHtml(heads);
      if (!$(".toc", body).innerHTML) $(".reader-layout", body).style.gridTemplateColumns = "1fr";
      wireToc($(".toc", body), body);
    } else if (ext === ".json") {
      let pretty = text; try { pretty = JSON.stringify(JSON.parse(text), null, 2); } catch { /* show as is */ }
      body.innerHTML = `<pre class="plain">${esc(pretty)}</pre>`;
    } else {
      body.innerHTML = `<pre class="plain">${esc(text)}</pre>`;
    }
  } catch (e) { body.innerHTML = `<div class="pad"><div class="error-box">${esc(e.message)}</div></div>`; }
}

async function renderOverview(body, a) {
  const data = await api(`/api/analysis?folder=${encodeURIComponent(a.folder)}`);
  const an = data.analysis || {}, m = an.match || {}, rec = an.recommendation || {}, sc = an.scores || {};
  const W = { relevant_experience: 40, skills_alignment: 25, tools_technologies: 15, industry_context: 10, soft_skills: 10 };
  const label = (k) => k.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
  const list = (items, cls, fn) => items?.length ? `<ul class="req-list ${cls}">${items.map(fn).join("")}</ul>` : `<p class="faint">None.</p>`;
  body.innerHTML = `<div class="pad">
    ${an.job?.is_evaluable === false ? `<div class="note warn" style="margin-bottom:14px">Not evaluable: ${esc(an.job.not_evaluable_reason)}</div>` : ""}
    <div class="ov-grid">
      <div class="card"><div class="faint" style="font-size:12px">Weighted fit score</div>
        <div class="row" style="margin:6px 0 10px"><span class="score-big">${data.score != null ? Math.round(data.score) + "%" : "—"}</span><span class="pill ${bandClass(data.band)}">${esc(data.band)}</span></div>
        <div style="font-weight:600">${esc(rec.decision || "")}</div><p class="muted" style="margin:4px 0 0;font-size:13px">${esc(rec.rationale || "")}</p></div>
      <div class="card"><div class="faint" style="font-size:12px;margin-bottom:10px">Dimension scores (weight)</div><div class="bars">
        ${Object.keys(W).map((k) => sc[k] ? `<div class="bar-row" title="${esc(sc[k].rationale)}"><span>${label(k)} <span class="w">${W[k]}%</span></span><span class="track"><span class="fill" style="width:${sc[k].score}%"></span></span><span class="v">${sc[k].score}</span></div>` : "").join("")}
      </div></div>
    </div>
    ${an.role_summary ? `<div class="section-title">Role summary</div><p style="margin:0;max-width:80ch">${esc(an.role_summary)}</p>` : ""}
    <div class="ov-grid" style="margin-top:4px">
      <div><div class="section-title">Strong matches</div>${list(m.strong_matches, "strong", (x) => `<li><div class="req">${esc(x.requirement)}</div><div class="ev2">${esc(x.evidence)}</div></li>`)}</div>
      <div><div class="section-title">Partial matches</div>${list(m.partial_matches, "partial", (x) => `<li><div class="req">${esc(x.requirement)}</div><div class="ev2">${esc(x.gap || x.evidence)}</div></li>`)}</div>
      <div><div class="section-title">Missing</div>${list(m.missing_requirements, "missing", (x) => `<li><div class="req">${esc(x.requirement)}</div><div class="ev2">${esc(x.importance || "")}</div></li>`)}</div>
    </div>
    ${rec.could_still_apply ? `<div class="section-title">Advice</div><p style="margin:0;max-width:80ch">${esc(rec.could_still_apply)}</p>` : ""}
    ${rec.future_experience_to_build?.length ? `<div class="section-title">Experience to build</div><ul style="margin:0">${rec.future_experience_to_build.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
    ${data.integrity_issues?.length ? `<div class="section-title">Integrity items accepted</div><ul style="margin:0">${data.integrity_issues.map((x) => `<li>${esc(typeof x === "string" ? x : JSON.stringify(x))}</li>`).join("")}</ul>` : ""}
    ${data.meta?.source ? `<div class="section-title">Source</div><p style="margin:0">${/^https?:/.test(data.meta.source) ? `<a href="${esc(data.meta.source)}" target="_blank" rel="noopener">${esc(data.meta.source)}</a>` : esc(data.meta.source)}</p>` : ""}
  </div>`;
}

async function runDocSkill(skill, a) {
  const existing = skill === "interview-prep" ? a.prep : a.guide;
  const what = skill === "interview-prep" ? "interview prep cheatsheet" : "learning guide";
  if (Run.running) { toast("Another run is still going. Wait for it to finish.", "bad"); return; }
  if (!confirm(existing ? `Replace the existing ${what} for “${a.title}” at ${a.company}? The old file will be overwritten.` : `Create a ${what} for “${a.title}” at ${a.company}? This runs /${skill} in Claude Code and takes a few minutes.`)) return;
  closeDrawer(true);
  await startRun(skill, a.folder, !!existing);
}

/* ================================================================ page 3 + 4: interview prep / learning guides */
function docPage({ scope, key, kind, title, intro, skill, emptyMsg, cardBody }) {
  return async function (view) {
    await loadOverview();
    const items = store.apps.filter((a) => a[key]);
    const candidates = store.apps.filter((a) => a.reviewed && a.evaluable !== false);
    view.innerHTML = `
      <div class="page-head"><div><h1>${title}</h1><p>${intro}</p></div></div>
      <section class="card" style="margin-bottom:18px"><div class="row">
        <div style="flex:1;min-width:240px"><b>Create a new one</b><div class="muted" style="font-size:13px">Runs <code>/${skill}</code> for the application you pick.</div></div>
        <select class="input" id="pick" style="max-width:420px;flex:1"><option value="">Choose an application…</option>
          ${candidates.map((a) => `<option value="${esc(a.folder)}">${esc(a.title)} · ${esc(a.company)} (${a.score != null ? Math.round(a.score) + "%" : "—"})${a[key] ? " ✓" : ""}</option>`).join("")}</select>
        <button class="btn primary" id="create" disabled>${ICON.play}Create</button></div></section>
      ${items.length ? filterBar(scope, items, { placeholder: "Search role, company…" }) : ""}
      <div class="result-count" id="count"></div><div id="cards"></div>`;
    $("#pick").onchange = () => ($("#create").disabled = !$("#pick").value);
    $("#create").onclick = () => { const a = store.apps.find((x) => x.folder === $("#pick").value); a && runDocSkill(skill, a); };
    if (!items.length) { $("#cards").innerHTML = `<div class="card empty"><strong>${emptyMsg}</strong>Pick an application above to create the first one.</div>`; return; }
    const f = store.filters[scope];
    const render = (hits) => {
      const rows = applyFilters(items, f, hits);
      $("#count").textContent = `${rows.length} of ${items.length}`;
      $("#cards").innerHTML = rows.length ? `<div class="grid">${rows.map((a) => `<button class="doc-card" data-folder="${esc(a.folder)}">
          <div><h3>${esc(a.title)}</h3><div class="company">${esc(a.company)}${a.location ? ` · ${esc(a.location)}` : ""}</div></div>
          <div class="meta">${scorePill(a)}<span>Job ${fmtDate(a.date)}</span><span>${Math.max(1, Math.round(a[key].words / 200))} min read</span><span>Updated ${fmtDate(a[key].modified)}</span></div>
          ${cardBody(a[key])}</button>`).join("")}</div>` : emptyFiltered(kind);
    };
    $("#cards").onclick = (e) => { const c = e.target.closest("[data-folder]"); if (c) location.hash = `#/${currentRoute()}?open=${encodeURIComponent(c.dataset.folder)}&tab=${key === "prep" ? "interview-prep" : "learning-guide"}`; };
    wireFilters(view, scope, render);
    render(null);
    syncDrawerFromHash();
  };
}
const pageInterviewPrep = docPage({
  scope: "prep", key: "prep", kind: "cheatsheets", title: "Interview Prep", skill: "interview-prep",
  intro: "Interview cheatsheets (<code>*_InterviewPrep.md</code>) saved in the application folders. Highlighted <mark class=\"blank\">[add: …]</mark> blanks are details for you to fill in.",
  emptyMsg: "No interview cheatsheets yet",
  cardBody: (d) => `<ol>${d.headings.filter((h) => !/^quick view$/i.test(h)).slice(0, 4).map((h) => `<li>${esc(h.replace(/^\d+\.\s*/, ""))}</li>`).join("")}</ol>`,
});
pageInterviewPrep.sync = syncDrawerFromHash;
const pageGuides = docPage({
  scope: "guides", key: "guide", kind: "guides", title: "Learning Guides", skill: "learn-gaps",
  intro: "Plain-language guides (<code>*_LearningGuide.md</code>) that teach the gaps found in a job review, with examples, self-checks and practice tasks.",
  emptyMsg: "No learning guides yet",
  cardBody: (d) => { const topics = d.headings.filter((h) => /^\d+\.\s/.test(h)); return topics.length ? `<div class="faint" style="font-size:12px">${topics.length} topic${topics.length > 1 ? "s" : ""}</div><ol>${topics.map((h) => `<li>${esc(h.replace(/^\d+\.\s*/, ""))}</li>`).join("")}</ol>` : ""; },
});
pageGuides.sync = syncDrawerFromHash;

/* ================================================================ page 5: master file */
const Master = { cm: null, sha: "", dirty: false, info: null, lastCheck: null };
window.addEventListener("beforeunload", (e) => { if (Master.dirty) { e.preventDefault(); e.returnValue = ""; } });

async function pageMaster(view) {
  const info = await api("/api/master");
  Master.info = info; Master.sha = info.sha; Master.dirty = false; Master.lastCheck = info;
  const modeName = { yaml: "yaml", json: "application/json", markdown: "markdown" }[info.format] || null;
  view.innerHTML = `
    <div class="page-head"><div><h1>Master File</h1><p>Your master profile, <code>${esc(info.path)}</code>: the only source of truth the reviews may use. Changes are checked with the same rules as <code>jobfit validate</code> before they are written.</p></div></div>
    <div class="editor-layout">
      <nav class="outline" id="outline" aria-label="Sections"></nav>
      <div class="editor-box">
        <div class="editor-bar">
          <button class="btn sm primary" id="m-save" disabled>${ICON.save}Save</button>
          <button class="btn sm" id="m-check">${ICON.check}Validate</button>
          <button class="btn sm" id="m-revert" disabled>Revert</button>
          <span class="spacer"></span>
          <span class="faint" id="m-state"></span>
          <button class="btn sm" id="m-view">${info.format === "markdown" ? "Preview" : "Structured view"}</button>
        </div>
        <div id="m-editor"></div>
        <div id="m-tree" class="tree" hidden></div>
        <div class="validity" id="m-valid"></div>
      </div>
    </div>`;
  const cm = CodeMirror($("#m-editor"), {
    value: info.text, mode: modeName, lineNumbers: true, lineWrapping: true, indentUnit: 2, tabSize: 2,
    extraKeys: { Tab: (c) => c.replaceSelection("  "), "Ctrl-S": () => save(), "Cmd-S": () => save() },
  });
  Master.cm = cm;
  let errLine = null;
  const setValid = (r) => {
    Master.lastCheck = r;
    const el = $("#m-valid");
    el.className = `validity ${r.valid ? "ok" : "bad"}`;
    el.innerHTML = `<span>${r.valid ? "✓" : "✕"}</span><span>${esc(r.message)}</span>`;
    if (errLine != null) cm.removeLineClass(errLine, "background", "cm-error-line");
    errLine = null;
    const m = !r.valid && /line (\d+)/.exec(r.message);
    if (m) { errLine = +m[1] - 1; cm.addLineClass(errLine, "background", "cm-error-line"); }
    $("#m-save").disabled = !Master.dirty || !r.valid;
  };
  const setDirty = (d) => {
    Master.dirty = d;
    $("#m-state").textContent = d ? "Unsaved changes" : `Saved · ${fmtDate(Master.info.modified)} ${new Date(Master.info.modified).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
    $("#m-revert").disabled = !d;
    $("#m-save").disabled = !d || !Master.lastCheck?.valid;
  };
  const outline = () => {
    const lines = cm.getValue().split("\n"), out = [];
    lines.forEach((l, i) => {
      let m;
      if ((m = /^([A-Za-z_][\w-]*):/.exec(l))) out.push(`<button data-line="${i}">${esc(m[1])}</button>`);
      else if ((m = /^\s{0,4}- (?:id|title|name|company|institution):\s*["']?([^"'#]+)/.exec(l))) out.push(`<button class="sub" data-line="${i}">${esc(m[1].trim().slice(0, 34))}</button>`);
    });
    $("#outline").innerHTML = out.join("") || `<span class="faint">No sections</span>`;
  };
  $("#outline").onclick = (e) => { const b = e.target.closest("[data-line]"); if (!b) return; const ln = +b.dataset.line; cm.scrollIntoView({ line: ln, ch: 0 }, 120); cm.setCursor(ln, 0); cm.focus(); };
  const check = debounce(async () => { try { setValid(await api("/api/master/validate", { body: { text: cm.getValue() } })); } catch (e) { toast(e.message, "bad"); } }, 600);
  cm.on("change", () => { setDirty(cm.getValue() !== Master.info.text); outline(); check(); });
  async function save() {
    if (!Master.dirty) return;
    $("#m-save").disabled = true;
    const r = await api("/api/master", { body: { text: cm.getValue(), sha: Master.sha }, allowError: true });
    const d = r.data || {};
    if (r.status === 200 && d.ok) {
      Master.sha = d.sha; Master.info = { ...Master.info, text: cm.getValue(), modified: new Date().toISOString() };
      setDirty(false);
      toast(d.unchanged ? d.message : `Saved. Previous version backed up to ${d.backup}.`, "good", 6000);
      loadOverview(true);
    } else if (r.status === 409) {
      toast(d.message, "bad", 9000);
      if (confirm(`${d.message}\n\nLoad the version on disk now? (Your edits will be replaced; copy them first if you need them.)`)) { Master.dirty = false; route(); }
    } else { toast(d.message || d.error || "Not saved.", "bad", 8000); setValid({ valid: false, message: d.message || d.error }); }
    $("#m-save").disabled = !Master.dirty;
  }
  $("#m-save").onclick = save;
  $("#m-check").onclick = async () => { setValid(await api("/api/master/validate", { body: { text: cm.getValue() } })); toast(Master.lastCheck.valid ? "Profile is valid." : "Problems found (see below the editor).", Master.lastCheck.valid ? "good" : "bad"); };
  $("#m-revert").onclick = () => { if (confirm("Discard your changes and reload the file from disk?")) { Master.dirty = false; route(); } };
  $("#m-view").onclick = () => {
    const tree = $("#m-tree"), showing = !tree.hidden;
    tree.hidden = showing; $(".CodeMirror").style.display = showing ? "" : "none";
    $("#m-view").textContent = showing ? (info.format === "markdown" ? "Preview" : "Structured view") : "Edit";
    if (showing) { cm.refresh(); return; }
    if (info.format === "markdown") { renderMd(tree, cm.getValue()); return; }
    const p = Master.lastCheck?.parsed;
    tree.innerHTML = p ? treeHtml(p) : `<div class="error-box">Fix the problems below to see the structured view.</div>`;
  };
  setDirty(false); setValid(info); outline();
  setTimeout(() => cm.refresh(), 0);
}
function treeHtml(v, key) {
  const k = key != null ? `<span class="k">${esc(key)}:</span> ` : "";
  if (Array.isArray(v)) return `<details open><summary>${k}<span class="faint">${v.length} item(s)</span></summary>${v.map((x, i) => treeHtml(x, typeof x === "object" && x ? (x.title || x.name || x.company || x.institution || x.id || i + 1) : null)).join("")}</details>`;
  if (v && typeof v === "object") return `<details${key == null ? " open" : ""}><summary>${k || "profile"}</summary>${Object.entries(v).map(([kk, vv]) => treeHtml(vv, kk)).join("")}</details>`;
  return `<div class="kv">${key != null ? k : "• "}<span class="v">${v === "" || v == null ? '<span class="faint">(empty)</span>' : esc(v)}</span></div>`;
}

/* ================================================================ page 6: documentation & setup */
const SKILL_IO = {
  "review-jobs": {
    triggers: ["/review-jobs", "/review-jobs <file | URL | pasted text>", "“review my new job emails”", "Dashboard: Review postings / Run review-jobs skill"],
    reads: ["config.yaml", "master profile", "prompts/analysis.md", "prompts/tailoring.md", "Gmail label (via jobfit fetch)", "inbox/<id>/posting.txt, meta.json"],
    writes: ["inbox/<id>/analysis.json, tailoring.json (temporary)", "applications/<date>_<Role>_<Company>/: resume .pdf, _ApplicationKit.html, _FitReport.md, analysis.json, job_posting.txt", "Gmail labels + results email, Sheets tracker row, git commit (when set up)"],
  },
  "interview-prep": {
    triggers: ["/interview-prep", "/interview-prep <folder or company>", "Interview Prep page: Create"],
    reads: ["job_posting.txt", "analysis.json", "*_FitReport.md", "*_ApplicationKit.html", "master profile"],
    writes: ["applications/<folder>/<prefix>_InterviewPrep.md", "git commit (when set up)"],
  },
  "learn-gaps": {
    triggers: ["/learn-gaps", "/learn-gaps <folder or company>", "Learning Guides page: Create"],
    reads: ["analysis.json", "*_FitReport.md", "job_posting.txt", "master profile", "*_InterviewPrep.md (if present)"],
    writes: ["applications/<folder>/<prefix>_LearningGuide.md", "git commit (when set up)"],
  },
};
const code = (cmd) => `<div class="codeblock"><pre>${esc(cmd)}</pre><button class="copy-btn" type="button" data-copy="${esc(cmd)}">Copy</button></div>`;

async function pageDocs(view) {
  const d = store.docs = await api("/api/docs");
  const win = d.platform === "win32";
  const PY = win ? ".venv\\Scripts\\python" : ".venv/bin/python";
  const cfg = Object.fromEntries(d.config.map((r) => [r.key, r.value.replace(/^"|"$/g, "")]));
  const example = (store.apps || (await loadOverview()).applications).find((a) => a.has_resume && a.has_kit);
  const groups = {};
  d.sources.forEach((s) => (groups[s.group] ||= []).push(s));
  const sections = [
    ["architecture", "Architecture & how it works"],
    ["setup", "Installation & configuration"],
    ["reference", "Skills & commands reference"],
    ["sources", "Source documents"],
  ];
  view.innerHTML = `
    <div class="page-head"><div><h1>Documentation &amp; Setup</h1><p>Built live from this repository: the skills in <code>.claude/skills/</code>, the <code>jobfit</code> command help, <code>config.yaml</code>, <code>.env.example</code> and the guides in <code>docs/</code>.</p></div></div>
    <div class="docs-layout">
      <nav class="toc" id="docs-toc"></nav>
      <div id="docs-main">
      <section class="docs-section" id="architecture">
        <h2>Architecture &amp; how it works</h2>
        <p class="lead">Python scripts in <code>jobfit/</code> do the mechanics (email, validation, scoring, checks, rendering). Claude Code does the judgement work by following the skill files. Your master profile (<code>${esc(d.paths.profile)}</code>) is the only source of facts about you.</p>
        <div class="legend"><span class="who you">You</span> your action <span class="who py">Python</span> <code>jobfit</code> command <span class="who ai">Claude</span> skill step</div>
        <div class="flow">
          ${flowStep(1, "", "Collect postings", "you", `Label job emails <b>${esc(cfg["gmail.source_label"] || "")}</b> in Gmail, or paste links / descriptions on the Dashboard.`, [])}
          ${flowStep(2, "", "Queue & de-duplicate", "py", "<code>jobfit fetch</code> (Gmail) or <code>jobfit add</code> (file / URL) saves each posting as a work item. Postings already reviewed or queued (same link or 80%+ same text) are skipped and their email gets the Duplicate label.", ["inbox/<id>/posting.txt", "inbox/<id>/meta.json"])}
          ${flowStep(3, "ai", "Analyse (Steps 1–4)", "ai", "Following <code>prompts/analysis.md</code>, Claude reads the posting and the whole master profile and writes the job analysis, profile match and five dimension scores with evidence.", ["inbox/<id>/analysis.json"])}
          ${flowStep(4, "", "Score", "py", `<code>jobfit build</code> validates the JSON and computes the weighted score (experience 40 · skills 25 · tools 15 · industry 10 · soft skills 10). Below <b>${d.threshold}%</b>: report only.`, [])}
          ${flowStep(5, "ai", "Tailor (Step 5, score ≥ " + d.threshold + "%)", "ai", "Following <code>prompts/tailoring.md</code>, Claude picks and rewords profile content by ID. <code>build</code> then checks it: numbers must exist in the profile, no posting-only tools, no copied 8+ word phrases. Flagged drafts are revised.", ["inbox/<id>/tailoring.json"])}
          ${flowStep(6, "out", "Render & file", "py", "<code>build</code> writes the review folder, labels the Gmail message Processed, emails you the results, adds a tracker row, and the skill commits to Git when a remote exists.", [`${d.paths.applications}/<date>_<Role>_<Company>/`, "…_FitReport.md", "….pdf", "…_ApplicationKit.html", "analysis.json", "job_posting.txt"])}
          ${flowStep(7, "ai", "Interview prep (on request)", "ai", "<code>/interview-prep</code> reads one review folder and writes a cheatsheet: pitch, STAR story bank, likely questions with answers, honest gap answers, questions to ask.", ["…_InterviewPrep.md"])}
          ${flowStep(8, "ai", "Learning guide (on request)", "ai", "<code>/learn-gaps</code> turns the review's missing and partial requirements into short lessons with examples, self-checks and practice tasks.", ["…_LearningGuide.md"])}
        </div>
        ${example ? `<h3>A real review folder</h3><p class="muted" style="margin-top:-4px">From your <code>${esc(d.paths.applications)}/</code> folder:</p>
          <div class="codeblock"><pre>${esc(example.folder)}/\n${example.files.map((f) => `  ${f.name}`).join("\n")}</pre></div>` : ""}
        <h3>How this local UI fits in</h3>
        <p class="muted">The browser talks only to <code>ui/server.py</code> on <code>127.0.0.1</code>. It reads the folders above directly, saves the master profile with validation and a backup, and starts skills by running the Claude Code CLI headlessly in this folder (<code>claude -p "/review-jobs …" --output-format stream-json</code>), streaming its progress to the Dashboard. Only the tools the skills need are pre-approved for these unattended runs: file reading/writing, the <code>.venv</code> Python and the Git commands of the save step.</p>
      </section>

      <section class="docs-section" id="setup">
        <h2>Installation &amp; configuration</h2>
        <p class="lead">Full step-by-step walkthrough for Windows and macOS: <a href="#/docs?doc=getting-started">Getting started</a>. Here is the short version, with your current status.</p>
        <h3 id="setup-status">Current status</h3>
        <div class="card checks">${d.status.map((c) => `<div class="check"><span class="dot ${c.ok ? "ok" : c.level}"></span><b>${esc(c.label)}</b><span class="detail">${esc(c.detail)}</span></div>`).join("")}</div>
        <h3 id="setup-prereq">Prerequisites</h3>
        <ul>
          <li><b>Claude Pro plan (or higher)</b> with the <b>Claude Code</b> extension for VS Code. The analysis runs in your Claude session: no API key and no paid services.</li>
          <li><b>Python 3.10+</b>. Packages (installed into <code>.venv</code>): ${d.requirements.map((r) => `<code>${esc(r)}</code>`).join(" ")}</li>
          <li><b>Git for Windows</b> (Windows only; Claude Code needs its shell).</li>
          <li><b>No MCP servers are required.</b> Gmail is reached over IMAP/SMTP with an app password, and the tracker with a Google service-account key.</li>
        </ul>
        <h3 id="setup-steps">Step by step</h3>
        <ol class="steps">
          <li><div><h4>Create the Python environment</h4><p>Run once in this folder (the first <code>/review-jobs</code> run also does it for you).</p>${code(win ? "python -m venv .venv\n.venv\\Scripts\\python -m pip install -r requirements.txt" : "python3 -m venv .venv\n.venv/bin/python -m pip install -r requirements.txt")}</div></li>
          <li><div><h4>Fill in your master profile</h4><p>Edit <a href="#/master">${esc(d.paths.profile)}</a> (the Master File page checks it as you type). <code>profile/example_profile.yaml</code> is a complete fictional example. Then check it:</p>${code(`${PY} -m jobfit validate`)}</div></li>
          <li><div><h4>Review a first posting</h4><p>In Claude Code type the command below, or paste a link on the Dashboard.</p>${code("/review-jobs samples/sample_posting.txt")}</div></li>
          <li><div><h4>Optional: connect Gmail</h4><p>Create the label <b>${esc(cfg["gmail.source_label"] || "")}</b> and a Google app password, copy <code>.env.example</code> to <code>.env</code> and fill in the two Gmail lines by hand (never paste passwords into a chat).</p>${code(win ? "copy .env.example .env" : "cp .env.example .env")}</div></li>
          <li><div><h4>Optional: Google Sheets tracker</h4><p>Create a service account, share a sheet with it, put the key file in <code>secrets/</code> and its path plus the sheet ID in <code>.env</code>, then:</p>${code(`${PY} -m jobfit tracker setup`)}</div></li>
          <li><div><h4>Start this UI</h4><p>From the repository folder. It opens your browser at <code>http://127.0.0.1:8765</code>; press Ctrl+C in the terminal to stop it.</p>${code(`${PY} -m ui`)}<p>For a one-click Desktop and Start-menu icon that opens it without a terminal, run once:</p>${code(`${PY} -m ui --shortcut`)}</div></li>
        </ol>
        <h3 id="setup-env">Environment variables (<code>.env</code>)</h3>
        <table class="ref"><thead><tr><th>Variable</th><th>What it is</th><th>Set?</th></tr></thead><tbody>
          ${d.env.map((e) => `<tr><td><code>${esc(e.key)}</code></td><td>${esc(e.note.replace(/^Copy this file.*?computer\.\s*/, "") || "—")}</td><td>${e.set ? '<span class="pill strong">set</span>' : '<span class="pill na">not set</span>'}</td></tr>`).join("")}
          <tr><td><code>CLAUDE_CLI</code></td><td>Optional, for this UI only: full path to the <code>claude</code> program if it isn't found automatically.</td><td><span class="pill na">optional</span></td></tr>
        </tbody></table>
        <p class="faint" style="font-size:12.5px">Values are never shown here. <code>.env</code>, <code>secrets/</code> and <code>inbox/</code> are git-ignored.</p>
        <h3 id="setup-config">Settings (<code>config.yaml</code>)</h3>
        <table class="ref"><thead><tr><th>Setting</th><th>Current value</th><th>Meaning</th></tr></thead><tbody>
          ${d.config.map((r) => `<tr><td><code>${esc(r.key)}</code></td><td><code>${esc(r.value)}</code></td><td>${esc(r.comment)}</td></tr>`).join("")}
        </tbody></table>
      </section>

      <section class="docs-section" id="reference">
        <h2>Skills &amp; commands reference</h2>
        <p class="lead">Skills run inside Claude Code (or from this UI); <code>jobfit</code> commands run in a terminal with the <code>.venv</code> Python.</p>
        <h3 id="ref-skills">Skills</h3>
        <div class="skill-cards">${d.skills.map((s) => { const io = SKILL_IO[s.name] || {}; return `<div class="card skill-card">
          <h4>/${esc(s.name)}</h4><p>${esc(s.description)}</p>
          <dl>
            <dt>Run with</dt><dd>${(io.triggers || [`/${s.name} ${s.argument_hint || ""}`]).map((t) => `<div><code>${esc(t)}</code></div>`).join("")}</dd>
            ${io.reads ? `<dt>Reads</dt><dd>${io.reads.map(esc).join("<br>")}</dd>` : ""}
            ${io.writes ? `<dt>Writes</dt><dd>${io.writes.map(esc).join("<br>")}</dd>` : ""}
            <dt>Steps</dt><dd>${s.steps.map((x) => esc(x.replace(/^\d+\.\s*/, ""))).join(" → ")}</dd>
            <dt>Source</dt><dd><a href="#/docs?doc=skill-${esc(s.name)}"><code>${esc(s.path)}</code></a></dd>
          </dl></div>`; }).join("")}</div>
        <h3 id="ref-cli">jobfit commands</h3>
        <table class="ref"><thead><tr><th>Command (${win ? "Windows" : "macOS / Linux"})</th><th>What it does</th><th></th></tr></thead><tbody>
          ${d.cli.map((c) => { const cmd = c.command.replace(/^python/, PY); return `<tr><td><code>${esc(cmd)}</code></td><td>${esc(c.description)}</td><td><button class="btn sm" data-copy="${esc(cmd)}">Copy</button></td></tr>`; }).join("")}
          <tr><td><code>${esc(PY)} -m ui</code></td><td>start this local UI (options: --port, --no-browser)</td><td><button class="btn sm" data-copy="${esc(PY)} -m ui">Copy</button></td></tr>
        </tbody></table>
        <h3 id="ref-modules">Python modules (<code>jobfit/</code>)</h3>
        <table class="ref"><thead><tr><th>File</th><th>Role</th></tr></thead><tbody>
          ${d.modules.map((m) => `<tr><td><code>${esc(m.path)}</code></td><td>${m.title ? `<b>${esc(m.title)}</b>${m.summary ? ". " : ""}` : ""}${esc(m.summary)}</td></tr>`).join("")}
        </tbody></table>
      </section>

      <section class="docs-section" id="sources">
        <h2>Source documents</h2>
        <p class="lead">The repository's own documentation, rendered in full.</p>
        ${Object.entries(groups).map(([g, list]) => `<h3>${esc(g)}</h3>${list.map((s) => `<details class="source-doc" id="doc-${esc(s.id)}" data-doc="${esc(s.id)}"><summary>${esc(s.title)} <span class="path">${esc(s.path)}</span></summary><div class="md-host"></div></details>`).join("")}`).join("")}
      </section>
      </div>
    </div>`;
  // table of contents
  const tocItems = [];
  sections.forEach(([id, label]) => {
    tocItems.push(`<a href="#" data-target="${id}" class="l2">${esc(label)}</a>`);
    $$(`#${id} h3[id]`).forEach((h) => tocItems.push(`<a href="#" data-target="${h.id}" class="l3">${esc(h.textContent)}</a>`));
  });
  $("#docs-toc").innerHTML = `<div class="toc-title">Contents</div>${tocItems.join("")}`;
  wireToc($("#docs-toc"), $("#view"));
  view.addEventListener("click", (e) => { const b = e.target.closest("[data-copy]"); if (b) copyText(b.dataset.copy, b); });
  // render source docs lazily when opened
  $$("details.source-doc").forEach((det) => det.addEventListener("toggle", () => {
    const host = $(".md-host", det);
    if (det.open && !host.dataset.done) { const s = d.sources.find((x) => x.id === det.dataset.doc); renderMd(host, s.markdown, { basePath: s.path, idPrefix: `${s.id}-` }); host.dataset.done = "1"; }
  }));
  pageDocs.sync = () => {
    const p = routeParams();
    if (p.get("doc")) { const det = document.getElementById("doc-" + p.get("doc")); if (det) { det.open = true; setTimeout(() => det.scrollIntoView({ behavior: "smooth" }), 30); } }
    else if (p.get("section")) document.getElementById(p.get("section"))?.scrollIntoView({ behavior: "smooth" });
  };
  pageDocs.sync();
}
function flowStep(n, cls, title, who, text, files) {
  const whoLabel = { you: "You", py: "Python", ai: "Claude" }[who];
  return `<div class="flow-step"><div class="num ${cls}">${n}</div><div class="box"><h4>${esc(title)} <span class="who ${who}">${whoLabel}</span></h4><p>${text}</p>
    ${files.length ? `<div class="files">${files.map((f) => `<code>${esc(f)}</code>`).join("")}</div>` : ""}</div></div>`;
}

/* ================================================================ boot */
(async function boot() {
  Object.assign(ROUTES, { dashboard: pageDashboard, applications: pageApplications, "interview-prep": pageInterviewPrep, "learning-guides": pageGuides, master: pageMaster, docs: pageDocs });
  marked.use({ gfm: true, breaks: false });
  try {
    const ov = await loadOverview(true);
    if (ov.job) { Run.attach(ov.job); }
  } catch (e) { $("#view").innerHTML = `<div class="error-box">Can't reach the local server: ${esc(e.message)}. Is <code>python -m ui</code> still running?</div>`; return; }
  route();
})();
