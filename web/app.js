/* Photo Wrapped — public, fully client-side UI. */
import { CatalogError, readCsvText, readLrcatBuffer, rowsToLrcatRecs, yearsOf } from "./js/ingest.js";
import { compute } from "./js/stats.js";
import { SF } from "./js/sun.js";
import {
  captionFor, linkedInIntentUrl, pageShareUrl, pngFileName, shareFilePayloads, tweetIntentUrl,
} from "./js/share.js";
import { imageFilesOf, ingestPhotoFiles, isCatalogFile, isImageFile, readingLabel } from "./js/photos.js";
import { paletteFromFiles } from "./js/palette.js";
import * as Cards from "./cards.js";

const $ = (s, r = document) => r.querySelector(s);
const qs = new URLSearchParams(location.search);
const WARN_MB = 80;
const MAX_MB = 400;

let SQL = null;
let sqlScriptPromise = null;
let records = [];
let sourceMeta = {};
let sampleMode = false;
let currentIndex = 0;
let pendingShare = null; // { blob, file, name }
let photoFilesByYear = new Map();
let paletteByYear = new Map();
let paletteInFlight = new Set();
let sourceSeq = 0;

function isPhoneViewport() {
  return window.matchMedia("(max-width: 768px)").matches;
}

function setStatus(msg, kind = "info") {
  const el = $("#status");
  if (!msg) { el.hidden = true; el.textContent = ""; el.dataset.kind = ""; return; }
  el.hidden = false;
  el.dataset.kind = kind;
  el.textContent = msg;
}

function flashOk(msg) {
  setStatus(msg, "ok");
  clearTimeout(flashOk._t);
  flashOk._t = setTimeout(() => {
    if ($("#status").dataset.kind === "ok") setStatus("");
    Cards.fit();
  }, 2200);
}

function setDlStatus(msg) {
  const el = $("#dl-status");
  if (el) el.textContent = msg || "";
}

function setProgress(done, total, label) {
  const wrap = $("#progress");
  const fill = $("#progress-fill");
  const text = $("#progress-label");
  if (!wrap) return;
  if (total == null) {
    wrap.hidden = true;
    if (fill) fill.style.width = "0%";
    return;
  }
  wrap.hidden = false;
  if (text) text.textContent = label || readingLabel(done, total);
  if (fill) fill.style.width = `${total ? Math.min(100, (done / total) * 100) : 0}%`;
}

function closeDialogs() {
  for (const id of ["#edit-sheet", "#share-sheet"]) {
    const dlg = $(id);
    if (dlg && dlg.open) dlg.close();
  }
}

function browserTzForLon(lon) {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!tz) return null;
    const browserOffsetHrs = -new Date().getTimezoneOffset() / 60;
    return Math.abs(browserOffsetHrs - lon / 15) <= 2.5 ? tz : null;
  } catch {
    return null;
  }
}

