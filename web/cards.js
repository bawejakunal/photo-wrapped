/* Photo Wrapped — renders single-year stats into screenshot-ready cards. */
export const FORMATS = { portrait: 1350, story: 1920 };
export const CARD_IDS = ["title", "month", "gear", "keep", "focal", "golden", "streak", "places", "palette", "sum"];

function isPhotos(s = S) {
  return s?.meta?.source?.kind === "photos" || s?.meta?.hide_keep === true;
}
function nounWord(s = S) {
  return s?.meta?.noun || (isPhotos(s) ? "photos" : "frames");
}

const $ = (s, r = document) => r.querySelector(s);

let FORMAT = "portrait";
let S = null;

const fmt = (n) => (n == null ? "—" : Number(n).toLocaleString("en-US"));
const pct = (x, d = 0) => (x == null ? "—" : (x * 100).toFixed(d) + "%");
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dstr = (iso, wd) => {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (wd ? dt.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" }) + ", " : "") + MON[m - 1] + " " + d;
};
const shortBody = (n) => String(n || "").replace(/^Canon EOS /, "EOS ").replace(/^Ray-Ban Meta Smart Glasses/, "Ray-Ban Meta");

const FIELDS = {
  title: ["total", "months"],
  month: ["busiest_month", "busiest_day", "months"],
  gear: ["top_bodies", "top_lenses"],
  keep: ["keep"],
  focal: ["focal"],
  golden: ["golden_hour"],
  streak: ["streak"],
  places: ["places"],
  palette: ["palette"],
  sum: ["total", "busiest_month", "top_bodies", "keep", "focal", "golden_hour", "streak"],
};

function chipFor(id) {
  const P = S.provenance || {};
  const lab = S.meta.label;
  if (lab === "real") return "";
  const bad = (FIELDS[id] || []).filter((f) => (P[f] || lab) !== "real");
  if (!bad.length) return "";
  return `<div class="chip">SAMPLE DATA${bad.length < (FIELDS[id] || []).length ? " · PARTIAL" : ""}</div>`;
}

const SVG_THEME = {
  "c-title":  { ink: "#f5f1e8", ink2: "rgba(245,241,232,.80)", ink3: "rgba(245,241,232,.52)", barOff: "rgba(245,241,232,.15)", rule: "rgba(245,241,232,.14)" },
  "c-month":  { ink: "#181614", ink2: "rgba(24,22,20,.78)",    ink3: "rgba(24,22,20,.53)",    barOff: "rgba(24,22,20,.13)",    rule: "rgba(24,22,20,.12)" },
  "c-keep":   { ink: "#f6efe9", ink2: "rgba(246,239,233,.80)", ink3: "rgba(246,239,233,.52)", barOff: "rgba(246,239,233,.14)", rule: "rgba(246,239,233,.14)" },
  "c-focal":  { ink: "#f2f6fa", ink2: "rgba(242,246,250,.80)", ink3: "rgba(242,246,250,.53)", barOff: "rgba(242,246,250,.14)", rule: "rgba(242,246,250,.14)" },
  "c-golden": { ink: "#1f1710", ink2: "rgba(31,23,16,.78)",    ink3: "rgba(31,23,16,.53)",    barOff: "rgba(31,23,16,.12)",    rule: "rgba(31,23,16,.12)" },
  "c-night":  { ink: "#f0f2f7", ink2: "rgba(240,242,247,.80)", ink3: "rgba(240,242,247,.53)", barOff: "rgba(240,242,247,.14)", rule: "rgba(240,242,247,.14)" },
};

function monthBars(months, hi, th, w = 912, h = 250) {
  const max = Math.max(...months, 1), bw = w / 12, g = 14;
  return `<svg width="${w}" height="${h + 48}" viewBox="0 0 ${w} ${h + 48}" style="color:var(--a)">` + months.map((v, i) => {
    const bh = v ? Math.max(8, (v / max) * h) : 4, x = i * bw + g / 2;
    const on = i === hi;
    return `<rect x="${x}" y="${h - bh}" width="${bw - g}" height="${bh}" rx="8" fill="${on ? "currentColor" : th.barOff}"/>` +
      `<text x="${x + (bw - g) / 2}" y="${h + 36}" text-anchor="middle" font-size="24" font-weight="700" fill="${on ? th.ink : th.ink3}">${MON[i][0]}</text>` +
      (on ? `<text x="${x + (bw - g) / 2}" y="${h - bh - 14}" text-anchor="middle" font-size="28" font-weight="800" fill="${th.ink}">${fmt(v)}</text>` : "");
  }).join("") + `</svg>`;
}

function ring(frac, th, size = 560, stroke = 58) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, f = Math.max(0, Math.min(1, frac));
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" style="color:var(--a)">
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${th.barOff}" stroke-width="${stroke}"/>
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round"
      stroke-dasharray="${c * f} ${c}" transform="rotate(-90 ${size / 2} ${size / 2})"/></svg>`;
}

function sunArc(th, w = 912) {
  const cx = w / 2, r = 350, y0 = 370, H = 470;
  const P = (a) => [cx + r * Math.cos((a * Math.PI) / 180), y0 - r * Math.sin((a * Math.PI) / 180)];
  const seg = (a0, a1) => {
    const [x0, yy0] = P(a0), [x1, yy1] = P(a1);
    return `<path d="M${x0} ${yy0} A${r} ${r} 0 0 1 ${x1} ${yy1}" stroke="currentColor" stroke-width="38" fill="none" stroke-linecap="round"/>`;
  };
  return `<svg width="${w}" height="${H}" viewBox="0 0 ${w} ${H}" style="color:var(--a)">
    <path d="M${cx - r} ${y0} A${r} ${r} 0 0 1 ${cx + r} ${y0}" stroke="${th.barOff}" stroke-width="38" fill="none" stroke-linecap="round"/>
    ${seg(180, 152)}${seg(28, 0)}
    <circle cx="${cx}" cy="${y0 - 190}" r="106" fill="currentColor" opacity=".16"/>
    <circle cx="${cx}" cy="${y0 - 190}" r="62" fill="currentColor"/>
    <line x1="${cx - r - 40}" y1="${y0 + 36}" x2="${cx + r + 40}" y2="${y0 + 36}" stroke="${th.rule}" stroke-width="3"/>
    <text x="${cx - r}" y="${y0 + 84}" text-anchor="middle" font-size="24" font-weight="700" fill="${th.ink3}">SUNRISE +1h</text>
    <text x="${cx + r}" y="${y0 + 84}" text-anchor="middle" font-size="24" font-weight="700" fill="${th.ink3}">SUNSET −1h</text></svg>`;
}

function focalBars(b, th, w = 912, h = 260) {
  const max = Math.max(...b.map((x) => x.count), 1), bw = w / b.length, top = b.findIndex((x) => x.count === max);
  return `<svg width="${w}" height="${h + 92}" viewBox="0 0 ${w} ${h + 92}" style="color:var(--a)">` + b.map((x, i) => {
    const bh = Math.max(6, (x.count / max) * h), xx = i * bw + 9, on = i === top;
    return `<rect x="${xx}" y="${h - bh}" width="${bw - 18}" height="${bh}" rx="10" fill="${on ? "currentColor" : th.barOff}"/>
      <text x="${xx + (bw - 18) / 2}" y="${h + 38}" text-anchor="middle" font-size="25" font-weight="800" fill="${on ? th.ink : th.ink2}">${esc(x.label)}</text>
      <text x="${xx + (bw - 18) / 2}" y="${h + 72}" text-anchor="middle" font-size="21" fill="${th.ink3}">${esc(x.name)}</text>` +
      (on ? `<text x="${xx + (bw - 18) / 2}" y="${h - bh - 14}" text-anchor="middle" font-size="28" font-weight="800" fill="${th.ink}">${pct(x.share)}</text>` : "");
  }).join("") + `</svg>`;
}

function streakDots(n, w = 912) {
  const cap = Math.min(n, 31), per = Math.min(cap, 16), rows = Math.ceil(cap / per), d = Math.min(76, (w - (per - 1) * 14) / per);
  let s = `<svg width="${w}" height="${rows * (d + 14)}" viewBox="0 0 ${w} ${rows * (d + 14)}" style="color:var(--a)">`;
  for (let i = 0; i < cap; i++) {
    s += `<circle cx="${d / 2 + (i % per) * (d + 14)}" cy="${d / 2 + Math.floor(i / per) * (d + 14)}" r="${d / 2}" fill="currentColor" opacity="${0.4 + 0.6 * ((i + 1) / cap)}"/>`;
  }
  return s + `</svg>`;
}

function shell(id, n, N, cls, kicker, inner, foot = "") {
  return `<div class="slot"><div class="card-frame"><section class="card ${cls}" id="card-${id}" data-card="${id}">
    <i class="vf tl"></i><i class="vf tr"></i><i class="vf bl"></i><i class="vf br"></i>${chipFor(id)}
    <div class="top"><span>${esc(kicker)}</span><span class="frame">${String(n).padStart(2, "0")} / ${String(N).padStart(2, "0")}</span></div>
    <div class="body">${inner}</div>
    <div class="foot"><span><b>${esc(footName())}</b> · ${S.meta.year}</span><span class="src">${foot}</span></div>
  </section></div></div>`;
}

function whoLabel() {
  return (S.meta.owner || "").trim();
}
function titleKicker(year) {
  const who = whoLabel();
  return who ? `${esc(who)}’s ${year}` : `Your ${year}`;
}
function footName() {
  return whoLabel() || "Photo Wrapped";
}

function cards() {
  const M = S.meta, Y = M.year, list = [];
  const photos = isPhotos(S);
  const noun = nounWord(S);
  if (S.empty) {
    return [shell("title", 1, 1, "c-title", "Photo Wrapped",
      `<div class="h1">No photos in ${Y}</div><p class="lede">Nothing in this selection falls in ${Y}. Try another year.</p>`)];
  }
  const phoneOnly = S.phone_only;
  const cam = S.kinds.camera || 0;
  const body0 = S.top_bodies[0];
  const camBody = S.top_camera_body || body0;
  const showKeep = !photos;
  const showStreak = !photos || !S.meta.hide_streak;
  const showPlaces = Boolean(S.places && S.places.top && S.places.top.length) && (!photos || !S.meta.hide_places);
  const showPalette = Boolean(S.palette && S.palette.colors && S.palette.colors.length);
  // title, month, gear, focal, golden, sum — plus optional keep/streak/places/palette
  const N = 6 + (showKeep ? 1 : 0) + (showStreak ? 1 : 0) + (showPlaces ? 1 : 0) + (showPalette ? 1 : 0);
  let seq = 0;
  const n = () => { seq += 1; return seq; };

  list.push(shell("title", n(), N, "c-title", "Photo Wrapped",
    `<div class="kicker">${titleKicker(Y)}</div><div class="sp"></div>
     <div class="huge">${fmt(S.total)}</div>
     <div class="h2" style="margin-top:6px">${photos ? `${noun} you picked` : phoneOnly ? "frames in your pocket" : "frames clicked"}</div>
     <p class="lede">${photos
      ? `From <b>${fmt(S.total)}</b> photos you picked. Peak month: <b>${esc(S.busiest_month.name)}</b> across <b>${fmt(S.active_days)}</b> days.`
      : phoneOnly
        ? `The <b>pocket year</b>: every frame came from a phone${S.kinds.glasses ? " or smart glasses" : ""}. Peak month: <b>${esc(S.busiest_month.name)}</b>.`
        : `<b>${fmt(cam)}</b> on the ${esc(shortBody(camBody.name))}${S.kinds.phone ? `, ${fmt(S.kinds.phone)} on phone` : ""}. Peak month: <b>${esc(S.busiest_month.name)}</b>.`}</p>
     <div class="sp"></div>${monthBars(S.months, S.busiest_month.index, SVG_THEME["c-title"], 912, 170)}`,
    "Swipe for your year →"));

  const bd = S.busiest_day;
  list.push(shell("month", n(), N, "c-month", "Busiest",
    `<div class="kicker">Busiest month</div><div class="big" style="font-size:200px;margin-top:10px">${esc(S.busiest_month.name)}</div>
     <p class="lede"><b>${fmt(S.busiest_month.count)}</b> ${noun} — <b>${pct(S.busiest_month.share)}</b> of your whole year.</p>
     <div class="sp"></div>${monthBars(S.months, S.busiest_month.index, SVG_THEME["c-month"], 912, 230)}<div class="sp"></div>
     <div class="kicker">Busiest day</div>
     ${bd ? `<div class="h2" style="margin-top:12px;white-space:nowrap">${esc(dstr(bd.date, true))}</div><p class="lede" style="margin-top:14px"><b>${fmt(bd.count)}</b> ${noun} in a single day</p>` : `<div class="h2">—</div>`}`));

  const lenses = S.top_lenses || [];
  const bodyRows = S.top_bodies.slice(0, 3).map((b, i) => `<div class="row"><span class="n">${i + 1}</span><span class="t">${esc(b.name)}</span><span class="v">${fmt(b.count)}</span></div>`).join("");
  const selfies = S.selfies;
  list.push(shell("gear", n(), N, "c-gear", photos ? "Camera mix" : "Your gear",
    `<div class="kicker">${photos ? "Top camera" : "Top body"}</div><div class="h2" style="margin-top:14px;font-size:104px">${esc(body0.name)}</div>
     <p class="lede" style="margin-top:20px"><b>${pct(body0.share)}</b> of the year · ${fmt(body0.count)} ${noun}</p>
     <div class="pillbar" style="height:20px"><i style="width:${body0.share * 100}%"></i></div>
     <div class="sp2"></div>
     <div class="kicker">${photos ? "Lens mix" : "Top lens"}</div>
     ${lenses.length ? `<div class="h2" style="margin-top:14px;font-size:84px">${esc(lenses[0].name)}</div>
       <p class="lede" style="margin-top:20px"><b>${pct(lenses[0].share)}</b> of ${photos ? "photos" : "lens-tagged frames"}</p>
       <div class="sp"></div><div class="rows">${lenses.slice(0, 3).map((l, i) => `<div class="row"><span class="n">${i + 1}</span><span class="t">${esc(l.name)}</span><span class="v">${fmt(l.count)}</span></div>`).join("")}</div>
       ${photos && selfies ? `<p class="note">Front camera (selfies): <b>${pct(selfies.share)}</b> · ${fmt(selfies.count)} photos</p>` : ""}`
      : `<div class="h2" style="margin-top:14px;font-size:72px">Fixed lens${phoneOnly ? "es" : ""}</div>
         <p class="lede">${phoneOnly ? "Phone and glasses cameras don’t swap glass, so there’s no lens story this year." : "No lens metadata was found for this year."}</p>
         ${bodyRows ? `<div class="sp"></div><div class="rows">${bodyRows}</div>` : ""}`}`));

  const K = S.keep, kr = K.rate;
  const verdict = kr == null ? "" : kr < 0.25 ? "Ruthless editor." : kr < 0.45 ? "Tough editor." : kr < 0.65 ? "Selective eye." : "Generous curator.";
  if (showKeep) {
    list.push(shell("keep", n(), N, "c-keep", "The cull",
      kr == null ? `<div class="kicker">Keep rate</div><div class="big" style="margin-top:14px">—</div>
          <p class="lede">No reject, pick or rating flags in ${Y}${phoneOnly ? " — phone frames skip the Lightroom cull" : " — the cull hasn’t happened yet"}.</p>`
        : `<div class="kicker">Keep rate</div><div style="position:relative;width:560px;margin:34px auto 10px">
          ${ring(kr, SVG_THEME["c-keep"])}<div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center">
            <div class="big" style="font-size:190px">${pct(kr)}</div><div class="kicker" style="font-size:26px;color:var(--ink)">survived</div></div></div>
         <p class="lede" style="text-align:center"><b>${fmt(K.kept)}</b> kept · <b>${fmt(K.rejected)}</b> rejected<br><span class="muted">${esc(verdict)}</span></p>
         ${K.picked != null && K.picked > 0 ? `<p class="note" style="text-align:center">${fmt(K.picked)} flagged as picks</p>` : ""}`));
  }

  const F = S.focal;
  list.push(shell("focal", n(), N, "c-focal", photos ? "Favorite look" : "Favorite focal length",
    F ? `<div class="kicker">You love</div><div class="huge" style="font-size:330px">${F.favorite_mm}<span style="font-size:130px">mm</span></div>
        <p class="lede" style="margin-top:10px"><b>${esc(F.style)}</b> framing · <b>${pct(F.favorite_share)}</b> of your shots${photos ? " (35mm equivalent)" : ""}</p><div class="sp2"></div>
        ${focalBars(F.buckets, SVG_THEME["c-focal"])}`
      : `<div class="kicker">Favorite focal length</div><div class="h1" style="margin-top:20px">Fixed${phoneOnly ? " lens" : ""}</div>
        <p class="lede">No focal-length data this year${phoneOnly && !photos ? " — phone cameras are fixed lenses" : ""}.</p>`));

  const G = S.golden_hour;
  const night = S.time_of_day?.night_owl;
  const nightLead = photos && night && G && night.share > (G.share || 0);
  const goldenLede = nightLead
    ? `of your photos were shot late (<b>10pm–5am</b>). Golden hour was ${pct(G && G.share)}.`
    : `of your ${noun} were shot in <b>golden hour</b> — the hour after sunrise or before sunset.`;
  const goldenNote = nightLead
    ? `${fmt(night.count)} of ${fmt(night.of)} photos`
    : `${fmt(G && G.count)} of ${fmt(G && G.of)} ${noun}${photos && night && !nightLead ? ` · night owl ${pct(night.share)}` : ""}`;
  const goldenCls = nightLead ? "c-night" : "c-golden";
  list.push(shell("golden", n(), N, goldenCls, nightLead ? "Night owl" : "Golden hour",
    G && G.share != null ? `<div class="kicker">${nightLead ? "After dark" : "Chasing the light"}</div>${sunArc(SVG_THEME[goldenCls])}
        <div class="big" style="margin-top:18px;font-size:220px">${pct(nightLead ? night.share : G.share)}</div>
        <p class="lede">${goldenLede}</p>
        <p class="note">${goldenNote}</p>`
      : `<div class="kicker">Golden hour</div><div class="h1" style="margin-top:20px">—</div><p class="lede">Not enough timestamp data.</p>`,
    G ? esc(G.method) : ""));

  const T = S.streak;
  if (showStreak) {
    list.push(shell("streak", n(), N, "c-streak", "On a roll",
      T ? `<div class="kicker">Longest shooting streak</div><div class="huge" style="font-size:340px">${T.days}<span style="font-size:120px"> day${T.days > 1 ? "s" : ""}</span></div>
          <p class="lede"><b>${esc(dstr(T.start))}</b>${T.days > 1 ? ` → <b>${esc(dstr(T.end))}</b>` : ""}<br><span class="muted">${T.days > 1 ? `A ${photos ? "photo" : "frame"} every single day.` : "Back-to-back days were rare this year."}</span></p>
          <div class="sp"></div>${streakDots(T.days)}
          ${S.active_days ? `<p class="note">${fmt(S.active_days)} days with ${photos ? "photos" : "a camera in hand"} this year.</p>` : ""}`
        : `<div class="kicker">Longest streak</div><div class="h1">—</div>`));
  }

  if (showPlaces) {
    const P = S.places;
    const topPlace = P.top[0];
    list.push(shell("places", n(), N, "c-places", "Locations",
      `<div class="kicker">Your top locations</div>
       <div class="h1" style="margin-top:18px;font-size:112px;color:var(--a)">${esc(topPlace.city)}</div>
       ${topPlace.region ? `<p class="lede" style="margin-top:14px">${esc(topPlace.region)}</p>` : ""}
       <div class="sp2"></div>
       <div class="rows">${P.top.map((c, i) => `<div class="row"><span class="n">${i + 1}</span><span class="t">${esc(c.name)}</span><span class="v">${fmt(c.count)}</span></div>`).join("")}</div>
       <p class="note">Based on ${fmt(P.gps_photos)} geotagged ${noun}</p>`));
  }

  if (showPalette) {
    const pal = S.palette;
    const swatches = pal.colors.map((c) =>
      `<div class="swatch"><div class="swatch-fill" style="background:${esc(c.hex)}"></div><span class="swatch-hex">${esc(c.hex.toUpperCase())}</span></div>`).join("");
    list.push(shell("palette", n(), N, "c-palette", "Color palette",
      `<div class="kicker">Palette</div>
       <div class="h1" style="margin-top:16px;font-size:108px">What’s on your palette?</div>
       <div class="sp2"></div>
       <div class="swatches">${swatches}</div>
       <p class="note">Sampled from ${fmt(pal.sampled)} photos</p>`));
  }

  const t = (k, v, s, sm) => `<div class="tile"><div class="k">${k}</div><div><div class="v ${sm ? "sm" : ""}">${v}</div>${s ? `<div class="s">${s}</div>` : ""}</div></div>`;
  const keepTile = photos
    ? t("Selfies", selfies ? pct(selfies.share) : "—", selfies ? fmt(selfies.count) + " front camera" : "no front camera")
    : t("Keep rate", pct(kr), kr == null ? "not culled" : fmt(K.kept) + " kept");
  const eighthTile = showPlaces
    ? t("Top location", esc(S.places.top[0].city), esc(S.places.top[0].region || `${fmt(S.places.top[0].count)} ${noun}`), 1)
    : t("Busiest day", bd ? esc(dstr(bd.date)) : "—", bd ? `${fmt(bd.count)} ${noun}` : "", 1);
  list.push(shell("sum", n(), N, "c-sum", "Your year in a nutshell",
    `<div class="h1" style="font-size:110px;margin-bottom:40px">${Y}, <span style="color:var(--a)">wrapped.</span></div>
     <div class="tiles">
      ${t(photos ? "Photos" : "Frames", fmt(S.total), photos ? "you picked" : `${fmt(S.active_days)} active days`)}
      ${t("Busiest month", esc(S.busiest_month.name), fmt(S.busiest_month.count) + " " + noun)}
      ${t(photos ? "Top camera" : "Top body", esc(shortBody(body0.name)), pct(body0.share) + " of the year", 1)}
      ${keepTile}
      ${t("Favorite focal", F ? F.favorite_mm + "mm" : "—", F ? esc(F.style) : "fixed lens")}
      ${t("Golden hour", G && G.share != null ? pct(G.share) : "—", "of your " + noun)}
      ${t("Longest streak", (photos && S.meta.hide_streak) ? "—" : (T ? T.days + (T.days > 1 ? " days" : " day") : "—"), (photos && S.meta.hide_streak) ? "too few days" : (T ? esc(dstr(T.start)) : ""))}
      ${eighthTile}
     </div>`));
  return list;
}

export function getFormat() { return FORMAT; }
export function getStats() { return S; }

export function fit() {
  const root = document.documentElement.style;
  root.setProperty("--H", FORMATS[FORMAT] + "px");
  document.body.classList.toggle("fmt-story", FORMAT === "story");
  const bar = document.getElementById("bar");
  const actions = document.getElementById("actions");
  const dots = document.getElementById("dots");
  const banner = document.getElementById("banner");
  const barH = bar ? bar.getBoundingClientRect().height : 52;
  const actH = actions && !actions.hidden ? actions.getBoundingClientRect().height : 0;
  const dotsH = dots && dots.childElementCount ? Math.max(dots.getBoundingClientRect().height, 28) : 28;
  const banH = banner && banner.innerHTML && !banner.hidden ? banner.getBoundingClientRect().height + 8 : 0;
  root.setProperty("--bar-h", `${barH}px`);
  const pad = innerWidth <= 768 ? 24 : 80;
  const availW = Math.max(200, innerWidth - pad);
  const chrome = barH + actH + dotsH + banH + (innerWidth <= 768 ? 20 : 32);
  const availH = Math.max(220, innerHeight - chrome);
  const s = Math.min(availW / 1080, availH / FORMATS[FORMAT], innerWidth <= 768 ? 0.48 : 0.62);
  root.setProperty("--s", Math.max(0.18, s).toFixed(4));
}

export function setFormat(fmtName) {
  if (!FORMATS[fmtName]) return;
  FORMAT = fmtName;
  document.querySelectorAll("[data-fmt]").forEach((b) => b.classList.toggle("on", b.dataset.fmt === FORMAT));
  fit();
}

export function render(stats, opts = {}) {
  S = stats;
  const yr = $("#yr");
  if (yr) yr.textContent = S.meta.year;
  const banner = $("#banner");
  if (banner && opts.banner !== false) {
    const nts = (S.meta.notes || []).join(" ");
    const lab = S.meta.label;
    if (opts.bannerHtml != null) banner.innerHTML = opts.bannerHtml;
    else if (lab === "real") banner.innerHTML = nts ? esc(nts) : "";
    else banner.innerHTML = `<b>Sample data.</b> Cards marked SAMPLE are synthetic. ${esc(nts)}`;
  }
  $("#deck").innerHTML = cards().join("");
  fit();
  const done = () => { window.__ready = true; document.body.dataset.ready = "1"; };
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(done);
  else done();
}
