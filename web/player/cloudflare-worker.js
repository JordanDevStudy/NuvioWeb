// Proxy de CORS para o player novo do Nuvio Web (Cloudflare Workers, plano grátis).
//
// Por que existe: o navegador só deixa um site ler os bytes de um vídeo de
// outro servidor se esse servidor liberar (CORS). Muitos links de debrid/addon
// não liberam. Este worker busca o vídeo e devolve com a liberação, repassando
// o Range (pedaços do arquivo), então o vídeo não é baixado inteiro.
//
// Como publicar: dash.cloudflare.com → Workers & Pages → Create → "Hello World"
// → Deploy → Edit code → apague tudo, cole este arquivo → Deploy.
// Depois cole o endereço do worker (https://<nome>.<conta>.workers.dev) no
// campo "Proxy" da página de teste.

// Só o seu site pode usar o proxy (evita que vire proxy aberto para qualquer um).
const ALLOWED_ORIGINS = ["https://jordandevstudy.github.io"];

const PASS_RESPONSE_HEADERS = [
  "content-type",
  "content-length",
  "content-range",
  "accept-ranges",
  "last-modified",
  "etag"
];

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
    "Access-Control-Allow-Headers": "Range, Content-Type",
    "Access-Control-Expose-Headers": "Content-Length, Content-Range, Accept-Ranges, Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin"
  };
}

export default {
  async fetch(request) {
    const origin = request.headers.get("Origin") || "";
    if (!ALLOWED_ORIGINS.includes(origin)) {
      return new Response("Origem não permitida", { status: 403 });
    }
    const cors = corsHeaders(origin);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Método não permitido", { status: 405, headers: cors });
    }

    const target = new URL(request.url).searchParams.get("url") || "";
    if (!/^https?:\/\//i.test(target)) {
      return new Response("Falta o parâmetro ?url=", { status: 400, headers: cors });
    }

    const headers = new Headers();
    const range = request.headers.get("Range");
    if (range) headers.set("Range", range);
    headers.set("User-Agent", request.headers.get("User-Agent") || "Mozilla/5.0");

    let upstream;
    try {
      upstream = await fetch(target, { method: request.method, headers, redirect: "follow" });
    } catch (err) {
      return new Response(`Falha ao buscar o link: ${err}`, { status: 502, headers: cors });
    }

    const out = new Headers(cors);
    for (const name of PASS_RESPONSE_HEADERS) {
      const value = upstream.headers.get(name);
      if (value) out.set(name, value);
    }
    return new Response(upstream.body, { status: upstream.status, headers: out });
  }
};
