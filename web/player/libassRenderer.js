// Desenha as legendas embutidas com o libass (via JASSUB), o mesmo motor de
// legendas do mpv: posição, estilos, placas, karaokê e fontes embutidas.
// Implementa a interface SubtitleRenderer do Movi Player.
import JASSUB from "jassub";

const asset = (name) => new URL(`./${name}`, import.meta.url).href;
// Desenho em Canvas 2D por padrão: em algumas placas/navegadores o modo WebGL
// do JASSUB pinta o fundo de preto e esconde o vídeo. ?legenda=gl liga o WebGL.
function force2d() {
  try {
    return new URLSearchParams(location.search).get("legenda") !== "gl";
  } catch {
    return true;
  }
}
const JASSUB_URLS = {
  workerUrl: asset(force2d() ? "jassub-worker-2d.js" : "jassub-worker.js"),
  wasmUrl: asset("jassub-worker.wasm"),
  modernWasmUrl: asset("jassub-worker-modern.wasm"),
  wasmWorkerUrl: asset("jassub-wasm.js"),
  modernWasmWorkerUrl: asset("jassub-wasm-modern.js")
};

const ASS_CODECS = new Set(["ass", "ssa"]);

// Estilo padrão parecido com o do mpv (fonte 55 em 720p, contorno 3, sem sombra)
// para legendas que não são ASS (SRT, WebVTT, texto simples).
const DEFAULT_HEADER = `[Script Info]
ScriptType: v4.00+
PlayResX: 1280
PlayResY: 720
ScaledBorderAndShadow: yes
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Liberation Sans,55,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,3,0,2,40,40,22,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

function htmlColorToAss(color) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(color || "").trim());
  if (!m) return "";
  const hex = m[1];
  return `&H${hex.slice(4, 6)}${hex.slice(2, 4)}${hex.slice(0, 2)}&`;
}

// Converte texto de SRT/WebVTT para o texto de um evento ASS.
export function textToAss(text) {
  return String(text || "")
    .replace(/\r/g, "")
    .replace(/[{}]/g, (c) => (c === "{" ? "(" : ")"))
    .replace(/<\s*(i|b|u|s)\s*>/gi, (_, t) => `{\\${t.toLowerCase()}1}`)
    .replace(/<\s*\/\s*(i|b|u|s)\s*>/gi, (_, t) => `{\\${t.toLowerCase()}0}`)
    .replace(/<\s*font[^>]*color\s*=\s*["']?([^"'\s>]+)["']?[^>]*>/gi, (_, c) => {
      const ass = htmlColorToAss(c);
      return ass ? `{\\c${ass}}` : "";
    })
    .replace(/<\s*\/\s*font\s*>/gi, "{\\c}")
    .replace(/<[^>]+>/g, "")
    .trim()
    .replace(/\n/g, "\\N");
}

export class LibassRenderer {
  constructor({ fonts = Promise.resolve([]), log = () => {} } = {}) {
    this.fontsPromise = fonts;
    this.log = log;
    this.instance = null;
    this.ready = false;
    this.queue = [];
    this.delay = 0;
    this.isAss = false;
    this.canvas = document.createElement("canvas");
    this.canvas.style.cssText =
      "position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:5";
    this.generation = 0;
  }

  // O Movi entrega a camada de legendas dele já no tamanho/posição do vídeo
  // (com as tarjas pretas descontadas), mas ela fica dentro do player (shadow
  // DOM), onde as regras do Movi para canvas deixavam o vídeo preto. Então o
  // canvas fica FORA do player, numa camada por cima, copiando a geometria.
  mount(container) {
    this.overlay = container || null;
    const host = container?.getRootNode?.()?.host || null;
    if (host && this.host !== host) {
      this.host = host;
      let layer = host.parentNode?.querySelector?.(":scope > .nv-sub-layer");
      if (!layer && host.parentNode) {
        layer = document.createElement("div");
        layer.className = "nv-sub-layer";
        host.parentNode.insertBefore(layer, host.nextSibling);
      }
      this.layer = layer;
    }
    if (this.layer && this.canvas.parentNode !== this.layer) this.layer.appendChild(this.canvas);
    this.lastGeo = "";
    this.syncGeometry();
  }

  syncGeometry() {
    const ov = this.overlay;
    const host = this.host;
    const layer = this.layer;
    if (!ov || !host || !layer) return;
    const s = ov.style;
    // Com os controles na tela, sobe a legenda o espaço que eles ocupam (igual o
    // Movi faz com as legendas dele e o YouTube), em vez de ficar por cima deles.
    const controls = Number(host.player?.videoRenderer?.subtitleControlsPadding) || 0;
    const lift = controls > 0 ? Math.max(0, Math.round(controls - 24)) : 0;
    const geo = `${host.offsetLeft}|${host.offsetTop}|${host.offsetWidth}|${host.offsetHeight}|${s.left}|${s.top}|${s.width}|${s.height}|${s.transform}|${lift}`;
    if (geo === this.lastGeo) return;
    this.lastGeo = geo;
    // A camada cobre exatamente o player; o canvas fica onde o vídeo aparece.
    const l = layer.style;
    l.position = "absolute";
    l.left = `${host.offsetLeft}px`;
    l.top = `${host.offsetTop}px`;
    l.width = `${host.offsetWidth}px`;
    l.height = `${host.offsetHeight}px`;
    l.pointerEvents = "none";
    l.overflow = "hidden";
    l.zIndex = "5";
    const c = this.canvas.style;
    c.position = "absolute";
    c.left = s.left || "0px";
    c.top = s.top || "0px";
    c.width = s.width || "100%";
    c.height = s.height || "100%";
    const base = s.transform && s.transform !== "none" ? `${s.transform} ` : "";
    c.transform = `${base}translateY(-${lift}px)`;
    c.transition = "transform .2s ease";
    c.transformOrigin = s.transformOrigin || "center center";
  }

  async configure(track, extradata) {
    const gen = ++this.generation;
    this.ready = false;
    // Pacotes que chegaram antes de ficar pronto continuam valendo para a mesma faixa.
    if (track?.id !== this.trackId) this.queue = [];
    this.trackId = track?.id;
    const codec = String(track?.codec || "").toLowerCase();
    this.isAss = ASS_CODECS.has(codec);
    let header = DEFAULT_HEADER;
    if (this.isAss && extradata && extradata.length) {
      header = new TextDecoder().decode(extradata);
      if (!/\[Events\]/i.test(header)) {
        header +=
          "\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n";
      }
    }
    this.log(`legenda: ${codec || "?"}${this.isAss ? " (ASS, estilo original)" : " (estilo mpv)"}`);

    if (!this.instance) {
      // Espera as fontes do MKV (até 8 s) para não piscar a fonte errada.
      const fonts = await Promise.race([
        this.fontsPromise,
        new Promise((r) => setTimeout(() => r(null), 8000))
      ]);
      if (gen !== this.generation) return;
      this.instance = new JASSUB({
        canvas: this.canvas,
        subContent: header,
        // A fonte padrão vai pré-carregada: sem isso, legendas que não trazem
        // fonte própria (SRT, ASS sem anexos) ficavam sem nada desenhado.
        fonts: [asset("default.woff2"), ...(fonts || []).map((f) => f.data)],
        queryFonts: "localandremote",
        ...JASSUB_URLS
      });
      await this.instance.ready;
      if (!fonts) {
        // As fontes chegaram depois do tempo limite: adiciona quando vierem.
        this.fontsPromise.then((late) => {
          if (late && late.length && this.instance) {
            this.instance.renderer.addFonts(late.map((f) => f.data));
          }
        });
      }
    } else {
      await this.instance.ready;
      await this.instance.renderer.setTrack(header);
    }
    if (gen !== this.generation) return;
    this.instance.timeOffset = -this.delay;
    this.ready = true;
    this.dirty = true;
    const pending = this.queue;
    this.queue = [];
    for (const p of pending) this.pushPacket(p);
  }

  pushPacket(packet) {
    if (!this.ready) {
      this.queue.push(packet);
      return;
    }
    let text = new TextDecoder().decode(packet.data).replace(/\0+$/, "");
    const start = Math.round((packet.timestamp || 0) * 1000);
    let duration = Math.round((packet.duration || 0) * 1000);
    if (duration <= 0) duration = 5000;
    if (!this.isAss) {
      const body = textToAss(text);
      if (!body) return;
      // ReadOrder = início em ms: o libass ignora o mesmo evento repetido após um seek.
      text = `${start},0,Default,,0,0,0,,${body}`;
    }
    try {
      this.instance.renderer.processChunk(text, start, duration);
      this.dirty = true;
    } catch (err) {
      this.log(`evento de legenda ignorado: ${err?.message || err}`);
    }
  }

  render(mediaTime, videoWidth, videoHeight) {
    this.syncGeometry();
    if (!this.ready || !this.instance) return;
    this.instance
      .manualRender(
        {
          expectedDisplayTime: performance.now(),
          width: videoWidth || 1920,
          height: videoHeight || 1080,
          mediaTime
        },
        this.dirty
      )
      .catch(() => {});
    // O JASSUB só redesenha quando acha que o quadro mudou; depois de entrar ou
    // sair evento (seek, troca de faixa) ele não percebe. Força uma vez.
    this.dirty = false;
  }

  setDelay(seconds) {
    this.delay = Number(seconds) || 0;
    if (this.instance) this.instance.timeOffset = -this.delay;
    this.dirty = true;
  }

  clear() {
    this.queue = [];
    if (this.ready && this.instance) this.instance.renderer.removeAllEvents();
    this.dirty = true;
  }

  async destroy() {
    this.generation++;
    this.ready = false;
    const inst = this.instance;
    this.instance = null;
    this.canvas.remove();
    if (this.layer && !this.layer.childElementCount) this.layer.remove();
    if (inst) {
      try {
        await inst.destroy();
      } catch {
        /* ignore */
      }
    }
  }
}
