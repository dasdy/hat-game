import { useTranslation } from 'react-i18next'
import { MIN_TEAMS } from './lobbyBounds'
import type { RosterPlayer, TeamWire } from './protocol'
import TeamColumn from './TeamColumn'
import { teamColor } from './teamColors'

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
    <div className="flex flex-wrap content-start items-start gap-[18px]">
      {teams.map((team, index) => (
        <TeamColumn
          key={team.id}
          team={team}
          color={teamColor(index)}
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
        // Lobby layout A: a slim dashed column, so an empty slot never weighs as much as a real
        // team. Full-width and short below lg, where the teams stack.
        <button
          type="button"
          onClick={onAddTeam}
          className="text-ink flex w-full cursor-pointer items-center justify-center gap-2 rounded-[22px] border-4 border-dashed border-[#b9b09a] bg-white/40 px-3 py-3 hover:bg-white/60 lg:min-h-[232px] lg:w-[104px] lg:flex-none lg:flex-col lg:self-stretch"
        >
          <span aria-hidden className="text-[28px] leading-none">
            ＋
          </span>
          <span className="text-[15px] leading-tight font-bold text-balance">
            {t('flow.lobby.addTeam')}
          </span>
        </button>
      )}
    </div>
  )
}
