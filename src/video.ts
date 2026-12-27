/**
 * Čtení a výroba videa přes WebCodecs. Celý modul se načítá až s prvním videem
 * (viz `import('./video')`), aby appka s fotkami startovala stejně rychle.
 */
import { localTime } from './exif';
import {
  AudioBufferSink, AudioBufferSource, BlobSource, BufferTarget, canEncodeAudio, CanvasSink, CanvasSource, Conversion, EncodedAudioPacketSource, EncodedPacketSink,
  getFirstEncodableAudioCodec, getFirstEncodableVideoCodec, Input, MP4, Mp4OutputFormat, Output, QTFF, VideoSampleSink, WEBM, type AudioCodec, type InputAudioTrack, type VideoCodec, type VideoSample,
} from 'mediabunny';
import { freeCanvas, makeCanvas, Notice, PhotoError, videoBlob, type FullLoader } from './assets';
import { applyLook, drawnLook, lookKey, needsPixels } from './adjust';
import { develop, workSize, type Dev } from './develop';
import { Tinter } from './gpu';
import { outSize, paint, paintLayer, Pool, type Out, reelLengths, timeline } from './export';
import { overlaps } from './geometry';
import { coverScale, FRAME_W, MAX_CLIP, type Cut, type Doc, type PhotoLayer, type VideoClip } from './model';
import { frameLayers, layerBounds, type Frame, type Pic } from './render';
import { getAsset } from './store';

const open = (blob: Blob): Input => new Input({ source: new BlobSource(blob), formats: [MP4, QTFF, WEBM] });

/** Zjistí rozměry a délku a vrátí první obrázek jako náhled. */
/** Kdy bylo video natočené, pokud to v souboru je. */
export async function recorded(blob: Blob): Promise<string | undefined> {
  const input = open(blob);
  try {
    const d = (await input.getMetadataTags()).date;
    return d && d.getFullYear() > 1990 ? localTime(d) : undefined;
  } catch { return undefined; } finally { input.dispose(); }
}

export async function probe(blob: Blob): Promise<{ w: number; h: number; dur: number; audio: boolean; poster: HTMLCanvasElement }> {
  const input = open(blob);
  try {
    const v = await input.getPrimaryVideoTrack().catch(() => null);
    if (!v) throw new PhotoError('dekódování', 'v souboru není video');
    if (!(await v.canDecode())) throw new PhotoError('dekódování', `video ${v.codec ?? 'v neznámém formátu'} telefon neumí zpracovat`);
    const t0 = await v.getFirstTimestamp(), dur = (await v.computeDuration()) - t0;
    const w = await v.getDisplayWidth(), h = await v.getDisplayHeight();
    const first = await new CanvasSink(v).getCanvas(t0 + Math.min(0.1, dur / 2));
    if (!first || !(dur > 0)) throw new PhotoError('dekódování', 'video nemá žádný obraz');
    return { w, h, dur: Math.floor(dur * 100) / 100, audio: !!(await input.getPrimaryAudioTrack()), poster: first.canvas as HTMLCanvasElement };
  } finally { input.dispose(); }
}

type VideoLayer = PhotoLayer & { video: VideoClip; asset: string };
export const isVideo = (l: { type: string }): l is VideoLayer => l.type === 'photo' && !!(l as PhotoLayer).video && !!(l as PhotoLayer).asset;

/** Potřebuje video pracovní kopii? Vrátí její rozměry, nebo `null`. */
export async function weigh(blob: Blob, long: number): Promise<{ w: number; h: number } | null> {
  const input = open(blob);
  try {
    const v = await input.getPrimaryVideoTrack();
    if (!v || !(await v.canDecode())) return null;
    const w = await v.getDisplayWidth(), h = await v.getDisplayHeight(), { averagePacketRate } = await v.computePacketStats(90);
    const big = Math.max(w, h) > long * 1.05, fast = averagePacketRate > 33, hdr = await v.hasHighDynamicRange().catch(() => false);
    if (!big && !fast && !hdr) return null;
    const k = Math.min(1, long / Math.max(w, h));
    return { w: 2 * Math.round((w * k) / 2), h: 2 * Math.round((h * k) / 2) };
  } finally { input.dispose(); }
}

