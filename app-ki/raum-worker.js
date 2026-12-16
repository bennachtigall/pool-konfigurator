// Hintergrund-Rechner (Web Worker) für das Raum-Modell „Depth Anything 3“ (Base, 4 Ansichten): rechnet abseits der
// Bedienoberfläche, damit die Seite bedienbar bleibt. Bekommt 4 vorbereitete Bildausschnitte (504 × 504) als
// Zahlenfeld und gibt Kameralagen, Brennweiten und die Tiefe der ersten Ansicht zurück. Lokal, ohne Verbindung nach außen.
import * as ort from './lib/ort/ort.wasm.min.mjs';

ort.env.wasm.wasmPaths = new URL('./lib/ort/', import.meta.url).href;
// Ein Rechenkern: Mehrere Kerne (WASM-Threads) innerhalb dieses Workers blieben im Test in Chrome und Safari beim
// Laden hängen. Schneller wird es später in der Desktop-App (eigene Laufzeit); ?kerne=N nur für Tests.
ort.env.wasm.numThreads = +new URL(import.meta.url).searchParams.get('kerne') || 1;
ort.env.wasm.proxy = false;

const MODELL_URL = new URL('./modelle/da3-base-4view-fp16.onnx', import.meta.url).href;
const N = 504;
let sitzung = null;

self.onmessage = async (e) => {
  const { id, bilder, alle } = e.data;                   // alle = true: Tiefe aller 4 Ansichten (Standortprüfung)
  try {
    if (!sitzung) {
      self.postMessage({ id, art: 'status', text: 'Raum-Modell wird geladen (einmalig, ca. 207 MB vom eigenen Rechner) …' });
      sitzung = await ort.InferenceSession.create(MODELL_URL, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
    }
    self.postMessage({ id, art: 'status', text: 'rechnet', kerne: ort.env.wasm.numThreads });
    const aus = await sitzung.run({ images: new ort.Tensor('float32', bilder, [1, 4, 3, N, N]) });
    const extr = Float32Array.from(aus.extrinsics.data), intr = Float32Array.from(aus.intrinsics.data);
    const n = (alle ? 4 : 1) * N * N;                                         // sonst nur die erste Ansicht (Hauptfoto)
    const tiefe = Float32Array.from(aus.depth.data.subarray(0, n)), konf = Float32Array.from(aus.depth_conf.data.subarray(0, n));
    self.postMessage({ id, art: 'fertig', extr, intr, tiefe, konf, tiefe0: tiefe.subarray(0, N * N), konf0: konf.subarray(0, N * N) },
      [extr.buffer, intr.buffer, tiefe.buffer, konf.buffer]);
  } catch (err) {
    self.postMessage({ id, art: 'fehler', text: String(err?.message || err) });
  }
};
