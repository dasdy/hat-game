export interface StrokePoint {
  x: number
  y: number
}

export interface Stroke {
  id: string
  color: string
  width: number
  points: StrokePoint[]
}

export type DemoPhase = 'awaitingStart' | 'inProgress'
