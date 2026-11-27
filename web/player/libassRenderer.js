// Desenha as legendas embutidas com o libass (via JASSUB), o mesmo motor de
// legendas do mpv: posição, estilos, placas, karaokê e fontes embutidas.
// Implementa a interface SubtitleRenderer do Movi Player.
import JASSUB from "jassub";

const asset = (name) => new URL(`./${name}`, import.meta.url).href;
const JASSUB_URLS = {
  workerUrl: asset("jassub-worker.js"),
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
  // (com as tarjas pretas descontadas), mas ela fica escondida quando ele não
  // está desenhando nada. Então o canvas vai ao lado dela e copia a geometria.
  mount(container) {
    this.overlay = container || null;
    const parent = container?.parentNode;
    if (parent && this.canvas.parentNode !== parent)
      parent.insertBefore(this.canvas, container.nextSibling);
    this.syncGeometry();
  }

  syncGeometry() {
    const ov = this.overlay;
    if (!ov) return;
    const s = ov.style;
    const geo = `${s.left}|${s.top}|${s.width}|${s.height}|${s.transform}`;
    if (geo === this.lastGeo) return;
    this.lastGeo = geo;
    const c = this.canvas.style;
    c.left = s.left || "0px";
    c.top = s.top || "0px";
    c.width = s.width || "100%";
    c.height = s.height || "100%";
    c.transform = s.transform || "none";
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
    if (inst) {
      try {
        await inst.destroy();
      } catch {
        /* ignore */
      }
    }
  }
}