/** Převede obraz (bez zvuku) na menší video v H.264, 30 obrázků za sekundu. */
export async function makeLight(blob: Blob, w: number, h: number, signal: AbortSignal, onProgress: (p: number) => void = () => undefined, trim?: { start: number; end: number }, gate?: () => Promise<void> | undefined): Promise<Blob> {
  const input = open(blob), output = newOutput();
  try {
    const job = await Conversion.init({
      input, output, ...(trim ? { trim } : {}), audio: { discard: true },
      video: {
        width: 2 * Math.ceil(w / 2), height: 2 * Math.ceil(h / 2), fit: 'fill', frameRate: 30, forceTranscode: true,
        codec: (await getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], { width: 2 * Math.ceil(w / 2), height: 2 * Math.ceil(h / 2) })) ?? undefined,
        bitrate: Math.max(1_500_000, Math.min(20_000_000, w * h * 9)), allowTransformationMetadata: false, keyFrameInterval: 0.5,
        // mezi obrázky se dá čekat, dokud se přehrává náhled
        ...(gate ? { process: async (s: VideoSample) => { await gate(); return s; } } : {}),
      },
    });
    if (!job.isValid) throw new Error('Video nejde převést');
    job.onProgress = onProgress;
    const stop = () => void job.cancel();
    signal.throwIfAborted();
    signal.addEventListener('abort', stop, { once: true });
    try { await job.execute(); } finally { signal.removeEventListener('abort', stop); }
    signal.throwIfAborted();
    return new Blob([output.target.buffer!], { type: 'video/mp4' });
  } finally { input.dispose(); }
}

/**
 * Barvy umí spočítat grafický čip i procesor se stejným výsledkem. Který je rychlejší, záleží
 * na telefonu, a tak se na začátku exportu změří osm obrázků tak a osm tak. Měří se celý
 * obrázek včetně kódování, protože čip svou práci dokončuje až při něm.
 */
class Pace {
  private static best: 'gpu' | 'cpu' | null = null;
  private n = 0;
  private spent = { gpu: 0, cpu: 0 };
  private last = 0;
  get way(): 'gpu' | 'cpu' { return Pace.best ?? (this.n < 11 ? 'gpu' : 'cpu'); }
  /** Volá se po každém hotovém obrázku. */
  step(): void {
    const now = performance.now(), { n } = this;
    // první tři obrázky každého kola jsou rozjezd
    if (!Pace.best && n % 11 >= 3) this.spent[this.way] += now - this.last;
    this.last = now;
    this.n++;
    if (!Pace.best && this.n === 22) Pace.best = this.spent.gpu <= this.spent.cpu ? 'gpu' : 'cpu';
  }
}

/** Otevřený zdroj jednoho videa: podle času vydává obrázky, kratší video se opakuje. */
class Reel {
  private frames: AsyncGenerator<VideoSample | null> | null = null;
  private round = -1;
  private sample: VideoSample | null = null;
  private pre: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null = null;
  private gpu: Tinter | null = null;
  private dev: Dev | undefined;
  private done: Pic = null;
  pace: Pace | null = null;
  readonly len: number;
  private constructor(
    readonly layer: VideoLayer, private input: Input, private sink: VideoSampleSink,
    /** čas začátku střihu v souboru s obrazem a v původním souboru se zvukem */
    private from: number, readonly t0: number, readonly rate: number, private size: { w: number; h: number }, private sounds: Input,
  ) { this.len = layer.video.out - layer.video.in; }

