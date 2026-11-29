// Historique annuler / rétablir.
export class History {
  constructor(limit = 80) {
    this.limit = limit;
    this.stack = [];
    this.index = 0; // nombre d'entrées appliquées
    this.onChange = null;
  }
  push(entry) {
    this.stack.length = this.index;
    this.stack.push(entry);
    if (this.stack.length > this.limit) this.stack.shift();
    this.index = this.stack.length;
    this.onChange && this.onChange();
  }
  top() { return this.index > 0 ? this.stack[this.index - 1] : null; }
  canUndo() { return this.index > 0; }
  canRedo() { return this.index < this.stack.length; }
  undo() {
    if (!this.canUndo()) return null;
    const e = this.stack[--this.index];
    e.undo();
    this.onChange && this.onChange();
    return e;
  }
  redo() {
    if (!this.canRedo()) return null;
    const e = this.stack[this.index++];
    e.redo();
    this.onChange && this.onChange();
    return e;
  }
  clear() { this.stack = []; this.index = 0; this.onChange && this.onChange(); }
}
