/*
 * BirdNET Birds Card for Home Assistant
 * Recent birds heard by BirdNET-Go, with photos and descriptions from Wikipedia.
 * https://github.com/jasipsw/ha-birdnet-birds-card
 *
 * Reads the sensors that BirdNET-Go creates through MQTT discovery
 * (sensor.birdnet_go_<source>_last_species, _scientific_name, _confidence) and their recent history.
 * Everything specific to an installation is a card option, set in the card's visual editor:
 *
 *   type: custom:birdnet-birds-card
 *   title: Recent birds
 *   count: 5                  # birds shown in total (the latest one large, the rest as a list)
 *   hours: 48                 # how far back to look
 *   threshold_entity: input_number.birdnet_minimum_confidence   # slider helper (optional)
 *   threshold: 0              # fixed minimum confidence in %, used when no threshold_entity is set
 *   exclude: []               # species never shown (common or scientific name)
 *   entities: []              # "last species" sensors to use; empty = every BirdNET-Go stream
 *   wiki_language: en         # Wikipedia language for photos and descriptions
 *   link: ""                  # optional link button, e.g. a public bird page
 *   link_text: All birds
 *   birdnet_link: ""          # optional link to the BirdNET-Go web page
 *   birdnet_link_text: BirdNET-Go
 *
 * Version 1.0.0, released 2026-12-19. MIT licence.
 */

const CARD_VERSION = "1.0.0";
const REPO_URL = "https://github.com/jasipsw/ha-birdnet-birds-card";
const WIKI_CACHE_KEY = "birdnet-birds-card-wiki-v1";
const DEFAULT_THRESHOLD_ENTITY = "input_number.birdnet_minimum_confidence";
const WIKI_CACHE_DAYS = 30;
const BAD = new Set(["", "unknown", "unavailable", "none", "null"]);

const wikiMem = {};
function wikiCacheLoad() {
  try { return JSON.parse(localStorage.getItem(WIKI_CACHE_KEY) || "{}"); } catch (e) { return {}; }
}
function wikiCacheSave(c) {
  try { localStorage.setItem(WIKI_CACHE_KEY, JSON.stringify(c)); } catch (e) { /* storage unavailable */ }
}

function wikiApi(lang) {
  const l = String(lang || "en").toLowerCase().replace(/[^a-z-]/g, "") || "en";
  return "https://" + l + ".wikipedia.org/api/rest_v1/page/summary/";
}

async function wikiSummary(title, lang) {
  const r = await fetch(wikiApi(lang) + encodeURIComponent(title.replace(/ /g, "_")), {
    headers: { Accept: "application/json" },
  });
  if (!r.ok) return null;
  const j = await r.json();
  if (!j || j.type === "disambiguation" || !j.extract) return null;
  return {
    title: j.title,
    extract: j.extract,
    image: (j.thumbnail && j.thumbnail.source) || (j.originalimage && j.originalimage.source) || "",
    url: (j.content_urls && j.content_urls.desktop && j.content_urls.desktop.page) || "",
  };
}

/* Look a species up by scientific name first (redirects to the right article), then by common name. */
function wikiLookup(common, scientific, lang) {
  const key = (lang || "en") + ":" + (scientific || common || "").toLowerCase();
  if (!key) return Promise.resolve(null);
  if (wikiMem[key]) return wikiMem[key];
  const cache = wikiCacheLoad();
  const hit = cache[key];
  if (hit && Date.now() - hit.t < WIKI_CACHE_DAYS * 86400000) {
    wikiMem[key] = Promise.resolve(hit.d);
    return wikiMem[key];
  }
  wikiMem[key] = (async () => {
    let d = null;
    try {
      if (scientific) d = await wikiSummary(scientific, lang);
      if (!d && common) d = await wikiSummary(common, lang);
    } catch (e) { d = null; }
    const c = wikiCacheLoad();
    c[key] = { t: Date.now(), d };
    wikiCacheSave(c);
    return d;
  })();
  return wikiMem[key];
}

/* Wikipedia thumbnails are ~320 px wide; ask for a sharper 640 px copy for the large photo. */
function big(url) {
  return /\/thumb\//.test(url) ? url.replace(/\/\d+px-([^/]+)$/, "/640px-$1") : url;
}