  static async open(layer: VideoLayer, scale: number, signal: AbortSignal, lean = false): Promise<Reel | null> {
    const blob = await videoBlob(layer.asset);
    if (!blob) return null;
    // stačí rozlišení, které je na snímku opravdu vidět
    const soft = layer.adj?.blur ? (workSize(layer.iw, layer.ih, layer.adj.blur).w * 4) / layer.iw : 1;
    const k = Math.min(1, soft, coverScale(layer) * layer.cz * scale);
    const size = { w: Math.max(2, Math.round(layer.iw * k)), h: Math.max(2, Math.round(layer.ih * k)) };
    const sounds = open(blob), whole = await sounds.getPrimaryVideoTrack();
    if (!whole) { sounds.dispose(); return null; }
    const t0 = await whole.getFirstTimestamp(), { averagePacketRate } = await whole.computePacketStats(90), { video } = layer;

    // pracovní kopie, pokud na tenhle snímek stačí; v úsporném režimu se malá kopie vyrobí teď
    let input = sounds, track = whole, from = t0 + video.in;
    const copy = (await getAsset(layer.asset))?.light, ready = copy && open(copy), seen = await ready?.getPrimaryVideoTrack();
    if (ready && seen && (lean || Math.max(size.w, size.h) <= Math.max(await seen.getDisplayWidth(), await seen.getDisplayHeight()) * 1.05)) {
      input = ready;
      track = seen;
      from = (await seen.getFirstTimestamp()) + video.in;
    } else {
      ready?.dispose();
      if (lean) {
        input = open(await makeLight(blob, size.w, size.h, signal, undefined, { start: t0 + video.in, end: t0 + video.out }));
        track = (await input.getPrimaryVideoTrack())!;
        from = await track.getFirstTimestamp();
      }
    }
    return new Reel(layer, input, new VideoSampleSink(track), from, t0, averagePacketRate, size, sounds);
  }

  async at(t: number, step: number): Promise<Pic> {
    const round = Math.floor(t / this.len + 1e-6);
    if (round !== this.round) {
      await this.frames?.return(undefined);
      this.round = round;
      const first = t - round * this.len, { from, len } = this;
      this.frames = this.sink.samplesAtTimestamps((function* () {
        for (let n = 0; first + n * step < len + step; n++) yield from + Math.min(len, Math.max(0, first + n * step));
      })());
    }
    const r = await this.frames!.next();
    if (r.done || !r.value) return this.done;
    this.sample?.close();
    this.sample = r.value;
    return (this.done = this.develop(r.value));
  }

  /** Bez úprav se kreslí rovnou obrázek z dekodéru; barvy počítá grafický čip. */
  private develop(s: VideoSample): Pic {
    const { layer: l, size } = this, blur = !!l.adj?.blur;
    if (!blur && !needsPixels(l)) return s as Frame;
    if (!this.pre) {
      const [canvas, ctx] = makeCanvas(size.w, size.h);
      this.pre = { canvas, ctx };
      if (!blur) this.gpu = Tinter.create();
    }
    this.pre.ctx.imageSmoothingQuality = 'high';
    s.draw(this.pre.ctx, 0, 0, size.w, size.h);
    if (blur) return (this.dev = develop(this.pre.canvas, l.iw, l.ih, l, this.dev)).canvas;
    const c = this.pace?.way !== 'cpu' && this.gpu?.tint(this.pre.canvas, size.w, size.h, l, lookKey(l));
    if (c) return c;
    const d = this.pre.ctx.getImageData(0, 0, size.w, size.h);
    applyLook(d.data, d.data, l);
    this.pre.ctx.putImageData(d, 0, 0);
    return this.pre.canvas;
  }

  audio(): Promise<InputAudioTrack | null> { return this.sounds.getPrimaryAudioTrack(); }
  async close(): Promise<void> {
    await this.frames?.return(undefined).catch(() => undefined);
    this.sample?.close();
    this.gpu?.close();
    if (this.pre) freeCanvas(this.pre.canvas);
    if (this.dev) freeCanvas(this.dev.canvas);
    if (this.input !== this.sounds) this.input.dispose();
    this.sounds.dispose();
  }
}

const COPYABLE: AudioCodec[] = ['aac', 'mp3', 'opus'];

