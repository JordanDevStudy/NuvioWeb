// Monta a página de teste do player em dist/ (chamado pelo web/patch.mjs postbuild).
// Precisa de: npm i --no-save movi-player@0.4.1 jassub@2.5.38
import { build } from "esbuild";
import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";

export async function buildPlayer(root, dist) {
  const require = createRequire(path.join(root, "package.json"));
  const jassubDir = path.dirname(require.resolve("jassub/package.json"));
  const out = path.join(dist, "player");
  await mkdir(out, { recursive: true });

  await build({
    entryPoints: [path.join(root, "web", "player", "player.js")],
    outfile: path.join(out, "player.js"),
    bundle: true,
    format: "esm",
    target: "es2022",
    minify: true,
    legalComments: "none",
    logLevel: "warning"
  });
  // O worker do JASSUB tem imports de pacotes: vira um arquivo só.
  await build({
    entryPoints: [path.join(jassubDir, "dist", "worker", "worker.js")],
    outfile: path.join(out, "jassub-worker.js"),
    bundle: true,
    format: "esm",
    target: "es2022",
    minify: true,
    legalComments: "none",
    logLevel: "warning"
  });
  // Plano B: mesmo worker, mas forçando o desenho em Canvas 2D (sem WebGL),
  // para placas de vídeo/navegadores em que o WebGL deixa a tela preta.
  const sel =
    "WebGL2Renderer.isSupported(ctrl) ?? WebGL1Renderer.isSupported(ctrl) ?? new Canvas2DRenderer(ctrl)";
  await build({
    entryPoints: [path.join(jassubDir, "dist", "worker", "worker.js")],
    outfile: path.join(out, "jassub-worker-2d.js"),
    bundle: true,
    format: "esm",
    target: "es2022",
    minify: true,
    legalComments: "none",
    logLevel: "warning",
    plugins: [
      {
        name: "force-2d",
        setup(b) {
          b.onLoad({ filter: /jassub[\\/]dist[\\/]worker[\\/]worker\.js$/ }, async (args) => {
            const { readFile } = await import("node:fs/promises");
            const src = await readFile(args.path, "utf8");
            if (!src.includes(sel))
              throw new Error("JASSUB mudou: seletor de renderer não encontrado");
            return {
              contents: src.replace(sel, "new Canvas2DRenderer(ctrl)"),
              loader: "js",
              resolveDir: path.dirname(args.path)
            };
          });
        }
      }
    ]
  });
  const copies = [
    ["dist/wasm/jassub-worker.wasm", "jassub-worker.wasm"],
    ["dist/wasm/jassub-worker-modern.wasm", "jassub-worker-modern.wasm"],
    ["dist/wasm/jassub-worker.js", "jassub-wasm.js"],
    ["dist/wasm/jassub-worker-modern.js", "jassub-wasm-modern.js"],
    ["dist/default.woff2", "default.woff2"]
  ];
  for (const [from, to] of copies) await copyFile(path.join(jassubDir, from), path.join(out, to));
  await copyFile(
    path.join(root, "web", "player", "teste-player.html"),
    path.join(dist, "teste-player.html")
  );
  console.log("Nuvio Web: página de teste do player ok");
}