function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function ago(ms) {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return m + (m === 1 ? " minute ago" : " minutes ago");
  const h = Math.round(m / 60);
  if (h < 24) return h + (h === 1 ? " hour ago" : " hours ago");
  const d = Math.round(h / 24);
  return d + (d === 1 ? " day ago" : " days ago");
}

function clock(ms) {
  const d = new Date(ms);
  const sameDay = new Date().toDateString() === d.toDateString();
  return sameDay
    ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : d.toLocaleDateString([], { weekday: "short" }) + " " + d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/* History rows come back in compressed form ({s, lu}) or full form ({state, last_updated}). */
function rowState(r) { return r.s !== undefined ? r.s : r.state; }
function rowTime(r) {
  if (r.lu !== undefined) return r.lu * 1000;
  if (r.lc !== undefined) return r.lc * 1000;
  return Date.parse(r.last_updated || r.last_changed);
}

class BirdnetBirdsCard extends HTMLElement {
  setConfig(config) {
    this._config = Object.assign(
      {
        title: "Recent birds",
        count: 5,
        hours: 48,
        link: "",
        link_text: "All birds",
        birdnet_link: "",
        birdnet_link_text: "BirdNET-Go",
        wiki_language: "en",
        exclude: [],
      },
      config || {}
    );
    let ex = this._config.exclude || [];
    if (typeof ex === "string") ex = ex.split(",");
    this._exclude = new Set(ex.map((x) => String(x).trim().toLowerCase()).filter(Boolean));
    this._config.count = Math.max(1, parseInt(this._config.count, 10) || 5);
    this._config.hours = Math.max(1, parseFloat(this._config.hours) || 48);
    if (!this.shadowRoot) this.attachShadow({ mode: "open" });
    this._birds = this._birds || [];
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    const ids = this._speciesEntities();
    const th = this._config.threshold_entity && hass.states[this._config.threshold_entity];
    const stamp = ids.map((id) => (hass.states[id] ? hass.states[id].last_updated : "")).join("|")
      + "|" + (th ? th.state : "");
    if (stamp !== this._stamp) {
      this._stamp = stamp;
      clearTimeout(this._reloadTimer);
      // let the scientific-name and confidence sensors catch up with the species sensor
      this._reloadTimer = setTimeout(() => this._load(), 1500);
    }
  }

  connectedCallback() {
    this._tick = setInterval(() => this._render(), 60000);
  }

  disconnectedCallback() {
    clearInterval(this._tick);
    clearTimeout(this._reloadTimer);
  }

  getCardSize() { return 8; }
  getGridOptions() { return { columns: 12, rows: "auto", min_columns: 6 }; }
  static getStubConfig() {
    return { title: "Recent birds", count: 5, hours: 48, threshold_entity: DEFAULT_THRESHOLD_ENTITY };
  }

  /* Visual editor: every setting is a field, no YAML needed. */
  static getConfigForm() {
    const labels = {
      title: "Title",
      count: "Birds to show",
      hours: "Look back (hours)",
      threshold_entity: "Minimum-confidence slider (helper)",
      threshold: "Fixed minimum confidence",
      exclude: "Never show these species",
      entities: "BirdNET-Go streams to include",
      wiki_language: "Wikipedia language",
      link: "Link button address",
      link_text: "Link button text",
      birdnet_link: "BirdNET-Go page address",
      birdnet_link_text: "BirdNET-Go button text",
    };
    const helpers = {
      count: "The latest bird is shown large, the rest as a list.",
      threshold_entity: "A number helper (0-100 %) so the threshold can be changed from a dashboard. Leave empty to use the fixed value below.",
      threshold: "Used only when no slider helper is chosen. 0 shows everything.",
      exclude: "Common or scientific names, e.g. Harbor Seal. BirdNET also hears some mammals and frogs.",
      entities: "BirdNET-Go \"Last Species\" sensors. Leave empty to include every stream.",
      wiki_language: "Two-letter code, e.g. en, de, fr, nl.",
      link: "Optional. For example your own public bird page. Leave empty to hide the button.",
      birdnet_link: "Optional. The address of your BirdNET-Go web page. Leave empty to hide the button.",
    };
    return {
      schema: [
        { name: "title", selector: { text: {} } },
        {
          type: "grid",
          name: "",
          schema: [
            { name: "count", selector: { number: { min: 1, max: 12, mode: "box" } } },
            { name: "hours", selector: { number: { min: 1, max: 336, mode: "box", unit_of_measurement: "h" } } },
          ],
        },
        { name: "threshold_entity", selector: { entity: { domain: "input_number" } } },
        { name: "threshold", selector: { number: { min: 0, max: 100, mode: "slider", unit_of_measurement: "%" } } },
        { name: "exclude", selector: { text: { multiple: true } } },
        {
          type: "expandable",
          name: "",
          title: "More options",
          schema: [
            { name: "entities", selector: { entity: { domain: "sensor", multiple: true } } },
            { name: "wiki_language", selector: { text: {} } },
            { name: "link", selector: { text: { type: "url" } } },
            { name: "link_text", selector: { text: {} } },
            { name: "birdnet_link", selector: { text: { type: "url" } } },
            { name: "birdnet_link_text", selector: { text: {} } },
          ],
        },
      ],
      computeLabel: (s) => labels[s.name] || s.name,
      computeHelper: (s) => helpers[s.name],
    };
  }

  _speciesEntities() {
    if (this._config && Array.isArray(this._config.entities) && this._config.entities.length)
      return this._config.entities;
    if (!this._hass) return [];
    return Object.keys(this._hass.states)
      .filter((id) => /^sensor\.birdnet_go_.+_last_species$/.test(id))
      .sort();
  }

  /* Minimum confidence in %, from the helper if set, else the fixed value, else none. */
  _threshold() {
    const id = this._config.threshold_entity;
    const st = id && this._hass && this._hass.states[id];
    const v = st ? parseFloat(st.state) : parseFloat(this._config.threshold);
    return isNaN(v) ? 0 : v;
  }

  _sourceName(id) {
    const st = this._hass && this._hass.states[id];
    const fn = (st && st.attributes.friendly_name) || id;
    return fn.replace(/^BirdNET-Go\s*/i, "").replace(/\s*Last Species$/i, "").trim();
  }

  async _load() {
    if (!this._hass) return;
    const species = this._speciesEntities();
    if (!species.length) { this._birds = []; this._render(); return; }
    const sci = species.map((id) => id.replace(/_last_species$/, "_scientific_name"));
    const conf = species.map((id) => id.replace(/_last_species$/, "_confidence"));
    const all = species.concat(sci, conf).filter((id) => this._hass.states[id]);
    const end = new Date();
    const start = new Date(end.getTime() - this._config.hours * 3600000);
    let hist = {};
    try {
      hist = await this._hass.callWS({
        type: "history/history_during_period",
        start_time: start.toISOString(),
        end_time: end.toISOString(),
        entity_ids: all,
        minimal_response: true,
        no_attributes: true,
        significant_changes_only: false,
      });
    } catch (e) {
      hist = {};
    }

    // value of a companion sensor that changed within a few seconds of the species sensor
    const near = (rows, t) => {
      let best = null, bestD = 5000;
      for (const r of rows || []) {
        const d = Math.abs(rowTime(r) - t);
        if (d <= bestD && !BAD.has(String(rowState(r)).toLowerCase())) { best = rowState(r); bestD = d; }
      }
      return best;
    };

    const events = [];
    species.forEach((id, i) => {
      const rows = hist[id] || [];
      const source = this._sourceName(id);
      for (const r of rows) {
        const name = String(rowState(r));
        if (BAD.has(name.toLowerCase())) continue;
        const t = rowTime(r);
        events.push({
          name,
          scientific: near(hist[sci[i]], t) || "",
          confidence: parseFloat(near(hist[conf[i]], t)),
          time: t,
          source,
        });
      }
      // current state, in case history has not recorded it yet
      const st = this._hass.states[id];
      if (st && !BAD.has(String(st.state).toLowerCase())) {
        const s2 = this._hass.states[sci[i]], c2 = this._hass.states[conf[i]];
        events.push({
          name: st.state,
          scientific: s2 && !BAD.has(String(s2.state).toLowerCase()) ? s2.state : "",
          confidence: c2 ? parseFloat(c2.state) : NaN,
          time: Date.parse(st.last_updated),
          source,
        });
      }
    });

    events.sort((a, b) => b.time - a.time);
    const minConf = this._threshold();
    this._minConf = minConf;
    const seen = new Set();
    const birds = [];
    for (const e of events) {
      const k = e.name.toLowerCase();
      if (seen.has(k) || this._exclude.has(k) || this._exclude.has(e.scientific.toLowerCase())) continue;
      // below the minimum confidence: skipped (a detection with no confidence recorded is kept)
      if (minConf > 0 && !isNaN(e.confidence) && e.confidence < minConf) continue;
      seen.add(k);
      birds.push(e);
      if (birds.length >= this._config.count) break;
    }
    this._birds = birds;
    this._render();

    // fill in photos and descriptions as they arrive
    await Promise.all(
      birds.map(async (b) => {
        b.wiki = await wikiLookup(b.name, b.scientific, this._config.wiki_language);
      })
    );
    if (this._birds === birds) this._render();
  }

  _render() {
    if (!this.shadowRoot || !this._config) return;
    const c = this._config;
    const birds = this._birds || [];
    const top = birds[0];
    const rest = birds.slice(1);

    const conf = (b) => (isNaN(b.confidence) ? "" : `<span class="chip">${Math.round(b.confidence)}% sure</span>`);
    const wikiLink = (b, label) =>
      b.wiki && b.wiki.url
        ? `<a class="wiki" href="${esc(b.wiki.url)}" target="_blank" rel="noopener">${label}</a>`
        : "";

    const thId = c.threshold_entity;
    const thMissing = thId && this._hass && !this._hass.states[thId];
    const isAdmin = this._hass && this._hass.user && this._hass.user.is_admin;
    const noSensors = this._hass && !this._speciesEntities().length;
    const setup = noSensors
      ? `<div class="setup"><ha-icon icon="mdi:information-outline"></ha-icon><div>
           <b>No BirdNET-Go sensors found.</b> In BirdNET-Go, open Settings → Integrations → MQTT, point it at your
           Home Assistant MQTT broker and turn on <i>Home Assistant MQTT Discovery</i>.
           <a href="${REPO_URL}#readme" target="_blank" rel="noopener">Setup guide</a></div></div>`
      : thMissing
      ? `<div class="setup"><ha-icon icon="mdi:tune-variant"></ha-icon><div>
           The minimum-confidence slider <code>${esc(thId)}</code> doesn't exist yet.
           ${isAdmin && /^input_number\.[a-z0-9_]+$/.test(thId)
             ? `<button class="mk" type="button">Create it</button>`
             : `Create it under Settings → Devices &amp; services → Helpers → Number.`}</div></div>`
      : "";

    const hero = noSensors ? "" : top
      ? `
      <div class="hero">
        <div class="hero-img">${
          top.wiki && top.wiki.image
            ? `<div class="backdrop" style="background-image:url('${esc(top.wiki.image)}')"></div>
               <img src="${esc(big(top.wiki.image))}" data-fallback="${esc(top.wiki.image)}"
                    onerror="this.onerror=null;this.src=this.dataset.fallback" alt="${esc(top.name)}">`
            : `<ha-icon icon="mdi:bird"></ha-icon>`
        }</div>
        <div class="hero-body">
          <div class="label">Latest</div>
          <div class="name">${esc(top.name)}</div>
          ${top.scientific ? `<div class="sci">${esc(top.scientific)}</div>` : ""}
          <div class="chips">
            <span class="chip">${esc(ago(top.time))}</span>
            ${conf(top)}
            ${top.source ? `<span class="chip">${esc(top.source)}</span>` : ""}
          </div>
          ${top.wiki ? `<p class="extract">${esc(top.wiki.extract)}</p>` : ""}
          ${wikiLink(top, "Read more on Wikipedia")}
        </div>
      </div>`
      : `<div class="empty"><ha-icon icon="mdi:bird"></ha-icon><div>No birds heard in the last ${esc(c.hours)} hours${
          this._minConf > 0 ? ` at ${esc(Math.round(this._minConf))}% confidence or more` : ""}.</div></div>`;

    const list = rest.length
      ? `
      <div class="sub">Also heard recently</div>
      <ul class="list">
        ${rest
          .map(
            (b) => `
          <li>
            <a class="row" ${b.wiki && b.wiki.url ? `href="${esc(b.wiki.url)}" target="_blank" rel="noopener"` : ""}>
              <span class="thumb">${
                b.wiki && b.wiki.image
                  ? `<span class="backdrop" style="background-image:url('${esc(b.wiki.image)}')"></span>
                     <img src="${esc(b.wiki.image)}" alt="" loading="lazy">`
                  : `<ha-icon icon="mdi:bird"></ha-icon>`
              }</span>
              <span class="row-text">
                <span class="row-name">${esc(b.name)}</span>
                ${b.scientific ? `<span class="row-sci">${esc(b.scientific)}</span>` : ""}
              </span>
              <span class="row-meta">
                <span>${esc(clock(b.time))}</span>
                ${isNaN(b.confidence) ? "" : `<span class="muted">${Math.round(b.confidence)}%</span>`}
              </span>
            </a>
          </li>`
          )
          .join("")}
      </ul>`
      : "";

    this.shadowRoot.innerHTML = `
      <style>
        ha-card { overflow: hidden; }
        .head { display: flex; align-items: center; justify-content: space-between; padding: 16px 16px 8px; }
        .title { font-size: 1.25rem; font-weight: 500; }
        .head ha-icon { color: var(--primary-color); }
        .hero { display: grid; grid-template-columns: minmax(200px, 42%) 1fr; gap: 16px; padding: 8px 16px 16px; }
        /* whole photo shown (no cropping); a blurred copy fills the spare space (updated 2026-12-19) */
        .hero-img { position: relative; border-radius: 12px; overflow: hidden; background: var(--secondary-background-color);
                    aspect-ratio: 4 / 3; display: flex; align-items: center; justify-content: center; }
        .hero-img img { position: relative; width: 100%; height: 100%; object-fit: contain; display: block; }
        .backdrop { position: absolute; inset: -20px; background-size: cover; background-position: center;
                    filter: blur(18px) brightness(.75); }
        .hero-img ha-icon { --mdc-icon-size: 64px; color: var(--secondary-text-color); }
        .label { text-transform: uppercase; letter-spacing: .08em; font-size: .75rem; color: var(--primary-color); font-weight: 600; }
        .name { font-size: 1.6rem; font-weight: 600; line-height: 1.2; margin-top: 2px; }
        .sci { font-style: italic; color: var(--secondary-text-color); margin-top: 2px; }
        .chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 10px 0; }
        .chip { font-size: .8rem; padding: 3px 10px; border-radius: 999px; background: var(--secondary-background-color);
                color: var(--primary-text-color); }
        .extract { margin: 6px 0 8px; line-height: 1.45; color: var(--primary-text-color);
                   display: -webkit-box; -webkit-line-clamp: 5; -webkit-box-orient: vertical; overflow: hidden; }
        a { color: var(--primary-color); text-decoration: none; }
        a.wiki { font-size: .9rem; }
        .sub { padding: 4px 16px 4px; font-size: .8rem; text-transform: uppercase; letter-spacing: .08em;
               color: var(--secondary-text-color); border-top: 1px solid var(--divider-color); padding-top: 12px; }
        .list { list-style: none; margin: 0; padding: 4px 8px 8px; }
        .row { display: flex; align-items: center; gap: 12px; padding: 8px; border-radius: 10px; color: inherit; min-height: 56px; }
        a.row[href]:hover { background: var(--secondary-background-color); }
        .thumb { position: relative; width: 64px; height: 56px; flex: 0 0 64px; border-radius: 8px; overflow: hidden;
                 background: var(--secondary-background-color); display: flex; align-items: center; justify-content: center; }
        .thumb img { position: relative; width: 100%; height: 100%; object-fit: contain; }
        .thumb .backdrop { inset: -10px; filter: blur(8px) brightness(.75); }
        .thumb ha-icon { color: var(--secondary-text-color); }
        .row-text { flex: 1; min-width: 0; display: flex; flex-direction: column; }
        .row-name { font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .row-sci { font-style: italic; font-size: .85rem; color: var(--secondary-text-color);
                   white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .row-meta { display: flex; flex-direction: column; align-items: flex-end; font-size: .85rem; white-space: nowrap; }
        .muted { color: var(--secondary-text-color); }
        .foot { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 12px 16px 16px;
                border-top: 1px solid var(--divider-color); font-size: .8rem; color: var(--secondary-text-color); }
        .btns { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; }
        .btn-outline { background: transparent !important; color: var(--primary-color) !important;
                       box-shadow: inset 0 0 0 1px var(--primary-color); }
        .btn { display: inline-flex; align-items: center; gap: 6px; padding: 10px 16px; border-radius: 999px;
               background: var(--primary-color); color: var(--text-primary-color, #fff); font-weight: 500; font-size: .9rem; }
        .setup { display: flex; gap: 10px; align-items: flex-start; margin: 0 16px 12px; padding: 10px 12px;
                 border-radius: 10px; background: var(--secondary-background-color); font-size: .9rem; line-height: 1.4; }
        .setup ha-icon { color: var(--primary-color); flex: 0 0 auto; }
        .setup code { font-size: .85em; }
        .mk { margin-left: 6px; font: inherit; font-weight: 500; padding: 4px 12px; border-radius: 999px; border: 0;
              background: var(--primary-color); color: var(--text-primary-color, #fff); cursor: pointer; }
        .empty { padding: 32px 16px; text-align: center; color: var(--secondary-text-color); }
        .empty ha-icon { --mdc-icon-size: 48px; }
        @media (max-width: 600px) {
          .hero { grid-template-columns: 1fr; }
        }
      </style>
      <ha-card>
        <div class="head">
          <div class="title">${esc(c.title)}</div>
          <ha-icon icon="mdi:bird"></ha-icon>
        </div>
        ${setup}
        ${hero}
        ${list}
        <div class="foot">
          <span>Identified by sound with BirdNET${
            this._minConf > 0 ? ` · ${esc(Math.round(this._minConf))}% confidence or more` : ""} · photos and text from Wikipedia</span>
          <span class="btns">
            ${c.birdnet_link ? `<a class="btn btn-outline" href="${esc(c.birdnet_link)}" target="_blank" rel="noopener">${esc(c.birdnet_link_text)} <ha-icon icon="mdi:open-in-new" style="--mdc-icon-size:16px"></ha-icon></a>` : ""}
            ${c.link ? `<a class="btn" href="${esc(c.link)}" target="_blank" rel="noopener">${esc(c.link_text)} <ha-icon icon="mdi:open-in-new" style="--mdc-icon-size:16px"></ha-icon></a>` : ""}
          </span>
        </div>
      </ha-card>`;

    const mk = this.shadowRoot.querySelector(".mk");
    if (mk) mk.addEventListener("click", () => this._createHelper());
  }

  /* One-click creation of the slider helper named in threshold_entity (admins only). */
  async _createHelper() {
    const id = this._config.threshold_entity || DEFAULT_THRESHOLD_ENTITY;
    const slug = id.split(".")[1];
    try {
      await this._hass.callWS({
        type: "input_number/create",
        name: slug.replace(/_/g, " ").replace(/\bbirdnet\b/i, "BirdNET").replace(/^./, (x) => x.toUpperCase()),
        min: 0, max: 100, step: 1, initial: 75, mode: "slider",
        unit_of_measurement: "%", icon: "mdi:bird",
      });
    } catch (e) {
      // eslint-disable-next-line no-alert
      console.warn("birdnet-birds-card: could not create helper", e);
    }
  }
}

console.info(`%c BIRDNET-BIRDS-CARD %c ${CARD_VERSION} `, "background:#2e7d32;color:#fff;font-weight:700", "background:#e8f5e9;color:#2e7d32");

if (!customElements.get("birdnet-birds-card")) {
  customElements.define("birdnet-birds-card", BirdnetBirdsCard);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: "birdnet-birds-card",
    name: "BirdNET birds",
    description: "Recent birds heard by BirdNET-Go, with Wikipedia photos and descriptions.",
    preview: true,
    documentationURL: REPO_URL,
  });
}
