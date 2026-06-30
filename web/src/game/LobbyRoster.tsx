import { useTranslation } from 'react-i18next'
import { MIN_TEAMS } from './lobbyBounds'
import type { RosterPlayer, TeamWire } from './protocol'
import TeamColumn from './TeamColumn'

const TEAM_COLORS = [
  '#3d8bff',
  '#ff5a5f',
  '#2ec27e',
  '#9b6dff',
  '#ff9f43',
  '#00b8d4',
]

interface LobbyRosterProps {
  teams: TeamWire[]
  hostControls: boolean
  editing: string | null
  playersOnTeam: (teamId: string) => RosterPlayer[]
  onStartRename: (teamId: string) => void
  onRename: (teamId: string, name: string) => void
  onEndRename: () => void
  onRemoveTeam: (teamId: string) => void
  onAddTeam: () => void
}

export default function LobbyRoster({
  teams,
  hostControls,
  editing,
  playersOnTeam,
  onStartRename,
  onRename,
  onEndRename,
  onRemoveTeam,
  onAddTeam,
}: LobbyRosterProps) {
  const { t } = useTranslation()

  return (
    <div className="mb-5 flex flex-wrap content-start items-start gap-[18px]">
      {teams.map((team, index) => (
        <TeamColumn
          key={team.id}
          team={team}
          color={TEAM_COLORS[index % TEAM_COLORS.length]}
          players={playersOnTeam(team.id)}
          hostControls={hostControls}
          editing={editing}
          canRemove={
            hostControls &&
            teams.length > MIN_TEAMS &&
            playersOnTeam(team.id).length === 0
          }
          onStartRename={() => {
            onStartRename(team.id)
          }}
          onRename={(name) => {
            onRename(team.id, name)
          }}
          onEndRename={onEndRename}
          onRemove={() => {
            onRemoveTeam(team.id)
          }}
        />
      ))}
      {hostControls && (
        <button
          type="button"
          onClick={onAddTeam}
          className="text-ink flex min-h-[232px] min-w-[240px] flex-[1_1_240px] cursor-pointer flex-col items-center justify-center gap-2 rounded-[22px] border-[5px] border-dashed border-[#b9b09a] bg-white/40"
          style={{ maxWidth: 360 }}
        >
          <span className="text-[34px] leading-none">＋</span>
          <span className="text-[17px] font-bold">
            {t('flow.lobby.addTeam')}
          </span>
        </button>
      )}
    </div>
  )
}
