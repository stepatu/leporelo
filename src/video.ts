/**
 * Čtení a výroba videa přes WebCodecs. Celý modul se načítá až s prvním videem
 * (viz `import('./video')`), aby appka s fotkami startovala stejně rychle.
 */
import {
  AudioBufferSink, AudioBufferSource, BlobSource, BufferTarget, canEncodeAudio, CanvasSink, CanvasSource, EncodedAudioPacketSource, EncodedPacketSink,
  getFirstEncodableVideoCodec, Input, MP4, Mp4OutputFormat, Output, QTFF, WEBM, type AudioCodec, type InputAudioTrack, type InputVideoTrack,
} from 'mediabunny';
import { freeCanvas, makeCanvas, PhotoError, type FullLoader } from './assets';
import { drawnLook } from './adjust';
import { workSize } from './develop';
import { outSize, paint, paintLayer, Pool, type Out } from './export';
import { overlaps } from './geometry';
import { coverScale, FRAME_W, MAX_CLIP, type Doc, type PhotoLayer, type VideoClip } from './model';
import { frameLayers, layerBounds } from './render';
import { getAsset } from './store';

const open = (blob: Blob): Input => new Input({ source: new BlobSource(blob), formats: [MP4, QTFF, WEBM] });

/** Zjistí rozměry a délku a vrátí první obrázek jako náhled. */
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

/** Otevřený zdroj jednoho videa: podle času vydává snímky, kratší video se opakuje. */
class Reel {
  private frames: AsyncGenerator<{ canvas: HTMLCanvasElement | OffscreenCanvas } | null> | null = null;
  private round = -1;
  private last: CanvasImageSource | null = null;
  readonly len: number;
  private constructor(readonly layer: VideoLayer, private input: Input, private track: InputVideoTrack, private sink: CanvasSink, readonly t0: number, readonly rate: number) {
    this.len = layer.video.out - layer.video.in;
  }
  static async open(layer: VideoLayer, scale: number): Promise<Reel | null> {
    const blob = (await getAsset(layer.asset))?.video;
    if (!blob) return null;
    const input = open(blob), track = await input.getPrimaryVideoTrack();
    if (!track) { input.dispose(); return null; }
    // dekódovat jen v rozlišení, které je na snímku opravdu vidět
    const soft = layer.adj?.blur ? (workSize(layer.iw, layer.ih, layer.adj.blur).w * 4) / layer.iw : 1;
    const k = Math.min(1, soft, coverScale(layer) * layer.cz * scale);
    const width = Math.max(2, Math.round(layer.iw * k)), height = Math.max(2, Math.round(layer.ih * k));
    const sink = new CanvasSink(track, { width, height, fit: 'fill', poolSize: 2 });
    const { averagePacketRate } = await track.computePacketStats(90);
    return new Reel(layer, input, track, sink, await track.getFirstTimestamp(), averagePacketRate);
  }
  async at(t: number, step: number): Promise<CanvasImageSource | null> {
    const round = Math.floor(t / this.len + 1e-6);
    if (round !== this.round) {
      await this.frames?.return(undefined);
      this.round = round;
      const from = t - round * this.len, { layer, t0, len } = this;
      this.frames = this.sink.canvasesAtTimestamps((function* () {
        for (let n = 0; from + n * step < len + step; n++) yield t0 + layer.video.in + Math.max(0, from + n * step);
      })());
    }
    const r = await this.frames!.next();
    if (!r.done && r.value) this.last = r.value.canvas;
    return this.last;
  }
  audio(): Promise<InputAudioTrack | null> { return this.input.getPrimaryAudioTrack(); }
  async close(): Promise<void> {
    await this.frames?.return(undefined).catch(() => undefined);
    void this.track;
    this.input.dispose();
  }
}

const COPYABLE: AudioCodec[] = ['aac', 'mp3', 'opus'];

