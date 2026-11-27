// Lê as fontes embutidas (anexos) de um MKV direto pelo link, sem baixar o
// arquivo inteiro: pega só o começo (onde ficam o índice SeekHead e, quase
// sempre, os anexos) e, se os anexos estiverem em outro lugar, busca só aquele
// pedaço com Range. É o que o mpv faz para desenhar a legenda com a fonte certa.

const ID = {
  EBML: 0x1a45dfa3,
  SEGMENT: 0x18538067,
  SEEK_HEAD: 0x114d9b74,
  SEEK: 0x4dbb,
  SEEK_ID: 0x53ab,
  SEEK_POSITION: 0x53ac,
  ATTACHMENTS: 0x1941a469,
  ATTACHED_FILE: 0x61a7,
  FILE_NAME: 0x466e,
  FILE_MIME: 0x4660,
  FILE_DATA: 0x465c,
  CLUSTER: 0x1f43b675
};

const FIRST_CHUNK = 512 * 1024;
const MAX_ATTACHMENTS = 64 * 1024 * 1024;

async function readRange(url, start, length) {
  const res = await fetch(url, { headers: { Range: `bytes=${start}-${start + length - 1}` } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  if (res.status === 206) return new Uint8Array(await res.arrayBuffer());
  // Servidor ignorou o Range (200): lê só o necessário e corta.
  if (start !== 0) throw new Error("servidor sem suporte a Range");
  const reader = res.body.getReader();
  const out = new Uint8Array(length);
  let got = 0;
  while (got < length) {
    const { done, value } = await reader.read();
    if (done) break;
    const n = Math.min(value.length, length - got);
    out.set(value.subarray(0, n), got);
    got += n;
  }
  reader.cancel().catch(() => {});
  return out.subarray(0, got);
}

// Número de tamanho variável do EBML. `keepMarker` = true para IDs.
function readVint(buf, pos, keepMarker) {
  if (pos >= buf.length) return null;
  const first = buf[pos];
  let len = 1;
  let mask = 0x80;
  while (len <= 8 && !(first & mask)) {
    len++;
    mask >>= 1;
  }
  if (len > 8 || pos + len > buf.length) return null;
  let value = keepMarker ? first : first & (mask - 1);
  let allOnes = (first & (mask - 1)) === mask - 1;
  for (let i = 1; i < len; i++) {
    value = value * 256 + buf[pos + i];
    if (buf[pos + i] !== 0xff) allOnes = false;
  }
  return { value, len, unknown: !keepMarker && allOnes };
}

function readHeader(buf, pos) {
  const id = readVint(buf, pos, true);
  if (!id) return null;
  const size = readVint(buf, pos + id.len, false);
  if (!size) return null;
  return {
    id: id.value,
    dataStart: pos + id.len + size.len,
    size: size.unknown ? Infinity : size.value
  };
}

// Percorre os filhos de [start, end) chamando fn(header).
function forEachChild(buf, start, end, fn) {
  let pos = start;
  while (pos < end) {
    const h = readHeader(buf, pos);
    if (!h) return;
    if (fn(h) === false) return;
    if (!Number.isFinite(h.size)) return;
    pos = h.dataStart + h.size;
  }
}

function readUInt(buf, start, size) {
  let v = 0;
  for (let i = 0; i < size; i++) v = v * 256 + buf[start + i];
  return v;
}

function parseSeekHead(buf, start, end, seeks) {
  forEachChild(buf, start, end, (h) => {
    if (h.id !== ID.SEEK) return;
    let seekId = 0;
    let seekPos = -1;
    forEachChild(buf, h.dataStart, h.dataStart + h.size, (c) => {
      if (c.id === ID.SEEK_ID) seekId = readUInt(buf, c.dataStart, c.size);
      else if (c.id === ID.SEEK_POSITION) seekPos = readUInt(buf, c.dataStart, c.size);
    });
    if (seekId && seekPos >= 0 && !seeks.has(seekId)) seeks.set(seekId, seekPos);
  });
}

const FONT_EXT = /\.(ttf|otf|ttc|woff2?)$/i;
function isFont(name, mime) {
  const m = String(mime || "").toLowerCase();
  return (
    m.includes("font") ||
    m.includes("truetype") ||
    m.includes("opentype") ||
    FONT_EXT.test(name || "")
  );
}

function parseAttachments(buf, start, end) {
  const fonts = [];
  const decoder = new TextDecoder();
  forEachChild(buf, start, end, (h) => {
    if (h.id !== ID.ATTACHED_FILE) return;
    let name = "";
    let mime = "";
    let data = null;
    forEachChild(buf, h.dataStart, h.dataStart + h.size, (c) => {
      if (c.id === ID.FILE_NAME)
        name = decoder.decode(buf.subarray(c.dataStart, c.dataStart + c.size));
      else if (c.id === ID.FILE_MIME)
        mime = decoder.decode(buf.subarray(c.dataStart, c.dataStart + c.size));
      else if (c.id === ID.FILE_DATA) data = buf.slice(c.dataStart, c.dataStart + c.size);
    });
    if (data && isFont(name, mime)) fonts.push({ name, data });
  });
  return fonts;
}

// Lê um elemento inteiro numa posição absoluta do arquivo.
async function readElementAt(url, absPos, limit) {
  const head = await readRange(url, absPos, 16);
  const h = readHeader(head, 0);
  if (!h || !Number.isFinite(h.size) || h.size > limit) return null;
  const body = await readRange(url, absPos + h.dataStart, h.size);
  return { id: h.id, buf: body };
}

/**
 * Devolve [{ name, data: Uint8Array }] com as fontes anexadas no MKV.
 * Nunca lança erro: se algo falhar, devolve a lista vazia (a legenda continua,
 * só que com a fonte padrão).
 */
export async function loadMkvFonts(url, log = () => {}) {
  try {
    const buf = await readRange(url, 0, FIRST_CHUNK);
    let segStart = -1;
    forEachChild(buf, 0, buf.length, (h) => {
      if (h.id === ID.SEGMENT) {
        segStart = h.dataStart;
        return false;
      }
    });
    if (segStart < 0) {
      log("não é um MKV (sem Segment)");
      return [];
    }

    const seeks = new Map();
    let fonts = null;
    forEachChild(buf, segStart, buf.length, (h) => {
      const end = h.dataStart + h.size;
      if (h.id === ID.CLUSTER) return false;
      if (end > buf.length) return; // elemento corta no fim do pedaço
      if (h.id === ID.SEEK_HEAD) parseSeekHead(buf, h.dataStart, end, seeks);
      else if (h.id === ID.ATTACHMENTS) fonts = parseAttachments(buf, h.dataStart, end);
    });
    if (fonts) return fonts;

    // Um SeekHead pode apontar para outro SeekHead (no fim do arquivo).
    const extraHead = seeks.get(ID.SEEK_HEAD);
    if (!seeks.has(ID.ATTACHMENTS) && extraHead != null) {
      const el = await readElementAt(url, segStart + extraHead, 1024 * 1024);
      if (el && el.id === ID.SEEK_HEAD) parseSeekHead(el.buf, 0, el.buf.length, seeks);
    }
    const attPos = seeks.get(ID.ATTACHMENTS);
    if (attPos == null) return [];
    const el = await readElementAt(url, segStart + attPos, MAX_ATTACHMENTS);
    if (!el || el.id !== ID.ATTACHMENTS) return [];
    return parseAttachments(el.buf, 0, el.buf.length);
  } catch (err) {
    log(`não consegui ler as fontes do MKV: ${err?.message || err}`);
    return [];
  }
}
