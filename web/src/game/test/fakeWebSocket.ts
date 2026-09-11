import type { Command } from '../protocol'

// A minimal WebSocket stand-in: it records sent frames and lets tests drive open/message events,
// since jsdom has no WebSocket implementation.
export class FakeWebSocket {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSING = 2
  static readonly CLOSED = 3
  static instances: FakeWebSocket[] = []
  sent: Command[] = []
  readyState = FakeWebSocket.CONNECTING
  private listeners = new Map<string, ((event: unknown) => void)[]>()

  constructor() {
    FakeWebSocket.instances.push(this)
  }

  addEventListener(type: string, handler: (event: unknown) => void): void {
    const list = this.listeners.get(type) ?? []
    list.push(handler)
    this.listeners.set(type, list)
  }

  send(data: string): void {
    this.sent.push(JSON.parse(data) as Command)
  }

  close(): void {
    this.readyState = FakeWebSocket.CLOSED
    this.emit('close', { target: this })
  }

  open(): void {
    this.readyState = FakeWebSocket.OPEN
    this.emit('open', { target: this })
  }

  receive(envelope: unknown): void {
    this.emit('message', { data: JSON.stringify(envelope), target: this })
  }

  receiveRaw(data: string): void {
    this.emit('message', { data, target: this })
  }

  private emit(type: string, event: unknown): void {
    for (const handler of this.listeners.get(type) ?? []) {
      handler(event)
    }
  }
}

export function fakeLocalStorage(): Storage {
  const store = new Map<string, string>()
  return {
    get length() {
      return store.size
    },
    clear: () => {
      store.clear()
    },
    getItem: (key) => store.get(key) ?? null,
    key: (index) => [...store.keys()][index] ?? null,
    removeItem: (key) => {
      store.delete(key)
    },
    setItem: (key, value) => {
      store.set(key, value)
    },
  }
}
