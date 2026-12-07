/* Photo Wrapped — public, fully client-side UI. */
import { CatalogError, readCsvText, readLrcatBuffer, yearsOf } from "./js/ingest.js";
import { compute } from "./js/stats.js";
import { SF } from "./js/sun.js";
import {
  canShareFiles, captionFor, linkedInIntentUrl, pageShareUrl, pngFileName, tweetIntentUrl,
} from "./js/share.js";
import * as Cards from "./cards.js";

const $ = (s, r = document) => r.querySelector(s);
const qs = new URLSearchParams(location.search);
const WARN_MB = 80;
const MAX_MB = 400;

let SQL = null;
let records = [];
let sourceMeta = {};
let sampleMode = false;
let currentIndex = 0;
let pendingShare = null; // { blob, file, name }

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

function locOpts() {
  const sel = $("#loc").value;
  if (sel === "custom") {
    return {
      lat: Number($("#lat").value) || SF[0],
      lon: Number($("#lon").value) || SF[1],
      location: $("#locname").value.trim() || "custom",
    };
  }
  const [lat, lon, location] = sel.split(",");
  return { lat: Number(lat), lon: Number(lon), location };
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

function showResults() {
  document.body.classList.add("has-cards");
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

function goToCard(i) {
  const deck = $("#deck");
  const slots = [...deck.querySelectorAll(".slot")];
  if (!slots.length) return;
  currentIndex = Math.max(0, Math.min(slots.length - 1, i));
  deck.scrollTo({ left: slots[currentIndex].offsetLeft, behavior: "smooth" });
  $("#dots").querySelectorAll(".dot").forEach((d, idx) => d.classList.toggle("on", idx === currentIndex));
}

function currentCardEl() {
  return cardSections()[currentIndex] || cardSections()[0];
}

function recompute() {
  if (!records.length) return;
  const year = Number($("#year").value);
  const prev = Number($("#prev").value);
  const owner = ($("#owner").value || "").trim();
  const loc = locOpts();
  const label = sampleMode ? "fixture" : "real";
  const stats = compute(records, year, prev, {
    ...loc, label, owner, source: sourceMeta,
  });
  const bannerHtml = sampleMode
    ? `<b>Sample data.</b> Not a real catalog — drop your own <code>.lrcat</code> to replace it.`
    : (stats.meta.notes || []).length
      ? stats.meta.notes.map((n) => `<span>${escapeHtml(n)}</span>`).join(" ")
      : "";
  Cards.render(stats, { downloads: false, bannerHtml });
  $("#yr").textContent = year;
  currentIndex = 0;
  renderDots();
  requestAnimationFrame(() => {
    Cards.fit();
    goToCard(0);
  });
}

function jumpToResults() {
  showResults();
  requestAnimationFrame(() => {
    Cards.fit();
    $("#results").scrollIntoView({ behavior: "smooth", block: "start" });
    goToCard(0);
  });
}

function applyRecords(recs, meta) {
  if (!recs.length) {
    throw new CatalogError("No photos with a capture time were found in this file.", "empty");
  }
  records = recs;
  sourceMeta = meta;
  sampleMode = meta.sample === true;
  const years = yearsOf(recs);
  fillYears(years);
  document.body.classList.remove("ingest-failed");
  setDlStatus("");
  flashOk(`${recs.length.toLocaleString("en-US")} photos · ${years.join(", ")}`);
  recompute();
  jumpToResults();
}

async function ensureSql() {
  if (SQL) return SQL;
  if (typeof initSqlJs !== "function") {
    throw new Error("SQLite failed to load. Try another browser, or refresh.");
  }
  SQL = await initSqlJs({ locateFile: (f) => `vendor/${f}` });
  return SQL;
}

function beginIngest() {
  document.body.classList.remove("ingest-failed");
  setDlStatus("");
  $("#phone-warn").hidden = true;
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
  const sql = await ensureSql();
  let recs;
  try {
    recs = readLrcatBuffer(sql, bytes);
  } catch (e) {
    if (e instanceof CatalogError) throw e;
    const msg = String(e && e.message || e);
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
  applyRecords(recs, { type: "lrcat", file: name, records: recs.length });
}

function handleError(e) {
  if (!(e instanceof CatalogError)) console.error(e);
  const msg = e instanceof CatalogError ? e.message : (e && e.message) || String(e);
  setStatus(msg, e.code === "memory" ? "warn" : "err");
  setDlStatus("");
  if ($("#deck")?.children.length) document.body.classList.add("ingest-failed");
}

async function onFiles(files) {
  const file = files && files[0];
  if (!file) return;
  try {
    await ingestFile(file);
  } catch (e) {
    handleError(e);
  }
}

async function loadSample() {
  beginIngest();
  setStatus("Loading bundled sample catalog…");
  try {
    const sql = await ensureSql();
    const r = await fetch("fixtures/sample.lrcat", { cache: "no-store" });
    if (!r.ok) throw new Error("sample catalog missing");
    const bytes = new Uint8Array(await r.arrayBuffer());
    const recs = readLrcatBuffer(sql, bytes);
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

async function downloadOne() {
  try {
    const { blob, name } = await pngOfCurrent();
    saveBlob(blob, name);
    setDlStatus("Saved.");
  } catch (e) {
    setDlStatus("Could not render PNG: " + (e.message || e));
  }
}

async function downloadAll(format) {
  const stats = Cards.getStats();
  if (!stats || stats.empty) return;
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

async function shareCurrent() {
  try {
    const png = await pngOfCurrent();
    const stats = Cards.getStats();
    const caption = captionFor(stats);
    const pageUrl = pageShareUrl();
    if (canShareFiles(png.file)) {
      try {
        await navigator.share({
          files: [png.file],
          title: "Photo Wrapped",
          text: caption,
          url: pageUrl,
        });
        setDlStatus("Shared.");
        return;
      } catch (e) {
        if (e && e.name === "AbortError") return;
      }
    }
    openShareFallback(png);
  } catch (e) {
    setDlStatus("Could not share: " + (e.message || e));
  }
}

function bindDrop() {
  const drop = $("#drop");
  const file = $("#file");
  const pick = () => file.click();
  $("#pick").onclick = (e) => { e.stopPropagation(); pick(); };
  $("#pick-again").onclick = () => pick();
  drop.addEventListener("click", (e) => {
    if (e.target.closest("button") || e.target.closest("input")) return;
    pick();
  });
  file.onchange = () => { onFiles(file.files); file.value = ""; };
  $("#sample").onclick = () => loadSample();
  $("#sample-again").onclick = () => loadSample();
  ["dragenter", "dragover"].forEach((ev) => {
    drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); });
  });
  ["dragleave", "drop"].forEach((ev) => {
    drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("over"); });
  });
  drop.addEventListener("drop", (e) => onFiles(e.dataTransfer.files));
  drop.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); }
  });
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
    Cards.render(s, { downloads: false, bannerHtml });
    renderDots();
    requestAnimationFrame(() => { Cards.fit(); goToCard(currentIndex); });
  });
  $("#loc").addEventListener("change", () => {
    const custom = $("#loc").value === "custom";
    document.querySelectorAll(".custom-loc").forEach((el) => { el.hidden = !custom; });
    recompute();
  });
  $("#dl-all-portrait").onclick = () => downloadAll("portrait");
  $("#dl-all-story").onclick = () => downloadAll("story");
  document.querySelectorAll("[data-fmt]").forEach((b) => {
    b.onclick = () => {
      Cards.setFormat(b.dataset.fmt);
      requestAnimationFrame(() => goToCard(currentIndex));
    };
  });
  $("#yr-btn").onclick = () => $("#edit-sheet").showModal();
  $("#edit-close").onclick = () => $("#edit-sheet").close();
  $("#share-btn").onclick = () => shareCurrent();
  $("#share-top").onclick = () => shareCurrent();
  $("#dl-btn").onclick = () => downloadOne();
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
    if (!$("#results").hidden) goToCard(currentIndex);
  });
  if (qs.get("export") === "1") document.body.classList.add("export");
  if (qs.get("export") === "1" || qs.get("data")) {
    $("#intro").hidden = true;
    $("#results").hidden = false;
    $("#actions").hidden = qs.get("export") === "1";
    await Cards.initFromQuery();
    if (qs.get("export") !== "1") {
      $("#share-top").hidden = false;
      $("#yr-btn").hidden = false;
      $("#actions").hidden = false;
      document.body.classList.add("has-cards");
      currentIndex = 0;
      renderDots();
      requestAnimationFrame(() => { Cards.fit(); goToCard(0); });
    }
    return;
  }
  bindDrop();
  bindCarousel();
  bindControls();
  Cards.setFormat("portrait");
  ensureSql().catch(() => {});
  window.__ready = true;
  document.body.dataset.ready = "1";
}

main().catch((e) => handleError(e));
