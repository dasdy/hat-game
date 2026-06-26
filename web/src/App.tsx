import DrawingDemo from './demos/DrawingDemo'
import GameApp from './game/GameApp'
import './index.css'

function isDrawingDemoPath(): boolean {
  return window.location.pathname.replace(/\/$/, '') === '/drawing-demo'
}

export default function App() {
  if (isDrawingDemoPath()) {
    return <DrawingDemo />
  }
  return <GameApp />
}