function locOpts() {
  const sel = $("#loc").value;
  if (sel === "custom") {
    const lat = Number($("#lat").value) || SF[0];
    const lon = Number($("#lon").value) || SF[1];
    return {
      lat,
      lon,
      location: $("#locname").value.trim() || "custom",
      tz: browserTzForLon(lon),
    };
  }
  const [lat, lon, location, tz] = sel.split(",");
  return { lat: Number(lat), lon: Number(lon), location, tz: tz || null };
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

function showResults() {
  closeDialogs();
  document.body.classList.add("has-cards");
  document.body.classList.remove("readonly-data");
  $("#intro").hidden = true;
  $("#results").hidden = false;
  $("#actions").hidden = false;
  $("#share-top").hidden = false;
  $("#yr-btn").hidden = false;
}

function fillYears(years, prefer, preferPrev) {
  const yearSel = $("#year");
  const prevSel = $("#prev");
  const latest = prefer ?? years[years.length - 1];
  const yOpts = years.slice().reverse();
  yearSel.innerHTML = yOpts.map((y) => `<option value="${y}">${y}</option>`).join("");
  yearSel.value = String(latest);
  const prevDefault = preferPrev ?? (latest - 1);
  const prevYears = [...new Set([...years, prevDefault, latest - 1])].sort((a, b) => b - a);
  prevSel.innerHTML = prevYears.map((y) => `<option value="${y}">${y}</option>`).join("");
  prevSel.value = String(prevDefault);
}

function cardSections() {
  return [...document.querySelectorAll("#deck section.card")];
}

function renderDots() {
  const n = cardSections().length;
  const dots = $("#dots");
  dots.innerHTML = Array.from({ length: n }, (_, i) =>
    `<button type="button" class="dot${i === currentIndex ? " on" : ""}" data-i="${i}" aria-label="Card ${i + 1} of ${n}" role="tab"></button>`
  ).join("");
  dots.querySelectorAll(".dot").forEach((b) => {
    b.onclick = () => goToCard(Number(b.dataset.i));
  });
}

function syncIndexFromScroll() {
  const deck = $("#deck");
  const slots = [...deck.querySelectorAll(".slot")];
  if (!slots.length) return;
  const mid = deck.scrollLeft + deck.clientWidth / 2;
  let best = 0, bestDist = Infinity;
  slots.forEach((s, i) => {
    const c = s.offsetLeft + s.offsetWidth / 2;
    const d = Math.abs(c - mid);
    if (d < bestDist) { bestDist = d; best = i; }
  });
  if (best !== currentIndex) {
    currentIndex = best;
    $("#dots").querySelectorAll(".dot").forEach((d, i) => d.classList.toggle("on", i === best));
  }
}

function goToCard(i, behavior = "smooth") {
  const deck = $("#deck");
  const slots = [...deck.querySelectorAll(".slot")];
  if (!slots.length) return;
  currentIndex = Math.max(0, Math.min(slots.length - 1, i));
  deck.scrollTo({ left: slots[currentIndex].offsetLeft, behavior });
  $("#dots").querySelectorAll(".dot").forEach((d, idx) => d.classList.toggle("on", idx === currentIndex));
}

function currentCardEl() {
  return cardSections()[currentIndex] || cardSections()[0];
}

async function samplePaletteForYear(year, seq) {
  if (paletteByYear.has(year) || paletteInFlight.has(year)) return;
  const yearFiles = photoFilesByYear.get(year);
  if (!yearFiles || yearFiles.length < 4) {
    paletteByYear.set(year, null);
    return;
  }
  paletteInFlight.add(year);
  setProgress(0, yearFiles.length, "Sampling colors…");
  try {
    const pal = await paletteFromFiles(yearFiles, {
      onProgress: ({ done, total }) => {
        if (seq === sourceSeq) {
          setProgress(done, total, `Sampling colors ${done.toLocaleString("en-US")} of ${total.toLocaleString("en-US")}`);
        }
      },
    });
    if (seq !== sourceSeq) return;
    paletteByYear.set(year, pal || null);
    if (pal && Number($("#year").value) === year) {
      recompute({ preserveCard: true });
    }
  } catch {
    if (seq === sourceSeq) paletteByYear.set(year, null);
  } finally {
    paletteInFlight.delete(year);
    if (seq === sourceSeq) setProgress(null);
  }
}

function recompute({ preserveCard = false } = {}) {
  if (!records.length) return;
  const prevCardId = preserveCard ? currentCardEl()?.getAttribute("data-card") : null;
  const year = Number($("#year").value);
  const prev = Number($("#prev").value);
  const owner = ($("#owner").value || "").trim();
  const loc = locOpts();
  const label = sampleMode ? "fixture" : "real";
  const stats = compute(records, year, prev, {
    ...loc, label, owner, source: sourceMeta,
  });
  const photos = sourceMeta.kind === "photos";
  if (photos) {
    const pal = paletteByYear.get(year);
    if (pal) {
      stats.palette = pal;
      stats.provenance.palette = label;
    }
  }
  document.body.classList.toggle("source-photos", photos);
  const hint = $("#loc-hint");
  if (hint) {
    hint.textContent = photos
      ? "Golden hour uses GPS sun times when a photo has coordinates; otherwise 6–8am and 5–7pm by the camera clock. Phone pickers often strip GPS."
      : "Per-photo GPS is used when Lightroom stored it; otherwise this city. Camera clocks are treated as local civil time.";
  }
  const bannerHtml = sampleMode
    ? photos
      ? `<b>Sample photos.</b> Synthetic JPEGs with EXIF — choose your own photos to replace them. Nothing is uploaded.`
      : `<b>Sample data.</b> Not a real catalog — drop your own <code>.lrcat</code> to replace it.`
    : photos
      ? `<b>Nothing was uploaded.</b> ${(stats.meta.notes || []).map((n) => `<span>${escapeHtml(n)}</span>`).join(" ")}`
      : (stats.meta.notes || []).length
        ? stats.meta.notes.map((n) => `<span>${escapeHtml(n)}</span>`).join(" ")
        : "";
  Cards.render(stats, { bannerHtml });
  $("#yr").textContent = year;
  let target = 0;
  if (preserveCard) {
    const sections = cardSections();
    const found = prevCardId ? sections.findIndex((el) => el.getAttribute("data-card") === prevCardId) : -1;
    target = found >= 0 ? found : Math.min(currentIndex, Math.max(0, sections.length - 1));
  }
  currentIndex = target;
  renderDots();
  requestAnimationFrame(() => {
    Cards.fit();
    goToCard(currentIndex, preserveCard ? "auto" : "smooth");
  });
  if (photos && !paletteByYear.has(year) && !paletteInFlight.has(year)) {
    samplePaletteForYear(year, sourceSeq);
  }
}

function jumpToResults() {
  showResults();
  requestAnimationFrame(() => {
    Cards.fit();
    $("#results").scrollIntoView({ behavior: "smooth", block: "start" });
    goToCard(0, "auto");
  });
}

function applyRecords(recs, meta, filesByYear = null) {
  if (!recs.length) {
    throw new CatalogError("No photos with a capture time were found in this file.", "empty");
  }
  sourceSeq += 1;
  records = recs;
  sourceMeta = meta;
  sampleMode = meta.sample === true;
  paletteByYear = new Map();
  paletteInFlight = new Set();
  photoFilesByYear = meta.kind === "photos" && filesByYear ? filesByYear : new Map();
  const years = yearsOf(recs);
  fillYears(years);
  document.body.classList.remove("ingest-failed");
  setDlStatus("");
  flashOk(`${recs.length.toLocaleString("en-US")} photos · ${years.join(", ")}`);
  recompute();
  jumpToResults();
}

function loadSqlScript() {
  if (typeof initSqlJs === "function") return Promise.resolve();
  if (sqlScriptPromise) return sqlScriptPromise;
  sqlScriptPromise = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "vendor/sql-wasm.js";
    s.onload = () => resolve();
    s.onerror = () => {
      sqlScriptPromise = null;
      reject(new Error("SQLite failed to load. Try another browser, or refresh."));
    };
    document.head.appendChild(s);
  });
  return sqlScriptPromise;
}

