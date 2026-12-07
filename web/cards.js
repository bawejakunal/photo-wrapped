/* Photo Wrapped — renders stats.json into 9 screenshot-ready cards. */
export const FORMATS = { portrait: 1350, story: 1920 };
export const CARD_IDS = ["title", "month", "gear", "keep", "focal", "golden", "streak", "places", "palette", "yoy", "sum"];

function isPhotos(s = S) {
  return s?.meta?.source?.kind === "photos" || s?.meta?.hide_keep === true;
}
function nounWord(s = S) {
  return s?.meta?.noun || (isPhotos(s) ? "photos" : "frames");
}

const $ = (s, r = document) => r.querySelector(s);
const qs = new URLSearchParams(location.search);
export const EXPORT = qs.get("export") === "1";

let FORMAT = FORMATS[qs.get("format")] ? qs.get("format") : "portrait";
let S = null;
let showDownloads = !EXPORT;

const fmt = n => n == null ? "—" : Number(n).toLocaleString("en-US");
const pct = (x, d = 0) => x == null ? "—" : (x * 100).toFixed(d) + "%";
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dstr = (iso, wd) => {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (wd ? dt.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" }) + ", " : "") + MON[m - 1] + " " + d;
};
const shortBody = n => String(n || "").replace(/^Canon EOS /, "EOS ").replace(/^Ray-Ban Meta Smart Glasses/, "Ray-Ban Meta");

const FIELDS = {
  title: ["total", "months"], month: ["busiest_month", "busiest_day", "months"], gear: ["top_bodies", "top_lenses"],
  keep: ["keep"], focal: ["focal"], golden: ["golden_hour"], streak: ["streak"], yoy: ["yoy"],
  places: ["places"], palette: ["palette"],
  sum: ["total", "busiest_month", "top_bodies", "keep", "focal", "golden_hour", "streak"],
};

function chipFor(id) {
  const P = S.provenance || {}, lab = S.meta.label;
  if (lab === "real") return "";
  const bad = (FIELDS[id] || []).filter(f => (P[f] || lab) !== "real");
  if (!bad.length) return "";
  return `<div class="chip">SAMPLE DATA${bad.length < (FIELDS[id] || []).length ? " · PARTIAL" : ""}</div>`;
}

function monthBars(months, hi, w = 912, h = 250) {
  const max = Math.max(...months, 1), bw = w / 12, g = 14;
  return `<svg width="${w}" height="${h + 48}" viewBox="0 0 ${w} ${h + 48}" style="color:var(--a)">` + months.map((v, i) => {
    const bh = v ? Math.max(8, v / max * h) : 4, x = i * bw + g / 2;
    const on = i === hi;
    return `<rect x="${x}" y="${h - bh}" width="${bw - g}" height="${bh}" rx="10" fill="${on ? "currentColor" : "#ffffff30"}"/>` +
      `<text x="${x + (bw - g) / 2}" y="${h + 36}" text-anchor="middle" font-size="24" font-weight="700" fill="${on ? "#fff" : "#ffffff70"}">${MON[i][0]}</text>` +
      (on ? `<text x="${x + (bw - g) / 2}" y="${h - bh - 14}" text-anchor="middle" font-size="28" font-weight="800" fill="#fff">${fmt(v)}</text>` : "");
  }).join("") + `</svg>`;
}
function ring(frac, size = 560, stroke = 64) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, f = Math.max(0, Math.min(1, frac));
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" style="color:var(--a)">
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="#ffffff1c" stroke-width="${stroke}"/>
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round"
      stroke-dasharray="${c * f} ${c}" transform="rotate(-90 ${size / 2} ${size / 2})"/></svg>`;
}
function sunArc(w = 912) {
  const cx = w / 2, r = 350, y0 = 370, H = 470;
  const P = a => [cx + r * Math.cos(a * Math.PI / 180), y0 - r * Math.sin(a * Math.PI / 180)];
  const seg = (a0, a1) => {
    const [x0, yy0] = P(a0), [x1, yy1] = P(a1);
    return `<path d="M${x0} ${yy0} A${r} ${r} 0 0 1 ${x1} ${yy1}" stroke="currentColor" stroke-width="40" fill="none" stroke-linecap="round"/>`;
  };
  return `<svg width="${w}" height="${H}" viewBox="0 0 ${w} ${H}" style="color:var(--a)">
    <path d="M${cx - r} ${y0} A${r} ${r} 0 0 1 ${cx + r} ${y0}" stroke="#ffffff1c" stroke-width="40" fill="none" stroke-linecap="round"/>
    ${seg(180, 152)}${seg(28, 0)}
    <circle cx="${cx}" cy="${y0 - 190}" r="110" fill="currentColor" opacity=".16"/>
    <circle cx="${cx}" cy="${y0 - 190}" r="66" fill="currentColor"/>
    <line x1="${cx - r - 50}" y1="${y0 + 36}" x2="${cx + r + 50}" y2="${y0 + 36}" stroke="#ffffff30" stroke-width="3"/>
    <text x="${cx - r}" y="${y0 + 84}" text-anchor="middle" font-size="24" font-weight="700" fill="#ffffff90">SUNRISE +1h</text>
    <text x="${cx + r}" y="${y0 + 84}" text-anchor="middle" font-size="24" font-weight="700" fill="#ffffff90">SUNSET −1h</text></svg>`;
}
function focalBars(b, w = 912, h = 260) {
  const max = Math.max(...b.map(x => x.count), 1), bw = w / b.length, top = b.findIndex(x => x.count === max);
  return `<svg width="${w}" height="${h + 92}" viewBox="0 0 ${w} ${h + 92}" style="color:var(--a)">` + b.map((x, i) => {
    const bh = Math.max(6, x.count / max * h), xx = i * bw + 9, on = i === top;
    return `<rect x="${xx}" y="${h - bh}" width="${bw - 18}" height="${bh}" rx="12" fill="${on ? "currentColor" : "#ffffff30"}"/>
      <text x="${xx + (bw - 18) / 2}" y="${h + 38}" text-anchor="middle" font-size="25" font-weight="800" fill="${on ? "#fff" : "#ffffff90"}">${esc(x.label)}</text>
      <text x="${xx + (bw - 18) / 2}" y="${h + 72}" text-anchor="middle" font-size="21" fill="#ffffff70">${esc(x.name)}</text>` +
      (on ? `<text x="${xx + (bw - 18) / 2}" y="${h - bh - 14}" text-anchor="middle" font-size="28" font-weight="800" fill="#fff">${pct(x.share)}</text>` : "");
  }).join("") + `</svg>`;
}
function streakDots(n, w = 912) {
  const cap = Math.min(n, 31), per = Math.min(cap, 16), rows = Math.ceil(cap / per), d = Math.min(76, (w - (per - 1) * 14) / per);
  let s = `<svg width="${w}" height="${rows * (d + 14)}" viewBox="0 0 ${w} ${rows * (d + 14)}" style="color:var(--a)">`;
  for (let i = 0; i < cap; i++) s += `<circle cx="${d / 2 + (i % per) * (d + 14)}" cy="${d / 2 + Math.floor(i / per) * (d + 14)}" r="${d / 2}" fill="currentColor" opacity="${0.45 + 0.55 * (i + 1) / cap}"/>`;
  return s + `</svg>`;
}
function yoyBars(prev, cur, w = 912, h = 330) {
  const max = Math.max(prev.total, cur.total, 1), bw = 330;
  const seg = (s, x) => {
    const parts = [["camera_total", "currentColor"], ["phone_total", "#ffffff55"], ["glasses_total", "#ffffff28"]];
    let y = h; let out = "";
    for (const [k, col] of parts) {
      const v = s[k] || 0; if (!v) continue; const hh = v / max * h; y -= hh;
      out += `<rect x="${x}" y="${y}" width="${bw}" height="${Math.max(hh - 3, 2)}" rx="14" fill="${col}"/>`;
    }
    return out;
  };
  const x1 = 70, x2 = w - bw - 70;
  return `<svg width="${w}" height="${h + 110}" viewBox="0 0 ${w} ${h + 110}" style="color:var(--a)">${seg(prev, x1)}${seg(cur, x2)}
    <text x="${x1 + bw / 2}" y="${h + 50}" text-anchor="middle" font-size="40" font-weight="800" fill="#fff">${prev.year}</text>
    <text x="${x1 + bw / 2}" y="${h + 92}" text-anchor="middle" font-size="30" fill="#ffffffa0">${fmt(prev.total)} frames</text>
    <text x="${x2 + bw / 2}" y="${h + 50}" text-anchor="middle" font-size="40" font-weight="800" fill="#fff">${cur.year}</text>
    <text x="${x2 + bw / 2}" y="${h + 92}" text-anchor="middle" font-size="30" fill="#ffffffa0">${fmt(cur.total)} frames</text></svg>`;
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
  if (S.empty) return [shell("title", 1, 1, "c-title", "Photo Wrapped", `<div class="h1">No photos in ${Y}</div><p class="lede">Nothing in the input falls in ${Y}. Try another year.</p>`)];
  const cur = S.yoy.cur, prev = S.yoy.prev, phoneOnly = S.phone_only, cam = S.kinds.camera || 0;
  const body0 = S.top_bodies[0];
  const showKeep = !photos;
  const showStreak = !photos || !S.meta.hide_streak;
  const showYoy = !photos || (Boolean(prev) && !S.meta.hide_yoy);
  const showPlaces = photos && S.places && !S.meta.hide_places;
  const showPalette = photos && S.palette && S.palette.colors && S.palette.colors.length;
  // title, month, gear, focal, golden, sum — plus optional keep/streak/places/palette/yoy
  const N = 6 + (showKeep ? 1 : 0) + (showStreak ? 1 : 0) + (showYoy ? 1 : 0) + (showPlaces ? 1 : 0) + (showPalette ? 1 : 0);
  let seq = 0;
  const n = () => { seq += 1; return seq; };

  list.push(shell("title", n(), N, "c-title", "Photo Wrapped",
    `<div class="kicker">${titleKicker(Y)}</div><div class="sp"></div>
     <div class="huge">${fmt(S.total)}</div>
     <div class="h2" style="margin-top:6px">${photos ? `${noun} you picked` : phoneOnly ? "frames in your pocket" : "frames clicked"}</div>
     <p class="lede">${photos
        ? `From <b>${fmt(S.total)}</b> photos you picked. Peak month: <b>${esc(S.busiest_month.name)}</b>.`
        : phoneOnly ? `The <b>pocket year</b>: every frame came from a phone${S.kinds.glasses ? " or smart glasses" : ""}. Peak month: <b>${esc(S.busiest_month.name)}</b>.`
        : `<b>${fmt(cam)}</b> on the ${esc(shortBody(body0.name))}${S.kinds.phone ? `, ${fmt(S.kinds.phone)} on phone` : ""}. Peak month: <b>${esc(S.busiest_month.name)}</b>.`}</p>
     <div class="sp"></div>${monthBars(S.months, S.busiest_month.index, 912, 170)}`,
    photos ? "Swipe for your year →" : `Swipe for your year →`));

  const bd = S.busiest_day;
  list.push(shell("month", n(), N, "c-month", "Busiest",
    `<div class="kicker">Busiest month</div><div class="big" style="font-size:200px;margin-top:10px">${esc(S.busiest_month.name)}</div>
     <p class="lede"><b>${fmt(S.busiest_month.count)}</b> ${noun} — <b>${pct(S.busiest_month.share)}</b> of your whole year.</p>
     <div class="sp"></div>${monthBars(S.months, S.busiest_month.index, 912, 230)}<div class="sp"></div>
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
  const verdict = kr == null ? "" : kr < .25 ? "Ruthless editor." : kr < .45 ? "Tough editor." : kr < .65 ? "Selective eye." : "Generous curator.";
  if (showKeep) {
    list.push(shell("keep", n(), N, "c-keep", "The cull",
      kr == null ? `<div class="kicker">Keep rate</div><div class="big" style="margin-top:14px">—</div>
          <p class="lede">No reject, pick or rating flags in ${Y}${phoneOnly ? " — phone frames skip the Lightroom cull" : " — the cull hasn’t happened yet"}.</p>`
      : `<div class="kicker">Keep rate</div><div style="position:relative;width:560px;margin:34px auto 10px">
          ${ring(kr)}<div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center">
            <div class="big" style="font-size:190px">${pct(kr)}</div><div class="kicker" style="font-size:26px;color:#fff">survived</div></div></div>
         <p class="lede" style="text-align:center"><b>${fmt(K.kept)}</b> kept · <b>${fmt(K.rejected)}</b> rejected<br><span class="muted">${esc(verdict)}</span></p>
         ${K.picked != null && K.picked > 0 ? `<p class="note" style="text-align:center">${fmt(K.picked)} flagged as picks</p>` : ""}`));
  }

  const F = S.focal;
  list.push(shell("focal", n(), N, "c-focal", photos ? "Favorite look" : "Favorite focal length",
    F ? `<div class="kicker">You love</div><div class="huge" style="font-size:330px">${F.favorite_mm}<span style="font-size:130px">mm</span></div>
        <p class="lede" style="margin-top:10px"><b>${esc(F.style)}</b> framing · <b>${pct(F.favorite_share)}</b> of your shots${photos ? " (35mm equivalent)" : ""}</p><div class="sp2"></div>
        ${focalBars(F.buckets)}`
      : `<div class="kicker">Favorite focal length</div><div class="h1" style="margin-top:20px">Fixed${phoneOnly ? " lens" : ""}</div>
        <p class="lede">No focal-length data this year${phoneOnly && !photos ? " — phone cameras are fixed lenses" : ""}.</p>`));

  const G = S.golden_hour;
  const night = S.time_of_day?.night_owl;
  const nightLead = photos && night && G && night.share > (G.share || 0);
  const goldenLede = nightLead
    ? `of your photos were shot late (<b>10pm–5am</b>). Golden hour was ${pct(G && G.share)}.`
    : `of your ${noun} were shot in <b>golden hour</b>${photos ? " (sun times when GPS exists, otherwise clock time)" : " — the hour after sunrise or before sunset"}.`;
  const goldenNote = nightLead
    ? `${fmt(night.count)} of ${fmt(night.of)} photos`
    : `${fmt(G && G.count)} of ${fmt(G && G.of)} ${noun}${photos && night && !nightLead ? ` · night owl ${pct(night.share)}` : ""}`;
  list.push(shell("golden", n(), N, "c-golden", nightLead ? "Night owl" : "Golden hour",
    G && G.share != null ? `<div class="kicker">${nightLead ? "After dark" : "Chasing the light"}</div>${sunArc()}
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
    list.push(shell("places", n(), N, "c-places", "Places",
      `<div class="kicker">Photos with a location</div>
       <div class="huge">${pct(P.share)}</div>
       <p class="lede"><b>${fmt(P.gps_photos)}</b> of ${fmt(S.total)} photos still had GPS. ${P.clusters === 1 ? "Mostly one place." : `<b>${fmt(P.clusters)}</b> rough clusters.`}</p>
       <div class="sp"></div>
       <div class="rows">${P.top.map((c, i) => `<div class="row"><span class="n">${i + 1}</span><span class="t">${esc(c.cell)}°</span><span class="v">${fmt(c.count)}</span></div>`).join("")}</div>
       <p class="note">iOS and Android pickers often strip GPS — this is only what survived on the file.</p>`));
  }

  if (showPalette) {
    const pal = S.palette;
    const swatches = pal.colors.map((c) =>
      `<div class="swatch" style="background:${esc(c.hex)}"><span>${esc(c.hex)}</span></div>`).join("");
    list.push(shell("palette", n(), N, "c-palette", "Palette",
      `<div class="kicker">Palette of your year</div>
       <p class="lede" style="margin-top:18px">Dominant colors from a sample of <b>${fmt(pal.sampled)}</b> photos. Nothing left this device.</p>
       <div class="sp"></div>
       <div class="swatches">${swatches}</div>`));
  }

  let head, sub;
  if (!prev) { head = "First year<br>on record"; sub = `Nothing from ${M.prev_year} to compare against.`; }
  else if (photos) {
    const d = prev.total ? (cur.total - prev.total) / prev.total : 0;
    head = `${d >= 0 ? "Up" : "Down"} ${Math.abs(Math.round(d * 100))}%<br>on ${prev.year}`;
    sub = `${fmt(cur.total)} photos vs ${fmt(prev.total)}.`;
  }
  else if (phoneOnly) { head = "The pocket<br>year"; sub = `Phone and glasses only — ${fmt(cur.total)} frames vs ${fmt(prev.total)} in ${prev.year}.`; }
  else if (prev.phone_only) { head = "Back behind<br>the camera"; sub = `${prev.year} was a phone-only year: <b>0</b> camera frames. ${cur.year}: <b>${fmt(cur.camera_total)}</b> on the ${esc(shortBody(cur.top_body.name))}.`; }
  else { const d = (cur.total - prev.total) / prev.total; head = `${d >= 0 ? "Up" : "Down"} ${Math.abs(Math.round(d * 100))}%<br>on ${prev.year}`; sub = `${fmt(cur.total)} frames vs ${fmt(prev.total)}.`; }
  if (showYoy) {
    list.push(shell("yoy", n(), N, "c-yoy", `${M.prev_year} vs ${Y}`,
      prev ? `<div class="h1" style="font-size:120px;color:var(--a)">${head}</div><p class="lede">${sub}</p><div class="sp"></div>
        ${yoyBars(prev, cur)}
        ${photos ? "" : `<div style="display:flex;gap:30px;margin-top:6px;font-size:24px;color:#ffffffa0"><span><i style="display:inline-block;width:18px;height:18px;border-radius:5px;background:var(--a);margin-right:8px"></i>camera</span><span><i style="display:inline-block;width:18px;height:18px;border-radius:5px;background:#ffffff55;margin-right:8px"></i>phone</span><span><i style="display:inline-block;width:18px;height:18px;border-radius:5px;background:#ffffff28;margin-right:8px"></i>glasses</span></div>`}
        ${!photos && cur.keep_rate != null && prev.keep_rate != null ? `<p class="note">Keep rate: ${pct(prev.keep_rate)} → ${pct(cur.keep_rate)}</p>` : ""}`
        : `<div class="h1" style="color:var(--a)">${head}</div><p class="lede">${sub}</p>`,
      esc(S.yoy.note || "")));
  }

  const t = (k, v, s, sm) => `<div class="tile"><div class="k">${k}</div><div><div class="v ${sm ? "sm" : ""}">${v}</div>${s ? `<div class="s">${s}</div>` : ""}</div></div>`;
  const keepTile = photos
    ? t("Selfies", selfies ? pct(selfies.share) : "—", selfies ? fmt(selfies.count) + " front camera" : "no front camera")
    : t("Keep rate", pct(kr), kr == null ? "not culled" : fmt(K.kept) + " kept");
  const yoyHidden = photos && (!prev || S.meta.hide_yoy);
  const placesOk = S.places && !S.meta.hide_places;
  const yoyTile = yoyHidden
    ? t("Places", placesOk ? pct(S.places.share) : "—", placesOk ? fmt(S.places.gps_photos) + " with GPS" : "too few photos", 1)
    : t(`vs ${M.prev_year}`, prev ? (photos ? ((cur.total >= prev.total ? "▲ " : "▼ ") + Math.abs(Math.round((cur.total - prev.total) / prev.total * 100)) + "%") : (phoneOnly ? "pocket year" : prev.phone_only ? "back on camera" : (cur.total >= prev.total ? "▲ " : "▼ ") + Math.abs(Math.round((cur.total - prev.total) / prev.total * 100)) + "%")) : "—", prev ? fmt(prev.total) + " in " + prev.year : "", 1);
  list.push(shell("sum", n(), N, "c-sum", "Your year in a nutshell",
    `<div class="h1" style="font-size:110px;margin-bottom:40px">${Y}, <span style="color:#ffb454">wrapped.</span></div>
     <div class="tiles">
      ${t(photos ? "Photos" : "Frames", fmt(S.total), photos ? "you picked" : (phoneOnly ? "phone year" : `${fmt(cam)} on camera`))}
      ${t("Busiest month", esc(S.busiest_month.name), fmt(S.busiest_month.count) + " " + noun)}
      ${t("Top body", esc(shortBody(body0.name)), pct(body0.share) + " of the year", 1)}
      ${keepTile}
      ${t("Favorite focal", F ? F.favorite_mm + "mm" : "—", F ? esc(F.style) : "fixed lens")}
      ${t("Golden hour", G && G.share != null ? pct(G.share) : "—", "of your " + noun)}
      ${t("Longest streak", (photos && S.meta.hide_streak) ? "—" : (T ? T.days + (T.days > 1 ? " days" : " day") : "—"), (photos && S.meta.hide_streak) ? "too few days" : (T ? esc(dstr(T.start)) : ""))}
      ${yoyTile}
     </div>`));
  return list;
}

export function getFormat() { return FORMAT; }
export function getStats() { return S; }

export function setDownloads(on) { showDownloads = on; }

export function fit() {
  const root = document.documentElement.style;
  root.setProperty("--H", FORMATS[FORMAT] + "px");
  document.body.classList.toggle("fmt-story", FORMAT === "story");
  if (EXPORT) { root.setProperty("--s", 1); return; }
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
  document.querySelectorAll("[data-fmt]").forEach(b => b.classList.toggle("on", b.dataset.fmt === FORMAT));
  fit();
}

export function render(stats, opts = {}) {
  S = stats;
  if (opts.downloads != null) showDownloads = opts.downloads;
  document.body.classList.toggle("export", EXPORT);
  const yr = $("#yr");
  if (yr) yr.textContent = S.meta.year;
  const banner = $("#banner");
  if (banner && opts.banner !== false) {
    const nts = (S.meta.notes || []).join(" ");
    const lab = S.meta.label;
    if (opts.bannerHtml != null) banner.innerHTML = opts.bannerHtml;
    else if (lab === "real") banner.innerHTML = nts ? esc(nts) : "";
    else banner.innerHTML = `<b>${lab === "demo" ? "Demo data" : "Sample data"}.</b> Cards marked SAMPLE are not from a real catalog. ${esc(nts)}`;
  }
  $("#deck").innerHTML = cards().join("");
  fit();
  const done = () => { window.__ready = true; document.body.dataset.ready = "1"; };
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(done);
  else done();
}

export async function loadJson(url) {
  const r = await fetch(url, { cache: "no-store" });
  if (!r.ok) throw new Error(url + " → " + r.status);
  const data = await r.json();
  render(data);
  return data;
}

export async function initFromQuery() {
  document.querySelectorAll("[data-fmt]").forEach(b => {
    b.classList.toggle("on", b.dataset.fmt === FORMAT);
    b.onclick = () => setFormat(b.dataset.fmt);
  });
  const dataUrl = qs.get("data") || "data/stats.json";
  const sel = $("#datasel");
  if (sel) {
    try {
      const man = await (await fetch("data/manifest.json", { cache: "no-store" })).json();
      sel.innerHTML = man.files.map(f => `<option value="data/${f}">${f}</option>`).join("");
      sel.value = dataUrl;
      if (sel.value !== dataUrl) sel.insertAdjacentHTML("beforeend", `<option value="${esc(dataUrl)}">${esc(dataUrl)}</option>`);
      sel.value = dataUrl;
      sel.onchange = () => loadJson(sel.value);
      sel.hidden = false;
    } catch {
      sel.hidden = true;
    }
  }
  addEventListener("resize", fit);
  try { await loadJson(dataUrl); }
  catch (e) {
    const banner = $("#banner");
    if (banner) banner.textContent = "Couldn't load stats: " + e.message;
  }
}
