/**
 * PROTOTYPE — the chosen direction, iterated: Hextech Console + the flashiness of War Room.
 *
 * Three linked mock pages (Roster, Planner, Stats) behind one command bar, so we can judge the
 * system on more than one surface. Read-only mock data, no API, no tests — throwaway.
 */

import { buildEnemyProfileLinks, buildMultisearchUrl } from '@lol/shared'
import {
  IconBolt,
  IconCalendarWeek,
  IconCards,
  IconCrown,
  IconLeaf,
  IconMenu2,
  IconPlus,
  IconShieldHeart,
  IconStarFilled,
  IconSword,
  IconSwords,
  IconTargetArrow,
  IconUsersGroup,
} from '@tabler/icons-react'
import { useState } from 'react'
import styles from './PrototypeConsole.module.css'

type ConsolePage = 'roster' | 'planner' | 'pools' | 'matches' | 'stats'

type MockRole = 'TOP' | 'JUNGLE' | 'MID' | 'BOT' | 'SUPPORT' | 'SUB'

type MockPlayer = {
  id: string
  name: string
  role: MockRole
  solo: string | null
  flex: string | null
  tier: string
  note: string
  main: boolean
  unverified?: boolean
  captain?: boolean
  account: string
}

const ROSTER: [MockPlayer, ...MockPlayer[]] = [
  {
    id: 'p1',
    name: 'Jules',
    role: 'TOP',
    solo: 'Gold II',
    flex: 'Platinum IV',
    tier: '#d3b477',
    note: 'Splitpusher, weakside specialist',
    main: true,
    captain: true,
    account: 'Hide on Needle#EUW',
  },
  {
    id: 'p2',
    name: 'Mira',
    role: 'JUNGLE',
    solo: 'Diamond III',
    flex: 'Emerald II',
    tier: '#8fb8ff',
    note: 'Pathing obsessed, plays for drake',
    main: true,
    account: 'Mira#EUW',
  },
  {
    id: 'p3',
    name: 'Kai',
    role: 'MID',
    solo: 'Platinum I',
    flex: 'Gold I',
    tier: '#4ee0d4',
    note: 'Roams early, asks for prio',
    main: true,
    unverified: true,
    account: 'Kai#EUW',
  },
  {
    id: 'p4',
    name: 'Noah',
    role: 'BOT',
    solo: 'Emerald IV',
    flex: null,
    tier: '#3fbf8f',
    note: 'Hyper-carry, needs peel',
    main: true,
    account: 'Noah#EUW',
  },
  {
    id: 'p5',
    name: 'Ada',
    role: 'SUPPORT',
    solo: 'Gold I',
    flex: 'Silver II',
    tier: '#d3b477',
    note: 'Ward timing is a religion',
    main: true,
    account: 'Ada#EUW',
  },
  {
    id: 'p6',
    name: 'Ben',
    role: 'SUB',
    solo: null,
    flex: null,
    tier: '#8f87ad',
    note: 'Sub for top / jungle',
    main: false,
    account: 'Ben#EUW',
  },
]

const ROLE_LABEL: Record<MockRole, string> = {
  TOP: 'Top',
  JUNGLE: 'Jungle',
  MID: 'Mid',
  BOT: 'Bot',
  SUPPORT: 'Support',
  SUB: 'Sub',
}

const STATS: { player: MockPlayer; games: number; wins: number; champions: string[] }[] = [
  { player: ROSTER[0]!, games: 34, wins: 21, champions: ['Aatrox', "K'Sante", 'Renekton'] },
  { player: ROSTER[1]!, games: 41, wins: 24, champions: ['Vi', 'Sejuani', 'Nocturne'] },
  { player: ROSTER[2]!, games: 38, wins: 22, champions: ['Orianna', 'Sylas', 'Ahri'] },
  { player: ROSTER[3]!, games: 29, wins: 15, champions: ['Jinx', "Kai'Sa", 'Ezreal'] },
  { player: ROSTER[4]!, games: 33, wins: 19, champions: ['Nautilus', 'Rakan', 'Lulu'] },
]

const PLANNER_DAYS = [
  { day: 'Mon', date: '24' },
  { day: 'Tue', date: '25' },
  { day: 'Wed', date: '26' },
  { day: 'Thu', date: '27' },
  { day: 'Fri', date: '28' },
  { day: 'Sat', date: '29' },
  { day: 'Sun', date: '30' },
]

/** 09:00 → 00:00 in half-hour slots: 30 rows, the last one ending at midnight. */
const SLOT_TIMES = Array.from({ length: 30 }, (_, index) => 9 * 60 + index * 30)

