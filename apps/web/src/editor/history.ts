// Undo/redo over snapshots of the edits (JSON). Changes that come in quick succession (one drag, one slider
// move) become a single step: a step is committed once nothing changed for `settleMs`.
export class History {
  private undos: string[] = [];
  private redos: string[] = [];
  private base = ''; // the state before the burst of changes that's still going on
  private last = '';
  private since = 0;

  constructor(private settleMs = 400, private limit = 200) {}

  /** Start over from this state (after loading or switching models). */
  reset(state: string) {
    this.undos = [];
    this.redos = [];
    this.base = this.last = state;
    this.since = 0;
  }

  /** Report the current state. Returns true when a step was committed. */
  observe(state: string, now: number): boolean {
    if (state !== this.last) {
      this.last = state;
      this.since = now;
      return false;
    }
    return this.settle(now);
  }

  /** Commit the change in progress if it has settled (or now, with force). */
  settle(now: number, force = false): boolean {
    if (this.last === this.base || (!force && now - this.since < this.settleMs)) return false;
    this.undos.push(this.base);
    if (this.undos.length > this.limit) this.undos.shift();
    this.redos = [];
    this.base = this.last;
    return true;
  }

  get canUndo() { return this.undos.length > 0 || this.last !== this.base; }
  get canRedo() { return this.redos.length > 0 && this.last === this.base; }

  /** The state to go back to, or null. */
  undo(now: number): string | null {
    this.settle(now, true);
    const prev = this.undos.pop();
    if (prev === undefined) return null;
    this.redos.push(this.base);
    this.base = this.last = prev;
    return prev;
  }

  redo(): string | null {
    const next = this.redos.pop();
    if (next === undefined) return null;
    this.undos.push(this.base);
    this.base = this.last = next;
    return next;
  }
}
