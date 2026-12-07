/* Photo Wrapped — public, fully client-side UI. */
import { CatalogError, readCsvText, readLrcatBuffer, yearsOf } from "./js/ingest.js";
import { compute } from "./js/stats.js";
import { SF } from "./js/sun.js";
import * as Cards from "./cards.js";

const $ = (s, r = document) => r.querySelector(s);
const qs = new URLSearchParams(location.search);
const WARN_MB = 80;
const MAX_MB = 400;

let SQL = null;
let records = [];
let sourceMeta = {};
let sampleMode = false;

function setStatus(msg, kind = "info") {
  const el = $("#status");
  if (!msg) { el.hidden = true; el.textContent = ""; return; }
  el.hidden = false;
  el.dataset.kind = kind;
  el.textContent = msg;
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
    ? `<b>Sample data.</b> Synthetic catalog — not anyone’s real year. Drop your own <code>.lrcat</code> to replace it.`
    : (stats.meta.notes || []).length
      ? stats.meta.notes.map((n) => `<span>${escapeHtml(n)}</span>`).join(" ")
      : "";
  Cards.render(stats, { downloads: true, bannerHtml });
  $("#downloads").hidden = Boolean(stats.empty);
  $("#yr").textContent = year;
  bindCardDownloads();
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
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

function applyRecords(recs, meta) {
  if (!recs.length) {
    throw new CatalogError("No photos with a capture time were found in this file.", "empty");
  }
  records = recs;
  sourceMeta = meta;
  sampleMode = meta.sample === true;
  const years = yearsOf(recs);
  fillYears(years);
  $("#controls").hidden = false;
  $("#loc-hint").hidden = false;
  $("#downloads").hidden = false;
  setStatus(`${recs.length.toLocaleString("en-US")} photos · years ${years.join(", ")} · ${meta.file}`, "ok");
  recompute();
}

async function ensureSql() {
  if (SQL) return SQL;
  if (typeof initSqlJs !== "function") {
    throw new Error("sql.js failed to load. Try a desktop browser, or refresh.");
  }
  SQL = await initSqlJs({ locateFile: (f) => `vendor/${f}` });
  return SQL;
}

async function ingestFile(file) {
  const name = file.name || "catalog";
  const ext = name.split(".").pop().toLowerCase();
  const mb = file.size / (1024 * 1024);
  if (mb > MAX_MB) {
    throw new CatalogError(
      `This file is ${mb.toFixed(0)} MB. Desktop browsers usually cannot hold a catalog that large in memory. Export an exiftool CSV of one year, or use the Python CLI locally.`,
      "memory",
    );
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
        "No rows with DateTimeOriginal / CreateDate. Use the exiftool command on this page (or a CSV with those columns).",
        "parse",
      );
    }
    applyRecords(recs, { type: "csv", file: name, records: recs.length });
    return;
  }

  if (!["lrcat", "sqlite", "db"].includes(ext)) {
    throw new CatalogError(
      "Please drop a Lightroom Classic catalog (.lrcat) or an exiftool CSV (.csv).",
      "not-lightroom",
    );
  }

  let bytes;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch (e) {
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
  console.error(e);
  const msg = e instanceof CatalogError ? e.message : (e && e.message) || String(e);
  setStatus(msg, e.code === "memory" ? "warn" : "err");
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

async function downloadOne(id) {
  const el = document.querySelector(`#card-${id}`);
  if (!el) return;
  const format = Cards.getFormat();
  const year = Cards.getStats()?.meta?.year || "";
  $("#dl-status").textContent = `Rendering ${id}…`;
  try {
    const url = await captureCard(el, format);
    saveBlob(dataUrlToBlob(url), `photo-wrapped-${year}-${id}-${format}.png`);
    $("#dl-status").textContent = "Saved.";
  } catch (e) {
    $("#dl-status").textContent = "Could not render PNG: " + (e.message || e);
  }
}

async function downloadAll(format) {
  const stats = Cards.getStats();
  if (!stats || stats.empty) return;
  const cards = [...document.querySelectorAll("section.card")];
  const zip = new JSZip();
  const folder = zip.folder(format === "story" ? "story-1080x1920" : "portrait-1080x1350");
  $("#dl-status").textContent = `Rendering 0 / ${cards.length}…`;
  const prev = Cards.getFormat();
  Cards.setFormat(format);
  await new Promise((r) => requestAnimationFrame(r));
  try {
    for (let i = 0; i < cards.length; i++) {
      const el = document.querySelectorAll("section.card")[i];
      const id = el.getAttribute("data-card") || String(i + 1);
      $("#dl-status").textContent = `Rendering ${i + 1} / ${cards.length} (${id})…`;
      const url = await captureCard(el, format);
      folder.file(`${String(i + 1).padStart(2, "0")}-${id}.png`, url.split(",")[1], { base64: true });
    }
    const blob = await zip.generateAsync({ type: "blob" });
    saveBlob(blob, `photo-wrapped-${stats.meta.year}-${format}.zip`);
    $("#dl-status").textContent = "ZIP saved.";
  } catch (e) {
    $("#dl-status").textContent = "Could not build ZIP: " + (e.message || e);
  } finally {
    Cards.setFormat(prev);
  }
}

function bindCardDownloads() {
  document.querySelectorAll(".dl-one").forEach((b) => {
    b.onclick = () => downloadOne(b.dataset.card);
  });
}

function bindDrop() {
  const drop = $("#drop");
  const file = $("#file");
  $("#pick").onclick = (e) => { e.stopPropagation(); file.click(); };
  drop.addEventListener("click", (e) => {
    if (e.target.closest("button") || e.target.closest("input")) return;
    file.click();
  });
  file.onchange = () => { onFiles(file.files); file.value = ""; };
  $("#sample").onclick = () => loadSample();
  ["dragenter", "dragover"].forEach((ev) => {
    drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); });
  });
  ["dragleave", "drop"].forEach((ev) => {
    drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("over"); });
  });
  drop.addEventListener("drop", (e) => onFiles(e.dataTransfer.files));
  drop.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); file.click(); }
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
    Cards.render(s, { downloads: true, bannerHtml });
    bindCardDownloads();
  });
  $("#loc").addEventListener("change", () => {
    const custom = $("#loc").value === "custom";
    document.querySelectorAll(".custom-loc").forEach((el) => { el.hidden = !custom; });
    recompute();
  });
  $("#dl-all-portrait").onclick = () => downloadAll("portrait");
  $("#dl-all-story").onclick = () => downloadAll("story");
  document.querySelectorAll("[data-fmt]").forEach((b) => {
    b.onclick = () => Cards.setFormat(b.dataset.fmt);
  });
}

async function main() {
  addEventListener("resize", () => Cards.fit());
  if (qs.get("export") === "1") document.body.classList.add("export");
  if (qs.get("export") === "1" || qs.get("data")) {
    $("#intro").hidden = true;
    await Cards.initFromQuery();
    return;
  }
  bindDrop();
  bindControls();
  Cards.setFormat("portrait");
  ensureSql().catch(() => {});
  window.__ready = true;
  document.body.dataset.ready = "1";
}

main().catch((e) => handleError(e));
