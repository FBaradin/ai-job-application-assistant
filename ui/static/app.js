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
  expand: '<svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
  shrink: '<svg viewBox="0 0 24 24"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>',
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
        else loadOverview(true).then(() => { if (["applications", "interview-prep", "learning-guides", "answer-bank", "practice"].includes(currentRoute())) route(true); });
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
  chip.innerHTML = `<span class="dot ${s === "running" ? "run" : s === "done" ? "ok" : "error"}"></span><span class="run-chip-text">${s === "running" ? "Running" : s === "done" ? "Finished" : s === "stopped" ? "Stopped" : "Failed"}: ${esc(Run.job.title)}</span>`;
  chip.title = chip.textContent;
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

async function route(force = false) {
  const name = ROUTES[currentRoute()] ? currentRoute() : "dashboard";
  if (lastRoute === "master" && name !== "master" && Master.dirty && !confirm("You have unsaved changes in the master file. Leave without saving?")) {
    history.replaceState(null, "", "#/master"); return;
  }
  if (lastRoute === "answer-bank" && name !== "answer-bank" && Bank.dirty) {
    if (!confirm("You have an unsaved answer. Leave without saving?")) { history.replaceState(null, "", "#/answer-bank"); return; }
    Bank.dirty = false;
  }
  const sameRoute = name === lastRoute;
  lastRoute = name;
  $$("#nav a").forEach((a) => a.classList.toggle("active", a.dataset.route === name));
  if (!force && sameRoute && name !== "dashboard" && name !== "master" && $("#view").dataset.route === name) {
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
window.addEventListener("hashchange", () => route());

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
  $("#refresh").onclick = async () => { await loadOverview(true); route(true); };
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
  notesFlush();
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
  notesFlush();
  const files = a.files.filter((x) => x.kind !== "notes").sort((x, y) => TAB_ORDER.indexOf(x.kind) - TAB_ORDER.indexOf(y.kind) || x.name.localeCompare(y.name));
  const tabs = (a.reviewed && files.some((x) => x.kind === "analysis") ? [{ key: "overview", label: "Overview" }] : [])
    .concat([{ key: "notes", label: a.files.some((x) => x.kind === "notes") ? "Notes ●" : "Notes", notes: true }])
    .concat(files.map((x) => {
      const unique = x.kind !== "attachment" && files.filter((y) => y.kind === x.kind).length === 1;
      return { key: unique ? x.kind : x.name, label: unique ? TAB_LABEL[x.kind] : x.name, file: x };
    }));
  const root = $("#drawer-root");
  root.innerHTML = `<div class="drawer-backdrop"></div>
    <aside class="drawer${localStorage.getItem("drawer-full") === "1" ? " full" : ""}" role="dialog" aria-label="${esc(a.title)}">
      <div class="drawer-head">
        <div class="top"><div style="flex:1;min-width:0"><h2>${esc(a.title)}</h2>
          <div class="meta"><span>${esc(a.company)}</span>${a.location ? `<span>· ${esc(a.location)}</span>` : ""}<span>· ${fmtDate(a.date)}</span>${scorePill(a)}${a.decision ? `<span class="muted">${esc(a.decision)}</span>` : ""}</div></div>
          <button class="btn sm ghost" id="d-full"></button>
          <button class="btn sm ghost" id="d-close" aria-label="Close" title="Close (Esc)">${ICON.close}</button></div>
        <div class="tabs" role="tablist">${tabs.map((t) => `<button role="tab" data-key="${esc(t.key)}">${esc(t.label)}</button>`).join("")}</div>
      </div>
      <div class="drawer-tools" id="d-tools"></div>
      <div class="drawer-body" id="d-body"></div>
    </aside>`;
  const onKey = (e) => { if (e.key === "Escape") closeDrawer(); };
  document.addEventListener("keydown", onKey);
  $(".drawer-backdrop", root).onclick = () => closeDrawer();
  $("#d-close", root).onclick = () => closeDrawer();
  const fullBtn = $("#d-full", root), drawerEl = $(".drawer", root);
  const paintFull = () => {
    const on = drawerEl.classList.contains("full");
    const label = on ? "Exit full screen" : "Full screen";
    fullBtn.innerHTML = on ? ICON.shrink : ICON.expand;
    fullBtn.title = label; fullBtn.setAttribute("aria-label", label); fullBtn.setAttribute("aria-pressed", on);
  };
  fullBtn.onclick = () => { drawerEl.classList.toggle("full"); localStorage.setItem("drawer-full", drawerEl.classList.contains("full") ? "1" : "0"); paintFull(); };
  paintFull();
  const show = (key) => {
    const t = tabs.find((x) => x.key === key) || tabs[0];
    if (!t) { $("#d-body").innerHTML = `<div class="empty"><strong>This folder is empty</strong></div>`; return; }
    if (drawerState.tab === "notes" && t.key !== "notes") notesFlush();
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
  if (t.notes) return renderNotes(a, body, tools);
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

/* ---------------------------------------------------------------- notes tab (notes.md in the folder) */
const Notes = { folder: null, sha: "", text: "", saved: "", timer: null, saving: null, conflict: false };
const notesStatus = (msg, cls = "faint") => { const el = $("#n-status"); if (el) { el.className = cls; el.textContent = msg; } };

async function notesFlush(keepalive = false) {
  clearTimeout(Notes.timer); Notes.timer = null;
  if (!Notes.folder || Notes.conflict || Notes.text === Notes.saved) return;
  if (Notes.saving && !keepalive) { await Notes.saving; if (Notes.text === Notes.saved) return; }
  const folder = Notes.folder, text = Notes.text;
  if (keepalive) {   // the page is closing: fire and forget
    fetch("/api/notes", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json", "X-JobFit-UI": "1" }, body: JSON.stringify({ folder, text, sha: Notes.sha }) });
    return;
  }
  notesStatus("Saving…");
  Notes.saving = (async () => {
    try {
      const { status, data } = await api("/api/notes", { body: { folder, text, sha: Notes.sha }, allowError: true });
      if (Notes.folder !== folder) return;
      if (data?.ok) {
        Notes.sha = data.sha; Notes.saved = text;
        if (Notes.text === text) notesStatus(`Saved ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`);
        const a = (store.apps || []).find((x) => x.folder === folder);
        if (a && data.exists && !a.files.some((x) => x.kind === "notes")) {
          a.files.push({ name: "notes.md", path: `${a.path}/notes.md`, ext: ".md", kind: "notes", size: 0 });
          const b = $('.tabs button[data-key="notes"]'); if (b) b.textContent = "Notes ●";
        }
      } else if (status === 409) {
        Notes.conflict = true;
        notesStatus("Not saved: changed elsewhere", "bad-text");
        const box = $("#n-conflict"); if (box) { box.hidden = false; $(".msg", box).textContent = data.message; }
      } else {
        notesStatus("Not saved", "bad-text"); toast(data?.message || data?.error || "Could not save the notes.", "bad");
      }
    } catch (e) { notesStatus("Not saved", "bad-text"); toast(e.message, "bad"); }
  })();
  await Notes.saving; Notes.saving = null;
}
window.addEventListener("beforeunload", () => notesFlush(true));

async function renderNotes(a, body, tools) {
  await notesFlush();
  tools.innerHTML = `<span class="faint">Your private notes for this application, saved automatically to <code>notes.md</code> in its folder.</span><span class="spacer"></span>
    <span id="n-status" class="faint"></span>
    <button class="btn sm" data-open="${esc(a.path)}">${ICON.folder}Folder</button>`;
  $("[data-open]", tools).onclick = async (e) => { try { await api("/api/open", { body: { path: e.currentTarget.dataset.open } }); } catch (err) { toast(err.message, "bad"); } };
  body.innerHTML = `<div class="loading" style="padding:30px 24px"><span class="spinner"></span>Loading…</div>`;
  let info;
  try { info = await api(`/api/notes?folder=${encodeURIComponent(a.folder)}`); }
  catch (e) {
    const msg = e.message === "Not found"
      ? "The control panel needs a restart to use notes: click “Stop the UI” at the bottom left, then start it again."
      : e.message;
    body.innerHTML = `<div class="pad"><div class="error-box">${esc(msg)}</div></div>`; return;
  }
  if (drawerState?.folder !== a.folder || drawerState?.tab !== "notes") return;
  Object.assign(Notes, { folder: a.folder, sha: info.sha, text: info.text, saved: info.text, conflict: false });
  body.innerHTML = `<div class="pad notes-pad">
      <div class="note warn" id="n-conflict" hidden><span class="msg"></span> <button class="btn sm" id="n-reload">Reload notes</button></div>
      <textarea class="notes-box" id="n-text" spellcheck="true" placeholder="Write anything about this application: who you spoke to, dates, interview impressions, salary talk, follow-ups to do…"></textarea>
    </div>`;
  const ta = $("#n-text", body);
  ta.value = info.text;
  notesStatus(info.exists && info.modified ? `Last saved ${fmtDate(info.modified.slice(0, 10))} ${info.modified.slice(11, 16)}` : "");
  ta.oninput = () => {
    Notes.text = ta.value;
    if (Notes.conflict) return;
    notesStatus("Unsaved changes…");
    clearTimeout(Notes.timer); Notes.timer = setTimeout(() => notesFlush(), 800);
  };
  ta.onkeydown = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); notesFlush(); } };
  $("#n-reload", body).onclick = () => {
    if (Notes.text !== Notes.saved && !confirm("Reload the notes from disk? Text you typed since the last save will be replaced (copy it first if you need it).")) return;
    Notes.folder = null; renderNotes(a, body, tools);
  };
  if (!info.text) ta.focus();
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

/* ================================================================ interview answer bank */
const LANGS = { en: "English", es: "Español" };
const Bank = { data: null, lang: localStorage.getItem("bank-lang") || "en", openId: null, dirty: false };
const today = () => new Date().toISOString().slice(0, 10);
const blanksIn = (t) => (String(t || "").match(/\[(add|research):[^\]]*\]/gi) || []).length;
const tr = (obj, lang) => (obj && (obj[lang] || "")) || "";
const anyLang = (obj, lang) => tr(obj, lang) || tr(obj, lang === "en" ? "es" : "en");
const qid = (text, used) => { let b = String(text).toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().split(/\s+/).slice(0, 6).join("-") || "question", id = b, i = 2; while (used.has(id)) id = `${b}-${i++}`; return id; };
const segHtml = (name, cur) => `<span class="seg" data-seg="${name}">${Object.entries(LANGS).map(([k, l]) => `<button type="button" data-v="${k}" class="${k === cur ? "on" : ""}">${l}</button>`).join("")}</span>`;

async function loadBank() { Bank.data = await api("/api/answers"); $("#nav-bank").textContent = Bank.data.questions.length || ""; return Bank.data; }

async function pageAnswerBank(view) {
  const d = await loadBank();
  const cats = d.categories;
  const f = (store.filters.bank ||= { q: "", cat: "", status: "" });
  view.innerHTML = `
    <div class="page-head"><div><h1>Answer bank</h1><p>Your default answers to the questions almost every interview asks, in English and Spanish. <code>/interview-prep</code> starts from these (approved ones most of all) and Practice turns them into flashcards. Saved in <code>${esc(d.path)}</code>.</p></div>
      <div class="row">${segHtml("lang", Bank.lang)}<button class="btn" id="b-add">+ Add question</button><button class="btn primary" id="b-draft" title="Runs /answer-bank: drafts missing questions and translations, never changes existing answers">${ICON.play}${d.questions.length ? "Draft missing answers" : "Draft my answer bank"}</button></div></div>
    <div id="b-msg"></div>
    ${d.questions.length ? `<div class="filters">
      <div class="search">${ICON.search}<input class="input" type="search" name="q" placeholder="Search questions and answers…" value="${esc(f.q)}"></div>
      <select class="input" name="cat"><option value="">All categories</option>${Object.entries(cats).map(([k, l]) => `<option value="${k}"${f.cat === k ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>
      <select class="input" name="status">${[["", "Any status"], ["draft", "Drafts"], ["approved", "Approved"], ["blanks", "Has blanks to fill"], ["missing", "Missing this language"]].map(([v, l]) => `<option value="${v}"${f.status === v ? " selected" : ""}>${l}</option>`).join("")}</select>
    </div><div class="result-count" id="b-count"></div>` : ""}
    <div id="b-list"></div>`;
  const msg = $("#b-msg");
  if (!d.valid) msg.innerHTML = `<div class="error-box" style="margin-bottom:14px">${esc(d.message)}</div>`;
  else if (d.questions.length) msg.innerHTML = `<p class="muted" style="margin:-8px 0 14px">${esc(d.message)}</p>`;
  if (!d.exists || (!d.questions.length && d.valid)) {
    $("#b-list").innerHTML = `<div class="card empty"><strong>No answers yet</strong>Press <b>Draft my answer bank</b>: Claude drafts about 40 common questions with answers in English and Spanish from your master profile and your existing cheatsheets, leaving <mark class="blank">[add: …]</mark> blanks for details only you know. Then edit and approve them here.</div>`;
  }
  $("#b-draft").onclick = () => startRun("answer-bank");
  $("[data-seg=lang]", view).onclick = (e) => { const b = e.target.closest("[data-v]"); if (!b) return; if (Bank.dirty && !confirm("Discard your unsaved edit?")) return; Bank.dirty = false; Bank.lang = b.dataset.v; localStorage.setItem("bank-lang", Bank.lang); route(true); };
  $("#b-add").onclick = () => { if (!d.valid) return toast("Fix the file problems first.", "bad"); if (Bank.dirty && !confirm("Discard your unsaved edit?")) return; Bank.openId = "__new__"; render(); };
  const bar = $(".filters", view);
  if (bar) bar.addEventListener("input", (e) => { if (e.target.name) { f[e.target.name] = e.target.value; render(); } });

  function visible() {
    const terms = f.q.toLowerCase().split(/\s+/).filter(Boolean);
    return d.questions.filter((q) => {
      if (f.cat && q.category !== f.cat) return false;
      if (f.status === "draft" && q.status === "approved") return false;
      if (f.status === "approved" && q.status !== "approved") return false;
      if (f.status === "blanks" && !blanksIn(tr(q.answer, Bank.lang))) return false;
      if (f.status === "missing" && tr(q.answer, Bank.lang).trim()) return false;
      if (terms.length) { const blob = [q.id, ...Object.values(q.question || {}), ...Object.values(q.answer || {})].join(" ").toLowerCase(); if (!terms.every((t) => blob.includes(t))) return false; }
      return true;
    });
  }
  function head(q) {
    const ans = tr(q.answer, Bank.lang), n = blanksIn(ans);
    return `<div class="qa-head" data-id="${esc(q.id)}"><div style="flex:1;min-width:0"><div class="q">${esc(anyLang(q.question, Bank.lang))}</div>
      <div class="excerpt">${ans ? esc(ans.replace(/\*\*/g, "").slice(0, 200)) : `<i>No ${LANGS[Bank.lang]} answer yet</i>`}</div></div>
      ${n ? `<span class="pill moderate" title="[add: …] blanks to fill">${n} blank${n > 1 ? "s" : ""}</span>` : ""}
      <span class="pill ${q.status === "approved" ? "approved" : "draft"}">${q.status === "approved" ? "approved" : "draft"}</span></div>`;
  }
  function editor(q) {
    const col = (lang) => `<div class="col"><div class="lang">${LANGS[lang]}</div>
      <div class="field"><label>Question</label><input class="input" data-f="question.${lang}" value="${esc(tr(q.question, lang))}"></div>
      <div class="field"><label>Key points <span class="faint">(one per line, 3–4 short cues)</span></label><textarea class="input" rows="4" data-f="key_points.${lang}">${esc(((q.key_points || {})[lang] || []).join("\n"))}</textarea></div>
      <div class="field"><label>Answer <span class="faint" data-wc="${lang}"></span></label><textarea class="input" rows="12" data-f="answer.${lang}">${esc(tr(q.answer, lang))}</textarea></div></div>`;
    return `<div class="qa-edit">
      <div class="row"><div class="field" style="min-width:220px"><label>Category</label><select class="input" data-f="category">${Object.entries(cats).map(([k, l]) => `<option value="${k}"${q.category === k ? " selected" : ""}>${esc(l)}</option>`).join("")}</select></div>
        <label class="check" style="margin-top:18px;display:inline-flex;gap:6px;align-items:center"><input type="checkbox" data-f="approved"${q.status === "approved" ? " checked" : ""}> Approved (my final wording)</label>
        <span class="spacer"></span><span class="faint" style="font-size:12px">${q.updated ? `Updated ${fmtDate(q.updated)} · ` : ""}id: <code>${esc(q.id || "(new)")}</code></span></div>
      <div class="qa-cols">${col(Bank.lang)}${col(Bank.lang === "en" ? "es" : "en")}</div>
      <div class="field"><label>Private notes <span class="faint">(never used in answers)</span></label><textarea class="input" rows="2" data-f="notes">${esc(q.notes || "")}</textarea></div>
      <div class="row"><button class="btn primary" data-act="save">${ICON.save}Save</button><button class="btn" data-act="approve">${ICON.check}Save &amp; approve</button><button class="btn" data-act="cancel">Cancel</button><span class="spacer"></span>${q.id ? `<button class="btn danger" data-act="delete">Delete</button>` : ""}</div>
      <p class="faint" style="margin:0;font-size:12px"><mark class="blank">[add: …]</mark> = a detail to fill in · <span class="ph">{company}</span> <span class="ph">{role}</span> = filled per job by /interview-prep · **bold** works for STAR labels.</p></div>`;
  }
  function render() {
    const list = $("#b-list");
    if (!d.questions.length && Bank.openId !== "__new__") return;
    const rows = visible();
    if ($("#b-count")) $("#b-count").textContent = `${rows.length} of ${d.questions.length} questions`;
    const groups = Object.keys(cats).map((c) => [c, rows.filter((q) => q.category === c)]).filter(([, l]) => l.length);
    let html = Bank.openId === "__new__" ? `<div class="bank-group"><div class="section-title">New question</div><div class="qa open" data-id="__new__">${editor({ category: f.cat || "basic", status: "draft", question: {}, answer: {}, key_points: {} })}</div></div>` : "";
    html += groups.map(([c, l]) => `<div class="bank-group"><div class="section-title">${esc(cats[c])} · ${l.length}</div><div class="bank-list">${l.map((q) => `<div class="qa${q.id === Bank.openId ? " open" : ""}" data-id="${esc(q.id)}">${head(q)}${q.id === Bank.openId ? editor(q) : ""}</div>`).join("")}</div></div>`).join("");
    list.innerHTML = html || (d.questions.length ? emptyFiltered("questions") : "");
    const open = $(".qa.open", list);
    if (open) wireEditor(open);
  }
  function wireEditor(box) {
    const wc = () => $$("[data-wc]", box).forEach((s) => { const t = $(`[data-f="answer.${s.dataset.wc}"]`, box).value.trim(); const w = t ? t.split(/\s+/).length : 0; s.textContent = w ? `· ${w} words ≈ ${Math.round(w / 2.3)} s spoken` : ""; });
    box.addEventListener("input", () => { Bank.dirty = true; wc(); }); wc();
    $$("[data-act]", box).forEach((b) => (b.onclick = () => act(b.dataset.act, box)));
    box.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
  async function act(a, box) {
    const id = box.dataset.id;
    if (a === "cancel") { if (Bank.dirty && !confirm("Discard your changes to this answer?")) return; Bank.dirty = false; Bank.openId = null; render(); return; }
    let qs = d.questions.map((x) => structuredClone(x));
    if (a === "delete") {
      if (!confirm("Delete this question and its answers in both languages? (A backup of the file is kept in ui/.backups/.)")) return;
      qs = qs.filter((x) => x.id !== id);
    } else {
      const val = (k) => $(`[data-f="${k}"]`, box).value;
      const q = id === "__new__" ? { id: "", status: "draft", notes: "" } : qs.find((x) => x.id === id);
      for (const l of Object.keys(LANGS)) {
        (q.question ||= {})[l] = val(`question.${l}`).trim();
        (q.answer ||= {})[l] = val(`answer.${l}`).replace(/\s+$/, "");
        (q.key_points ||= {})[l] = val(`key_points.${l}`).split("\n").map((s) => s.trim()).filter(Boolean);
      }
      q.category = val("category"); q.notes = val("notes");
      q.status = a === "approve" || $('[data-f="approved"]', box).checked ? "approved" : "draft";
      q.updated = today();
      if (!q.question.en && !q.question.es) return toast("Write the question in at least one language.", "bad");
      if (!q.id) { q.id = qid(q.question.en || q.question.es, new Set(qs.map((x) => x.id))); qs.push(q); }
    }
    const r = await api("/api/answers", { body: { questions: qs, sha: d.sha }, allowError: true });
    const res = r.data || {};
    if (r.status === 200 && res.ok) {
      d.questions = qs; d.sha = res.sha; Bank.dirty = false; Bank.openId = null;
      $("#b-msg").innerHTML = `<p class="muted" style="margin:-8px 0 14px">${esc(res.message.replace(/^Saved\. /, ""))}</p>`;
      $("#nav-bank").textContent = qs.length || "";
      toast(a === "delete" ? "Deleted." : "Saved.", "good"); render();
    } else if (r.status === 409) {
      toast(res.message, "bad", 9000);
    } else toast(res.message || res.error || "Not saved.", "bad", 9000);
  }
  $("#b-list").addEventListener("click", (e) => {
    const h = e.target.closest(".qa-head"); if (!h) return;
    const id = h.dataset.id;
    if (Bank.openId === id) return;
    if (Bank.dirty && !confirm("Discard your unsaved edit?")) return;
    Bank.dirty = false; Bank.openId = id; render();
  });
  Bank.openId = Bank.openId === "__new__" ? null : Bank.openId;
  render();
}

/* ================================================================ practice flashcards */
const Practice = { deck: localStorage.getItem("practice-deck") || "bank", lang: localStorage.getItem("practice-lang") || "en", cats: null, approvedOnly: false, size: null, study: null, progress: {}, timer: null };

async function pagePractice(view) {
  const [bank, prog] = await Promise.all([loadBank(), api("/api/practice/progress")]);
  await loadOverview();
  Practice.progress = prog;
  const jobs = store.apps.filter((a) => a.prep);
  if (Practice.deck !== "bank" && !jobs.some((a) => a.folder === Practice.deck)) Practice.deck = "bank";
  let cards = [], groups = [], title = "";
  if (Practice.deck === "bank") {
    title = "Common questions";
    cards = bank.questions.filter((q) => anyLang(q.answer, Practice.lang)).map((q) => ({
      id: `bank:${q.id}:${Practice.lang}`, group: q.category, groupLabel: bank.categories[q.category] || q.category,
      question: anyLang(q.question, Practice.lang), answer: tr(q.answer, Practice.lang),
      fallback: !tr(q.answer, Practice.lang) ? anyLang(q.answer, Practice.lang) : "",
      points: ((q.key_points || {})[Practice.lang] || []).length ? q.key_points[Practice.lang] : [], approved: q.status === "approved",
    }));
    if (Practice.approvedOnly) cards = cards.filter((c) => c.approved);
    groups = Object.entries(bank.categories).filter(([k]) => cards.some((c) => c.group === k));
  } else {
    const deck = await api(`/api/practice/deck?folder=${encodeURIComponent(Practice.deck)}`);
    const a = jobs.find((x) => x.folder === Practice.deck);
    title = `${a.title} · ${a.company}`;
    cards = deck.cards.map((c) => ({ id: c.id, group: c.section, groupLabel: c.section, question: c.question, answer: c.answer, points: [], tag: c.tag }));
    groups = deck.sections.map((s) => [s, s]);
  }
  const key = Practice.deck + "|" + Practice.lang;
  if (!Practice.cats || Practice.cats.key !== key) Practice.cats = { key, on: new Set(groups.map(([k]) => k)) };
  Practice.size ||= localStorage.getItem("practice-size") || "10";
  Practice.study ??= localStorage.getItem("practice-study") === "1";
  const step = (n, label, body) => `<div class="setup-step"><div class="setup-label"><span class="n">${n}</span>${label}</div><div class="setup-body">${body}</div></div>`;
  view.innerHTML = `
    <div class="page-head"><div><h1>Practice</h1><p>Choose what to practise, then press <b>Play</b>. Answer each question out loud before revealing yours; cards you mark <b>Needs work</b> come back more often.</p></div></div>
    <div class="practice-layout"><div>
      <section class="card setup" id="p-setup">
        ${step(1, "Deck", `<select class="input" id="p-deck" style="width:100%;max-width:460px"><option value="bank"${Practice.deck === "bank" ? " selected" : ""}>Common questions (answer bank, ${bank.questions.length})</option>
          ${jobs.length ? `<optgroup label="A job's interview cheatsheet">${jobs.map((a) => `<option value="${esc(a.folder)}"${Practice.deck === a.folder ? " selected" : ""}>${esc(a.title)} · ${esc(a.company)}</option>`).join("")}</optgroup>` : ""}</select>`)}
        ${Practice.deck === "bank" ? step(2, "Language", `<div class="row">${segHtml("plang", Practice.lang)}<label class="check"><input type="checkbox" id="p-appr"${Practice.approvedOnly ? " checked" : ""}> Approved answers only</label></div>`)
          : step(2, "Language", `<span class="muted">The cheatsheet's own language.</span>`)}
        ${step(3, "Categories", `<div class="chips" id="p-chips">${groups.map(([k, l]) => `<button class="chip${Practice.cats.on.has(k) ? " on" : ""}" data-k="${esc(k)}">${esc(l)} · ${cards.filter((c) => c.group === k).length}</button>`).join("")}</div>
          ${groups.length > 1 ? `<div class="row" style="margin-top:6px"><button class="btn sm ghost" data-all="1">Select all</button><button class="btn sm ghost" data-all="0">Clear</button></div>` : ""}`)}
        ${step(4, "Session length", `<span class="seg" id="p-size">${[["10", "10 cards"], ["20", "20 cards"], ["all", "All cards"]].map(([v, l]) => `<button type="button" data-v="${v}" class="${Practice.size === v ? "on" : ""}">${l}</button>`).join("")}</span>`)}
        ${step(5, "Before the flashcards", `<span class="seg" id="p-study"><button type="button" data-v="0" class="${Practice.study ? "" : "on"}">Go straight to flashcards</button><button type="button" data-v="1" class="${Practice.study ? "on" : ""}">Study answers first</button></span>
          <ul class="opt-help" id="p-study-help">
            <li data-v="0" class="${Practice.study ? "" : "on"}"><b>Go straight to flashcards:</b> one question at a time with the timer running. You answer out loud from memory first, then reveal your answer and rate yourself. Best once you know your answers, to test recall.</li>
            <li data-v="1" class="${Practice.study ? "on" : ""}"><b>Study answers first:</b> you first see all of this session's questions with your key points and full answers side by side, to read through at your own pace (no timer, no rating). Then press <i>Start flashcards</i> to be tested on the same cards. Best when the answers are new to you.</li>
          </ul>`)}
        <div class="setup-foot"><div id="p-avail" class="muted"></div><span class="spacer"></span>
          <button class="btn primary play" id="p-play">${ICON.play}Play</button></div>
      </section>
      <div id="p-study-view" hidden></div>
      <div id="p-session" hidden>
        <div class="session-bar"><span id="p-count" class="muted"></span><span class="session-track"><span id="p-bar"></span></span><button class="btn sm" id="p-end">End session</button></div>
        <div id="p-card"></div>
        <p class="faint" style="font-size:12px;margin-top:10px">Keys: <kbd>Space</kbd> show answer · <kbd>K</kbd> key points · <kbd>1</kbd> needs work · <kbd>2</kbd> nailed it · <kbd>N</kbd> skip · <kbd>Esc</kbd> end</p>
      </div>
    </div>
    <aside class="card"><div class="row" style="margin-bottom:12px"><h2>Progress</h2><span class="spacer"></span><button class="btn sm ghost" id="p-reset">Reset</button></div><div class="prog" id="p-prog"></div></aside></div>`;

  // ---------------- setup
  $("#p-deck").onchange = (e) => { Practice.deck = e.target.value; localStorage.setItem("practice-deck", Practice.deck); route(true); };
  const seg = $("[data-seg=plang]", view);
  if (seg) seg.onclick = (e) => { const b = e.target.closest("[data-v]"); if (!b) return; Practice.lang = b.dataset.v; localStorage.setItem("practice-lang", Practice.lang); route(true); };
  if ($("#p-appr")) $("#p-appr").onchange = (e) => { Practice.approvedOnly = e.target.checked; route(true); };
  $("#p-chips").onclick = (e) => { const c = e.target.closest("[data-k]"); if (!c) return; const on = Practice.cats.on; on.has(c.dataset.k) ? on.delete(c.dataset.k) : on.add(c.dataset.k); c.classList.toggle("on", on.has(c.dataset.k)); avail(); };
  $$("[data-all]", view).forEach((b) => (b.onclick = () => { Practice.cats.on = new Set(b.dataset.all === "1" ? groups.map(([k]) => k) : []); $$("#p-chips .chip").forEach((c) => c.classList.toggle("on", Practice.cats.on.has(c.dataset.k))); avail(); }));
  $("#p-size").onclick = (e) => { const b = e.target.closest("[data-v]"); if (!b) return; Practice.size = b.dataset.v; localStorage.setItem("practice-size", Practice.size); $$("#p-size button").forEach((x) => x.classList.toggle("on", x === b)); avail(); };
  const prefix = Practice.deck === "bank" ? `bank:` : `job:${Practice.deck}:`;
  $("#p-reset").onclick = async () => { if (!confirm(`Clear your Nailed it / Needs work history for ${Practice.deck === "bank" ? "the common questions (both languages)" : "this job's deck"}?`)) return; await api("/api/practice/reset", { body: { prefix } }); Practice.progress = await api("/api/practice/progress"); renderProgress(); avail(); toast("Progress cleared."); };
  $("#p-study").onclick = (e) => { const b = e.target.closest("[data-v]"); if (!b) return; Practice.study = b.dataset.v === "1"; localStorage.setItem("practice-study", b.dataset.v); $$("#p-study button").forEach((x) => x.classList.toggle("on", x === b)); $$("#p-study-help li").forEach((x) => x.classList.toggle("on", x.dataset.v === b.dataset.v)); };
  $("#p-play").onclick = () => (Practice.study ? study() : play());
  $("#p-end").onclick = () => finish();

  const pool = () => cards.filter((c) => Practice.cats.on.has(c.group));
  const sessionSize = () => Practice.size === "all" ? pool().length : Math.min(+Practice.size, pool().length);
  function avail() {
    const p = pool(), fresh = p.filter((c) => !Practice.progress[c.id]).length, weak = p.filter((c) => Practice.progress[c.id]?.last === "needs_work").length;
    $("#p-avail").innerHTML = p.length ? `<b>${sessionSize()}</b> of ${p.length} cards this session · ${fresh} new · ${weak} need work`
      : (cards.length ? "Select at least one category." : Practice.deck === "bank" ? (bank.questions.length ? "No answers match: switch off “Approved answers only”." : `Your answer bank is empty: <a href="#/answer-bank">draft it first</a>.`) : "This cheatsheet has no questions with answers.");
    $("#p-play").disabled = !p.length;
  }
  function weight(c) {
    const p = Practice.progress[c.id];
    if (!p) return 3;                                   // never practised
    if (p.last === "needs_work") return 4 + Math.min(p.needs_work, 4);
    return Math.max(0.4, 2 / (1 + p.nailed));            // nailed: fades as you keep nailing it
  }
  function draw(list, n) {                              // weighted sample without repeats
    const left = [...list], out = [];
    while (out.length < n && left.length) {
      let r = Math.random() * left.reduce((s, c) => s + weight(c), 0), i = 0;
      for (; i < left.length - 1; i++) { r -= weight(left[i]); if (r <= 0) break; }
      out.push(left.splice(i, 1)[0]);
    }
    return out;
  }
  function renderProgress() {
    const rows = groups.map(([k, l]) => {
      const g = cards.filter((c) => c.group === k), n = g.filter((c) => Practice.progress[c.id]?.last === "nailed").length, w = g.filter((c) => Practice.progress[c.id]?.last === "needs_work").length;
      return `<div><div class="row" style="justify-content:space-between"><span>${esc(l)}</span><span class="faint">${n}/${g.length}</span></div>
        <div class="track" title="${n} nailed · ${w} need work · ${g.length - n - w} not practised"><span class="n" style="width:${(n / g.length) * 100}%"></span><span class="w" style="width:${(w / g.length) * 100}%"></span></div></div>`;
    });
    const all = cards.length, nailed = cards.filter((c) => Practice.progress[c.id]?.last === "nailed").length;
    $("#p-prog").innerHTML = all ? `<div class="faint">${nailed} of ${all} cards nailed on the last try</div>${rows.join("")}<div class="faint" style="font-size:11.5px"><span class="dot ok"></span> nailed &nbsp; <span class="dot warn"></span> needs work</div>` : `<span class="faint">No cards yet.</span>`;
  }

  // ---------------- session
  let session = null, card = null, t0 = 0, stopped = null, stage = 0;
  const fmtS = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  function study(queue) {
    const q = queue || draw(pool(), sessionSize());
    if (!q.length) return;
    const host = $("#p-study-view");
    $("#p-setup").hidden = true; $("#p-session").hidden = true; host.hidden = false;
    host.innerHTML = `<div class="session-bar"><span class="muted">Study: ${q.length} card${q.length > 1 ? "s" : ""} · read each answer, then start the flashcards</span><span class="spacer"></span>
        <button class="btn sm" data-s="back">Change settings</button><button class="btn primary" data-s="go">${ICON.play}Start flashcards</button></div>
      <div class="study-list">${q.map((c, i) => `<div class="study-row"><div class="study-q"><div class="cat">${i + 1} · ${esc(c.groupLabel)}</div><div class="sq">${esc(c.question)}</div>
          ${c.points.length ? `<ul class="study-kp">${c.points.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}</div><div class="study-a" data-i="${i}"></div></div>`).join("")}</div>
      <div class="row end" style="margin-top:14px"><button class="btn primary" data-s="go">${ICON.play}Start flashcards</button></div>`;
    $$(".study-a", host).forEach((el) => { const c = q[+el.dataset.i]; renderMd(el, c.answer || c.fallback); el.innerHTML = el.innerHTML.replace(/\{(company|role)\}/g, '<span class="ph">{$1}</span>'); });
    $$("[data-s]", host).forEach((b) => (b.onclick = () => {
      host.hidden = true;
      if (b.dataset.s === "go") play([...q].sort(() => Math.random() - 0.5));
      else { $("#p-setup").hidden = false; avail(); }
    }));
    $("#view").scrollTop = 0;
  }
  function play(queue) {
    const q = queue || draw(pool(), sessionSize());
    if (!q.length) return;
    session = { queue: q, i: -1, results: [] };
    $("#p-setup").hidden = true; $("#p-study-view").hidden = true; $("#p-session").hidden = false;
    next();
  }
  function tick() {
    const el = $("#p-timer"); if (!el) return;
    const s = ((stopped ?? Date.now()) - t0) / 1000;
    el.className = `timer ${s >= 120 ? "over" : s > 90 ? "long" : s >= 60 ? "good" : ""}`;
    $(".t", el).textContent = fmtS(s);
    $(".bar span", el).style.width = `${Math.min(100, (s / 180) * 100)}%`;
    $(".hint", el).textContent = stopped == null ? (s < 30 ? "speak your answer…" : s < 60 ? "keep going: aim for 60–90 s" : s <= 90 ? "good length" : "wrap it up") :
      (s < 30 ? "short: add an example or a number" : s < 60 ? "a bit short for most questions" : s <= 90 ? "good length" : "long: tighten it to under 90 s");
  }
  function next() {
    session.i++;
    if (session.i >= session.queue.length) return finish();
    card = session.queue[session.i]; stage = 0; stopped = null; t0 = Date.now();
    const total = session.queue.length;
    $("#p-count").textContent = `Card ${session.i + 1} of ${total}`;
    $("#p-bar").style.width = `${(session.i / total) * 100}%`;
    const p = Practice.progress[card.id];
    $("#p-card").innerHTML = `<div class="flash">
      <div class="row"><span class="cat">${esc(card.groupLabel)}${card.tag ? ` · ${esc(card.tag)}` : ""}</span><span class="spacer"></span><span class="faint" style="font-size:12px">${p ? `${p.nailed}× nailed · ${p.needs_work}× needs work` : "new card"}</span></div>
      <div class="question">${esc(card.question)}</div>
      <div class="timer" id="p-timer"><span class="t">0:00</span><span class="bar"><span></span></span><span class="hint faint"></span></div>
      <div id="p-kp"></div><div id="p-ans"></div>
      <div class="actions" id="p-act"></div></div>`;
    actions(); clearInterval(Practice.timer); Practice.timer = setInterval(tick, 250); tick();
  }
  function actions() {
    const a = $("#p-act");
    if (stage < 2) a.innerHTML = `${card.points.length && stage === 0 ? `<button class="btn" data-a="kp">Show key points<kbd>K</kbd></button>` : ""}<button class="btn primary" data-a="reveal">Show my answer<kbd>Space</kbd></button><span class="spacer"></span><button class="btn ghost" data-a="skip">Skip<kbd>N</kbd></button>`;
    else a.innerHTML = `<button class="btn warnb" data-a="needs_work">Needs work<kbd>1</kbd></button><button class="btn good" data-a="nailed">Nailed it<kbd>2</kbd></button><span class="spacer"></span><button class="btn ghost" data-a="skip">Skip<kbd>N</kbd></button>`;
    $$("[data-a]", a).forEach((b) => (b.onclick = () => doAct(b.dataset.a)));
  }
  function showPoints() {
    if (!card.points.length) return;
    $("#p-kp").innerHTML = `<div class="keypoints"><b>Key points</b><ul>${card.points.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>`;
    stage = Math.max(stage, 1);
  }
  async function doAct(a) {
    if (!session || !card) return;
    if (a === "kp" && stage === 0) { showPoints(); actions(); return; }
    if (a === "reveal" && stage < 2) {
      if (stopped == null) stopped = Date.now();
      showPoints(); stage = 2; tick();
      const host = $("#p-ans");
      host.innerHTML = `<div class="reveal">${card.fallback ? `<div class="note warn" style="margin-bottom:10px">No ${LANGS[Practice.lang]} answer yet; showing the other language.</div>` : ""}<div class="ans"></div></div>`;
      renderMd($(".ans", host), card.answer || card.fallback);
      $$(".ans", host).forEach((el) => (el.innerHTML = el.innerHTML.replace(/\{(company|role)\}/g, '<span class="ph">{$1}</span>')));
      actions(); return;
    }
    if (a === "skip") { session.results.push({ card, result: "skipped" }); next(); return; }
    if ((a === "nailed" || a === "needs_work") && stage === 2) {
      const seconds = (stopped - t0) / 1000;
      session.results.push({ card, result: a, seconds });
      try { Practice.progress[card.id] = await api("/api/practice/rate", { body: { id: card.id, result: a, seconds } }); }
      catch (e) { toast(e.message, "bad"); }
      renderProgress(); next();
    }
  }
  function finish() {
    clearInterval(Practice.timer);
    if (!session) return;
    const r = session.results, nailed = r.filter((x) => x.result === "nailed"), weak = r.filter((x) => x.result === "needs_work"), skipped = r.filter((x) => x.result === "skipped");
    const timed = r.filter((x) => x.seconds), avg = timed.length ? timed.reduce((s, x) => s + x.seconds, 0) / timed.length : 0;
    const weakCards = weak.map((x) => x.card);
    $("#p-count").textContent = "Session finished"; $("#p-bar").style.width = "100%";
    $("#p-card").innerHTML = `<div class="flash">
      <div class="cat">Session summary</div>
      <div class="question">${r.length ? `${nailed.length} nailed · ${weak.length} need work${skipped.length ? ` · ${skipped.length} skipped` : ""}` : "No cards answered"}</div>
      ${timed.length ? `<p class="muted" style="margin:0 0 12px">Average speaking time <b>${fmtS(avg)}</b> ${avg < 60 ? "(a little short: aim for 60–90 s)" : avg <= 90 ? "(right in the 60–90 s range)" : "(a little long: aim for under 90 s)"}.</p>` : ""}
      ${weakCards.length ? `<div class="section-title" style="margin-top:6px">Practise these again</div><ul style="margin:0 0 6px;padding-left:20px">${weakCards.map((c) => `<li>${esc(c.question)}</li>`).join("")}</ul>` : ""}
      <div class="actions">
        ${weakCards.length ? `<button class="btn primary" data-f="weak">${ICON.play}Retry the ${weakCards.length} that need work</button>` : ""}
        <button class="btn${weakCards.length ? "" : " primary"}" data-f="again">${ICON.play}New session, same settings</button>
        <span class="spacer"></span><button class="btn" data-f="setup">Change settings</button></div></div>`;
    const done = session; session = null; card = null;
    $$("[data-f]", $("#p-card")).forEach((b) => (b.onclick = () => {
      if (b.dataset.f === "weak") play(weakCards.sort(() => Math.random() - 0.5));
      else if (b.dataset.f === "again") play();
      else { $("#p-session").hidden = true; $("#p-setup").hidden = false; avail(); }
    }));
    return done;
  }
  const onKey = (e) => {
    if (currentRoute() !== "practice" || e.target.closest?.("input,textarea,select") || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (!session) {                                     // setup screen: Enter starts
      if (k === "enter" && !$("#p-setup").hidden && !$("#p-play").disabled && !e.target.closest?.("button")) { e.preventDefault(); Practice.study ? study() : play(); }
      return;
    }
    if (k === "escape") { e.preventDefault(); finish(); return; }
    const map = { " ": "reveal", k: "kp", 1: "needs_work", 2: "nailed", n: "skip" };
    if (map[k]) { e.preventDefault(); doAct(map[k]); }
  };
  document.addEventListener("keydown", onKey);
  cleanup.push(() => { document.removeEventListener("keydown", onKey); clearInterval(Practice.timer); });
  renderProgress(); avail();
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
    reads: ["job_posting.txt", "analysis.json", "*_FitReport.md", "*_ApplicationKit.html", "master profile", "answer bank (profile/interview_answers.yaml)"],
    writes: ["applications/<folder>/<prefix>_InterviewPrep.md", "git commit (when set up)"],
  },
  "answer-bank": {
    triggers: ["/answer-bank", "/answer-bank <extra questions or a category>", "Answer bank page: Draft missing answers"],
    reads: ["master profile", "all *_InterviewPrep.md", "all analysis.json (recurring gaps)", "the answer bank itself"],
    writes: ["profile/interview_answers.yaml (via jobfit answers --merge: adds questions, fills empty slots only)", "git commit (when set up)"],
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
          ${flowStep(7, "ai", "Interview prep (on request)", "ai", "<code>/interview-prep</code> reads one review folder plus your answer bank (<code>/answer-bank</code> drafts it; you approve answers on the Answer bank page) and writes a cheatsheet: pitch, STAR story bank, likely questions with answers tailored from your approved ones, honest gap answers, questions to ask. Practise any of it as flashcards on the Practice page.", ["profile/interview_answers.yaml", "…_InterviewPrep.md"])}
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
  Object.assign(ROUTES, { dashboard: pageDashboard, applications: pageApplications, "interview-prep": pageInterviewPrep, "learning-guides": pageGuides, master: pageMaster, docs: pageDocs, "answer-bank": pageAnswerBank, practice: pagePractice });
  marked.use({ gfm: true, breaks: false });
  try {
    const ov = await loadOverview(true);
    if (ov.job) { Run.attach(ov.job); }
    loadBank().catch(() => {});
  } catch (e) { $("#view").innerHTML = `<div class="error-box">Can't reach the local server: ${esc(e.message)}. Is <code>python -m ui</code> still running?</div>`; return; }
  route();
})();
