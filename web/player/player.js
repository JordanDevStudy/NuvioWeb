// Página de teste: Movi Player (FFmpeg em WASM) toca o vídeo e o libass
// (JASSUB) desenha as legendas embutidas igual ao mpv.
import "movi-player/element";
import { LibassRenderer } from "./libassRenderer.js";
import { loadMkvFonts } from "./mkvFonts.js";

const $ = (id) => document.getElementById(id);
const player = $("player");
const input = $("url");
const status = $("status");
const subSelect = $("subs");

function log(msg) {
  console.log("[teste-player]", msg);
  status.textContent = msg;
}

// Proxy (Cloudflare Worker) para links que bloqueiam sites (CORS). Fica salvo.
const proxyInput = $("proxy");
const PROXY_KEY = "nvPlayerProxy";
try {
  proxyInput.value = localStorage.getItem(PROXY_KEY) || "";
} catch {
  /* sem storage */
}
proxyInput.addEventListener("change", () => {
  const v = proxyInput.value.trim().replace(/\/+$/, "");
  proxyInput.value = v;
  try {
    if (v) localStorage.setItem(PROXY_KEY, v);
    else localStorage.removeItem(PROXY_KEY);
  } catch {
    /* sem storage */
  }
  if (currentUrl) open(currentUrl);
});
function viaProxy(url) {
  const proxy = proxyInput.value.trim();
  return proxy ? `${proxy}/?url=${encodeURIComponent(url)}` : url;
}

let fontsPromise = Promise.resolve([]);
let currentUrl = "";

// Liga o libass só nas legendas de texto. As de imagem (PGS/VobSub) ficam com
// o desenho do próprio Movi, que já trata bitmaps.
function applyRenderer() {
  const active = player.player?.trackManager?.getActiveSubtitleTrack?.() || null;
  const wantLibass = Boolean(active && active.subtitleType !== "image");
  const has = player._nvLibass || null;
  // Uma instância do libass por faixa: trocar de faixa cria outra do zero.
  if (wantLibass && (!has || has.forTrack !== active.id)) {
    const r = new LibassRenderer({ fonts: fontsPromise, log });
    r.forTrack = active.id;
    player._nvLibass = r;
    player.setSubtitleRenderer(r);
  } else if (!wantLibass && has) {
    player._nvLibass = null;
    player.setSubtitleRenderer(null);
  }
  renderTrackList();
}

function trackLabel(t, i) {
  const parts = [t.label || t.title, t.language, t.codec].filter(Boolean);
  return parts.length ? parts.join(" · ") : `Faixa ${i + 1}`;
}

function renderTrackList() {
  const tracks = player.player?.getSubtitleTracks?.() || [];
  const active = player.player?.trackManager?.getActiveSubtitleTrack?.() || null;
  subSelect.innerHTML = "";
  const off = new Option("Sem legenda", "off");
  subSelect.add(off);
  tracks.forEach((t, i) => subSelect.add(new Option(trackLabel(t, i), String(t.id))));
  subSelect.value = active ? String(active.id) : "off";
  subSelect.disabled = tracks.length === 0;
}

subSelect.addEventListener("change", () => {
  const p = player.player;
  if (!p) return;
  if (subSelect.value === "off") p.selectSubtitleTrack?.(null);
  else p.selectSubtitleTrack?.(Number(subSelect.value));
});

// Escolhe sozinho a primeira legenda em português, se nenhuma estiver ativa.
function autoPickSubtitle() {
  const p = player.player;
  const tracks = p?.getSubtitleTracks?.() || [];
  if (!tracks.length || p.trackManager?.getActiveSubtitleTrack?.()) return;
  const pt = tracks.find((t) => /^(pt|por|pob|pt-br)/i.test(t.language || "")) || null;
  if (pt) p.selectSubtitleTrack(pt.id);
}

player.addEventListener("trackschange", () => {
  autoPickSubtitle();
  applyRenderer();
});
let lastSubId = null;
player.addEventListener("subtitletrackchange", () => {
  applyRenderer();
  // Trocar de faixa no meio do vídeo: volta um pouquinho para o demuxer reler
  // as falas que já passaram por ele (senão a linha atual só aparece na próxima).
  const active = player.player?.trackManager?.getActiveSubtitleTrack?.() || null;
  const id = active ? active.id : null;
  if (lastSubId !== null && id !== null && id !== lastSubId && player.currentTime > 1) {
    player.currentTime = Math.max(0, player.currentTime - 0.5);
  }
  lastSubId = id;
});
// Quando falha, testa o link direto e diz o motivo em português.
async function diagnose(url, playerError) {
  let verdict;
  try {
    const res = await fetch(url, { headers: { Range: "bytes=0-1023" } });
    if (res.status === 206 || res.status === 200) {
      const host = new URL(res.url).host;
      verdict = `O link responde (HTTP ${res.status}, ${host}), então o problema é no player: ${playerError || "erro desconhecido"}`;
    } else if (res.status === 403 || res.status === 404 || res.status === 410) {
      verdict = `O link expirou ou foi negado (HTTP ${res.status}). Copie de novo no Nuvio e tente logo em seguida.`;
    } else {
      verdict = `O servidor do link respondeu HTTP ${res.status}.`;
    }
  } catch (err) {
    verdict = proxyInput.value.trim()
      ? "BLOQUEADO mesmo com o proxy: confira se o endereço do worker está certo e publicado."
      : "BLOQUEADO: o servidor desse link não deixa sites lerem o vídeo (CORS). " +
        "Coloque o endereço do seu Cloudflare Worker no campo Proxy.";
  }
  log(verdict);
  console.warn("[teste-player] diagnóstico:", verdict, playerError || "");
}

let failTimer = null;
player.addEventListener("error", (e) => {
  const msg = e?.detail?.message || e?.detail?.error?.message || e?.message || "";
  clearTimeout(failTimer);
  diagnose(viaProxy(currentUrl), msg);
});
player.addEventListener("trackschange", () => clearTimeout(failTimer));

function open(url) {
  url = String(url || "").trim();
  if (!url) return;
  currentUrl = url;
  input.value = url;
  const qs = new URLSearchParams(location.search);
  if (qs.get("url") !== url) {
    qs.set("url", url);
    history.replaceState(null, "", `${location.pathname}?${qs}`);
  }
  if (player._nvLibass) {
    player._nvLibass = null;
    player.setSubtitleRenderer(null);
  }
  log("Abrindo…");
  const playUrl = viaProxy(url);
  fontsPromise = loadMkvFonts(playUrl, log).then((fonts) => {
    if (url === currentUrl) {
      log(
        fonts.length
          ? `${fonts.length} fonte(s) do MKV carregada(s): ${fonts.map((f) => f.name).join(", ")}`
          : "Sem fontes embutidas (usa a fonte padrão)."
      );
    }
    return fonts;
  });
  player.src = playUrl;
  // Se em 20 s nem as faixas apareceram, roda o diagnóstico mesmo sem erro.
  clearTimeout(failTimer);
  failTimer = setTimeout(() => diagnose(playUrl, "nada carregou em 20 s"), 20000);
}

$("form").addEventListener("submit", (e) => {
  e.preventDefault();
  open(input.value);
});

const initial = new URLSearchParams(location.search).get("url");
if (initial) open(initial);
