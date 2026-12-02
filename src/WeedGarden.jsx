import React, { useCallback, useEffect, useRef, useState } from 'react'

// 🌱 제초 정원 (3×2 타일)
// - 풀이 언제 자라는지, 점수가 얼마인지는 전부 서버(site_weed_state / site_weed_tile)가 정합니다.
// - 화면은 "몇 초 남았는지"만 받아서 카운트다운을 보여주고, 자란 타일을 누르면 서버에 확인받습니다.

const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif'

const fmtLeft = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export default function WeedGarden({ supabase, session, teamWeedCount = 0, onWeeded }) {
  const [tiles, setTiles] = useState([])        // [{ slot, readyAt, golden }]
  const [info, setInfo] = useState({ today: 0, cap: 150 })
  const [problem, setProblem] = useState('')    // '' | 'no_team' | 'error'
  const [loading, setLoading] = useState(false)
  const [now, setNow] = useState(Date.now())
  const [pop, setPop] = useState({})            // { [slot]: { text, golden } } 잠깐 뜨는 +점수
  const [pending, setPending] = useState({})    // { [slot]: true } 서버 확인을 기다리는 칸
  const busy = useRef(new Set())
  const popTimers = useRef({})

  const load = useCallback(async () => {
    if (!session) { setTiles([]); setProblem(''); return }
    setLoading(true)
    const { data, error } = await supabase.rpc('site_weed_state')
    setLoading(false)
    if (error || !data) { setProblem('error'); return }
    if (!data.ok) { setTiles([]); setProblem(data.reason === 'no_team' ? 'no_team' : 'error'); return }
    const base = Date.now()
    setTiles((data.tiles || []).map((t) => ({ slot: t.slot, readyAt: base + t.ready_in * 1000, golden: !!t.golden })))
    setInfo({ today: data.today || 0, cap: data.daily_cap || 150 })
    setProblem('')
  }, [supabase, session?.user?.id])

  // 처음 열 때, 그리고 탭을 다시 볼 때 서버 기준으로 맞춘다
  useEffect(() => {
    load()
    const onVisible = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [load])

  // 카운트다운 (화면이 보일 때만)
  useEffect(() => {
    const id = setInterval(() => { if (document.visibilityState === 'visible') setNow(Date.now()) }, 500)
    return () => clearInterval(id)
  }, [])

  useEffect(() => () => { Object.values(popTimers.current).forEach(clearTimeout) }, [])

  const showPop = (slot, text, golden) => {
    clearTimeout(popTimers.current[slot])
    setPop((p) => ({ ...p, [slot]: { text, golden } }))
    popTimers.current[slot] = setTimeout(() => setPop((p) => { const n = { ...p }; delete n[slot]; return n }), 1100)
  }

  const handleTile = async (slot) => {
    if (!session) { alert('로그인이 필요한 수련입니다!'); return }
    if (busy.current.has(slot)) return
    const tile = tiles.find((t) => t.slot === slot)
    if (!tile || tile.readyAt > Date.now()) return   // 아직 안 자람 (서버도 한 번 더 확인)
    if (info.today >= info.cap) return

    busy.current.add(slot)
    setPending((p) => ({ ...p, [slot]: true }))   // 응답을 기다리는 동안 또 눌리지 않게
    try {
      const { data, error } = await supabase.rpc('site_weed_tile', { p_slot: slot })
      if (error || !data) {
        alert('제초 처리 중 오류가 발생했습니다: ' + (error?.message || '알 수 없는 오류'))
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
        alert('⚠️ 오늘 제초 횟수를 모두 채웠습니다! 내일 다시 도전해 주세요.')
      } else if (data.reason === 'no_team') {
        setProblem('no_team')
      } else if (data.reason === 'not_logged_in') {
        alert('로그인이 필요한 수련입니다!')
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
    <section className="card" style={{ background: '#f0fdf4', borderColor: '#bbf7d0' }}>
      <div style={{ marginBottom: '10px' }}>
        <h2 style={{ margin: '0 0 4px 0', fontSize: '16px', color: '#166534' }}>🌱 오늘의 제초 수련</h2>
        <p style={{ margin: 0, color: '#15803d', fontSize: '13px' }}>
          풀이 자라면 눌러서 뽑으세요. 자란 풀은 접속하지 않아도 쌓여요. 가끔 황금 풀(+10)이 나와요!
        </p>
      </div>

      {!session && (
        <div style={{ padding: '18px', textAlign: 'center', color: '#15803d', fontSize: '13px', background: '#dcfce7', borderRadius: '10px' }}>
          로그인하면 나만의 정원이 열려요.
        </div>
      )}

      {session && problem === 'no_team' && (
        <div style={{ padding: '14px', textAlign: 'center', color: '#b45309', fontSize: '13px', background: '#fef3c7', borderRadius: '10px' }}>
          소속된 종족(팀)이 없어 제초 수련을 할 수 없어요. 디스코드에서 종족 역할을 받고 채팅을 남겨주세요.
        </div>
      )}

      {session && problem === 'error' && (
        <div style={{ padding: '14px', textAlign: 'center', color: '#991b1b', fontSize: '13px', background: '#fee2e2', borderRadius: '10px' }}>
          정원을 불러오지 못했어요.{' '}
          <button type="button" onClick={load} style={{ border: 'none', background: 'none', color: '#991b1b', fontWeight: 800, cursor: 'pointer', textDecoration: 'underline' }}>
            다시 시도
          </button>
        </div>
      )}

      {session && !problem && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px' }}>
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
                    position: 'relative', aspectRatio: '1 / 1', minHeight: '84px', borderRadius: '14px',
                    border: grown ? (t.golden ? '2px solid #f59e0b' : '2px solid #22c55e') : '2px solid #d6c7a1',
                    background: grown ? (t.golden ? 'linear-gradient(135deg,#fef3c7,#fde68a)' : '#bbf7d0') : '#e7dcc0',
                    boxShadow: grown ? (t.golden ? '0 0 14px rgba(245,158,11,0.55)' : '0 0 10px rgba(34,197,94,0.35)') : 'none',
                    cursor: grown && !limitReached ? 'pointer' : 'default',
                    display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '4px',
                    fontFamily: EMOJI_FONT, transition: 'transform 0.1s',
                    padding: 0,
                  }}
                >
                  <span style={{ fontSize: grown ? '34px' : '26px', lineHeight: 1, opacity: grown ? 1 : 0.7 }}>
                    {grown ? (t.golden ? '🌟' : '🌿') : '🌱'}
                  </span>
                  <span style={{ fontSize: '11px', fontWeight: 700, color: grown ? '#166534' : '#7c6a3a', fontFamily: 'inherit' }}>
                    {waiting ? '…' : grown ? (limitReached ? '오늘 끝' : '뽑기!') : (Number.isFinite(left) ? fmtLeft(left) : '…')}
                  </span>
                  {p && (
                    <span style={{
                      position: 'absolute', top: '6px', right: '8px', fontSize: '14px', fontWeight: 900,
                      color: p.golden ? '#d97706' : '#16a34a', textShadow: '0 1px 0 #fff',
                    }}>
                      {p.text}
                    </span>
                  )}
                </button>
              )
            })}
          </div>

          <div style={{ marginTop: '12px', paddingTop: '12px', borderTop: '1px dashed #a7f3d0', color: '#166534', fontSize: '13px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
            <div>
              오늘 내 제초: <b>{info.today}</b> / {info.cap}회
              {grownCount > 0 && !limitReached ? <span style={{ marginLeft: 8, color: '#15803d' }}>· 지금 뽑을 수 있는 풀 {grownCount}개</span> : null}
            </div>
            <div style={{ fontSize: '12px', color: '#15803d', background: '#dcfce7', padding: '2px 8px', borderRadius: '10px', border: '1px solid #86efac' }}>
              팀 총 제초: <b>{Number(teamWeedCount || 0).toLocaleString()}</b>회
            </div>
          </div>
        </>
      )}
    </section>
  )
}
