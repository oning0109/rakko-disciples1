import React, { useCallback, useEffect, useState } from 'react'
import { X } from 'lucide-react'

// 월간 결산 표창장 (매월 1일 0시 KST 집계)

const SEEN_KEY = 'rakko_season_seen'
const TEAM_COLORS = {
  rakko: '#F4B942', chiikawa: '#FF9BB0', hachiware: '#76BEF7', usagi: '#FFD15C',
  momonga: '#B69CFF', kurimanju: '#FFA570', shisa: '#7BD389', anoko: '#C4B5A5',
}
const teamColor = (id) => TEAM_COLORS[id] || '#C4B5A5'
const RANK_BADGE = ['1위', '2위', '3위']
const fmt = (n) => Number(n || 0).toLocaleString()

const seasonLabel = (season) => {
  const m = String(season || '').match(/^(\d{4})-(\d{2})$/)
  return m ? `${m[1]}년 ${Number(m[2])}월` : season
}

const readSeen = () => { try { return localStorage.getItem(SEEN_KEY) } catch (e) { return null } }
const writeSeen = (v) => { try { localStorage.setItem(SEEN_KEY, v) } catch (e) { /* 무시 */ } }

function Avatar({ url, size = 40, fallback = '?' }) {
  return url ? (
    <img src={url} alt="" style={{ width: size, height: size, borderRadius: '50%', objectFit: 'cover', border: '2px solid var(--ck-ink)', background: '#fff', flexShrink: 0 }} />
  ) : (
    <div className="ck-title" style={{ width: size, height: size, borderRadius: '50%', background: '#FFE79B', border: '2px solid var(--ck-ink)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: size * 0.45, flexShrink: 0 }}>{fallback}</div>
  )
}

export default function SeasonStats({ supabase, teamConfig = {}, isMobile }) {
  const [seasons, setSeasons] = useState(null)
  const [open, setOpen] = useState(false)
  const [selected, setSelected] = useState('')
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const latest = seasons && seasons.length > 0 ? seasons[0] : null
  const isNew = !!latest && readSeen() !== latest.season

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const { data: list, error: err } = await supabase.rpc('season_get_list')
      if (cancelled) return
      if (err) { setSeasons([]); return }
      const arr = Array.isArray(list) ? list : []
      setSeasons(arr)
      if (arr.length > 0) {
        setSelected(arr[0].season)
        const fresh = Date.now() / 1000 - arr[0].closed_at < 10 * 24 * 3600
        if (fresh && readSeen() !== arr[0].season) setOpen(true)
      }
    })()
    return () => { cancelled = true }
  }, [supabase])

  const loadSeason = useCallback(async (season) => {
    if (!season) return
    setLoading(true)
    setError('')
    const { data: d, error: err } = await supabase.rpc('season_get', { p_season: season })
    if (err) setError(err.message)
    else setData(d)
    setLoading(false)
  }, [supabase])

  useEffect(() => { if (open && selected) loadSeason(selected) }, [open, selected, loadSeason])

  const close = () => {
    setOpen(false)
    if (latest) writeSeen(latest.season)
  }

  const s = data?.summary || {}
  const maxTeam = Math.max(1, ...((data?.teams || []).map((t) => Number(t.points))))
  const bestTeamId = s.best_team?.team_id
  const bestTeamCfg = teamConfig[bestTeamId] || {}

  return (
    <>
      <section
        className="card"
        onClick={() => setOpen(true)}
        style={{
          cursor: 'pointer',
          background: '#FFF6D8',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '10px',
          flexWrap: 'wrap',
          padding: '14px 18px',
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span className="ck-badge" style={{ background: '#FFD86B' }}>명예 수첩</span>
            <span className="ck-title" style={{ fontSize: '17px', color: 'var(--ck-ink)' }}>
              월간 수련 결산 {latest ? `· ${seasonLabel(latest.season)}` : ''}
            </span>
            {isNew && (
              <span className="ck-badge" style={{ background: '#FF9BB0', color: 'var(--ck-ink)' }}>새 발표!</span>
            )}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--ck-ink-soft)', fontWeight: 700, marginTop: '3px' }}>
            {latest ? '지난달 최고의 제자와 우승 종족 표창장을 펼쳐 보세요!' : '매월 1일 0시에 지난달 최고의 제자와 종족이 기록돼요'}
          </div>
        </div>
        <span className="ck-btn ck-btn-white" style={{ padding: '6px 13px', fontSize: '12px' }}>표창장 열기 ›</span>
      </section>

      {open && (
        <div
          onClick={close}
          style={{ position: 'fixed', inset: 0, background: 'rgba(74, 53, 37, 0.52)', backdropFilter: 'blur(3px)', zIndex: 1000, overflowY: 'auto', padding: isMobile ? '12px 8px' : '36px 16px' }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="ck-pop"
            style={{
              maxWidth: '560px', margin: '0 auto', background: '#FFFDF7',
              borderRadius: '24px', border: '3px solid var(--ck-ink)',
              boxShadow: '0 8px 0 var(--ck-ink), 0 20px 50px rgba(0,0,0,0.28)',
              padding: isMobile ? '16px' : '22px'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <h2 className="ck-title" style={{ margin: 0, fontSize: '21px', color: 'var(--ck-ink)' }}>
                  {selected ? `${seasonLabel(selected)} 수련 표창장` : '월간 수련 표창장'}
                </h2>
              </div>
              <button
                type="button"
                onClick={close}
                aria-label="닫기"
                style={{
                  border: '2px solid var(--ck-ink)', background: '#FFFFFF', borderRadius: '50%',
                  width: '32px', height: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer'
                }}
              >
                <X size={16} />
              </button>
            </div>

            {seasons === null ? (
              <p style={{ fontSize: '13px', color: 'var(--ck-ink-soft)', fontWeight: 700 }}>기록장을 펼치는 중…</p>
            ) : seasons.length === 0 ? (
              <div className="ck-subcard-white" style={{ textAlign: 'center', padding: '30px 14px' }}>
                <div className="ck-title" style={{ fontSize: '17px' }}>아직 보관된 월간 표창장이 없어요</div>
                <div style={{ fontSize: '12.5px', color: 'var(--ck-ink-soft)', marginTop: '6px', lineHeight: 1.6, fontWeight: 700 }}>
                  매월 1일 0시에 지난달 점수가 영구 기록되고 새 시즌이 시작돼요.<br />
                  첫 번째 표창장 수여식을 기대해 주세요!
                </div>
              </div>
            ) : (
              <>
                {seasons.length > 1 && (
                  <select
                    value={selected}
                    onChange={(e) => setSelected(e.target.value)}
                    className="ck-select"
                    style={{ marginBottom: '14px' }}
                  >
                    {seasons.map((x) => <option key={x.season} value={x.season}>{seasonLabel(x.season)} 기록장</option>)}
                  </select>
                )}

                {error && <p style={{ fontSize: '12px', color: '#9E2A3B', fontWeight: 800 }}>불러오지 못했어요: {error}</p>}
                {loading && !data && <p style={{ fontSize: '13px', color: 'var(--ck-ink-soft)', fontWeight: 700 }}>기록을 읽어오는 중…</p>}

                {data && (
                  <>
                    <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: '10px' }}>
                      <div className="ck-subcard-white" style={{ textAlign: 'center', background: '#FFF8DE' }}>
                        <span className="ck-tape" style={{ background: '#FFD86B' }}>이달의 수석 제자</span>
                        {s.best_user ? (
                          <>
                            <div style={{ display: 'flex', justifyContent: 'center', margin: '10px 0 6px' }}>
                              <Avatar url={s.best_user.avatar_url} size={72} />
                            </div>
                            <div className="ck-title" style={{ fontSize: '18px', color: 'var(--ck-ink)' }}>{s.best_user.username}</div>
                            <div style={{ fontSize: '12px', fontWeight: 800, color: 'var(--ck-ink-soft)', marginTop: '2px' }}>
                              {teamConfig[s.best_user.team_id]?.name || s.best_user.team_id || '소속 없음'}족
                            </div>
                            <div className="ck-title" style={{ fontSize: '17px', color: '#B45309', marginTop: '6px' }}>{fmt(s.best_user.points)} pt</div>
                          </>
                        ) : <div style={{ fontSize: '12px', color: 'var(--ck-ink-faint)', padding: '20px 0' }}>기록 없음</div>}
                      </div>

                      <div className="ck-subcard-white" style={{ textAlign: 'center', background: '#EAF6FF' }}>
                        <span className="ck-tape" style={{ background: '#BEE3FF' }}>이달의 우승 종족</span>
                        {s.best_team ? (
                          <>
                            <div style={{ display: 'flex', justifyContent: 'center', margin: '10px 0 6px' }}>
                              <Avatar url={bestTeamCfg.image} size={72} />
                            </div>
                            <div className="ck-title" style={{ fontSize: '18px', color: 'var(--ck-ink)' }}>{bestTeamCfg.name || s.best_team.team_name}</div>
                            <div style={{ fontSize: '12px', color: 'var(--ck-ink-soft)', fontWeight: 700, marginTop: '2px' }}>함께한 제자 {s.best_team.members}명</div>
                            <div className="ck-title" style={{ fontSize: '17px', color: '#1F5E8E', marginTop: '6px' }}>{fmt(s.best_team.points)} pt</div>
                          </>
                        ) : <div style={{ fontSize: '12px', color: 'var(--ck-ink-faint)', padding: '20px 0' }}>기록 없음</div>}
                      </div>
                    </div>

                    <div className="ck-subcard-white" style={{ marginTop: '12px' }}>
                      <div className="ck-title" style={{ fontSize: '15px', marginBottom: '10px' }}>종족별 최종 점수</div>
                      {(data.teams || []).map((t) => (
                        <div key={t.team_id} style={{ marginBottom: '8px' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12.5px', fontWeight: 800 }}>
                            <span>{RANK_BADGE[t.rank - 1] || `${t.rank}위`} · {teamConfig[t.team_id]?.name || t.team_name}</span>
                            <span>{fmt(t.points)} pt</span>
                          </div>
                          <div className="ck-meter" style={{ height: '9px', marginTop: '3px' }}>
                            <div className="ck-meter-fill" style={{ width: `${(Number(t.points) / maxTeam) * 100}%`, background: teamColor(t.team_id) }} />
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="ck-subcard-white" style={{ marginTop: '12px' }}>
                      <div className="ck-title" style={{ fontSize: '15px', marginBottom: '8px' }}>우수 제자 TOP 10</div>
                      {(data.users || []).map((u) => (
                        <div key={u.user_id} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 0', borderTop: u.rank === 1 ? 'none' : '1.5px dashed var(--ck-line)' }}>
                          <span className="ck-title" style={{ width: '32px', textAlign: 'center', fontSize: '12.5px', color: u.rank <= 3 ? '#B45309' : 'var(--ck-ink-soft)' }}>
                            {RANK_BADGE[u.rank - 1] || `${u.rank}위`}
                          </span>
                          <Avatar url={u.avatar_url} size={28} />
                          <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: '13px', fontWeight: 800 }}>
                            {u.username}
                            <span style={{ marginLeft: '6px', fontSize: '11px', color: 'var(--ck-ink-soft)' }}>
                              {teamConfig[u.team_id]?.name || ''}
                            </span>
                          </span>
                          <b className="ck-title" style={{ fontSize: '13px', color: '#B45309' }}>{fmt(u.points)} pt</b>
                        </div>
                      ))}
                      {data.me && (
                        <div style={{ marginTop: '10px', padding: '9px 12px', borderRadius: '12px', background: '#FFF5D6', border: '1.5px solid var(--ck-ink)', fontSize: '12.5px', fontWeight: 800 }}>
                          내 기록: {data.me.rank}위 / {data.me.of}명 · {fmt(data.me.points)} pt
                        </div>
                      )}
                    </div>

                    <div className="ck-subcard-white" style={{ marginTop: '12px', background: '#FFFCF2' }}>
                      <div className="ck-title" style={{ fontSize: '15px', marginBottom: '8px' }}>이달의 마을 발자취</div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', fontSize: '12px', color: 'var(--ck-ink-soft)', fontWeight: 700, lineHeight: 1.55 }}>
                        <div>함께 수련한 제자<br /><b style={{ color: 'var(--ck-ink)', fontSize: '13px' }}>{fmt(s.participants)}명</b></div>
                        <div>물리친 대형 괴수<br /><b style={{ color: 'var(--ck-ink)', fontSize: '13px' }}>{fmt(s.raid_defeated)}마리</b></div>
                        <div>토벌 최다 피해<br /><b style={{ color: 'var(--ck-ink)', fontSize: '13px' }}>{s.raid_mvp ? `${s.raid_mvp.username} (${fmt(s.raid_mvp.damage)})` : '기록 없음'}</b></div>
                        <div>주사위 행운아<br /><b style={{ color: '#2F6B25', fontSize: '13px' }}>{s.gamble_king ? `${s.gamble_king.username} (+${fmt(s.gamble_king.net)})` : '기록 없음'}</b></div>
                        <div style={{ gridColumn: '1 / -1' }}>주사위 눈물상<br /><b style={{ color: '#9E2A3B', fontSize: '13px' }}>{s.gamble_loser ? `${s.gamble_loser.username} (${fmt(s.gamble_loser.net)})` : '기록 없음'}</b></div>
                      </div>
                    </div>

                    <p style={{ margin: '12px 2px 0', fontSize: '11.5px', color: 'var(--ck-ink-soft)', textAlign: 'center', fontWeight: 700 }}>
                      매월 1일 0시에 새 수련장이 시작되며, 지난 표창장은 언제든 다시 꺼내볼 수 있어요.
                    </p>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </>
  )
}