/** Zvuk: AAC z telefonu se jen přepíše bez ztráty, jiný formát se převede. */
async function addSound(output: Output, reel: Reel, track: InputAudioTrack, length: number, begin = 0): Promise<(() => Promise<void>) | null> {
  const codec = track.codec, start = reel.t0 + reel.layer.video.in, len = reel.len;
  const convert = codec !== 'aac' && await canEncodeAudio('aac', { numberOfChannels: Math.min(2, track.numberOfChannels), sampleRate: track.sampleRate }).catch(() => false);
  if (codec && !convert && COPYABLE.includes(codec)) {
    const src = new EncodedAudioPacketSource(codec), sink = new EncodedPacketSink(track), decoderConfig = await track.getDecoderConfig();
    if (!decoderConfig) return null;
    output.addAudioTrack(src);
    return async () => {
      let meta: { decoderConfig: AudioDecoderConfig } | undefined = { decoderConfig }, end = 0;
      for (let shift = 0; shift < length - 0.01; shift += len) {
        for (let p = (await sink.getPacket(start)) ?? (await sink.getFirstPacket()); p; p = await sink.getNextPacket(p)) {
          const t = p.timestamp - start;
          if (t >= len || shift + t >= length) break;
          if (t < 0 || shift + t < end - 0.002) continue;
          await src.add(p.clone({ timestamp: begin + shift + t }), meta);
          end = shift + t + p.duration;
          meta = undefined;
        }
      }
      src.close();
    };
  }
  if (!convert || !(await track.canDecode())) return null;
  const src = new AudioBufferSource({ codec: 'aac', bitrate: 160_000 }), sink = new AudioBufferSink(track);
  output.addAudioTrack(src);
  return async () => {
    for (let shift = 0; shift < length - 0.01; shift += len) {
      for await (const { buffer } of sink.buffers(start, start + Math.min(len, length - shift))) await src.add(buffer);
    }
    src.close();
  };
}

/** Datový tok; Instagram video stejně překóduje, tak ať má z čeho. */
const rateOf = (o: Out, fps: number): number => Math.min(38_000_000, Math.round(o.w * o.h * fps * (o.w > FRAME_W ? 0.13 : 0.2)));

/** Jeden snímek připravený ke kreslení v čase. Co se nehýbe, nakreslí se jen jednou. */
class Scene {
  private slots: ({ ctx: CanvasRenderingContext2D } | { reel: Reel } | null)[] = [null];
  private pool = new Pool();
  reels: Reel[] = [];
  length = 0;
  rate = 0;
  private constructor(private i: number, private o: Out) {}