/** Zvuk: AAC z telefonu se jen přepíše bez ztráty, jiný formát se převede. */
async function addSound(output: Output, reel: Reel, track: InputAudioTrack, length: number): Promise<(() => Promise<void>) | null> {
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
          await src.add(p.clone({ timestamp: shift + t }), meta);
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

/**
 * Snímek s videem jako MP4. Co se nehýbe, nakreslí se jednou; pro každý obrázek videa
 * se pak jen složí hotové vrstvy a aktuální záběry.
 */
export async function renderClip(doc: Doc, i: number, want: Out, photos: FullLoader, onProgress: (part: number) => void, signal: AbortSignal): Promise<Blob> {
  const layers = frameLayers(doc, i);
  const encodable = (o: Out) => getFirstEncodableVideoCodec(['avc', 'hevc', 'vp9', 'av1'], { width: o.w, height: o.h, bitrate: rateOf(o, 30) });
  // když telefon největší rozlišení nezvládne, udělá video v běžném
  let o = want, codec = await encodable(o);
  if (!codec && o.w > FRAME_W) { o = outSize(doc, FRAME_W); codec = await encodable(o); }
  if (!codec) throw new Error('Tenhle telefon neumí video vyrobit. Je potřeba iOS 16.4 nebo novější.');
  type Slot = { ctx: CanvasRenderingContext2D } | { reel: Reel } | null;
  const slots: Slot[] = [null], reels: Reel[] = [], pool = new Pool();
  const sheet = (n: number): CanvasRenderingContext2D => {
    const s = slots[n];
    if (s && 'ctx' in s) return s.ctx;
    const [, ctx] = makeCanvas(o.w, o.h);
    ctx.imageSmoothingQuality = 'high';
    slots[n] = { ctx };
    return ctx;
  };
  const bg = sheet(0);
  bg.fillStyle = doc.bg;
  bg.fillRect(0, 0, o.w, o.h);

  let output: Output<Mp4OutputFormat, BufferTarget> | null = null;
  const [canvas, ctx] = makeCanvas(o.w, o.h);
  try {
    for (const l of layers) {
      signal.throwIfAborted();
      const reel = isVideo(l) ? await Reel.open(l, o.k) : null;
      if (reel) { reels.push(reel); slots.push({ reel }, null); continue; }
      // statická vrstva patří co nejníž, jen musí zůstat nad videem, které překrývá
      let at = 0;
      slots.forEach((s, n) => { if (s && 'reel' in s && overlaps(layerBounds(s.reel.layer), layerBounds(l))) at = n + 1; });
      await paintLayer(sheet(at), l, i, o, photos, pool);
    }
    if (!reels.length) throw new PhotoError('čtení', 'video chybí v úložišti telefonu');

    const length = Math.min(MAX_CLIP, Math.max(...reels.map((r) => r.len)));
    const rate = Math.max(...reels.map((r) => r.rate)), fps = [24, 25, 30].find((f) => f >= rate - 0.6) ?? 30;
    const total = Math.max(1, Math.round(length * fps)), grainy = layers.some((l) => l.type === 'photo' && !!drawnLook(l)?.gr) ? 1.35 : 1;
    const bitrate = Math.round(rateOf(o, fps) * grainy);

    output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
    const video = new CanvasSource(canvas, { codec, bitrate, keyFrameInterval: 1 });
    output.addVideoTrack(video, { frameRate: fps });
    const loud = reels.find((r) => r.layer.video.audio && !r.layer.video.mute), track = loud && await loud.audio();
    const sound = loud && track ? await addSound(output, loud, track, length) : null;
    await output.start();

    const pictures = async () => {
      for (let n = 0; n < total; n++) {
        signal.throwIfAborted();
        const t = n / fps;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        for (const s of slots) {
          if (!s) continue;
          if ('ctx' in s) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(s.ctx.canvas, 0, 0); continue; }
          const pic = await s.reel.at(t, 1 / fps);
          if (pic) paint(ctx, s.reel.layer, pic, i, o, pool, 1 + Math.floor(t * 24));
        }
        await video.add(t, 1 / fps);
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
    for (const r of reels) await r.close();
    for (const s of slots) if (s && 'ctx' in s) freeCanvas(s.ctx.canvas);
    freeCanvas(canvas);
    pool.clear();
  }
}