async function ensureSql() {
  if (SQL) return SQL;
  await loadSqlScript();
  if (typeof initSqlJs !== "function") {
    throw new Error("SQLite failed to load. Try another browser, or refresh.");
  }
  SQL = await initSqlJs({ locateFile: (f) => `vendor/${f}` });
  return SQL;
}

function parseLrcatInWorker(bytes) {
  if (typeof Worker === "undefined") return null;
  let worker;
  try {
    worker = new Worker(new URL("./js/catalog-worker.js", import.meta.url));
  } catch {
    return null;
  }
  return new Promise((resolve, reject) => {
    const stop = () => { try { worker.terminate(); } catch { /* ignore */ } };
    worker.onmessage = (ev) => {
      const m = ev.data || {};
      stop();
      if (m.type === "done") {
        resolve(rowsToLrcatRecs(m.rows || []));
      } else {
        reject(new CatalogError(m.message || "Couldn't read catalog.", m.code || "not-lightroom"));
      }
    };
    worker.onerror = () => {
      stop();
      reject(new Error("catalog-worker-failed"));
    };
    try {
      const copy = bytes.slice();
      worker.postMessage({ type: "parse", buffer: copy.buffer }, [copy.buffer]);
    } catch {
      stop();
      reject(new Error("catalog-worker-failed"));
    }
  });
}

async function parseLrcatBytes(bytes) {
  const viaWorker = parseLrcatInWorker(bytes);
  if (viaWorker) {
    try {
      return await viaWorker;
    } catch (e) {
      if (e instanceof CatalogError) throw e;
    }
  }
  const sql = await ensureSql();
  try {
    return readLrcatBuffer(sql, bytes);
  } catch (e) {
    if (e instanceof CatalogError) throw e;
    const msg = String((e && e.message) || e);
    if (/memory|array buffer|allocation|out of memory/i.test(msg)) {
      throw new CatalogError(
        "The browser ran out of memory parsing this catalog. Try a smaller copy, an exiftool CSV of one year, or the Python CLI locally.",
        "memory",
      );
    }
    throw new CatalogError(
      "This doesn't look like a Lightroom Classic catalog (couldn't read it as SQLite). Export an exiftool CSV instead.",
      "not-lightroom",
    );
  }
}

