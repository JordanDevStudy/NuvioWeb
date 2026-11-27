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
player.addEventListener("error", () => {
  log(
    "Não consegui abrir esse link. Se o vídeo também não tocar, o servidor do link bloqueia sites (CORS)."
  );
});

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
  fontsPromise = loadMkvFonts(url, log).then((fonts) => {
    if (url === currentUrl) {
      log(
        fonts.length
          ? `${fonts.length} fonte(s) do MKV carregada(s): ${fonts.map((f) => f.name).join(", ")}`
          : "Sem fontes embutidas (usa a fonte padrão)."
      );
    }
    return fonts;
  });
  player.src = url;
}

$("form").addEventListener("submit", (e) => {
  e.preventDefault();
  open(input.value);
});

const initial = new URLSearchParams(location.search).get("url");
if (initial) open(initial);
