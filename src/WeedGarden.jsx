import React, { useCallback, useEffect, useRef, useState } from 'react'

// 초록 제초밭 (3×2 타일)
// - 풀이 자라는 시각과 점수는 전부 서버(site_weed_state / site_weed_tile)가 판정합니다.
// - 카운트다운 타이머를 1초(1000ms) 주기로 최적화해 불필요한 리렌더링을 줄였습니다.

const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif'

const fmtLeft = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export default function WeedGarden({ supabase, session, teamWeedCount = 0, onWeeded, onNotify }) {
  const [tiles, setTiles] = useState([])
  const [info, setInfo] = useState({ today: 0, cap: 500 })
  const [problem, setProblem] = useState('')
  const [loading, setLoading] = useState(false)
  const [now, setNow] = useState(Date.now())
  const [pop, setPop] = useState({})
  const [pending, setPending] = useState({})
  const busy = useRef(new Set())
  const popTimers = useRef({})

  const say = (msg) => {
    if (onNotify) onNotify(msg)
    else alert(msg)
  }

  const load = useCallback(async () => {
    if (!session) { setTiles([]); setProblem(''); return }
    setLoading(true)
    const { data, error } = await supabase.rpc('site_weed_state')
    setLoading(false)
    if (error || !data) { setProblem('error'); return }
    if (!data.ok) { setTiles([]); setProblem(data.reason === 'no_team' ? 'no_team' : 'error'); return }
    const base = Date.now()
    setTiles((data.tiles || []).map((t) => ({ slot: t.slot, readyAt: base + t.ready_in * 1000, golden: !!t.golden })))
    setInfo({ today: data.today || 0, cap: data.daily_cap || 500 })
    setProblem('')
  }, [supabase, session?.user?.id])

  useEffect(() => {
    load()
    const onVisible = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [load])

  // 초 단위 카운트다운이므로 1초 간격으로만 갱신 (리렌더링 75% 절감)
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') setNow(Date.now())
    }, 1000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => () => { Object.values(popTimers.current).forEach(clearTimeout) }, [])

  const showPop = (slot, text, golden) => {
    clearTimeout(popTimers.current[slot])
    setPop((p) => ({ ...p, [slot]: { text, golden } }))
    popTimers.current[slot] = setTimeout(() => setPop((p) => { const n = { ...p }; delete n[slot]; return n }), 1100)
  }

  const handleTile = async (slot) => {
    if (!session) { say('로그인해야 제초밭에 들어올 수 있어요!'); return }
    if (busy.current.has(slot)) return
    const tile = tiles.find((t) => t.slot === slot)
    if (!tile || tile.readyAt > Date.now()) return
    if (info.today >= info.cap) return

    busy.current.add(slot)
    setPending((p) => ({ ...p, [slot]: true }))
    try {
      const { data, error } = await supabase.rpc('site_weed_tile', { p_slot: slot })
      if (error || !data) {
        say('풀을 뽑다가 돌부리에 걸렸어요: ' + (error?.message || '잠시 후 다시 시도해 주세요'))
        await load()
        return
      }
      if (data.ok) {
        const base = Date.now()
        setTiles((prev) => prev.map((t) => (t.slot === slot ? { ...t, readyAt: base + data.ready_in * 1000, golden: false } : t)))
        setInfo({ today: data.today, cap: data.daily_cap })
        showPop(slot, `+${data.gain}`, data.golden)
        onWeeded && onWeeded(data)
      } else if (data.reason === 'not_ready') {
        const base = Date.now()
        setTiles((prev) => prev.map((t) => (t.slot === slot ? { ...t, readyAt: base + data.ready_in * 1000 } : t)))
      } else if (data.reason === 'daily_limit') {
        setInfo((i) => ({ ...i, today: data.today ?? i.cap }))
        await load()
        say('오늘 제초 할당량을 모두 채웠어요! 내일 다시 풀을 뽑아 보아요.')
      } else if (data.reason === 'no_team') {
        setProblem('no_team')
      } else if (data.reason === 'not_logged_in') {
        say('로그인해야 제초밭을 돌볼 수 있어요!')
      } else {
        await load()
      }
    } finally {
      busy.current.delete(slot)
      setPending((p) => { const n = { ...p }; delete n[slot]; return n })
    }
  }

  const limitReached = info.today >= info.cap
  const grownCount = tiles.filter((t) => t.readyAt <= now).length

  return (
    <section className="card" style={{ background: '#EFF9E8' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <h2 className="ck-title" style={{ margin: 0, fontSize: '20px', color: 'var(--ck-ink)' }}>초록 제초밭</h2>
            <span className="ck-tape" style={{ background: '#FFE79B' }}>황금 풀 +5pt</span>
          </div>
          <p style={{ margin: '3px 0 0', color: '#3E6B34', fontSize: '13px', fontWeight: 700 }}>
            무성하게 자란 칸을 톡 눌러 뽑아 주세요!
          </p>
        </div>

        {session && !problem && (
          <span className="ck-badge" style={{ background: '#FFFFFF', padding: '4px 10px', fontSize: '12px' }}>
            우리 종족 누적 <b>{Number(teamWeedCount || 0).toLocaleString()}</b>회
          </span>
        )}
      </div>

      {!session && (
        <div className="ck-subcard-white" style={{ padding: '22px', textAlign: 'center', fontSize: '13.5px', fontWeight: 800 }}>
          오른쪽 위에서 디스코드로 입장하면 나만의 6칸 텃밭이 열려요!
        </div>
      )}

      {session && problem === 'no_team' && (
        <div className="ck-subcard" style={{ textAlign: 'center', background: '#FFF5D6', fontSize: '13px', fontWeight: 800 }}>
          아직 소속된 종족이 없어요! 디스코드에서 종족 역할을 받고 채팅을 한 번 남겨 주세요.
        </div>
      )}

      {session && problem === 'error' && (
        <div className="ck-subcard" style={{ textAlign: 'center', background: '#FFE8EC', fontSize: '13px', fontWeight: 800 }}>
          텃밭 상태를 불러오지 못했어요.{' '}
          <button type="button" onClick={load} style={{ border: 'none', background: 'none', color: '#9E2A3B', fontWeight: 900, cursor: 'pointer', textDecoration: 'underline' }}>
            다시 불러오기
          </button>
        </div>
      )}

      {session && !problem && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '11px' }}>
            {(tiles.length ? tiles : Array.from({ length: 6 }, (_, i) => ({ slot: i, readyAt: Infinity, golden: false }))).map((t) => {
              const left = t.readyAt - now
              const waiting = !!pending[t.slot]
              const grown = left <= 0 || waiting
              const disabled = !grown || waiting || limitReached || loading
              const p = pop[t.slot]
              return (
                <button
                  key={t.slot}
                  type="button"
                  onClick={() => handleTile(t.slot)}
                  disabled={disabled}
                  aria-label={grown ? '자란 풀 뽑기' : '풀이 자라는 중'}
                  style={{
                    position: 'relative',
                    aspectRatio: '1 / 1',
                    minHeight: '94px',
                    borderRadius: '18px',
                    border: '2.5px solid var(--ck-ink)',
                    background: grown
                      ? (t.golden ? 'linear-gradient(145deg, #FFF4B8, #FFD966)' : '#BEEB9F')
                      : '#EAD8BE',
                    boxShadow: grown && !limitReached ? '0 4px 0 var(--ck-ink)' : '0 2px 0 rgba(74,53,37,0.3)',
                    transform: grown && !limitReached ? 'translateY(0)' : 'translateY(1px)',
                    cursor: grown && !limitReached ? 'pointer' : 'default',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '5px',
                    fontFamily: EMOJI_FONT,
                    transition: 'transform 0.1s ease, box-shadow 0.1s ease',
                    padding: 0,
                  }}
                >
                  <span style={{ fontSize: grown ? '36px' : '26px', lineHeight: 1, opacity: grown ? 1 : 0.72 }}>
                    {grown ? (t.golden ? '🌟' : '🌿') : '🌱'}
                  </span>
                  <span
                    className="ck-title"
                    style={{
                      fontSize: '12px',
                      padding: '2px 8px',
                      borderRadius: '999px',
                      background: grown ? 'rgba(255,255,255,0.85)' : 'rgba(255,253,247,0.65)',
                      color: 'var(--ck-ink)',
                    }}
                  >
                    {waiting ? '쑥!' : grown ? (limitReached ? '오늘 완료' : (t.golden ? '황금 풀!' : '쏙 뽑기!')) : (Number.isFinite(left) ? fmtLeft(left) : '…')}
                  </span>

                  {p && (
                    <span
                      className="ck-title ck-pop"
                      style={{
                        position: 'absolute', top: '6px', right: '8px',
                        fontSize: '15px', padding: '1px 7px', borderRadius: '999px',
                        background: p.golden ? '#FFE79B' : '#FFFFFF',
                        border: '1.5px solid var(--ck-ink)',
                        color: p.golden ? '#B45309' : '#2F6B25',
                      }}
                    >
                      {p.text}
                    </span>
                  )}
                </button>
              )
            })}
          </div>

          <div style={{ marginTop: '14px', paddingTop: '12px', borderTop: '2px dashed #BCE0AD', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', fontSize: '13px', fontWeight: 800 }}>
            <div>
              오늘 뽑은 풀: <b>{info.today}</b> / {info.cap}회
            </div>
            {grownCount > 0 && !limitReached ? (
              <span className="ck-badge" style={{ background: '#FFE79B' }}>
                지금 뽑을 수 있는 풀 {grownCount}포기!
              </span>
            ) : (
              <span style={{ fontSize: '12px', color: '#4E7C44' }}>새싹이 무럭무럭 자라는 중…</span>
            )}
          </div>
        </>
      )}
    </section>
  )
}