function beginIngest() {
  closeDialogs();
  document.body.classList.remove("ingest-failed");
  setDlStatus("");
  $("#phone-warn").hidden = true;
  setProgress(null);
}

async function ingestFile(file) {
  beginIngest();
  const name = file.name || "catalog";
  const ext = name.split(".").pop().toLowerCase();
  const mb = file.size / (1024 * 1024);
  if (mb > MAX_MB) {
    throw new CatalogError(
      `This file is ${mb.toFixed(0)} MB. Browsers usually cannot hold a catalog that large in memory. Export an exiftool CSV of one year, or use the Python CLI locally.`,
      "memory",
    );
  }
  if (mb > WARN_MB && isPhoneViewport() && ["lrcat", "sqlite", "db"].includes(ext)) {
    $("#phone-warn").hidden = false;
    $("#phone-warn").textContent = `This catalog is ${mb.toFixed(0)} MB. Phones often run out of memory — you can still try, or export a CSV.`;
  }
  if (mb > WARN_MB) {
    setStatus(`This catalog is ${mb.toFixed(0)} MB. Parsing it in the browser may run out of memory…`, "warn");
  } else {
    setStatus(`Reading ${name} (${mb < 1 ? (file.size / 1024).toFixed(0) + " KB" : mb.toFixed(1) + " MB"})…`);
  }

  if (ext === "csv") {
    const text = await file.text();
    const recs = readCsvText(text);
    if (!recs.length) {
      throw new CatalogError(
        "No rows with DateTimeOriginal / CreateDate. Use the exiftool command under No Lightroom? (or a CSV with those columns).",
        "parse",
      );
    }
    applyRecords(recs, { type: "csv", file: name, records: recs.length });
    return;
  }

  if (!["lrcat", "sqlite", "db"].includes(ext)) {
    throw new CatalogError(
      "Please choose a Lightroom Classic catalog (.lrcat) or an exiftool CSV (.csv).",
      "not-lightroom",
    );
  }

  let bytes;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    throw new CatalogError("The browser ran out of memory reading this file. Try an exiftool CSV, or the Python CLI.", "memory");
  }
  const recs = await parseLrcatBytes(bytes);
  applyRecords(recs, { type: "lrcat", file: name, records: recs.length });
}

async function ingestPhotos(fileList, { sample = false } = {}) {
  beginIngest();
  const files = imageFilesOf(fileList);
  setStatus("");
  const result = await ingestPhotoFiles(files, {
    onProgress: ({ done, total, label }) => setProgress(done, total, label),
  });
  const byYear = new Map();
  for (const r of result.recs) {
    if (r.fileIndex == null) continue;
    const f = files[r.fileIndex];
    if (!f) continue;
    const y = r.time.getUTCFullYear();
    if (!byYear.has(y)) byYear.set(y, []);
    byYear.get(y).push(f);
  }
  const meta = {
    kind: "photos",
    type: "photos",
    records: result.recs.length,
    skipped: result.skipped,
    dateFallback: result.dateFallback,
    sample,
  };
  applyRecords(result.recs, meta, byYear);
}

async function loadSamplePhotos() {
  beginIngest();
  setStatus("Loading bundled sample photos…");
  try {
    const man = await (await fetch("fixtures/photos/manifest.json", { cache: "no-store" })).json();
    const files = (await Promise.all(man.files.map(async (row) => {
      const r = await fetch(`fixtures/photos/${row.file}`, { cache: "no-store" });
      if (!r.ok) return null;
      const blob = await r.blob();
      return new File([blob], row.file, {
        type: "image/jpeg",
        lastModified: row.lastModified || Date.parse("2026-06-01T12:00:00") || Date.now(),
      });
    }))).filter(Boolean);
    if (!files.length) throw new CatalogError("Sample photos are missing from this build.", "empty");
    await ingestPhotos(files, { sample: true });
  } catch (e) {
    handleError(e);
  }
}

