// One instance owns one preview property. Every accepted input advances its revision.
export class Preview {
  value: number
  constructor(initial = 1) {
    this.value = initial
    this.baseline = initial
  }
  revision = 0
  private latest = 0
  private owner: number | null = null
  private baseline = 1
  private written = -1
  private approved?: { command: string; before: number; edit: number }
  private disposed = false

  begin() {
    if (this.owner === null) this.baseline = this.value
    return { id: ++this.latest, revision: this.revision }
  }
  apply(request: { id: number; revision: number }, value: number, trial: boolean, command = '') {
    if (this.disposed || request.id !== this.latest || request.revision !== this.revision)
      return false
    if (!trial)
      this.approved = command ? { command, before: this.value, edit: this.revision + 1 } : undefined
    this.value = value
    this.owner = trial ? request.id : null
    this.written = ++this.revision
    return true
  }
  cancel(id: number) {
    if (this.disposed) return false
    if (id === this.latest) this.latest++
    // A pending request has not taken ownership. Restoring advances the
    // revision so a pending write based on the discarded trial cannot land.
    if (this.owner !== id || this.revision !== this.written) return false
    this.value = this.baseline
    this.owner = null
    this.revision++
    // A trial only overlays the committed edit.
    if (this.approved) this.approved.edit = this.revision
    return true
  }
  restore(command: string) {
    const write = this.approved
    if (this.disposed || !write || write.command !== command || write.edit !== this.revision)
      return false
    return this.apply(this.begin(), write.before, false)
  }
  dispose() {
    this.disposed = true
  }
}
