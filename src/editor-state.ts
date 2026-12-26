import { History } from './history';
import { overlaps } from './geometry';
import { moveLayer, patchLayer, type Doc, type Layer } from './model';
import { layerBounds } from './render';

export type Change = 'live' | 'commit' | 'select';

/** Stav otevřeného projektu. `live` = průběh gesta, `commit` = krok do historie. */
export class EditorState {
  doc: Doc;
  selected: string | null = null;
  crop = false;
  private hist: History<Doc>;
  private subs = new Set<(c: Change) => void>();

  constructor(doc: Doc) {
    this.doc = doc;
    this.hist = new History(doc);
  }

  on(fn: (c: Change) => void): () => void {
    this.subs.add(fn);
    return () => this.subs.delete(fn);
  }
  private emit(c: Change): void { for (const f of this.subs) f(c); }

  get layer(): Layer | null {
    return this.doc.layers.find((l) => l.id === this.selected) ?? null;
  }
  get canUndo(): boolean { return this.hist.canUndo; }
  get canRedo(): boolean { return this.hist.canRedo; }

  live(doc: Doc): void {
    if (doc === this.doc) return;
    this.doc = doc;
    this.emit('live');
  }
  commit(): void { if (this.hist.commit(this.doc)) this.emit('commit'); }
  apply(doc: Doc): void { this.live(doc); this.commit(); }

  patch(id: string, fn: (l: Layer) => Layer): void { this.live(patchLayer(this.doc, id, fn)); }

  undo(): void { this.jump(this.hist.undo()); }
  redo(): void { this.jump(this.hist.redo()); }
  private jump(doc: Doc | null): void {
    if (!doc) return;
    this.doc = doc;
    if (!this.layer) { this.selected = null; this.crop = false; }
    else if (this.layer.type !== 'photo' || !this.layer.asset) this.crop = false;
    this.emit('commit');
    this.emit('select');
  }

  select(id: string | null): void {
    if (id === this.selected && !this.crop) return;
    this.selected = id;
    this.crop = false;
    this.emit('select');
  }
  setCrop(on: boolean): void {
    this.crop = on && this.layer?.type === 'photo' && !!this.layer.asset;
    this.emit('select');
  }

  /**
   * Cílová pozice pro „dopředu/dozadu“: přeskočí nejbližší vrstvu, se kterou se
   * opravdu překrývá – jinak by tlačítko u vzdálených vrstev viditelně nic nedělalo.
   */
  stepTarget(dir: 1 | -1): number | null {
    const i = this.doc.layers.findIndex((l) => l.id === this.selected);
    if (i < 0) return null;
    const box = layerBounds(this.doc.layers[i]);
    for (let j = i + dir; j >= 0 && j < this.doc.layers.length; j += dir) {
      if (overlaps(box, layerBounds(this.doc.layers[j]))) return j;
    }
    return null;
  }
  step(dir: 1 | -1): void {
    const to = this.stepTarget(dir);
    if (to !== null && this.selected) this.apply(moveLayer(this.doc, this.selected, to));
  }
}