function handleError(e) {
  if (!(e instanceof CatalogError)) console.error(e);
  const msg = e instanceof CatalogError ? e.message : (e && e.message) || String(e);
  setStatus(msg, e.code === "memory" ? "warn" : "err");
  setDlStatus("");
  setProgress(null);
  if ($("#deck")?.children.length) document.body.classList.add("ingest-failed");
}

async function onFiles(files, prefer) {
  const list = [...(files || [])];
  if (!list.length) return;
  const images = list.filter(isImageFile);
  const catalogs = list.filter(isCatalogFile);
  try {
    if (prefer === "photos" || (images.length && !catalogs.length)) {
      await ingestPhotos(images.length ? images : list);
      return;
    }
    const file = catalogs[0] || list[0];
    await ingestFile(file);
  } catch (e) {
    handleError(e);
    setProgress(null);
  }
}

async function loadSample() {
  beginIngest();
  setStatus("Loading bundled sample catalog…");
  try {
    const r = await fetch("fixtures/sample.lrcat", { cache: "no-store" });
    if (!r.ok) throw new Error("sample catalog missing");
    const bytes = new Uint8Array(await r.arrayBuffer());
    const recs = await parseLrcatBytes(bytes);
    applyRecords(recs, { type: "lrcat", file: "sample.lrcat", records: recs.length, sample: true, synthetic: true });
  } catch (e) {
    handleError(e);
  }
}

function dataUrlToBlob(dataUrl) {
  const [head, b64] = dataUrl.split(",");
  const mime = /data:([^;]+)/.exec(head)?.[1] || "image/png";
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

function saveBlob(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

async function captureCard(cardEl, format) {
  const H = Cards.FORMATS[format];
  const stage = $("#capture-stage");
  stage.classList.toggle("fmt-story", format === "story");
  stage.replaceChildren();
  const clone = cardEl.cloneNode(true);
  clone.style.transform = "none";
  clone.style.width = "1080px";
  clone.style.height = `${H}px`;
  stage.appendChild(clone);
  if (document.fonts?.ready) await document.fonts.ready;
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const toPng = window.htmlToImage?.toPng;
  if (!toPng) throw new Error("PNG renderer failed to load.");
  const dataUrl = await toPng(clone, {
    width: 1080,
    height: H,
    pixelRatio: 1,
    cacheBust: false,
    backgroundColor: null,
  });
  stage.replaceChildren();
  return dataUrl;
}

async function pngOfCurrent() {
  const el = currentCardEl();
  if (!el) throw new Error("No card to export.");
  const format = Cards.getFormat();
  const stats = Cards.getStats();
  const id = el.getAttribute("data-card") || "card";
  setDlStatus(`Rendering ${id}…`);
  const url = await captureCard(el, format);
  const blob = dataUrlToBlob(url);
  const name = pngFileName(stats, id, format);
  const file = new File([blob], name, { type: "image/png" });
  return { blob, file, name, url };
}

async function withBusy(btn, label, fn) {
  if (!btn) return fn();
  const prev = btn.textContent;
  btn.disabled = true;
  btn.textContent = label;
  try {
    return await fn();
  } finally {
    btn.disabled = false;
    btn.textContent = prev;
  }
}

async function downloadOne(triggerBtn) {
  return withBusy(triggerBtn, "Saving…", async () => {
    try {
      const { blob, name } = await pngOfCurrent();
      saveBlob(blob, name);
      setDlStatus("Saved.");
      flashOk("PNG saved.");
    } catch (e) {
      const msg = "Could not render PNG: " + (e.message || e);
      setDlStatus(msg);
      setStatus(msg, "err");
    }
  });
}

async function downloadAll(format, triggerBtn) {
  const stats = Cards.getStats();
  if (!stats || stats.empty) return;
  return withBusy(triggerBtn, "Building ZIP…", async () => {
    const zip = new JSZip();
    const folder = zip.folder(format === "story" ? "story-1080x1920" : "portrait-1080x1350");
    setDlStatus(`Rendering 0…`);
    const prev = Cards.getFormat();
    Cards.setFormat(format);
    await new Promise((r) => requestAnimationFrame(r));
    try {
      const cards = cardSections();
      for (let i = 0; i < cards.length; i++) {
        const el = cardSections()[i];
        const id = el.getAttribute("data-card") || String(i + 1);
        setDlStatus(`Rendering ${i + 1} / ${cards.length} (${id})…`);
        const dataUrl = await captureCard(el, format);
        folder.file(`${String(i + 1).padStart(2, "0")}-${id}.png`, dataUrl.split(",")[1], { base64: true });
      }
      const blob = await zip.generateAsync({ type: "blob" });
      saveBlob(blob, `photo-wrapped-${stats.meta.year}-${format === "story" ? "stories" : "4x5"}.zip`);
      setDlStatus("ZIP saved.");
    } catch (e) {
      setDlStatus("Could not build ZIP: " + (e.message || e));
    } finally {
      Cards.setFormat(prev);
    }
  });
}

async function copyBlobImage(blob) {
  if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") return false;
  try {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    return true;
  } catch {
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": Promise.resolve(blob) })]);
      return true;
    } catch {
      return false;
    }
  }
}

function openShareFallback({ blob, file, name }) {
  pendingShare = { blob, file, name };
  const stats = Cards.getStats();
  const pageUrl = pageShareUrl();
  const caption = captionFor(stats);
  $("#share-caption").value = caption;
  $("#share-x").href = tweetIntentUrl(caption, pageUrl);
  $("#share-li").href = linkedInIntentUrl(pageUrl);
  $("#share-status").textContent = "";
  $("#share-sheet").showModal();
}

async function shareCurrent(triggerBtn) {
  return withBusy(triggerBtn, "Preparing…", async () => {
    try {
      const png = await pngOfCurrent();
      const stats = Cards.getStats();
      const caption = captionFor(stats);
      const payloads = shareFilePayloads(png.file, { title: "Photo Wrapped", text: caption });
      for (const payload of payloads) {
        try {
          if (!payload.text && caption) {
            navigator.clipboard?.writeText(caption).catch(() => {});
          }
          await navigator.share(payload);
          setDlStatus("Shared.");
          flashOk("Shared.");
          return;
        } catch (e) {
          if (e && e.name === "AbortError") return;
        }
      }
      openShareFallback(png);
    } catch (e) {
      const msg = "Could not share: " + (e.message || e);
      setDlStatus(msg);
      setStatus(msg, "err");
    }
  });
}

function bindOneDrop(el, input, prefer) {
  if (!el) return;
  const pick = () => input?.click();
  el.addEventListener("click", (e) => {
    if (e.target.closest("button") || e.target.closest("input")) return;
    pick();
  });
  ["dragenter", "dragover"].forEach((ev) => {
    el.addEventListener(ev, (e) => { e.preventDefault(); el.classList.add("over"); });
  });
  ["dragleave", "drop"].forEach((ev) => {
    el.addEventListener(ev, (e) => { e.preventDefault(); el.classList.remove("over"); });
  });
  el.addEventListener("drop", (e) => onFiles(e.dataTransfer.files, prefer));
  el.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); }
  });
}

