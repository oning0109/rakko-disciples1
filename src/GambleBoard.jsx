import React, { useCallback, useEffect, useRef, useState } from 'react'
import { RefreshCw } from 'lucide-react'

// 도토리 주사위장 (가상 포인트 미니 주사위 놀이)

const FACES = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅']
const TEAM_COLORS = {
  rakko: '#E5A220', chiikawa: '#F27D9C', hachiware: '#4FA8EB', usagi: '#E8B828',
  momonga: '#9B7CF2', kurimanju: '#F08C4B', shisa: '#58B868',
}
const teamColor = (id) => TEAM_COLORS[id] || '#8F7A68'
const fmt = (n) => Number(n || 0).toLocaleString()
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const QUICK_STAKES = [10, 50, 100, 500, 1000]

const REASONS = (res, limits) => {
  switch (res?.reason) {
    case 'not_logged_in': return '로그인이 필요해요.'
    case 'no_team': return '소속된 종족이 없어요. 디스코드에서 종족 역할을 받고 채팅을 남겨 주세요!'
    case 'bad_stake': return `걸 수 있는 포인트는 ${fmt(res.min)} ~ ${fmt(res.max)}pt 사이예요.`
    case 'insufficient': return `포인트가 모자라요! (보유 ${fmt(res.points)}pt)`
    case 'daily_limit': return `오늘 즐길 수 있는 횟수(${limits?.daily_max ?? 60}판)를 모두 채웠어요.`
    case 'loss_limit': return `오늘 보호 한도(-${fmt(limits?.loss_max ?? 3000)}pt)에 닿았어요. 내일 다시 놀러 오세요!`
    case 'too_fast': return '주사위가 숨을 고르고 있어요. 천천히 굴려 주세요!'
    case 'bad_choice': return '선택을 다시 확인해 주세요.'
    case 'own_room': return '내가 차린 탁자에는 앉을 수 없어요.'
    case 'same_team': return '같은 종족끼리는 대결하지 않아요. 다른 종족 제자에게 도전해 보세요!'
    case 'room_closed': return '이미 끝났거나 접힌 대결 탁자예요.'
    case 'too_many_rooms': return `동시에 열어둘 수 있는 탁자는 ${res.max}개까지예요.`
    case 'not_owner': return '내가 연 탁자만 접을 수 있어요.'
    default: return '처리하지 못했어요. 잠시 후 다시 시도해 주세요.'
  }
}

const MODE_LABEL = {
  pve_oddeven: '홀짝 맞추기', pve_dice: '눈금 맞추기', pvp_dice: '주사위 승부', pvp_oddeven: '홀짝 승부',
}

function Dice({ value, rolling, size = 56 }) {
  return (
    <span
      className={rolling ? 'gb-dice gb-rolling' : 'gb-dice'}
      style={{ fontSize: `${size}px`, lineHeight: 1, display: 'inline-block', color: 'var(--ck-ink)' }}
    >
      {FACES[Math.max(0, Math.min(5, (value || 1) - 1))]}
    </span>
  )
}