  /** `still` = délka snímku, na kterém žádné video není. */
  static async open(doc: Doc, i: number, o: Out, photos: FullLoader, signal: AbortSignal, lean = false, still = 0): Promise<Scene> {
    const s = new Scene(i, o), bg = s.sheet(0);
    bg.fillStyle = doc.bg;
    bg.fillRect(0, 0, o.w, o.h);
    try {
      for (const l of frameLayers(doc, i)) {
        signal.throwIfAborted();
        const reel = isVideo(l) ? await Reel.open(l, o.k, signal, lean) : null;
        if (reel) { s.reels.push(reel); s.slots.push({ reel }, null); continue; }
        // statická vrstva patří co nejníž, jen musí zůstat nad videem, které překrývá
        let at = 0;
        s.slots.forEach((x, n) => { if (x && 'reel' in x && overlaps(layerBounds(x.reel.layer), layerBounds(l))) at = n + 1; });
        await paintLayer(s.sheet(at), l, i, o, photos, s.pool);
      }
    } catch (e) { await s.close(); throw e; }
    // fotky v plném rozlišení už jsou nakreslené, paměť bude potřeba na video
    photos.close();
    s.length = s.reels.length ? Math.min(MAX_CLIP, Math.max(...s.reels.map((r) => r.len))) : still;
    s.rate = Math.max(0, ...s.reels.map((r) => r.rate));
    return s;
  }
  private sheet(n: number): CanvasRenderingContext2D {
    const x = this.slots[n];
    if (x && 'ctx' in x) return x.ctx;
    const [, ctx] = makeCanvas(this.o.w, this.o.h);
    ctx.imageSmoothingQuality = 'high';
    this.slots[n] = { ctx };
    return ctx;
  }
  async draw(ctx: CanvasRenderingContext2D, t: number, step: number): Promise<void> {
    // všechna videa se dekódují naráz, ne jedno po druhém
    const pics = await Promise.all(this.reels.map((r) => r.at(t, step)));
    for (const x of this.slots) {
      if (!x) continue;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if ('ctx' in x) { ctx.drawImage(x.ctx.canvas, 0, 0); continue; }
      const pic = pics[this.reels.indexOf(x.reel)];
      if (pic) paint(ctx, x.reel.layer, pic, this.i, this.o, this.pool, 1 + Math.floor(t * 24));
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }
  /** Je co měřit? Jen u videí s filtrem nebo úpravou barev. */
  measure(p: Pace): boolean {
    for (const r of this.reels) r.pace = p;
    return this.reels.some((r) => !r.layer.adj?.blur && needsPixels(r.layer));
  }
  get loud(): Reel | undefined { return this.reels.find((r) => r.layer.video.audio && !r.layer.video.mute); }
  async close(): Promise<void> {
    for (const r of this.reels) await r.close();
    for (const x of this.slots) if (x && 'ctx' in x) freeCanvas(x.ctx.canvas);
    this.pool.clear();
  }
}

const grainy = (doc: Doc): number => (doc.layers.some((l) => l.type === 'photo' && !!drawnLook(l)?.gr) ? 1.35 : 1);
const newOutput = () => new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });

/** Největší rozlišení, které telefon umí zakódovat; když nestačí, zkusí se běžné. */
async function pickSize(want: Out, smaller: () => Out): Promise<{ o: Out; codec: VideoCodec }> {
  const can = (o: Out) => getFirstEncodableVideoCodec(['avc', 'hevc', 'vp9', 'av1'], { width: o.w, height: o.h, bitrate: rateOf(o, 30) });
  let o = want, codec = await can(o);
  if (!codec && o.w > FRAME_W) { o = smaller(); codec = await can(o); }
  if (!codec) throw new Notice('Tenhle telefon neumí video vyrobit. Je potřeba iOS 16.4 nebo novější.');
  return { o, codec };
}

/** Snímek s videem jako MP4. */
export async function renderClip(doc: Doc, i: number, want: Out, photos: FullLoader, onProgress: (part: number) => void, signal: AbortSignal, lean = false): Promise<Blob> {
  const { o, codec } = await pickSize(want, () => outSize(doc, FRAME_W));
  const scene = await Scene.open(doc, i, o, photos, signal, lean), [canvas, ctx] = makeCanvas(o.w, o.h, true);
  let output: ReturnType<typeof newOutput> | null = null;
  try {
    if (!scene.reels.length) throw new PhotoError('čtení', 'video chybí v úložišti telefonu');
    const fps = [24, 25, 30].find((f) => f >= scene.rate - 0.6) ?? 30, total = Math.max(1, Math.round(scene.length * fps));
    output = newOutput();
    const video = new CanvasSource(canvas, { codec, bitrate: Math.round(rateOf(o, fps) * grainy(doc)), keyFrameInterval: 1 });
    output.addVideoTrack(video, { frameRate: fps });
    const loud = scene.loud, track = loud && await loud.audio();
    const sound = loud && track ? await addSound(output, loud, track, scene.length) : null;
    await output.start();
    const pace = new Pace(), tinted = scene.measure(pace);
    const pictures = async () => {
      for (let n = 0; n < total; n++) {
        signal.throwIfAborted();
        await scene.draw(ctx, n / fps, 1 / fps);
        await video.add(n / fps, 1 / fps);
        if (tinted) pace.step();
        if (n % 5 === 0) onProgress(n / total);
      }
      video.close();
    };
    await Promise.all([pictures(), sound?.()]);
    await output.finalize();
    return new Blob([output.target.buffer!], { type: 'video/mp4' });
  } catch (e) {
    if (output && output.state !== 'finalized') await output.cancel().catch(() => undefined);
    throw e;
  } finally {
    await scene.close();
    freeCanvas(canvas);
  }
}

