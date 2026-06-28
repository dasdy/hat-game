export const TEAM_COLORS = [
  '#3d8bff',
  '#ff5a5f',
  '#2ec27e',
  '#9b6dff',
  '#ff9f43',
  '#00b8d4',
]

export function teamColor(index: number): string {
  return TEAM_COLORS[index % TEAM_COLORS.length]
}