export default function GambleBoard({ supabase, session, teamConfig = {}, isMobile, onChanged }) {
  const [state, setState] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [mode, setMode] = useState('solo')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [now, setNow] = useState(Date.now())

  const [game, setGame] = useState('oddeven')
  const [choice, setChoice] = useState('odd')
  const [stake, setStake] = useState(100)

  const [roomGame, setRoomGame] = useState('dice')
  const [roomSide, setRoomSide] = useState('odd')
  const [roomStake, setRoomStake] = useState(100)

  const [display, setDisplay] = useState(null)
  const refreshTimer = useRef(null)
  const changedTimer = useRef(null)

  const limits = state?.limits
  const me = state?.me

  const loadState = useCallback(async () => {
    const { data, error } = await supabase.rpc('gamble_get_state')
    if (error) { setLoadError(error.message); return }
    setLoadError('')
    setState(data)
  }, [supabase])

  const refreshAt = useRef(0)
  const refreshSoon = useCallback((ms = 1500) => {
    const at = Date.now() + ms
    if (refreshTimer.current && refreshAt.current <= at) return
    if (refreshTimer.current) clearTimeout(refreshTimer.current)
    refreshAt.current = at
    refreshTimer.current = setTimeout(() => { refreshTimer.current = null; loadState() }, ms)
  }, [loadState])

  const notifyChanged = useCallback(() => {
    if (!onChanged || changedTimer.current) return
    changedTimer.current = setTimeout(() => { changedTimer.current = null; onChanged() }, 10000)
  }, [onChanged])

  useEffect(() => {
    if (!session) return undefined
    loadState()
    const onVisible = () => { if (!document.hidden) loadState() }
    document.addEventListener('visibilitychange', onVisible)
    const tick = setInterval(() => setNow(Date.now()), 20000)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      clearInterval(tick)
      if (refreshTimer.current) clearTimeout(refreshTimer.current)
      if (changedTimer.current) clearTimeout(changedTimer.current)
    }
  }, [session, loadState])

  useEffect(() => {
    if (!session) return undefined
    const channel = supabase
      .channel('gamble-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'gamble_rooms' }, () => refreshSoon(1500))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'gamble_log' }, (payload) => {
        const row = payload.new
        setState((prev) => prev && ({ ...prev, recent: [row, ...(prev.recent || []).filter((l) => l.id !== row.id)].slice(0, 30) }))
        refreshSoon(15000)
      })
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [session, supabase, refreshSoon])

  const applyMyState = (patch) => setState((prev) => prev && prev.me ? ({ ...prev, me: { ...prev.me, ...patch } }) : prev)

  const play = async () => {
    if (busy || !me) return
    const s = Math.floor(Number(stake))
    if (!Number.isFinite(s) || s < 1) { setNotice('포인트를 입력해 주세요.'); return }
    setBusy(true); setNotice('')
    setDisplay({ kind: 'pve', rolling: true, rolls: game === 'oddeven' ? [1, 1] : [1], win: null })
    const spin = setInterval(() => {
      setDisplay((d) => d && d.rolling ? ({ ...d, rolls: d.rolls.map(() => 1 + Math.floor(Math.random() * 6)) }) : d)
    }, 90)
    try {
      const [{ data, error }] = await Promise.all([
        supabase.rpc('gamble_play', { p_game: game, p_choice: String(choice), p_stake: s }),
        sleep(800),
      ])
      clearInterval(spin)
      if (error || !data) { setDisplay(null); setNotice(`오류: ${error?.message || '알 수 없는 오류'}`); return }
      if (!data.ok) { setDisplay(null); setNotice(REASONS(data, limits)); return }
      setDisplay({
        kind: 'pve', rolling: false, rolls: data.rolls, win: data.win, net: data.net, teamDelta: data.team_delta,
        text: game === 'oddeven'
          ? `합계 ${data.rolls.reduce((a, b) => a + b, 0)} → ${data.rolls.reduce((a, b) => a + b, 0) % 2 === 1 ? '홀' : '짝'}`
          : `나온 주사위 눈 ${data.rolls[0]}`,
      })
      applyMyState({ points: data.points, bets_left: data.bets_left })
      notifyChanged()
      refreshSoon()
    } finally {
      clearInterval(spin)
      setBusy(false)
    }
  }

  const createRoom = async () => {
    if (busy || !me) return
    const s = Math.floor(Number(roomStake))
    if (!Number.isFinite(s) || s < 1) { setNotice('판돈을 입력해 주세요.'); return }
    setBusy(true); setNotice('')
    try {
      const { data, error } = await supabase.rpc('gamble_create_room', { p_game: roomGame, p_side: roomGame === 'oddeven' ? roomSide : null, p_stake: s })
      if (error || !data) { setNotice(`오류: ${error?.message || '알 수 없는 오류'}`); return }
      if (!data.ok) { setNotice(REASONS(data, limits)); return }
      applyMyState({ points: data.points })
      setNotice('대결 탁자를 펼쳤어요! 다른 종족 제자가 수락하면 곧바로 승부가 나요. (10분 뒤 자동 반환)')
      refreshSoon()
    } finally { setBusy(false) }
  }

  const cancelRoom = async (room) => {
    if (busy) return
    setBusy(true); setNotice('')
    try {
      const { data, error } = await supabase.rpc('gamble_cancel_room', { p_room_id: room.id })
      if (error || !data) { setNotice(`오류: ${error?.message || '알 수 없는 오류'}`); return }
      if (!data.ok) { setNotice(REASONS(data, limits)); refreshSoon(); return }
      applyMyState({ points: data.points })
      setNotice('탁자를 접고 포인트를 돌려받았어요.')
      refreshSoon()
    } finally { setBusy(false) }
  }

  const acceptRoom = async (room) => {
    if (busy || !me) return
    setBusy(true); setNotice('')
    setDisplay({ kind: 'pvp', rolling: true, rolls: [1, 1], theirRolls: [1, 1], win: null, game: room.game })
    const spin = setInterval(() => {
      setDisplay((d) => d && d.rolling ? ({
        ...d, rolls: [1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)],
        theirRolls: [1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)],
      }) : d)
    }, 90)
    try {
      const [{ data, error }] = await Promise.all([supabase.rpc('gamble_accept_room', { p_room_id: room.id }), sleep(900)])
      clearInterval(spin)
      if (error || !data) { setDisplay(null); setNotice(`오류: ${error?.message || '알 수 없는 오류'}`); return }
      if (!data.ok) { setDisplay(null); setNotice(REASONS(data, limits)); refreshSoon(); return }
      const theirSum = (data.their_roll || []).reduce((a, b) => a + b, 0)
      setDisplay({
        kind: 'pvp', rolling: false, game: data.game, rolls: data.my_roll || [], theirRolls: data.their_roll || [],
        win: data.win, net: data.net, creatorName: data.creator_name,
        text: data.game === 'dice'
          ? `${data.creator_name}: ${theirSum} vs 나: ${(data.my_roll || []).reduce((a, b) => a + b, 0)}`
          : `${data.creator_name} 주사위 합 ${theirSum} → ${theirSum % 2 === 1 ? '홀' : '짝'} (방장 선택: ${data.creator_side === 'odd' ? '홀' : '짝'})`,
      })
      applyMyState({ points: data.points })
      notifyChanged()
      refreshSoon()
    } finally { clearInterval(spin); setBusy(false) }
  }

  const pillStyle = (active, bg = '#FFE79B') => ({
    padding: '8px 13px',
    borderRadius: '14px',
    fontSize: '13px',
    fontWeight: 800,
    cursor: 'pointer',
    whiteSpace: 'nowrap',
    border: '2px solid var(--ck-ink)',
    background: active ? bg : '#FFFFFF',
    color: active ? 'var(--ck-ink)' : 'var(--ck-ink-soft)',
    boxShadow: active ? '0 2px 0 var(--ck-ink)' : 'none',
  })

  const stakeField = (value, setValue) => (
    <div>
      <input
        type="number"
        inputMode="numeric"
        min={limits?.stake_min ?? 10}
        max={limits?.stake_max ?? 1000}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        className="ck-input"
      />
      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '7px' }}>
        {QUICK_STAKES.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => setValue(q)}
            className="ck-badge"
            style={{
              padding: '5px 11px', fontSize: '12px', cursor: 'pointer',
              background: Number(value) === q ? '#FFE79B' : '#FFFFFF'
            }}
          >
            {fmt(q)}
          </button>
        ))}
        {me && (
          <button
            type="button"
            onClick={() => setValue(Math.max(limits?.stake_min ?? 10, Math.min(limits?.stake_max ?? 1000, me.points)))}
            className="ck-badge"
            style={{ padding: '5px 11px', fontSize: '12px', cursor: 'pointer', background: '#FFD9E2', color: '#9E2A3B' }}
          >
            최대치
          </button>
        )}
      </div>
    </div>
  )

  const resultCard = display && (
    <div
      className="ck-subcard-white ck-pop"
      style={{
        marginTop: '12px',
        textAlign: 'center',
        background: display.rolling ? '#FFFEFA' : display.win ? '#EDF9E6' : '#FFF0F3',
      }}
    >
      {display.kind === 'pvp' && (
        <div style={{ fontSize: '12px', color: 'var(--ck-ink-soft)', fontWeight: 800, marginBottom: '4px' }}>
          {display.rolling ? '데구르르 굴러가는 중…' : `${display.creatorName} 제자와의 한판 승부`}
        </div>
      )}
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: isMobile ? '12px' : '22px', flexWrap: 'wrap' }}>
        {display.kind === 'pvp' && (
          <div>
            <div style={{ fontSize: '11px', fontWeight: 800, color: 'var(--ck-ink-soft)' }}>상대</div>
            {(display.theirRolls || []).map((v, i) => <Dice key={`t${i}`} value={v} rolling={display.rolling} size={isMobile ? 46 : 56} />)}
          </div>
        )}
        <div>
          {display.kind === 'pvp' && <div style={{ fontSize: '11px', fontWeight: 800, color: 'var(--ck-ink-soft)' }}>나</div>}
          {(display.rolls || []).map((v, i) => <Dice key={`m${i}`} value={v} rolling={display.rolling} size={isMobile ? 46 : 56} />)}
        </div>
      </div>
      {!display.rolling && (
        <>
          <div style={{ fontSize: '12.5px', color: 'var(--ck-ink-soft)', fontWeight: 700, marginTop: '4px' }}>{display.text}</div>
          <div className="ck-title" style={{ fontSize: '21px', marginTop: '4px', color: display.win ? '#2F6B25' : '#9E2A3B' }}>
            {display.win ? `야호! +${fmt(display.net)}pt 획득` : `아차… ${fmt(display.net)}pt`}
          </div>
          {display.teamDelta !== undefined && display.teamDelta !== 0 && (
            <div style={{ fontSize: '11.5px', color: 'var(--ck-ink-soft)', fontWeight: 700 }}>
              우리 종족 점수 {display.teamDelta > 0 ? '+' : ''}{fmt(display.teamDelta)} 반영
            </div>
          )}
        </>
      )}
    </div>
  )

  const minutesLeft = (epoch) => Math.max(0, Math.ceil((epoch * 1000 - now) / 60000))

  return (
    <section className="card" style={{ background: '#FFF7EA' }}>
      <style>{`
        @keyframes gbRoll { 0% { transform: rotate(0deg) translateY(0); } 25% { transform: rotate(90deg) translateY(-8px); } 50% { transform: rotate(180deg) translateY(0); } 75% { transform: rotate(270deg) translateY(-8px); } 100% { transform: rotate(360deg) translateY(0); } }
        .gb-rolling { animation: gbRoll 0.35s linear infinite; }
        .gb-dice { margin: 0 3px; }
      `}</style>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <div>
          <h2 className="ck-title" style={{ margin: '0 0 2px 0', fontSize: '19px' }}>도토리 주사위장</h2>
          <p style={{ margin: 0, fontSize: '12px', color: 'var(--ck-ink-soft)', fontWeight: 700 }}>
            사이트 수련 포인트로 가볍게 즐기는 주사위 놀이예요. 손익의 절반은 우리 종족 점수에도 반영돼요!
          </p>
        </div>
        <button type="button" onClick={loadState} className="ck-btn ck-btn-white" style={{ padding: '6px 11px', fontSize: '12px' }}>
          <RefreshCw size={13} /> 새로고침
        </button>
      </div>

      {!session ? (
        <div className="ck-subcard-white" style={{ marginTop: '12px', textAlign: 'center', padding: '22px', fontSize: '13.5px', fontWeight: 800 }}>
          디스코드로 입장하면 주사위를 굴려볼 수 있어요!
        </div>
      ) : (
        <>
          {loadError && <div className="ck-subcard" style={{ marginTop: '10px', background: '#FFE4E8', fontSize: '12px', color: '#9E2A3B', fontWeight: 800 }}>불러오지 못했어요: {loadError}</div>}

          {me ? (
            <div className="ck-subcard-white" style={{ marginTop: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', background: '#FFFDF5' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span className="ck-title" style={{ fontSize: '17px', color: '#B45309' }}>보유 {fmt(me.points)} pt</span>
                <span className="ck-badge" style={{ background: '#FFF3C4' }}>
                  {teamConfig[me.team_id]?.name || me.team_id}족
                </span>
              </div>
              <div style={{ fontSize: '12px', color: 'var(--ck-ink-soft)', fontWeight: 700 }}>
                오늘 손익 <b style={{ color: me.net_today >= 0 ? '#2F6B25' : '#9E2A3B' }}>{me.net_today >= 0 ? '+' : ''}{fmt(me.net_today)}</b>
                {' · '}남은 횟수 <b>{me.bets_left}</b>{' · '}보호 한도 <b>{fmt(me.loss_left)}</b>
              </div>
            </div>
          ) : state && (
            <div className="ck-subcard-white" style={{ marginTop: '12px', fontSize: '13px', fontWeight: 700, color: 'var(--ck-ink-soft)' }}>
              소속 종족이 정해지면 참여할 수 있어요! 디스코드에서 종족 역할을 받고 채팅을 남겨 주세요.
            </div>
          )}

          <div style={{ display: 'flex', gap: '8px', marginTop: '12px' }}>
            <button type="button" onClick={() => { setMode('solo'); setNotice('') }} style={{ ...pillStyle(mode === 'solo', '#FFE79B'), flex: 1 }}>
              혼자 굴리기
            </button>
            <button type="button" onClick={() => { setMode('pvp'); setNotice('') }} style={{ ...pillStyle(mode === 'pvp', '#FFD6E0'), flex: 1 }}>
              다른 종족과 대결
            </button>
          </div>

          {mode === 'solo' && (
            <div className="ck-subcard-white" style={{ marginTop: '12px' }}>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' }}>
                <button type="button" onClick={() => { setGame('oddeven'); setChoice('odd') }} style={pillStyle(game === 'oddeven', '#FFE79B')}>
                  홀짝 맞추기 (×{limits?.mult_oddeven ?? 1.9})
                </button>
                <button type="button" onClick={() => { setGame('dice'); setChoice('1') }} style={pillStyle(game === 'dice', '#FFE79B')}>
                  눈금 맞추기 (×{limits?.mult_dice ?? 5.7})
                </button>
              </div>
              <div style={{ fontSize: '12px', color: 'var(--ck-ink-soft)', fontWeight: 700, marginBottom: '8px' }}>
                {game === 'oddeven' ? '주사위 두 개를 굴려 합이 홀수일지 짝수일지 골라 보세요!' : '주사위 한 개의 눈금(1~6)을 정확히 맞히면 크게 돌려받아요!'}
              </div>

              {game === 'oddeven' ? (
                <div style={{ display: 'flex', gap: '8px', marginBottom: '12px' }}>
                  <button type="button" onClick={() => setChoice('odd')} style={{ ...pillStyle(choice === 'odd', '#DCF0FF'), flex: 1 }}>홀수</button>
                  <button type="button" onClick={() => setChoice('even')} style={{ ...pillStyle(choice === 'even', '#FFD6E0'), flex: 1 }}>짝수</button>
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: '6px', marginBottom: '12px' }}>
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <button key={n} type="button" onClick={() => setChoice(String(n))} style={{ ...pillStyle(choice === String(n), '#DCF0FF'), padding: '6px 0', fontSize: '24px', lineHeight: 1 }}>
                      {FACES[n - 1]}
                    </button>
                  ))}
                </div>
              )}

              <div className="ck-title" style={{ fontSize: '13.5px', marginBottom: '5px' }}>걸어볼 포인트 (pt)</div>
              {stakeField(stake, setStake)}
              <div style={{ fontSize: '12px', color: 'var(--ck-ink-soft)', fontWeight: 700, margin: '7px 0 12px' }}>
                맞히면 <b>{fmt(Math.floor((Number(stake) || 0) * (game === 'oddeven' ? (limits?.mult_oddeven ?? 1.9) : (limits?.mult_dice ?? 5.7))))}pt</b>를 받아요!
              </div>
              <button type="button" onClick={play} disabled={busy || !me} className="ck-btn" style={{ width: '100%', padding: '12px', fontSize: '15px' }}>
                {busy ? '데구르르 굴리는 중…' : '주사위 굴리기!'}
              </button>
            </div>
          )}

          {mode === 'pvp' && (
            <>
              <div className="ck-subcard-white" style={{ marginTop: '12px' }}>
                <div className="ck-title" style={{ fontSize: '15px', marginBottom: '8px' }}>새 대결 탁자 펼치기</div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' }}>
                  <button type="button" onClick={() => setRoomGame('dice')} style={pillStyle(roomGame === 'dice', '#FFD6E0')}>높은 눈금 승부</button>
                  <button type="button" onClick={() => setRoomGame('oddeven')} style={pillStyle(roomGame === 'oddeven', '#FFD6E0')}>홀짝 대결</button>
                </div>
                {roomGame === 'oddeven' && (
                  <div style={{ display: 'flex', gap: '8px', marginBottom: '10px', alignItems: 'center' }}>
                    <span style={{ fontSize: '12px', fontWeight: 800, color: 'var(--ck-ink-soft)' }}>내 선택</span>
                    <button type="button" onClick={() => setRoomSide('odd')} style={{ ...pillStyle(roomSide === 'odd', '#DCF0FF'), flex: 1 }}>홀수</button>
                    <button type="button" onClick={() => setRoomSide('even')} style={{ ...pillStyle(roomSide === 'even', '#FFD6E0'), flex: 1 }}>짝수</button>
                  </div>
                )}
                <div className="ck-title" style={{ fontSize: '13.5px', marginBottom: '5px' }}>판돈 포인트 (pt)</div>
                {stakeField(roomStake, setRoomStake)}
                <div style={{ fontSize: '11.5px', color: 'var(--ck-ink-soft)', fontWeight: 700, margin: '7px 0 12px', lineHeight: 1.5 }}>
                  다른 종족 제자가 수락하면 곧장 승부가 나고, 이긴 쪽이 판돈 합계의 95%를 가져가요. 10분 동안 상대가 없으면 자동 반환돼요!
                </div>
                <button type="button" onClick={createRoom} disabled={busy || !me} className="ck-btn ck-btn-pink" style={{ width: '100%', padding: '11px', fontSize: '14.5px' }}>
                  대결 탁자 열기
                </button>
              </div>

              <div className="ck-subcard-white" style={{ marginTop: '12px' }}>
                <div className="ck-title" style={{ fontSize: '15px', marginBottom: '8px' }}>기다리는 대결 탁자 ({state?.rooms?.length || 0})</div>
                {(state?.rooms || []).length === 0 ? (
                  <div style={{ fontSize: '12.5px', color: 'var(--ck-ink-faint)', fontWeight: 700 }}>열려 있는 탁자가 없어요. 먼저 승부를 걸어 보세요!</div>
                ) : state.rooms.map((r) => {
                  const mine = me && r.creator_id === me.user_id
                  const sameTeam = me && r.creator_team === me.team_id
                  const afford = me && me.points >= r.stake
                  const canAccept = me && !mine && !sameTeam && afford && !busy
                  return (
                    <div key={r.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', padding: '9px 0', borderTop: '1.5px dashed var(--ck-line)' }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: '13.5px', fontWeight: 800 }}>
                          <span style={{ color: teamColor(r.creator_team) }}>{r.creator_name}</span>
                          <span style={{ fontSize: '11.5px', color: 'var(--ck-ink-soft)', marginLeft: '6px' }}>{teamConfig[r.creator_team]?.name || r.creator_team}족</span>
                        </div>
                        <div style={{ fontSize: '11.5px', color: 'var(--ck-ink-soft)', fontWeight: 700 }}>
                          {r.game === 'dice' ? '높은 눈금 승부' : `홀짝 대결 (방장: ${r.creator_side === 'odd' ? '홀' : '짝'})`}
                          {' · '}<b>{fmt(r.stake)}pt</b>{' · '}{minutesLeft(r.expires_at)}분 남음
                        </div>
                      </div>
                      {mine ? (
                        <button type="button" onClick={() => cancelRoom(r)} disabled={busy} className="ck-btn ck-btn-white" style={{ padding: '6px 11px', fontSize: '12px' }}>
                          접기(반환)
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => acceptRoom(r)}
                          disabled={!canAccept}
                          className="ck-btn ck-btn-pink"
                          style={{ padding: '6px 13px', fontSize: '12px' }}
                        >
                          {sameTeam ? '같은 종족' : !afford ? '포인트 부족' : '승부 수락!'}
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
            </>
          )}

          {notice && (
            <div style={{ marginTop: '10px', padding: '9px 12px', borderRadius: '12px', background: '#FFF8E2', border: '1.5px solid var(--ck-ink)', fontSize: '12.5px', fontWeight: 800 }}>
              {notice}
            </div>
          )}
          {resultCard}

          {state && (
            <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: '10px', marginTop: '12px' }}>
              <div className="ck-subcard-white">
                <div className="ck-title" style={{ fontSize: '14px', marginBottom: '8px' }}>오늘의 행운아 & 눈물상</div>
                {(state.top_winners || []).length === 0 && (state.top_losers || []).length === 0 ? (
                  <div style={{ fontSize: '12px', color: 'var(--ck-ink-faint)', fontWeight: 700 }}>아직 오늘 기록이 없어요.</div>
                ) : (
                  <>
                    {(state.top_winners || []).map((p, i) => (
                      <div key={`w${i}`} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12.5px', marginBottom: '4px', fontWeight: 800 }}>
                        <span>행운 {i + 1}위 · {p.username}</span>
                        <b style={{ color: '#2F6B25' }}>+{fmt(p.net)}</b>
                      </div>
                    ))}
                    {(state.top_losers || []).length > 0 && <div style={{ borderTop: '1.5px dashed var(--ck-line)', margin: '6px 0' }} />}
                    {(state.top_losers || []).map((p, i) => (
                      <div key={`l${i}`} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12.5px', marginBottom: '4px', fontWeight: 800 }}>
                        <span>아쉬움 {i + 1}위 · {p.username}</span>
                        <b style={{ color: '#9E2A3B' }}>{fmt(p.net)}</b>
                      </div>
                    ))}
                  </>
                )}
              </div>

              <div className="ck-subcard-white">
                <div className="ck-title" style={{ fontSize: '14px', marginBottom: '8px' }}>실시간 주사위 소식</div>
                {(state.recent || []).length === 0 ? (
                  <div style={{ fontSize: '12px', color: 'var(--ck-ink-faint)', fontWeight: 700 }}>아직 굴러간 주사위가 없어요.</div>
                ) : (
                  <div style={{ maxHeight: '170px', overflowY: 'auto' }}>
                    {state.recent.map((l) => {
                      const pvp = String(l.mode).startsWith('pvp')
                      return (
                        <div key={l.id} style={{ fontSize: '11.5px', marginBottom: '5px', lineHeight: 1.45, fontWeight: 700 }}>
                          {pvp ? (
                            <>
                              <b style={{ color: teamColor(l.detail?.creator_team) }}>{l.detail?.creator}</b> vs{' '}
                              <b style={{ color: teamColor(l.detail?.opponent_team) }}>{l.detail?.opponent}</b>
                              {' → '}<b>{l.detail?.winner}</b> 승리 <b style={{ color: '#2F6B25' }}>+{fmt(l.net)}</b> ({MODE_LABEL[l.mode]})
                            </>
                          ) : (
                            <>
                              <b style={{ color: teamColor(l.team_id) }}>{l.username}</b> · {MODE_LABEL[l.mode] || l.mode}{' '}
                              <b style={{ color: l.net >= 0 ? '#2F6B25' : '#9E2A3B' }}>{l.net >= 0 ? '+' : ''}{fmt(l.net)}</b>
                            </>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          <p style={{ margin: '11px 2px 0', fontSize: '11.5px', color: 'var(--ck-ink-soft)', fontWeight: 700 }}>
            한 판 최대 {fmt(limits?.stake_max ?? 1000)}pt · 하루 {limits?.daily_max ?? 60}판 · 일일 손실 보호 한도 {fmt(limits?.loss_max ?? 3000)}pt까지만 열려 있어요.
          </p>
        </>
      )}
    </section>
  )
}