// ---------- Reel: celý projekt jako jedno video ----------

const FPS = 30, TALL = 1920;
interface Voice { reel: Reel; at: number; length: number }

/** Zvuky ze všech snímků do jedné stopy, na přechodech se prolnou. */
async function mixSound(voices: Voice[], total: number): Promise<AudioBuffer> {
  const mix = new OfflineAudioContext(2, Math.ceil(total * 48000), 48000);
  for (const { reel, at, length } of voices) {
    const track = await reel.audio();
    if (!track) continue;
    const gain = mix.createGain(), fade = Math.min(0.25, length / 4);
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(1, at + fade);
    gain.gain.setValueAtTime(1, at + length - fade);
    gain.gain.linearRampToValueAtTime(0, at + length);
    gain.connect(mix.destination);
    const from = reel.t0 + reel.layer.video.in, play = (buffer: AudioBuffer, when: number, offset = 0, dur?: number) => {
      const n = mix.createBufferSource();
      n.buffer = buffer;
      n.connect(gain);
      if (when < 0) { offset -= when; when = 0; }
      if (offset < buffer.duration) n.start(when, offset, dur);
    };
    if (await track.canDecode()) {
      const sink = new AudioBufferSink(track);
      for (let shift = 0; shift < length - 0.01; shift += reel.len) {
        for await (const b of sink.buffers(from, from + Math.min(reel.len, length - shift))) play(b.buffer, at + shift + b.timestamp - from);
      }
    } else {
      // starší Safari neumí dekódovat zvuk po částech, tak celý soubor najednou
      const file = await videoBlob(reel.layer.asset);
      if (!file || file.size > 200e6) continue;
      const whole = await mix.decodeAudioData(await file.arrayBuffer()).catch(() => null);
      if (whole) for (let shift = 0; shift < length - 0.01; shift += reel.len) play(whole, at + shift, reel.layer.video.in, Math.min(reel.len, length - shift));
    }
  }
  return mix.startRendering();
}

export interface ReelOptions { sec: number; cut: Cut; width: number }

/**
 * Snímky za sebou v jednom videu 9:16. Švenk je posune do strany stejně, jako když se
 * carouselem listuje, takže fotka přes hranu plynule projede.
 */
