// Copied into the temporary host only. Vary output size without a domain package.
type Input = { id: string; count: number }
export default {
  valid(x: unknown): x is Input {
    return (
      !!x &&
      typeof x === 'object' &&
      Object.keys(x).length === 2 &&
      'id' in x &&
      typeof x.id === 'string' &&
      /^[a-z]+$/.test(x.id) &&
      'count' in x &&
      typeof x.count === 'number' &&
      Number.isSafeInteger(x.count) &&
      x.count > 0
    )
  },
  bytes(data: unknown) {
    const { id, count } = data as Input
    return id.length * count
  },
  async run(data: unknown) {
    const { id, count } = data as Input
    return id.repeat(count)
  },
  verify(data: unknown, text: string) {
    const { id, count } = data as Input
    return text === id.repeat(count)
  },
}
