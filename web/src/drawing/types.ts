export interface StrokePoint {
  x: number
  y: number
}

export type DrawingTool = 'pen' | 'eraser' | 'fill'

export interface Stroke {
  id: string
  tool?: DrawingTool
  color: string
  width: number
  points: StrokePoint[]
}