function bindDrop() {
  const file = $("#file");
  const photos = $("#photos");
  $("#pick").onclick = (e) => { e.stopPropagation(); file.click(); };
  $("#pick-again").onclick = () => file.click();
  $("#pick-photos").onclick = (e) => { e.stopPropagation(); photos.click(); };
  $("#pick-photos-again").onclick = () => photos.click();
  file.onchange = () => { onFiles(file.files, "catalog"); file.value = ""; };
  photos.onchange = () => { onFiles(photos.files, "photos"); photos.value = ""; };
  $("#sample").onclick = () => loadSample();
  $("#sample-again").onclick = () => loadSample();
  $("#sample-photos").onclick = () => loadSamplePhotos();
  $("#sample-photos-again").onclick = () => loadSamplePhotos();
  bindOneDrop($("#drop"), file, "catalog");
  bindOneDrop($("#drop-photos"), photos, "photos");
}

function bindCarousel() {
  const deck = $("#deck");
  deck.addEventListener("scroll", () => syncIndexFromScroll(), { passive: true });
  $("#prev-card").onclick = () => goToCard(currentIndex - 1);
  $("#next-card").onclick = () => goToCard(currentIndex + 1);
  addEventListener("keydown", (e) => {
    if (e.target.closest("input, select, textarea, dialog")) return;
    if (!$("#results") || $("#results").hidden) return;
    if (e.key === "ArrowRight") { e.preventDefault(); goToCard(currentIndex + 1); }
    if (e.key === "ArrowLeft") { e.preventDefault(); goToCard(currentIndex - 1); }
  });
}