export async function renderReel(doc: Doc, r: ReelOptions, photos: FullLoader, onProgress: (part: number) => void, signal: AbortSignal, lean = false): Promise<{ blob: Blob; silent: boolean }> {
  const tall = (w: number): Out => ({ k: w / FRAME_W, w, h: 2 * Math.round((TALL * w) / FRAME_W / 2) });
  const { o: R, codec } = await pickSize(tall(r.width), () => tall(FRAME_W)), o = outSize(doc, R.w);
  const lengths = reelLengths(doc, r.sec);
  const { starts, total, over } = timeline(lengths, r.cut), frames = Math.max(1, Math.round(total * FPS));
  const [canvas, ctx] = makeCanvas(R.w, R.h, true), [comp, cx] = makeCanvas(o.w, o.h), [sideA, ax] = makeCanvas(o.w, o.h), [sideB, bx] = makeCanvas(o.w, o.h), [tiny, tx] = makeCanvas(36, 64);
  const live = new Map<number, Scene>(), voices: Voice[] = [], full = o.h >= R.h - 2;
  let output: ReturnType<typeof newOutput> | null = null;
  try {
    output = newOutput();
    const video = new CanvasSource(canvas, { codec, bitrate: Math.round(rateOf(R, FPS) * grainy(doc)), keyFrameInterval: 1 });
    output.addVideoTrack(video, { frameRate: FPS });

    const pace = new Pace();
    // zvuk: převede se do jedné stopy; když to telefon neumí, zůstane aspoň zvuk prvního videa
    for (let i = 0; i < doc.frames; i++) {
      const l = frameLayers(doc, i).filter(isVideo).find((x) => x.video.audio && !x.video.mute), reel = l && await Reel.open(l, 0.1, signal);
      if (reel) voices.push({ reel, at: starts[i], length: lengths[i] });
    }
    let sound: (() => Promise<void>) | null = null, silent = false;
    if (voices.length) {
      const ac = await getFirstEncodableAudioCodec(['aac', 'opus'], { numberOfChannels: 2, sampleRate: 48000 }).catch(() => null);
      if (ac) {
        const src = new AudioBufferSource({ codec: ac, bitrate: 160_000 });
        output.addAudioTrack(src);
        sound = async () => { await src.add(await mixSound(voices, frames / FPS)); src.close(); };
      } else {
        const v = voices[0], track = await v.reel.audio();
        sound = track ? await addSound(output, v.reel, track, v.length, v.at) : null;
        silent = !sound || voices.length > 1;
      }
    }
    await output.start();

    const scene = async (i: number) => {
      let s = live.get(i);
      if (!s) { s = await Scene.open(doc, i, o, photos, signal, lean, r.sec); live.set(i, s); s.measure(pace); }
      return s;
    };
    const pictures = async () => {
      for (let n = 0; n < frames; n++) {
        signal.throwIfAborted();
        const t = n / FPS;
        let i = starts.length - 1;
        while (i > 0 && starts[i] > t) i--;
        const mixing = i > 0 && over > 0 && t < starts[i] + over, p = mixing ? (t - starts[i]) / over : 1;
        const e = p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2;
        for (const [k, s] of live) if (k < i - (mixing ? 1 : 0)) { live.delete(k); await s.close(); }
        cx.setTransform(1, 0, 0, 1, 0, 0);
        if (mixing) {
          await (await scene(i - 1)).draw(ax, t - starts[i - 1], 1 / FPS);
          cx.drawImage(sideA, r.cut === 'svenk' ? Math.round(-e * o.w) : 0, 0);
          await (await scene(i)).draw(bx, t - starts[i], 1 / FPS);
          if (r.cut === 'svenk') cx.drawImage(sideB, o.w + Math.round(-e * o.w), 0);
          else { cx.globalAlpha = e; cx.drawImage(sideB, 0, 0); cx.globalAlpha = 1; }
        } else await (await scene(i)).draw(cx, t - starts[i], 1 / FPS);
        if (full) ctx.drawImage(comp, 0, 0, R.w, R.h);
        else {
          // jiný formát než 9:16 leží uprostřed na svém rozmazaném pozadí
          const k = Math.max(36 / o.w, 64 / o.h);
          tx.drawImage(comp, (36 - o.w * k) / 2, (64 - o.h * k) / 2, o.w * k, o.h * k);
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(tiny, 0, 0, R.w, R.h);
          ctx.fillStyle = 'rgba(0,0,0,.34)';
          ctx.fillRect(0, 0, R.w, R.h);
          ctx.drawImage(comp, 0, Math.round((R.h - o.h) / 2));
        }
        await video.add(t, 1 / FPS);
        if (n % 5 === 0) onProgress(n / frames);
      }
      video.close();
    };
    await Promise.all([pictures(), sound?.()]);
    await output.finalize();
    return { blob: new Blob([output.target.buffer!], { type: 'video/mp4' }), silent };
  } catch (e) {
    if (output && output.state !== 'finalized') await output.cancel().catch(() => undefined);
    throw e;
  } finally {
    for (const s of live.values()) await s.close();
    for (const v of voices) await v.reel.close();
    for (const c of [canvas, comp, sideA, sideB, tiny]) freeCanvas(c);
  }
}