function formatTime(minutes: number): string {
  const wrapped = minutes % (24 * 60)
  const hours = Math.floor(wrapped / 60)
  const mins = wrapped % 60
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`
}

const INITIAL_FREE = new Set<string>()
for (let day = 0; day < 7; day += 1) {
  for (let slot = 0; slot < SLOT_TIMES.length; slot += 1) {
    if ((day * 7 + slot * 5 + 3) % 11 < 6) INITIAL_FREE.add(`${day}-${slot}`)
  }
}

const PLAYABLE_WINDOWS: { day: number; from: number; to: number; free: number }[] = [
  { day: 1, from: 22, to: 26, free: 4 },
  { day: 3, from: 20, to: 25, free: 5 },
  { day: 6, from: 26, to: 29, free: 4 },
]

function isPlayable(day: number, slot: number): boolean {
  return PLAYABLE_WINDOWS.some(
    (window) => window.day === day && slot >= window.from && slot <= window.to,
  )
}

function roleIcon(role: MockRole, size = 16) {
  switch (role) {
    case 'TOP':
      return <IconSword size={size} />
    case 'JUNGLE':
      return <IconLeaf size={size} />
    case 'MID':
      return <IconBolt size={size} />
    case 'BOT':
      return <IconTargetArrow size={size} />
    case 'SUPPORT':
      return <IconShieldHeart size={size} />
    case 'SUB':
      return <IconPlus size={size} />
  }
}

function Crest({ size = 28 }: { size?: number }) {
  return (
    <span className={styles.crest} style={{ width: size, height: size }}>
      <span className={styles.crestGlyph} style={{ fontSize: size * 0.5 }}>
        A
      </span>
    </span>
  )
}

// ---------------------------------------------------------------------------

function Topbar({ page, onPage }: { page: ConsolePage; onPage: (page: ConsolePage) => void }) {
  const tabs: { key: ConsolePage; label: string }[] = [
    { key: 'roster', label: 'Roster' },
    { key: 'planner', label: 'Planner' },
    { key: 'pools', label: 'Pools' },
    { key: 'matches', label: 'Matches' },
    { key: 'stats', label: 'Stats' },
  ]

  return (
    <header className={styles.topbar}>
      <div className={styles.brand}>
        <Crest />
        <span>ALPHA</span>
        <span className={styles.brandLeague}>PRIME LEAGUE</span>
      </div>

      <nav className={styles.tabs} aria-label="Prototype pages">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            className={page === tab.key ? styles.tabActive : styles.tab}
            aria-current={page === tab.key ? 'page' : undefined}
            onClick={() => onPage(tab.key)}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      <span className={styles.topAvatar}>J</span>
      <IconMenu2 size={18} className={styles.mobileMenu} />
    </header>
  )
}

// ---------------------------------------------------------------------------
// Roster
// ---------------------------------------------------------------------------

function Metric({
  icon,
  label,
  value,
  meta,
  accent = 'violet',
}: {
  icon: React.ReactNode
  label: string
  value: string
  meta: string
  accent?: 'violet' | 'cyan' | 'gold'
}) {
  return (
    <div className={`${styles.metric} ${styles[`metric_${accent}`]}`}>
      <div className={styles.metricHead}>
        <span className={styles.metricIcon}>{icon}</span>
        <span className={styles.metricLabel}>{label}</span>
      </div>
      <div className={styles.metricValue}>{value}</div>
      <div className={styles.metricMeta}>{meta}</div>
    </div>
  )
}

function RosterPage() {
  const [selectedId, setSelectedId] = useState(ROSTER[0].id)
  const selected = ROSTER.find((entry) => entry.id === selectedId) ?? ROSTER[0]

  return (
    <>
      <div className={styles.headerRow}>
        <div>
          <div className={styles.crumb}>Team Alpha / Roster</div>
          <h1 className={styles.title}>Active roster</h1>
        </div>
        <div className={styles.headerActions}>
          <span className={styles.statusPill}>
            <span className={styles.statusDot} /> 5 active · 1 sub
          </span>
          <button type="button" className={styles.primary}>
            <IconPlus size={15} /> Add member
          </button>
        </div>
      </div>

      <section className={styles.metrics}>
        <Metric
          icon={<IconUsersGroup size={16} />}
          label="Active players"
          value="5"
          meta="+ 1 substitute on the bench"
        />
        <Metric
          accent="gold"
          icon={<IconStarFilled size={15} />}
          label="Average rank"
          value="Platinum"
          meta="highest: Diamond III"
        />
        <Metric
          accent="cyan"
          icon={<IconCalendarWeek size={16} />}
          label="Next session"
          value="Tue 20:00"
          meta="4 of 5 available"
        />
        <Metric
          icon={<IconBolt size={16} />}
          label="Champion data"
          value="Patch 14.24"
          meta="current · published 3 days ago"
        />
      </section>

      <div className={styles.grid}>
        <section className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Player</th>
                <th>Role</th>
                <th>Solo Q</th>
                <th>Flex</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {ROSTER.map((entry) => (
                <tr
                  key={entry.id}
                  className={entry.id === selected.id ? styles.rowActive : undefined}
                  onClick={() => setSelectedId(entry.id)}
                >
                  <td>
                    <span className={styles.name}>
                      {entry.name}
                      {entry.captain ? <IconCrown size={13} className={styles.crown} /> : null}
                      {entry.main ? <IconStarFilled size={11} className={styles.mainStar} /> : null}
                    </span>
                    <span className={styles.account}>{entry.account}</span>
                  </td>
                  <td>
                    <span className={styles.role}>
                      {roleIcon(entry.role, 14)}
                      {ROLE_LABEL[entry.role]}
                    </span>
                  </td>
                  <td className={styles.mono}>
                    <span className={styles.tierDot} style={{ background: entry.tier }} />
                    {entry.solo ?? '—'}
                  </td>
                  <td className={styles.mono}>{entry.flex ?? '—'}</td>
                  <td>
                    {entry.unverified ? (
                      <span className={styles.warn}>unverified</span>
                    ) : entry.role === 'SUB' ? (
                      <span className={styles.muted}>substitute</span>
                    ) : (
                      <span className={styles.ok}>active</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <aside className={styles.inspector}>
          <div className={styles.inspectLabel}>Selected player</div>
          <div className={styles.inspectHead}>
            <span className={styles.inspectAvatar}>{selected.name.charAt(0)}</span>
            <div>
              <div className={styles.inspectName}>
                {selected.name}
                {selected.captain ? <IconCrown size={14} className={styles.crown} /> : null}
              </div>
              <div className={styles.inspectRole}>
                {ROLE_LABEL[selected.role]} · {selected.account}
              </div>
            </div>
          </div>

          <div className={styles.inspectBlock}>
            <div className={styles.inspectLabel}>Ranks</div>
            <div className={styles.inspectLine}>
              <span>Solo Q</span>
              <span className={styles.mono}>
                <span className={styles.tierDot} style={{ background: selected.tier }} />
                {selected.solo ?? 'Unranked'}
              </span>
            </div>
            <div className={styles.inspectLine}>
              <span>Flex</span>
              <span className={styles.mono}>{selected.flex ?? 'Unranked'}</span>
            </div>
          </div>

          <div className={styles.inspectBlock}>
            <div className={styles.inspectLabel}>Team note</div>
            <p className={styles.noteText}>{selected.note}</p>
          </div>

          <div className={styles.inspectBlock}>
            <div className={styles.inspectLabel}>Marks</div>
            <div className={styles.tagRow}>
              {selected.main ? (
                <span className={styles.goldTag}>
                  <IconStarFilled size={11} /> main account
                </span>
              ) : (
                <span className={styles.mutedTag}>not main</span>
              )}
              {selected.unverified ? (
                <span className={styles.warnTag}>unverified</span>
              ) : (
                <span className={styles.okTag}>verified</span>
              )}
            </div>
          </div>

          <div className={styles.inspectActions}>
            <button type="button" className={styles.ghost}>
              Edit
            </button>
            <button type="button" className={styles.dangerGhost}>
              Remove
            </button>
          </div>
        </aside>
      </div>

      <div className={styles.bottomRow}>
        <div className={styles.panel}>
          <div className={styles.inspectLabel}>Next session · Tue 20:00 – 22:30</div>
          <div className={styles.availabilityBar}>
            {[1, 1, 1, 1, 0.35, 0.7, 1, 1].map((fill) => (
              <span key={String(fill)} className={styles.availCell} style={{ opacity: fill }} />
            ))}
          </div>
          <div className={styles.panelMeta}>4 of 5 available · Ben is missing</div>
        </div>
        <div className={styles.panel}>
          <div className={styles.inspectLabel}>Next fixture · Liga week 4</div>
          <div className={styles.panelValue}>vs. Iron Owls</div>
          <div className={styles.panelMeta}>Tuesday · Bo3 · 20:00</div>
        </div>
        <div className={styles.panel}>
          <div className={styles.inspectLabel}>Team form</div>
          <div className={styles.formRow}>
            <span className={styles.formWin}>W</span>
            <span className={styles.formWin}>W</span>
            <span className={styles.formLoss}>L</span>
            <span className={styles.formWin}>W</span>
            <span className={styles.formWin}>W</span>
          </div>
          <div className={styles.panelMeta}>4 wins in the last 5</div>
        </div>
      </div>
    </>
  )
}

// ---------------------------------------------------------------------------
// Planner
// ---------------------------------------------------------------------------

function PlannerPage() {
  const [free, setFree] = useState(() => new Set(INITIAL_FREE))

  const toggle = (key: string) => {
    setFree((previous) => {
      const next = new Set(previous)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  return (
    <>
      <div className={styles.headerRow}>
        <div>
          <div className={styles.crumb}>Team Alpha / Planner</div>
          <h1 className={styles.title}>Week planner</h1>
        </div>
        <div className={styles.headerActions}>
          <span className={styles.statusPill}>
            <span className={styles.statusDotCyan} /> 7 free slots found
          </span>
          <button type="button" className={styles.primary}>
            <IconCalendarWeek size={15} /> This week
          </button>
        </div>
      </div>

      <div className={styles.plannerLayout}>
        <section className={styles.plannerCard}>
          <div className={styles.plannerControls}>
            <div className={styles.segmented}>
              <button type="button" className={styles.segmentedActive}>
                My availability
              </button>
              <button type="button" className={styles.segmentedButton}>
                Team view
              </button>
              <button type="button" className={styles.segmentedButton}>
                Regular times
              </button>
            </div>
            <div className={styles.weekTabs}>
              <button type="button" className={styles.weekTab}>
                Last week
              </button>
              <button type="button" className={styles.weekTabActive}>
                Week 4 · 24–30 Nov
              </button>
              <button type="button" className={styles.weekTab}>
                Next week
              </button>
            </div>
          </div>

          <div className={styles.gridWrap}>
            <div className={styles.plannerGrid}>
              <div />
              {PLANNER_DAYS.map((entry) => (
                <div key={entry.day} className={styles.dayHead}>
                  <span className={styles.dayName}>{entry.day}</span>
                  <span className={styles.dayDate}>{entry.date}</span>
                </div>
              ))}

              {SLOT_TIMES.map((time, slot) => (
                <div key={time} className={styles.timeRow}>
                  <span className={styles.timeLabel}>{slot % 2 === 0 ? formatTime(time) : ''}</span>
                  {PLANNER_DAYS.map((entry, day) => {
                    const key = `${day}-${slot}`
                    const painted = free.has(key)
                    const playable = isPlayable(day, slot)
                    const windowStart = playable && !isPlayable(day, slot - 1)
                    const windowEnd = playable && !isPlayable(day, slot + 1)
                    const className = [
                      styles.cell,
                      painted ? styles.cellPainted : '',
                      playable ? styles.cellPlayable : '',
                      windowStart ? styles.cellWindowStart : '',
                      windowEnd ? styles.cellWindowEnd : '',
                    ]
                      .filter(Boolean)
                      .join(' ')
                    return (
                      <button
                        key={key}
                        type="button"
                        aria-pressed={painted}
                        aria-label={`${entry.day} ${formatTime(time)}`}
                        title={`${entry.day} ${formatTime(time)} · ${painted ? 'free' : 'not free'}${
                          playable ? ' · playable window' : ''
                        }`}
                        className={className}
                        onClick={() => toggle(key)}
                      />
                    )
                  })}
                </div>
              ))}
              <span className={styles.timeLabelEnd}>00:00</span>
            </div>
          </div>

          <div className={styles.legend}>
            <span className={styles.legendItem}>
              <span className={`${styles.legendSwatch} ${styles.legendFree}`} /> my availability
            </span>
            <span className={styles.legendItem}>
              <span className={`${styles.legendSwatch} ${styles.legendPlayable}`} /> playable window
            </span>
            <span className={styles.legendItem}>
              <span className={`${styles.legendSwatch} ${styles.legendEmpty}`} /> not free
            </span>
          </div>
        </section>

        <aside className={styles.sideColumn}>
          <div className={styles.sideCard}>
            <div className={styles.inspectLabel}>Playable windows</div>
            {PLAYABLE_WINDOWS.map((window) => {
              const day = PLANNER_DAYS[window.day] ?? { day: '', date: '' }
              const from = SLOT_TIMES[window.from] ?? 0
              const to = SLOT_TIMES[window.to] ?? 0
              return (
                <div key={`${window.day}-${window.from}`} className={styles.windowRow}>
                  <div>
                    <div className={styles.windowDay}>
                      {day.day} {day.date}
                    </div>
                    <div className={styles.windowTime}>
                      {formatTime(from)} – {formatTime(to + 30)}
                    </div>
                  </div>
                  <span className={styles.windowCount}>{window.free} free</span>
                </div>
              )
            })}
          </div>

          <div className={styles.sideCard}>
            <div className={styles.inspectLabel}>Missing</div>
            <p className={styles.noteText}>
              Ben has not answered yet for Tuesday. Everyone else is in for at least one window.
            </p>
            <div className={styles.tagRow}>
              <span className={styles.mutedTag}>1 pending</span>
            </div>
          </div>

          <div className={styles.sideCard}>
            <div className={styles.inspectLabel}>Autosave</div>
            <p className={styles.noteText}>Changes are saved as you paint. No button to press.</p>
          </div>
        </aside>
      </div>
    </>
  )
}

// ---------------------------------------------------------------------------
// Stats
// ---------------------------------------------------------------------------

function StatsPage() {
  const games = STATS.reduce((sum, row) => sum + row.games, 0)
  const wins = STATS.reduce((sum, row) => sum + row.wins, 0)
  const winrate = Math.round((wins / games) * 100)

  return (
    <>
      <div className={styles.headerRow}>
        <div>
          <div className={styles.crumb}>Team Alpha / Stats</div>
          <h1 className={styles.title}>Team stats</h1>
        </div>
        <div className={styles.headerActions}>
          <span className={styles.statusPill}>
            <span className={styles.statusDotCyan} /> Patch 14.24 · current
          </span>
          <button type="button" className={styles.ghost}>
            Refresh games
          </button>
        </div>
      </div>

      <section className={styles.metrics}>
        <Metric
          icon={<IconSwords size={16} />}
          label="Games recorded"
          value={String(games)}
          meta="across all queues"
        />
        <Metric
          accent="gold"
          icon={<IconStarFilled size={15} />}
          label="Team winrate"
          value={`${winrate}%`}
          meta={`${wins} W · ${games - wins} L`}
        />
        <Metric
          accent="cyan"
          icon={<IconBolt size={16} />}
          label="Last played"
          value="2 days ago"
          meta="most recent imported game"
        />
        <Metric
          icon={<IconCards size={16} />}
          label="Champions seen"
          value="24"
          meta="across the roster"
        />
      </section>

      <div className={styles.statsGrid}>
        {STATS.map(({ player, games: playerGames, wins: playerWins, champions }) => {
          const playerRate = Math.round((playerWins / playerGames) * 100)
          return (
            <article key={player.id} className={styles.statCard}>
              <div className={styles.statCardHead}>
                <span className={styles.statAvatar}>{player.name.charAt(0)}</span>
                <div className={styles.statIdentity}>
                  <div className={styles.statName}>{player.name}</div>
                  <div className={styles.statRole}>
                    {roleIcon(player.role, 13)}
                    {ROLE_LABEL[player.role]}
                  </div>
                </div>
                <div className={styles.statRate}>
                  <span className={styles.statRateValue}>{playerRate}%</span>
                  <span className={styles.statRateLabel}>winrate</span>
                </div>
              </div>

              <div className={styles.rateBar}>
                <span className={styles.rateFill} style={{ width: `${playerRate}%` }} />
              </div>

              <div className={styles.statFigures}>
                <span>
                  <strong>{playerGames}</strong> games
                </span>
                <span>
                  <strong>{playerWins}</strong> wins
                </span>
                <span>
                  <strong>{playerGames - playerWins}</strong> losses
                </span>
              </div>

              <div className={styles.championRow}>
                {champions.map((champion) => (
                  <span key={champion} className={styles.championPill}>
                    {champion}
                  </span>
                ))}
              </div>
            </article>
          )
        })}
      </div>
    </>
  )
}

// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Pools
// ---------------------------------------------------------------------------

type PoolBand = 'main' | 'situational' | 'blind'
type PoolRole = Exclude<MockRole, 'SUB'>
type PoolChampion = { id: number; name: string }
type PoolPersonMock = {
  id: string
  name: string
  role: PoolRole
  bands: Record<PoolBand, PoolChampion[]>
}

const POOL_BANDS: { key: PoolBand; label: string }[] = [
  { key: 'main', label: 'Main' },
  { key: 'situational', label: 'Situational' },
  { key: 'blind', label: 'Blind-pickable' },
]

const POOLS: PoolPersonMock[] = [
  {
    id: 'p1',
    name: 'Jules',
    role: 'TOP',
    bands: {
      main: [
        { id: 266, name: 'Aatrox' },
        { id: 114, name: 'Fiora' },
      ],
      situational: [
        { id: 54, name: 'Malphite' },
        { id: 58, name: 'Renekton' },
      ],
      blind: [{ id: 86, name: 'Garen' }],
    },
  },
  {
    id: 'p2',
    name: 'Mira',
    role: 'JUNGLE',
    bands: {
      main: [
        { id: 254, name: 'Vi' },
        { id: 141, name: 'Kayn' },
      ],
      situational: [
        { id: 113, name: 'Sejuani' },
        { id: 56, name: 'Nocturne' },
      ],
      blind: [{ id: 59, name: 'Jarvan IV' }],
    },
  },
  {
    id: 'p3',
    name: 'Kai',
    role: 'MID',
    bands: {
      main: [
        { id: 103, name: 'Ahri' },
        { id: 61, name: 'Orianna' },
      ],
      situational: [
        { id: 517, name: 'Sylas' },
        { id: 112, name: 'Viktor' },
      ],
      blind: [{ id: 90, name: 'Malzahar' }],
    },
  },
  {
    id: 'p4',
    name: 'Noah',
    role: 'BOT',
    bands: {
      main: [
        { id: 222, name: 'Jinx' },
        { id: 145, name: "Kai'Sa" },
      ],
      situational: [
        { id: 22, name: 'Ashe' },
        { id: 498, name: 'Xayah' },
      ],
      blind: [{ id: 15, name: 'Sivir' }],
    },
  },
  {
    id: 'p5',
    name: 'Ada',
    role: 'SUPPORT',
    bands: {
      main: [
        { id: 111, name: 'Nautilus' },
        { id: 412, name: 'Thresh' },
      ],
      situational: [
        { id: 267, name: 'Nami' },
        { id: 497, name: 'Rakan' },
      ],
      blind: [],
    },
  },
]

function championIconUrl(id: number): string {
  return `https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1/champion-icons/${id}.png`
}

function PoolsPage() {
  const total = POOLS.reduce(
    (sum, person) =>
      sum + POOL_BANDS.reduce((bandSum, band) => bandSum + person.bands[band.key].length, 0),
    0,
  )

  return (
    <>
      <div className={styles.headerRow}>
        <div>
          <div className={styles.crumb}>Team Alpha / Pools</div>
          <h1 className={styles.title}>Champion pools</h1>
        </div>
        <div className={styles.headerActions}>
          <div className={styles.poolHelp}>
            <button type="button" className={styles.helpButton} aria-label="How pool bands work">
              ?
            </button>
            <div className={styles.helpPanel} role="tooltip">
              <div className={styles.inspectLabel}>How a pool reads</div>
              <div className={styles.poolRuleRow}>
                <span className={styles.poolRuleDot} /> Main — your default answer
              </div>
              <div className={styles.poolRuleRow}>
                <span className={styles.poolRuleDot} /> Situational — into specific matchups
              </div>
              <div className={styles.poolRuleRow}>
                <span className={styles.poolRuleDot} /> Blind-pickable — safe into anything
              </div>
              <p className={styles.noteText}>
                Up to 15 champions per role. Every player keeps their own.
              </p>
            </div>
          </div>
          <span className={styles.statusPill}>
            <span className={styles.statusDot} /> {total} picks · autosaved
          </span>
          <button type="button" className={styles.primary}>
            <IconPlus size={15} /> Add champion
          </button>
        </div>
      </div>

      <section className={styles.poolBoardWrap}>
        <p className={styles.poolHint}>
          Drag to reorder inside a band. Hover the ? for what the bands mean.
        </p>
        <div className={styles.poolBoard}>
          {POOLS.map((person) => {
            const count = POOL_BANDS.reduce((sum, band) => sum + person.bands[band.key].length, 0)
            return (
              <article key={person.id} className={styles.poolColumn}>
                <header className={styles.poolHead}>
                  <span className={styles.poolRoleGlyph}>{roleIcon(person.role, 14)}</span>
                  <span className={styles.poolRoleName}>{ROLE_LABEL[person.role]}</span>
                  <span className={styles.poolPlayerName}>{person.name}</span>
                  <span className={styles.poolCount}>{count}</span>
                </header>
                {POOL_BANDS.map((band) => {
                  const champions = person.bands[band.key]
                  return (
                    <div key={band.key} className={styles.poolBand}>
                      <div className={styles.poolBandLabel}>{band.label}</div>
                      <div className={styles.poolChips}>
                        {champions.map((champion) => (
                          <span
                            key={champion.id}
                            className={styles.poolChip}
                            title={champion.name}
                            role="img"
                            aria-label={`${champion.name} — ${ROLE_LABEL[person.role]} ${band.label}`}
                          >
                            <img src={championIconUrl(champion.id)} alt="" loading="lazy" />
                          </span>
                        ))}
                        {champions.length === 0 ? (
                          <span className={styles.poolEmptySlot} title="Empty slot">
                            <IconPlus size={16} />
                          </span>
                        ) : null}
                      </div>
                    </div>
                  )
                })}
              </article>
            )
          })}
        </div>
      </section>
    </>
  )
}

// ---------------------------------------------------------------------------
// Matches
// ---------------------------------------------------------------------------

type MatchdayGame = {
  id: number
  result: 'W' | 'L'
  side: 'Blue' | 'Red'
  note: string
  vodUrl: string
  vodNote: string | null
}

type EnemyPlayer = {
  id: string
  role: string
  gameName: string | null
  tagLine: string | null
  kind?: 'player' | 'sub' | 'coach'
}

type Matchday = {
  id: string
  opponent: string
  type: 'Liga' | 'Scrim'
  date: string
  bestOf: number
  score: string | null
  outcome: 'W' | 'L' | null
  upcoming?: boolean
  games: MatchdayGame[]
  enemyPlayers: EnemyPlayer[]
  draftUrl: string | null
  note: string
  h2h: string
}

const MATCHDAYS: [Matchday, ...Matchday[]] = [
  {
    id: 'm1',
    opponent: 'Iron Owls',
    type: 'Liga',
    date: 'Tue 25 Nov · 20:00',
    bestOf: 3,
    score: null,
    outcome: null,
    upcoming: true,
    games: [],
    enemyPlayers: [
      {
        id: 'm1e1',
        role: 'TOP',
        gameName: 'Rook',
        tagLine: 'EUW',
      },
      {
        id: 'm1e2',
        role: 'JUNGLE',
        gameName: 'Moss',
        tagLine: 'EUW',
      },
      {
        id: 'm1e3',
        role: 'MID',
        gameName: 'Wren',
        tagLine: 'EUW',
      },
      {
        id: 'm1e4',
        role: 'BOT',
        gameName: 'Pip',
        tagLine: 'EUW',
      },
      {
        id: 'm1e5',
        role: 'SUPPORT',
        gameName: 'Lark',
        tagLine: 'EUW',
      },
    ],
    draftUrl: 'https://drafter.lol/draft/alpha-vs-iron-owls',
    note: 'No draft yet — scrim block on Monday before the match.',
    h2h: '1–2 in the last 3',
  },
  {
    id: 'm2',
    opponent: 'Crimson Ward',
    type: 'Scrim',
    date: 'Mon 24 Nov · 19:30',
    bestOf: 3,
    score: '2–0',
    outcome: 'W',
    games: [
      {
        id: 1,
        result: 'W',
        side: 'Blue',
        note: 'Clean bot lane, first drake at 5:40.',
        vodUrl: 'https://www.youtube.com/watch?v=alpha-g1',
        vodNote: '19:42 first drake fight',
      },
      {
        id: 2,
        result: 'W',
        side: 'Red',
        note: 'Inverted draft, won through mid prio.',
        vodUrl: 'https://www.youtube.com/watch?v=alpha-g2',
        vodNote: null,
      },
    ],
    enemyPlayers: [
      {
        id: 'm2e1',
        role: 'TOP',
        gameName: 'Ravn',
        tagLine: 'EUW',
      },
      {
        id: 'm2e2',
        role: 'JUNGLE',
        gameName: 'Kestrel',
        tagLine: 'EUW',
      },
      {
        id: 'm2e3',
        role: 'MID',
        gameName: 'Sable',
        tagLine: 'EUW',
      },
      {
        id: 'm2e4',
        role: 'BOT',
        gameName: 'Lumen',
        tagLine: 'EUW',
      },
      {
        id: 'm2e5',
        role: 'SUPPORT',
        gameName: 'Brine',
        tagLine: 'EUW',
      },
      { id: 'm2e6', role: 'COACH', gameName: null, tagLine: null, kind: 'coach' },
    ],
    draftUrl: 'https://drafter.lol/draft/alpha-vs-crimson-ward',
    note: 'Ban Vi, play through bot on blue side. Their support roams level 3.',
    h2h: '2–1 in the last 5',
  },
  {
    id: 'm3',
    opponent: 'Frostbyte',
    type: 'Liga',
    date: 'Thu 20 Nov · 20:00',
    bestOf: 3,
    score: '1–2',
    outcome: 'L',
    games: [
      {
        id: 1,
        result: 'W',
        side: 'Blue',
        note: 'Good lane, controlled herald.',
        vodUrl: 'https://www.youtube.com/watch?v=alpha-g3',
        vodNote: '08:10 herald setup',
      },
      {
        id: 2,
        result: 'L',
        side: 'Red',
        note: 'Level-2 invade cost drake.',
        vodUrl: 'https://www.youtube.com/watch?v=alpha-g4',
        vodNote: null,
      },
      {
        id: 3,
        result: 'L',
        side: 'Blue',
        note: 'Lost soul at 22 min.',
        vodUrl: 'https://www.youtube.com/watch?v=alpha-g5',
        vodNote: '17:55 soul fight',
      },
    ],
    enemyPlayers: [
      {
        id: 'm3e1',
        role: 'TOP',
        gameName: 'Vex',
        tagLine: 'EUW',
      },
      {
        id: 'm3e2',
        role: 'JUNGLE',
        gameName: 'Thorn',
        tagLine: 'EUW',
      },
      {
        id: 'm3e3',
        role: 'MID',
        gameName: 'Iris',
        tagLine: 'EUW',
      },
      {
        id: 'm3e4',
        role: 'BOT',
        gameName: 'Moth',
        tagLine: 'EUW',
      },
      {
        id: 'm3e5',
        role: 'SUPPORT',
        gameName: 'Quill',
        tagLine: 'EUW',
      },
    ],
    draftUrl: 'https://drafter.lol/draft/alpha-vs-frostbyte',
    note: 'Lost game 3 to a level-2 invade; review ward timings before next Liga week.',
    h2h: '0–2 in the last 2',
  },
  {
    id: 'm4',
    opponent: 'Iron Owls',
    type: 'Scrim',
    date: 'Wed 19 Nov · 18:00',
    bestOf: 3,
    score: '2–1',
    outcome: 'W',
    games: [
      {
        id: 1,
        result: 'W',
        side: 'Blue',
        note: 'Strong early jungle path.',
        vodUrl: 'https://www.youtube.com/watch?v=alpha-g6',
        vodNote: null,
      },
      {
        id: 2,
        result: 'L',
        side: 'Red',
        note: 'Draft gap in mid.',
        vodUrl: 'https://www.youtube.com/watch?v=alpha-g7',
        vodNote: '12:30 mid dive',
      },
      {
        id: 3,
        result: 'W',
        side: 'Blue',
        note: 'Won through split push.',
        vodUrl: 'https://www.youtube.com/watch?v=alpha-g8',
        vodNote: null,
      },
    ],
    enemyPlayers: [
      {
        id: 'm4e1',
        role: 'TOP',
        gameName: 'Rook',
        tagLine: 'EUW',
      },
      {
        id: 'm4e2',
        role: 'JUNGLE',
        gameName: 'Moss',
        tagLine: 'EUW',
      },
      {
        id: 'm4e3',
        role: 'MID',
        gameName: 'Wren',
        tagLine: 'EUW',
      },
      {
        id: 'm4e4',
        role: 'BOT',
        gameName: 'Pip',
        tagLine: 'EUW',
      },
      {
        id: 'm4e5',
        role: 'SUPPORT',
        gameName: 'Lark',
        tagLine: 'EUW',
      },
    ],
    draftUrl: null,
    note: 'Their blue-side first pick is almost always Renekton.',
    h2h: '1–2 in the last 3',
  },
  {
    id: 'm5',
    opponent: 'Silver Fleet',
    type: 'Liga',
    date: 'Thu 13 Nov · 20:00',
    bestOf: 3,
    score: '2–0',
    outcome: 'W',
    games: [
      {
        id: 1,
        result: 'W',
        side: 'Blue',
        note: 'Clean macro win.',
        vodUrl: 'https://www.youtube.com/watch?v=alpha-g9',
        vodNote: null,
      },
      {
        id: 2,
        result: 'W',
        side: 'Red',
        note: 'Won lane swap.',
        vodUrl: 'https://www.youtube.com/watch?v=alpha-g10',
        vodNote: '21:05 baron call',
      },
    ],
    enemyPlayers: [
      {
        id: 'm5e1',
        role: 'TOP',
        gameName: 'Granite',
        tagLine: 'EUW',
      },
      {
        id: 'm5e2',
        role: 'JUNGLE',
        gameName: 'Ford',
        tagLine: 'EUW',
      },
      {
        id: 'm5e3',
        role: 'MID',
        gameName: 'Calia',
        tagLine: 'EUW',
      },
      {
        id: 'm5e4',
        role: 'BOT',
        gameName: 'Sol',
        tagLine: 'EUW',
      },
      {
        id: 'm5e5',
        role: 'SUPPORT',
        gameName: 'Mina',
        tagLine: 'EUW',
      },
    ],
    draftUrl: 'https://drafter.lol/draft/alpha-vs-silver-fleet',
    note: 'Comfortable win; keep the same draft posture into double-tank comps.',
    h2h: '1–0 in the last 1',
  },
]

function enemyRoleText(role: string): string {
  if (role === 'COACH') return 'Coach'
  return ROLE_LABEL[role as MockRole] ?? role
}

function vodLabel(note: string | null): string {
  const stamp = note?.match(/(\d{1,2}:\d{2})/)?.[1]
  return stamp ? `Watch from ${stamp} ↗` : 'Watch VOD ↗'
}

function MatchesPage() {
  const [selectedId, setSelectedId] = useState(MATCHDAYS[1]!.id)
  const selected = MATCHDAYS.find((entry) => entry.id === selectedId) ?? MATCHDAYS[0]
  const upcoming = MATCHDAYS.filter((entry) => entry.upcoming)
  const past = MATCHDAYS.filter((entry) => !entry.upcoming)

  const enemyAccounts = selected.enemyPlayers
    .filter((enemy) => enemy.gameName !== null && enemy.tagLine !== null)
    .map((enemy) => ({ gameName: enemy.gameName, tagLine: enemy.tagLine }))
  const multisearchUrl =
    enemyAccounts.length > 0
      ? buildMultisearchUrl({ platform: 'euw1', accounts: enemyAccounts })
      : null

  return (
    <>
      <div className={styles.headerRow}>
        <div>
          <div className={styles.crumb}>Team Alpha / Matches</div>
          <h1 className={styles.title}>Matches</h1>
        </div>
        <div className={styles.headerActions}>
          <span className={styles.statusPill}>
            <span className={styles.statusDotCyan} /> Season 12 · Week 4
          </span>
          <button type="button" className={styles.primary}>
            <IconPlus size={15} /> New matchday
          </button>
        </div>
      </div>

      <section className={styles.metrics}>
        <Metric
          icon={<IconSwords size={16} />}
          label="Liga record"
          value="2–1"
          meta="3 matchdays played"
        />
        <Metric
          accent="cyan"
          icon={<IconCards size={16} />}
          label="Scrim record"
          value="3–1"
          meta="4 sessions recorded"
        />
        <Metric
          accent="gold"
          icon={<IconStarFilled size={15} />}
          label="Game winrate"
          value="61%"
          meta="11 wins · 7 losses"
        />
        <Metric
          icon={<IconCalendarWeek size={16} />}
          label="Next fixture"
          value="Tue 20:00"
          meta="vs. Iron Owls · Bo3"
        />
      </section>

      <div className={styles.matchesLayout}>
        <aside className={styles.matchList}>
          <div className={styles.inspectLabel}>Upcoming</div>
          {upcoming.map((entry) => (
            <button
              key={entry.id}
              type="button"
              className={entry.id === selected.id ? styles.matchItemActive : styles.matchItem}
              onClick={() => setSelectedId(entry.id)}
            >
              <span className={styles.matchItemTop}>
                <span className={styles.matchOpponent}>{entry.opponent}</span>
                <span className={styles.mutedTag}>upcoming</span>
              </span>
              <span className={styles.matchMeta}>
                {entry.type} · {entry.date} · Bo{entry.bestOf}
              </span>
            </button>
          ))}

          <div className={`${styles.inspectLabel} ${styles.matchListSpacer}`}>Past</div>
          {past.map((entry) => (
            <button
              key={entry.id}
              type="button"
              className={entry.id === selected.id ? styles.matchItemActive : styles.matchItem}
              onClick={() => setSelectedId(entry.id)}
            >
              <span className={styles.matchItemTop}>
                <span className={styles.matchOpponent}>{entry.opponent}</span>
                <span className={entry.outcome === 'W' ? styles.okTag : styles.warnTag}>
                  {entry.outcome} {entry.score}
                </span>
              </span>
              <span className={styles.matchMeta}>
                {entry.type} · {entry.date} · Bo{entry.bestOf}
              </span>
            </button>
          ))}
        </aside>

        <section className={styles.matchDetail}>
          <div className={styles.matchDetailHead}>
            <div>
              <div className={styles.matchDetailTags}>
                <span className={styles.championBandTag}>{selected.type}</span>
                <span className={styles.mutedTag}>Bo{selected.bestOf}</span>
                {selected.draftUrl ? (
                  <a
                    className={styles.draftLink}
                    href={selected.draftUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Open draft ↗
                  </a>
                ) : (
                  <span className={styles.mutedTag}>no draft link</span>
                )}
              </div>
              <div className={styles.matchDetailTitleRow}>
                <h2 className={styles.matchDetailTitle}>vs. {selected.opponent}</h2>
                <span className={styles.h2hTag}>H2H {selected.h2h}</span>
              </div>
              <div className={styles.matchDetailMeta}>{selected.date}</div>
            </div>
            <div className={styles.matchScoreBox}>
              {selected.upcoming ? (
                <span className={styles.matchUpcomingScore}>TBD</span>
              ) : (
                <span className={styles.matchScore}>{selected.score}</span>
              )}
              {selected.outcome ? (
                <span className={selected.outcome === 'W' ? styles.okTag : styles.warnTag}>
                  {selected.outcome === 'W' ? 'Win' : 'Loss'}
                </span>
              ) : (
                <span className={styles.mutedTag}>scheduled</span>
              )}
            </div>
          </div>

          {selected.upcoming ? (
            <div className={styles.upcomingBox}>
              <div className={styles.inspectLabel}>Upcoming fixture</div>
              <p className={styles.noteText}>
                No games recorded yet. The enemy roster below is ready for scouting; the draft link
                sits above.
              </p>
            </div>
          ) : (
            <div className={styles.matchDetailBlock}>
              <div className={styles.inspectLabel}>Games</div>
              <table className={`${styles.table} ${styles.matchGames}`}>
                <thead>
                  <tr>
                    <th>Game</th>
                    <th>Result</th>
                    <th>Side</th>
                    <th>Note</th>
                    <th>VOD</th>
                  </tr>
                </thead>
                <tbody>
                  {selected.games.map((game) => (
                    <tr key={game.id}>
                      <td className={styles.mono}>G{game.id}</td>
                      <td>
                        <span className={game.result === 'W' ? styles.formWin : styles.formLoss}>
                          {game.result}
                        </span>
                      </td>
                      <td>
                        <span className={game.side === 'Blue' ? styles.sideBlue : styles.sideRed}>
                          {game.side}
                        </span>
                      </td>
                      <td className={styles.gameNote}>{game.note}</td>
                      <td>
                        <a
                          className={styles.vodLink}
                          href={game.vodUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {vodLabel(game.vodNote)}
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className={styles.matchDetailBlock}>
            <div className={styles.enemyHeader}>
              <div className={styles.inspectLabel}>Enemy roster</div>
              {multisearchUrl ? (
                <a
                  className={styles.matchLink}
                  href={multisearchUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  op.gg multisearch ↗
                </a>
              ) : null}
            </div>

            {selected.enemyPlayers.length === 0 ? (
              <p className={styles.noteText}>
                No enemy roster yet — paste an op.gg multisearch link to import the accounts.
              </p>
            ) : (
              <table className={`${styles.table} ${styles.matchGames} ${styles.enemyTable}`}>
                <thead>
                  <tr>
                    <th>Role</th>
                    <th>Player</th>
                    <th>Profiles</th>
                  </tr>
                </thead>
                <tbody>
                  {selected.enemyPlayers.map((enemy) => {
                    const links = buildEnemyProfileLinks({
                      platform: 'euw1',
                      gameName: enemy.gameName,
                      tagLine: enemy.tagLine,
                    })
                    return (
                      <tr key={enemy.id}>
                        <td>
                          <span className={styles.enemyRoleCell}>
                            {enemy.role !== 'COACH' ? roleIcon(enemy.role as MockRole, 13) : null}
                            {enemyRoleText(enemy.role)}
                          </span>
                        </td>
                        <td>
                          <span className={styles.enemyName}>
                            {enemy.gameName
                              ? `${enemy.gameName}#${enemy.tagLine}`
                              : enemy.kind === 'coach'
                                ? 'Coach'
                                : '—'}
                          </span>
                        </td>
                        <td>
                          {links.opgg ? (
                            <span className={styles.profileLinks}>
                              <a
                                className={styles.profileLink}
                                href={links.opgg}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                op.gg ↗
                              </a>
                              {links.deeplol ? (
                                <>
                                  <span className={styles.linkDot}>·</span>
                                  <a
                                    className={styles.profileLink}
                                    href={links.deeplol}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                  >
                                    DeepLoL ↗
                                  </a>
                                </>
                              ) : null}
                            </span>
                          ) : (
                            <span className={styles.muted}>—</span>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
          </div>

          <div className={styles.matchDetailBlock}>
            <div className={styles.inspectLabel}>Match note</div>
            <p className={styles.noteText}>{selected.note}</p>
          </div>

          <div className={styles.inspectActions}>
            <button type="button" className={styles.ghost}>
              Edit matchday
            </button>
            <button type="button" className={styles.dangerGhost}>
              Delete
            </button>
          </div>
        </section>
      </div>
    </>
  )
}

export function ConsoleVariant() {
  const [page, setPage] = useState<ConsolePage>('roster')

  return (
    <div className={styles.root}>
      <Topbar page={page} onPage={setPage} />
      <main className={styles.main}>
        {page === 'roster' && <RosterPage />}
        {page === 'planner' && <PlannerPage />}
        {page === 'pools' && <PoolsPage />}
        {page === 'matches' && <MatchesPage />}
        {page === 'stats' && <StatsPage />}
      </main>
    </div>
  )
}