function bindControls() {
  ["year", "prev", "lat", "lon", "locname"].forEach((id) => {
    $("#" + id).addEventListener("change", recompute);
  });
  $("#owner").addEventListener("input", () => {
    const s = Cards.getStats();
    if (!s) return;
    s.meta.owner = ($("#owner").value || "").trim();
    const bannerHtml = $("#banner").innerHTML;
    Cards.render(s, { bannerHtml });
    renderDots();
    requestAnimationFrame(() => { Cards.fit(); goToCard(currentIndex, "auto"); });
  });
  $("#loc").addEventListener("change", () => {
    const custom = $("#loc").value === "custom";
    document.querySelectorAll(".custom-loc").forEach((el) => { el.hidden = !custom; });
    recompute();
  });
  $("#dl-all-portrait").onclick = (e) => downloadAll("portrait", e.currentTarget);
  $("#dl-all-story").onclick = (e) => downloadAll("story", e.currentTarget);
  document.querySelectorAll("[data-fmt]").forEach((b) => {
    b.onclick = () => {
      Cards.setFormat(b.dataset.fmt);
      requestAnimationFrame(() => goToCard(currentIndex, "auto"));
    };
  });
  $("#yr-btn").onclick = () => $("#edit-sheet").showModal();
  $("#edit-close").onclick = () => $("#edit-sheet").close();
  $("#share-btn").onclick = (e) => shareCurrent(e.currentTarget);
  $("#share-top").onclick = (e) => shareCurrent(e.currentTarget);
  $("#dl-btn").onclick = (e) => downloadOne(e.currentTarget);
  $("#share-close").onclick = () => $("#share-sheet").close();
  $("#copy-img").onclick = async () => {
    if (!pendingShare) return;
    const ok = await copyBlobImage(pendingShare.blob);
    $("#share-status").textContent = ok
      ? "Image copied. Paste it into a post; the caption is below."
      : "Couldn’t copy the image here — download it instead.";
  };
  $("#share-dl").onclick = () => {
    if (!pendingShare) return;
    saveBlob(pendingShare.blob, pendingShare.name);
    $("#share-status").textContent = "PNG saved. Attach it when you post; caption is below.";
  };
  $("#copy-caption").onclick = async () => {
    const text = $("#share-caption").value;
    try {
      await navigator.clipboard.writeText(text);
      $("#share-status").textContent = "Caption copied.";
    } catch {
      $("#share-status").textContent = "Select the caption and copy it.";
    }
  };
  $("#share-caption").addEventListener("input", () => {
    const pageUrl = pageShareUrl();
    const caption = $("#share-caption").value;
    $("#share-x").href = tweetIntentUrl(caption, pageUrl);
  });
}

async function main() {
  addEventListener("resize", () => {
    Cards.fit();
    if (!$("#results").hidden) goToCard(currentIndex, "auto");
  });
  if (qs.get("export") === "1") document.body.classList.add("export");
  if (qs.get("export") === "1" || qs.get("data")) {
    $("#intro").hidden = true;
    $("#results").hidden = false;
    $("#actions").hidden = qs.get("export") === "1";
    await Cards.initFromQuery();
    if (qs.get("export") !== "1") {
      document.body.classList.add("readonly-data");
      $("#owner").value = Cards.getStats()?.meta?.owner || "";
      bindCarousel();
      bindControls();
      const sel = $("#datasel");
      if (sel) {
        const origChange = sel.onchange;
        sel.onchange = async () => {
          await origChange?.();
          $("#owner").value = Cards.getStats()?.meta?.owner || "";
          currentIndex = 0;
          renderDots();
          requestAnimationFrame(() => { Cards.fit(); goToCard(0, "auto"); });
        };
      }
      $("#share-top").hidden = false;
      $("#yr-btn").hidden = false;
      $("#actions").hidden = false;
      document.body.classList.add("has-cards");
      currentIndex = 0;
      renderDots();
      requestAnimationFrame(() => { Cards.fit(); goToCard(0, "auto"); });
    }
    return;
  }
  bindDrop();
  bindCarousel();
  bindControls();
  Cards.setFormat("portrait");
  window.__ready = true;
  document.body.dataset.ready = "1";
}

main().catch((e) => handleError(e));
