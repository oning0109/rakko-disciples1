import React, { useCallback, useEffect, useRef, useState } from 'react'
import Sprite from './Sprite'
import { SPRITES } from './spriteData'
import { Bar, CardFace, Chip, DG_STYLES, DeathBurst, EMOJI_FONT, SFX, heroSheetOf, intentView, themeOf } from './DungeonRun'

// 🤝 던전 파티 (협동, 최대 4명)
// - 전투 계산은 전부 서버(site_party_* 함수)가 합니다. 화면은 2초마다 서버 상태를 받아 그리고,
//   "카드 선택 / 턴 종료 / 보상 선택"만 보냅니다.
// - 다른 사람이 낸 카드의 피해/회복 숫자는 "이전 상태와 새 상태를 비교"해서 보여줍니다.

const TEAM_NAME = { rakko: '랏코', chiikawa: '치이카와', hachiware: '하치와레', usagi: '우사기', momonga: '모몽가', kurimanju: '카니', shisa: '시사', anoko: '아노코' }

const partyReason = (r) => {
  switch (r) {
    case 'not_logged_in': return '로그인이 필요해요.'
    case 'no_profile': return '프로필을 찾을 수 없어요. 디스코드로 로그인한 뒤 채팅을 한 번 남겨주세요.'
    case 'no_team': return '종족이 정해진 사람만 종족 방을 만들 수 있어요.'
    case 'room_not_found': return '그 코드의 방을 찾을 수 없어요.'
    case 'room_full': return '방이 가득 찼어요. (최대 4명)'
    case 'already_started': return '이미 시작한 방이에요.'
    case 'team_only': return '이 방은 같은 종족만 들어올 수 있어요.'
    case 'not_host': return '방장만 시작할 수 있어요.'
    case 'no_room': return '들어가 있는 방이 없어요.'
    case 'no_energy': return '에너지가 부족해요.'
    case 'cannot_act': return '지금은 할 수 없어요.'
    case 'not_in_fight': return '지금은 전투 중이 아니에요.'
    case 'not_in_reward': return '지금은 보상을 고를 때가 아니에요.'
    case 'busy': return '지금 방이 너무 많아요. 잠시 후 다시 시도해 주세요.'
    default: return '처리하지 못했어요. 잠시 후 다시 시도해 주세요.'
  }
}

const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms))

export default function DungeonParty({ supabase, session, teamId }) {
  const [room, setRoom] = useState(null)          // 서버가 준 방 상태 (없으면 null)
  const [rooms, setRooms] = useState([])          // 들어갈 수 있는 방 목록
  const [loading, setLoading] = useState(true)
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [codeInput, setCodeInput] = useState('')
  const [floaters, setFloaters] = useState([])
  const [pfx, setPfx] = useState({})              // 사람별 잠깐 연출: hurt | attack
  const [enemyFx, setEnemyFx] = useState('')
  const [dying, setDying] = useState(false)       // 적이 쓰러지는 연출 중
  const [stageFx, setStageFx] = useState('')
  const [banner, setBanner] = useState(null)
  const [showLog, setShowLog] = useState(false)
  const [, setClock] = useState(0)
  const [revealedKey, setRevealedKey] = useState('')
  const [muted, setMuted] = useState(() => { try { return localStorage.getItem('dg_mute') === '1' } catch (e) { return false } })

  const busyRef = useRef(false)
  const roomRef = useRef(null)
  const verRef = useRef(null)
  const deadlineAt = useRef(null)
  const holdRef = useRef(false)                  // 처치 연출 동안 새 상태를 잠시 붙잡아 둠
  const pendingRef = useRef(null)
  const mutedRef = useRef(muted)
  const floaterId = useRef(0)
  const timers = useRef([])
  const noticeTimer = useRef(null)
  useEffect(() => { mutedRef.current = muted }, [muted])
  useEffect(() => () => { timers.current.forEach(clearTimeout); clearTimeout(noticeTimer.current) }, [])

  const sfx = (n) => { if (!mutedRef.current && SFX[n]) SFX[n]() }
  const later = (ms, f) => { timers.current.push(setTimeout(f, ms)) }
  const toggleMute = () => {
    const next = !mutedRef.current
    setMuted(next)
    try { localStorage.setItem('dg_mute', next ? '1' : '0') } catch (e) { /* 저장 못 해도 괜찮아요 */ }
  }
  const say = (msg) => {
    setNotice(msg)
    clearTimeout(noticeTimer.current)
    noticeTimer.current = setTimeout(() => setNotice(''), 3000)
  }

  // ───── 연출 ─────
  const spawn = (side, text, kind) => {
    const id = ++floaterId.current
    setFloaters((l) => [...l, { id, side, text, kind, x: Math.round(Math.random() * 30 - 15) }])
    later(1000, () => setFloaters((l) => l.filter((f) => f.id !== id)))
  }
  const flash = (uid, v, ms = 450) => {
    setPfx((m) => ({ ...m, [uid]: v }))
    later(ms, () => setPfx((m) => { const n = { ...m }; delete n[uid]; return n }))
  }

  // 이전 상태와 새 상태를 비교해서 "무슨 일이 있었는지" 보여줘요
  const diffFx = (prev, next) => {
    const sameFloor = prev.floor === next.floor
    const pe = prev.enemy
    const ne = next.enemy
    if (pe && ne && sameFloor) {
      const dmg = pe.hp - ne.hp
      if (dmg > 0) { spawn('enemy', `-${dmg}`, 'dmg'); setEnemyFx('hit'); later(380, () => setEnemyFx('')); sfx('atk') }
      else if (pe.block > ne.block) { spawn('enemy', `막힘 ${pe.block - ne.block}`, 'block'); sfx('block') }
      if (ne.block > pe.block && next.turn > prev.turn) spawn('enemy', `+${ne.block - pe.block} 🛡️`, 'block')
      if (ne.vuln > pe.vuln) spawn('enemy', '💢 취약', 'buff')
      if (ne.str > pe.str && next.turn > prev.turn) spawn('enemy', `💪 +${ne.str - pe.str}`, 'buff')
      if (next.turn > prev.turn && pe.intent?.t === 'atk') { setEnemyFx('lunge'); later(320, () => setEnemyFx('')) }
    }
    ;(next.players || []).forEach((np) => {
      const pp = (prev.players || []).find((x) => x.user_id === np.user_id)
      if (!pp) return
      const dh = np.hp - pp.hp
      if (dh < 0) {
        spawn(np.user_id, `${dh}`, 'dmg'); flash(np.user_id, 'hurt')
        if (np.is_me) { setStageFx('hurt'); later(450, () => setStageFx('')); sfx('hurt') }
      } else if (dh > 0) {
        spawn(np.user_id, `+${dh}`, 'heal')
        if (np.is_me) sfx('heal')
      }
      if (np.block > pp.block && sameFloor && next.turn === prev.turn) spawn(np.user_id, `+${np.block - pp.block} 🛡️`, 'block')
      if (np.str > pp.str && sameFloor) spawn(np.user_id, `💪 +${np.str - pp.str}`, 'buff')
    })
    if (next.status === 'dead' && prev.status !== 'dead') later(500, () => sfx('lose'))
  }

  const setDeadline = (sec) => { deadlineAt.current = sec == null ? null : Date.now() + sec * 1000 }

  const applyView = (next) => {
    if (holdRef.current) { pendingRef.current = next; return }
    const prev = roomRef.current
    const killed = prev && prev.code === next.code && prev.status === 'fight' && prev.enemy && prev.enemy.hp > 0
      && ['reward', 'won'].includes(next.status) && next.floor === prev.floor && next.enemy
    if (killed) {
      // 보상 화면으로 넘어가기 전에, 적이 쓰러지는 모습을 잠깐 보여줘요 (내가 잡았든 다른 사람이 잡았든)
      holdRef.current = true; setDying(true)
      verRef.current = next.ver; setDeadline(null)
      const hold = { ...next, status: 'fight', enemy: { ...next.enemy, hp: 0 }, my: { ...next.my, hand: prev.my?.hand || [] } }
      roomRef.current = hold
      setRoom(hold)
      diffFx(prev, hold)
      later(430, () => { if (roomRef.current === hold) { setEnemyFx('dead'); sfx('kill') } })
      later(1600, () => {
        holdRef.current = false; setDying(false); setEnemyFx('')
        if (roomRef.current !== hold) return           // 그 사이에 방을 나갔다면 되살리지 않음
        const n = pendingRef.current || next
        pendingRef.current = null
        roomRef.current = n; verRef.current = n.ver; setDeadline(n.deadline_in); setRoom(n)
        later(250, () => sfx(n.status === 'won' ? 'win' : 'clear'))
      })
      return
    }
    roomRef.current = next
    verRef.current = next.ver
    setDeadline(next.deadline_in)
    setRoom(next)
    if (prev && prev.code === next.code) diffFx(prev, next)
  }

  const applyNone = (data) => {
    holdRef.current = false; pendingRef.current = null; setDying(false); setEnemyFx('')
    roomRef.current = null; verRef.current = null; deadlineAt.current = null
    setRoom(null)
    setRooms(data?.rooms || [])
  }

  const refresh = useCallback(async (first) => {
    if (!session) { setLoading(false); return }
    const { data, error } = await supabase.rpc('site_party_state', { p_ver: first ? null : verRef.current })
    if (first) setLoading(false)
    if (error || !data) { if (first) setProblem('error'); return }
    if (data.ok === false) { setProblem(data.reason || 'error'); return }
    setProblem('')
    if (data.unchanged) { setDeadline(data.deadline_in); return }
    if (data.status === 'none') { applyNone(data); return }
    applyView(data)
  }, [supabase, session?.user?.id])

  useEffect(() => { refresh(true) }, [refresh])

  // 서버 상태 받아오기: 방 안에서는 2초, 방 목록에서는 6초마다 (탭이 가려지면 멈춤)
  const active = room && ['lobby', 'fight', 'reward'].includes(room.status)
  useEffect(() => {
    if (!session) return undefined
    const tick = () => { if (!document.hidden && !busyRef.current) refresh(false) }
    const id = setInterval(tick, active ? 2000 : room ? 5000 : 6000)
    const vis = () => { if (!document.hidden) tick() }
    document.addEventListener('visibilitychange', vis)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', vis) }
  }, [session?.user?.id, active, !!room, refresh])

  // 남은 시간 표시용 시계
  useEffect(() => {
    if (!active) return undefined
    const id = setInterval(() => setClock((c) => c + 1), 500)
    return () => clearInterval(id)
  }, [active])

  const secsLeft = deadlineAt.current == null ? null : Math.max(0, Math.ceil((deadlineAt.current - Date.now()) / 1000))

  // 카드 뒤집기: 새 턴마다 뒷면에서 시작
  const revealKey = room ? `${room.status}-${room.floor}-${room.turn}` : ''
  const revealed = revealKey !== '' && revealedKey === revealKey
  useEffect(() => {
    if (!revealKey) return undefined
    const id = setTimeout(() => { setRevealedKey(revealKey); sfx('flip') }, 250)
    return () => clearTimeout(id)
  }, [revealKey])

  // 새 층 알림
  useEffect(() => {
    if (!room || room.status !== 'fight' || !room.enemy || room.turn > 1) return undefined
    const boss = room.floor === 5 || room.floor === 10
    setBanner({ k: `f${room.floor}-${Date.now()}`, title: boss ? `BOSS · ${room.enemy.name}` : `${room.floor}층`, sub: boss ? `${room.floor}층` : room.enemy.name, boss })
    const id = setTimeout(() => setBanner(null), 1500)
    return () => clearTimeout(id)
  }, [room?.floor, room?.status])

  // ───── 서버에 보내기 ─────
  const call = async (fn, args, opts = {}) => {
    if (busyRef.current) return null
    busyRef.current = true
    setBusy(true)
    try {
      const { data, error } = await supabase.rpc(fn, args)
      if (error || !data) { say('처리 중 오류가 발생했어요: ' + (error?.message || '알 수 없는 오류')); await refresh(true); return null }
      if (data.ok === false && data.reason) say(partyReason(data.reason))
      if (data.status === 'none') { applyNone(data); if (fn === 'site_party_leave') await refresh(true); return data }
      if (data.status) {
        const before = roomRef.current
        applyView(data)
        if (opts.attackFx && before?.enemy && data.enemy && data.enemy.hp < before.enemy.hp) flash(data.me, 'attack')
      }
      return data
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const createRoom = (mode) => call('site_party_create', { p_mode: mode })
  const joinRoom = (code) => call('site_party_join', { p_code: code })
  const startRoom = () => call('site_party_start')
  const leaveRoom = async () => {
    if (room && ['fight', 'reward'].includes(room.status) && !window.confirm('파티를 떠날까요? 다시 돌아올 수 없어요.')) return
    await call('site_party_leave')
    setRoom(null); roomRef.current = null; verRef.current = null
    await refresh(true)
  }
  const playCard = (i) => call('site_party_play', { p_index: i }, { attackFx: true })
  const endTurn = async () => {
    const r = await call('site_party_end_turn')
    if (r?.status === 'fight') await sleepMs(0)
  }
  const pickReward = (i) => { if (i >= 0) sfx('heal'); call('site_party_reward', { p_choice: i }) }
  const copyCode = async () => {
    try { await navigator.clipboard.writeText(room.code); say('코드를 복사했어요.') } catch (e) { say(`코드: ${room.code}`) }
  }

  // ───── 화면 틀 ─────
  const shell = (children, dark = false) => (
    <section className="card" style={{
      background: dark ? 'linear-gradient(#0f172a, #111827)' : '#f8fafc',
      borderColor: dark ? '#1e293b' : '#cbd5e1', marginBottom: '16px',
    }}>
      <style>{DG_STYLES}</style>
      <div style={{ marginBottom: '10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
        <h2 style={{ margin: 0, fontSize: '16px', color: dark ? '#f1f5f9' : '#1e293b' }}>🤝 던전 (파티)</h2>
        <Chip bg="#fef3c7" color="#b45309">베타</Chip>
      </div>
      {notice && (
        <div style={{ margin: '0 0 10px', padding: '8px 10px', borderRadius: '10px', background: '#fef3c7', color: '#92400e', fontSize: '13px', fontWeight: 700 }}>{notice}</div>
      )}
      {children}
    </section>
  )

  const btn = (bg, color, extra = {}) => ({ background: bg, color, border: 'none', padding: '11px 16px', borderRadius: '12px', fontWeight: 800, fontSize: '14px', cursor: 'pointer', ...extra })

  if (!session) return shell(<div style={{ padding: '16px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>로그인하면 파티에 참여할 수 있어요.</div>)
  if (loading && !room) return shell(<div style={{ padding: '16px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>불러오는 중…</div>)
  if (problem && !room) {
    return shell(
      <div style={{ padding: '14px', textAlign: 'center', color: '#991b1b', fontSize: '13px', background: '#fee2e2', borderRadius: '10px' }}>
        {problem === 'error' ? '파티 정보를 불러오지 못했어요.' : partyReason(problem)}{' '}
        <button type="button" onClick={() => refresh(true)} style={{ border: 'none', background: 'none', color: '#991b1b', fontWeight: 800, cursor: 'pointer', textDecoration: 'underline' }}>다시 시도</button>
      </div>
    )
  }

  // ───── 방 없음: 만들기 / 코드 입장 / 목록 ─────
  if (!room) {
    return shell(
      <>
        <p style={{ margin: '0 0 12px', color: '#64748b', fontSize: '13px', lineHeight: 1.6 }}>
          친구와 함께 같은 적을 상대해요. 모두 카드를 내고 <b>턴 종료</b>를 누르면 적이 행동해요. 같은 종족끼리 모이면 시너지 보너스가 있어요.
        </p>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '14px' }}>
          <button type="button" disabled={busy} onClick={() => createRoom('free')} style={btn('#1e293b', '#fff', { flex: 1, minWidth: '140px' })}>🚪 방 만들기 (누구나)</button>
          <button type="button" disabled={busy || !teamId} onClick={() => createRoom('team')} style={btn('#fff', '#1e293b', { flex: 1, minWidth: '140px', border: '2px solid #1e293b', opacity: teamId ? 1 : 0.5 })}>
            🏷️ 방 만들기 (우리 종족만)
          </button>
        </div>
        <form
          onSubmit={(e) => { e.preventDefault(); if (codeInput.trim()) joinRoom(codeInput.trim()) }}
          style={{ display: 'flex', gap: '8px', marginBottom: '14px' }}
        >
          <input
            value={codeInput} onChange={(e) => setCodeInput(e.target.value.toUpperCase().slice(0, 4))}
            placeholder="방 코드 4글자" maxLength={4} autoCapitalize="characters"
            style={{ flex: 1, minWidth: 0, padding: '10px 12px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '15px', fontWeight: 800, letterSpacing: '4px', textAlign: 'center' }}
          />
          <button type="submit" disabled={busy || codeInput.trim().length < 4} style={btn('#2563eb', '#fff', { opacity: codeInput.trim().length < 4 ? 0.5 : 1 })}>입장</button>
        </form>
        <div style={{ fontWeight: 800, fontSize: '13px', color: '#334155', marginBottom: '6px' }}>열려 있는 방</div>
        {rooms.length === 0 ? (
          <div style={{ padding: '14px', textAlign: 'center', color: '#94a3b8', fontSize: '13px', background: '#fff', border: '1px dashed #cbd5e1', borderRadius: '10px' }}>
            지금 열려 있는 방이 없어요. 직접 만들어 보세요!
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {rooms.map((r) => (
              <div key={r.code} style={{ display: 'flex', alignItems: 'center', gap: '10px', background: '#fff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '10px 12px' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 800, fontSize: '14px', color: '#0f172a' }}>{r.host_name}의 방</div>
                  <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                    {r.count} / {r.max}명 · {r.mode === 'team' ? `🏷️ ${TEAM_NAME[r.team_id] || r.team_id} 전용` : '누구나'}
                  </div>
                </div>
                <button type="button" disabled={busy} onClick={() => joinRoom(r.code)} style={btn('#2563eb', '#fff', { padding: '8px 14px' })}>입장</button>
              </div>
            ))}
          </div>
        )}
      </>
    )
  }

  const players = room.players || []
  const me = players.find((p) => p.is_me)
  const isHost = !!me?.is_host
  const th = themeOf(room.floor)

  // ───── 대기실 ─────
  if (room.status === 'lobby') {
    const slots = Array.from({ length: room.max_players || 4 }, (_, i) => players[i] || null)
    return shell(
      <>
        <div style={{ textAlign: 'center', marginBottom: '12px' }}>
          <div style={{ fontSize: '12px', color: '#64748b' }}>방 코드 (친구에게 알려주세요)</div>
          <button type="button" onClick={copyCode} style={{ background: '#fff', border: '2px dashed #94a3b8', borderRadius: '14px', padding: '6px 22px', margin: '6px 0 2px', cursor: 'pointer', fontSize: '30px', fontWeight: 900, letterSpacing: '8px', color: '#0f172a' }}>
            {room.code}
          </button>
          <div style={{ fontSize: '11px', color: '#94a3b8' }}>누르면 복사돼요 · {room.mode === 'team' ? `🏷️ ${TEAM_NAME[room.team_id] || room.team_id} 전용 방` : '누구나 들어올 수 있는 방'}</div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '8px', marginBottom: '12px' }}>
          {slots.map((p, i) => (
            <div key={p ? p.user_id : `e${i}`} style={{ display: 'flex', alignItems: 'center', gap: '8px', background: p ? '#fff' : 'transparent', border: p ? '1px solid #cbd5e1' : '1px dashed #cbd5e1', borderRadius: '12px', padding: '8px', minHeight: '56px' }}>
              {p ? (
                <>
                  <div style={{ width: '40px', height: '40px', flexShrink: 0 }}><Sprite sheet={heroSheetOf(p.team_id, 'idle')} size={40} loop fallback="🌱" /></div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 800, fontSize: '13px', color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {p.is_host ? '👑 ' : ''}{p.name}{p.is_me ? ' (나)' : ''}
                    </div>
                    <div style={{ fontSize: '11px', color: '#64748b' }}>
                      {TEAM_NAME[p.team_id] || '무소속'}{p.syn >= 2 ? ` · 🤝 ${p.syn}` : ''}
                    </div>
                  </div>
                </>
              ) : <span style={{ color: '#94a3b8', fontSize: '12px', margin: '0 auto' }}>빈 자리</span>}
            </div>
          ))}
        </div>
        <div style={{ fontSize: '12px', color: '#64748b', background: '#fff', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '8px 10px', lineHeight: 1.6, marginBottom: '12px' }}>
          · 인원이 많을수록 적이 단단해져요. 적은 한 번에 한 명을 노리고, 누구를 노리는지 미리 보여요.<br />
          · 쓰러져도 다음 층에서 체력 30%로 돌아와요. 모두 쓰러지면 끝이에요.<br />
          · 같은 종족이 2명이면 층 시작 방어 +3, 3명 이상이면 첫 턴 에너지 +1.
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          {isHost
            ? <button type="button" disabled={busy} onClick={startRoom} style={btn('#16a34a', '#fff', { flex: 1 })}>⚔️ 시작하기 ({players.length}명)</button>
            : <div style={{ flex: 1, textAlign: 'center', padding: '11px', color: '#64748b', fontSize: '13px', background: '#fff', border: '1px solid #e2e8f0', borderRadius: '12px' }}>방장이 시작하기를 기다리는 중…</div>}
          <button type="button" disabled={busy} onClick={leaveRoom} style={btn('#fff', '#64748b', { border: '1px solid #cbd5e1' })}>나가기</button>
        </div>
      </>
    )
  }

  // ───── 끝난 방 ─────
  if (room.status === 'won' || room.status === 'dead') {
    const won = room.status === 'won'
    return shell(
      <div style={{ textAlign: 'center', padding: '4px 0' }}>
        <div style={{ fontSize: '34px' }}>{won ? '🏆' : '💀'}</div>
        <h3 style={{ margin: '4px 0', color: won ? '#fcd34d' : '#fca5a5' }}>{won ? '잡초의 왕을 함께 쓰러뜨렸어요!' : `${room.floor}층에서 전멸했어요`}</h3>
        <div style={{ display: 'flex', justifyContent: 'center', gap: '10px', flexWrap: 'wrap', margin: '12px 0' }}>
          {players.map((p) => (
            <div key={p.user_id} style={{ textAlign: 'center', width: '70px' }}>
              <Sprite sheet={heroSheetOf(p.team_id, won ? 'idle' : 'dead')} size={56} loop={won} fallback="🌱" />
              <div style={{ fontSize: '12px', fontWeight: 800, color: '#e2e8f0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</div>
            </div>
          ))}
        </div>
        <div style={{ margin: '8px auto', maxWidth: '420px', textAlign: 'left', fontSize: '12px', color: '#94a3b8', background: 'rgba(15,23,42,0.9)', border: '1px solid #334155', borderRadius: '10px', padding: '8px 10px' }}>
          {(room.log || []).slice(-6).map((l, i) => <div key={i}>{l}</div>)}
        </div>
        <button type="button" disabled={busy} onClick={leaveRoom} style={btn('#e2e8f0', '#0f172a', { marginTop: '8px' })}>방 나가기</button>
        <div style={{ fontSize: '11px', color: '#64748b', marginTop: '8px' }}>베타라서 포인트는 주지 않아요.</div>
      </div>,
      true
    )
  }

  // ───── 보상 ─────
  if (room.status === 'reward') {
    const waiting = players.filter((p) => !p.picked)
    return shell(
      <>
        <div style={{ textAlign: 'center', marginBottom: '12px' }}>
          <div style={{ fontSize: '34px' }}>🎉</div>
          <div style={{ fontWeight: 900, color: '#bbf7d0', fontSize: '15px' }}>{room.floor}층 클리어!</div>
          {!me?.picked && <div style={{ fontSize: '13px', color: '#e2e8f0', marginTop: '2px' }}>덱에 넣을 카드를 한 장 고르세요</div>}
          <div style={{ fontSize: '12px', color: '#fbbf24', marginTop: '4px', fontWeight: 800 }}>⏱ {secsLeft ?? '-'}초 안에 고르세요 (안 고르면 건너뛰기)</div>
        </div>
        {!me?.picked ? (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px', padding: '0 4px' }}>
              {(room.my?.reward || []).map((c) => (
                <CardFace key={c.i} card={c} onClick={() => pickReward(c.i)} disabled={busy || !revealed} highlight revealed={revealed} delay={c.i * 180} />
              ))}
            </div>
            <div style={{ textAlign: 'center', marginTop: '14px' }}>
              <button type="button" onClick={() => pickReward(-1)} disabled={busy} style={{ background: 'transparent', border: '1px solid #475569', color: '#cbd5e1', padding: '8px 16px', borderRadius: '10px', fontWeight: 700, cursor: 'pointer' }}>
                건너뛰기 (덱 유지)
              </button>
            </div>
          </>
        ) : (
          <div style={{ textAlign: 'center', padding: '14px', color: '#cbd5e1', fontSize: '13px', background: 'rgba(30,41,59,0.8)', border: '1px solid #334155', borderRadius: '12px' }}>
            고르기 완료! 다른 파티원을 기다리는 중… ({players.length - waiting.length} / {players.length})
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'center', gap: '8px', flexWrap: 'wrap', marginTop: '12px' }}>
          {players.map((p) => (
            <Chip key={p.user_id} bg={p.picked ? '#dcfce7' : '#334155'} color={p.picked ? '#166534' : '#cbd5e1'}>{p.picked ? '✔' : '…'} {p.name}</Chip>
          ))}
        </div>
        <div style={{ textAlign: 'center', marginTop: '12px' }}>
          <button type="button" onClick={leaveRoom} disabled={busy} style={{ background: 'transparent', border: '1px solid #475569', color: '#94a3b8', padding: '8px 14px', borderRadius: '10px', fontWeight: 700, cursor: 'pointer' }}>나가기</button>
        </div>
      </>,
      true
    )
  }

  // ───── 전투 ─────
  const en = room.enemy
  const iv = intentView(en.intent)
  const boss = room.floor === 5 || room.floor === 10
  const target = players.find((p) => p.user_id === en.target)
  const iAmTarget = !!target && target.is_me
  const canAct = !!me && me.alive && !me.ended
  const hand = room.my?.hand || []
  const canPlay = hand.some((c) => c.cost <= (me?.energy ?? 0))
  const notEnded = players.filter((p) => p.alive && !p.ended)
  const lastLog = (room.log || []).slice(-1)[0]
  const floatColor = { dmg: '#ff6b6b', block: '#7dd3fc', heal: '#86efac', buff: '#fcd34d' }
  const renderFloaters = (side) => floaters.filter((f) => f.side === side).map((f) => (
    <span key={f.id} style={{
      position: 'absolute', left: `${f.x}px`, top: 0, whiteSpace: 'nowrap', fontSize: f.kind === 'dmg' ? '24px' : '16px', fontWeight: 900,
      color: floatColor[f.kind] || '#fff', textShadow: '0 2px 0 #000, 0 0 6px #000, 2px 0 0 #000, -2px 0 0 #000', animation: 'dgFloat 1s ease-out forwards',
      transform: 'translateX(-50%)', pointerEvents: 'none', zIndex: 7,
    }}>{f.text}</span>
  ))

  return shell(
    <>
      <div style={{
        position: 'relative', height: '376px', borderRadius: '16px', overflow: 'hidden', background: th.bg, border: `1px solid ${th.edge}`,
        animation: stageFx === 'hurt' ? 'dgShake 0.35s' : undefined,
      }}>
        <div style={{ position: 'absolute', left: '-34px', top: '-34px', width: '150px', height: '150px', borderRadius: '50%', background: `radial-gradient(${th.glow}, transparent 70%)`, animation: 'dgFlicker 2.6s infinite' }} />
        <div style={{ position: 'absolute', right: '-34px', top: '-34px', width: '150px', height: '150px', borderRadius: '50%', background: `radial-gradient(${th.glow}, transparent 70%)`, animation: 'dgFlicker 3.1s infinite' }} />
        <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: '70px', background: th.floor, borderTop: `1px solid ${th.edge}` }} />

        {/* 상단: 층 + 남은 시간 + 소리 */}
        <div style={{ position: 'absolute', top: '8px', left: '10px', right: '10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', zIndex: 5 }}>
          <span style={{ fontSize: '12px', fontWeight: 900, color: boss ? '#fca5a5' : '#e2e8f0', textShadow: '0 1px 2px #000' }}>
            {boss ? '👑' : '🏰'} {room.floor} / {room.max_floor}층 · {room.turn}턴
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ fontSize: '12px', fontWeight: 900, color: (secsLeft ?? 99) <= 10 ? '#fca5a5' : '#fde68a', background: 'rgba(2,6,23,0.55)', border: '1px solid rgba(255,255,255,0.25)', borderRadius: '10px', padding: '2px 8px' }}>
              ⏱ {secsLeft ?? '-'}초
            </span>
            <button type="button" onClick={toggleMute} aria-label={muted ? '소리 켜기' : '소리 끄기'} style={{ background: 'rgba(2,6,23,0.55)', border: '1px solid rgba(255,255,255,0.25)', borderRadius: '10px', color: '#fff', fontSize: '14px', padding: '2px 8px', cursor: 'pointer' }}>
              {muted ? '🔇' : '🔊'}
            </button>
          </div>
        </div>

        {/* 적 */}
        <div style={{ position: 'absolute', left: '50%', top: '34px', width: '170px', marginLeft: '-85px', textAlign: 'center', zIndex: 3 }}>
          <div style={{ display: 'inline-flex', opacity: enemyFx === 'dead' ? 0 : 1, transition: 'opacity 0.2s', alignItems: 'center', gap: '5px', background: iv.bg, border: `2px solid ${iv.bd}`, color: iv.fg, borderRadius: '12px', padding: '2px 10px', fontWeight: 900, fontSize: '16px', animation: 'dgBob 1.4s ease-in-out infinite', boxShadow: '0 2px 6px rgba(0,0,0,0.5)' }}>
            <span style={{ fontFamily: EMOJI_FONT }}>{iv.icon}</span>
            <span>{iv.text}</span>
            <span style={{ fontSize: '10px', fontWeight: 800, opacity: 0.8 }}>{iv.label}</span>
          </div>
          {en.intent?.t === 'atk' && target && (
            <div style={{ marginTop: '3px', fontSize: '11px', fontWeight: 900, color: iAmTarget ? '#fecaca' : '#e2e8f0', textShadow: '0 1px 2px #000' }}>
              {iAmTarget ? '🎯 나를 노려요!' : `🎯 ${target.name}`}
            </div>
          )}
          <div style={{ position: 'relative', margin: '2px auto 0', width: '112px' }}>
            <div style={{ position: 'absolute', left: '50%', bottom: '2px', width: '84px', height: '14px', marginLeft: '-42px', borderRadius: '50%', background: 'rgba(0,0,0,0.45)', filter: 'blur(2px)' }} />
            <div style={{
              position: 'relative',
              animation: enemyFx === 'hit' ? 'dgShake 0.35s' : enemyFx === 'dead' ? 'dgDie 1.1s ease-in forwards' : undefined,
              transform: enemyFx === 'lunge' ? 'translateY(26px) scale(1.12)' : 'none', transition: 'transform 0.12s',
              filter: enemyFx === 'hit' ? 'brightness(1.9) saturate(0.6)' : enemyFx === 'dead' ? undefined : 'drop-shadow(0 4px 4px rgba(0,0,0,0.5))',
            }}>
              <Sprite sheet={SPRITES[`enemy_${en.id}`]} size={boss ? 112 : 100} fallback={en.emoji} />
            </div>
            {enemyFx === 'dead' && <DeathBurst />}
            <div style={{ position: 'absolute', left: '50%', top: '30%' }}>{renderFloaters('enemy')}</div>
          </div>
          <div style={{ fontSize: '12px', fontWeight: 900, color: '#f8fafc', textShadow: '0 1px 2px #000', margin: '2px 0 3px' }}>{en.name}</div>
          <Bar value={en.hp} max={en.max_hp} color="#ef4444" h={16} />
          <div style={{ display: 'flex', gap: '4px', marginTop: '4px', flexWrap: 'wrap', justifyContent: 'center', minHeight: '20px' }}>
            {en.block > 0 && <Chip bg="#dbeafe" color="#1d4ed8">🛡️ {en.block}</Chip>}
            {en.vuln > 0 && <Chip bg="#fef3c7" color="#b45309">💢 취약 {en.vuln}</Chip>}
            {en.str > 0 && <Chip bg="#fee2e2" color="#991b1b">💪 {en.str}</Chip>}
          </div>
        </div>

        {/* 파티원 */}
        <div style={{ position: 'absolute', left: '6px', right: '6px', bottom: '8px', display: 'grid', gridTemplateColumns: `repeat(${Math.max(players.length, 1)}, 1fr)`, gap: '6px', zIndex: 4 }}>
          {players.map((p) => {
            const state = !p.alive ? 'dead' : (pfx[p.user_id] || 'idle')
            const isTarget = en.target === p.user_id && en.intent?.t === 'atk'
            return (
              <div key={p.user_id} style={{
                position: 'relative', textAlign: 'center', padding: '4px 3px 5px', borderRadius: '10px',
                background: p.is_me ? 'rgba(59,130,246,0.22)' : 'rgba(2,6,23,0.45)',
                border: isTarget ? '2px solid #ef4444' : p.is_me ? '2px solid #60a5fa' : '1px solid rgba(255,255,255,0.18)',
                opacity: p.alive ? 1 : 0.55, boxShadow: isTarget ? '0 0 10px rgba(239,68,68,0.7)' : 'none',
              }}>
                {isTarget && <span style={{ position: 'absolute', top: '-9px', left: '50%', transform: 'translateX(-50%)', fontSize: '14px' }}>🎯</span>}
                <div style={{ position: 'relative', width: '52px', height: '52px', margin: '0 auto', transform: state === 'attack' ? 'translateY(-10px)' : 'none', transition: 'transform 0.14s' }}>
                  <Sprite sheet={heroSheetOf(p.team_id, state)} size={52} loop={state === 'idle'} fallback="🌱" />
                  <div style={{ position: 'absolute', left: '50%', top: '10%' }}>{renderFloaters(p.user_id)}</div>
                </div>
                <div style={{ fontSize: '11px', fontWeight: 900, color: '#f8fafc', textShadow: '0 1px 2px #000', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</div>
                <Bar value={p.hp} max={p.max_hp} color="#22c55e" label={`${p.hp}`} h={13} />
                <div style={{ display: 'flex', justifyContent: 'center', gap: '3px', marginTop: '3px', flexWrap: 'wrap', minHeight: '16px' }}>
                  {p.block > 0 && <span style={{ fontSize: '10px', fontWeight: 900, background: '#2563eb', color: '#fff', borderRadius: '8px', padding: '0 5px' }}>🛡️{p.block}</span>}
                  {!p.alive ? <span style={{ fontSize: '10px', fontWeight: 900, color: '#fca5a5' }}>쓰러짐</span>
                    : p.ended ? <span style={{ fontSize: '10px', fontWeight: 900, color: '#86efac' }}>✔ 끝</span>
                    : <span style={{ fontSize: '10px', color: '#cbd5e1' }}>…</span>}
                </div>
              </div>
            )
          })}
        </div>

        {stageFx === 'hurt' && (
          <div style={{ position: 'absolute', inset: 0, background: 'radial-gradient(transparent 45%, rgba(220,38,38,0.6))', animation: 'dgFade 0.45s forwards', pointerEvents: 'none', zIndex: 8 }} />
        )}
        {banner && (
          <div key={banner.k} style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9, pointerEvents: 'none' }}>
            <div style={{
              textAlign: 'center', padding: '10px 26px', borderRadius: '14px', animation: 'dgBanner 1.5s ease-out forwards',
              background: banner.boss ? 'rgba(127,29,29,0.9)' : 'rgba(2,6,23,0.8)', border: `2px solid ${banner.boss ? '#f87171' : '#fbbf24'}`,
            }}>
              <div style={{ fontSize: '22px', fontWeight: 900, color: '#fff', textShadow: '0 2px 4px #000', letterSpacing: '1px' }}>{banner.title}</div>
              {banner.sub ? <div style={{ fontSize: '13px', color: '#e2e8f0', marginTop: '2px' }}>{banner.sub}</div> : null}
            </div>
          </div>
        )}
      </div>

      {/* 로그 */}
      <button type="button" onClick={() => setShowLog((v) => !v)} style={{
        width: '100%', textAlign: 'left', marginTop: '8px', background: 'rgba(30,41,59,0.8)', border: '1px solid #334155', borderRadius: '10px',
        color: '#cbd5e1', fontSize: '12px', padding: '6px 10px', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', gap: '8px',
      }}>
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>📜 {lastLog || '전투 시작!'}</span>
        <span style={{ color: '#64748b', flexShrink: 0 }}>{showLog ? '접기 ▲' : '더보기 ▼'}</span>
      </button>
      {showLog && (
        <div style={{ marginTop: '4px', background: 'rgba(15,23,42,0.9)', border: '1px solid #334155', borderRadius: '10px', padding: '6px 10px', fontSize: '12px', color: '#94a3b8', maxHeight: '140px', overflowY: 'auto' }}>
          {(room.log || []).map((l, i) => <div key={i}>{l}</div>)}
        </div>
      )}

      {/* 내 손패 */}
      {canAct ? (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', margin: '10px 4px 0', fontSize: '11px', color: '#94a3b8' }}>
            <span>🂠 뽑을 {room.my?.draw_count ?? 0} · 버린 {room.my?.discard_count ?? 0}</span>
            <span style={{ color: '#fbbf24', fontWeight: 900, fontSize: '12px' }}>⚡ 남은 에너지 {me.energy}</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(96px, 1fr))', gap: '12px 10px', margin: '12px 6px 12px' }}>
            {hand.map((c) => (
              <CardFace
                key={`${c.i}-${c.id}`} card={c} onClick={() => playCard(c.i)}
                disabled={busy || dying || !revealed || c.cost > me.energy} afford={c.cost <= me.energy}
                revealed={revealed} delay={c.i * 110}
              />
            ))}
            {hand.length === 0 && <div style={{ color: '#94a3b8', fontSize: '13px', textAlign: 'center', gridColumn: '1 / -1' }}>손패가 비었어요. 턴을 끝내세요.</div>}
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button type="button" onClick={endTurn} disabled={busy || dying} style={{
              flex: 1, border: 'none', padding: '12px', borderRadius: '12px', fontWeight: 900, fontSize: '14px', cursor: 'pointer',
              background: canPlay ? '#334155' : 'linear-gradient(#fbbf24, #d97706)', color: canPlay ? '#e2e8f0' : '#1c1917',
              animation: canPlay || busy ? undefined : 'dgPulse 1.2s infinite',
            }}>
              {canPlay ? '턴 종료' : '낼 카드가 없어요 · 턴 종료 ▶'}
            </button>
            <button type="button" onClick={leaveRoom} disabled={busy} style={{ background: 'transparent', border: '1px solid #475569', color: '#94a3b8', padding: '12px 14px', borderRadius: '12px', fontWeight: 700, cursor: 'pointer' }}>나가기</button>
          </div>
        </>
      ) : (
        <div style={{ margin: '12px 0 4px', textAlign: 'center', padding: '16px', color: '#cbd5e1', fontSize: '13px', background: 'rgba(30,41,59,0.8)', border: '1px solid #334155', borderRadius: '12px', lineHeight: 1.6 }}>
          {!me?.alive
            ? <>쓰러졌어요. 이번 층이 끝나면 체력 30%로 되살아나요.</>
            : <>턴 종료 완료! 아직 안 끝낸 사람: <b>{notEnded.map((p) => p.name).join(', ') || '없음'}</b></>}
          <div style={{ marginTop: '10px' }}>
            <button type="button" onClick={leaveRoom} disabled={busy} style={{ background: 'transparent', border: '1px solid #475569', color: '#94a3b8', padding: '8px 14px', borderRadius: '10px', fontWeight: 700, cursor: 'pointer' }}>나가기</button>
          </div>
        </div>
      )}
      {canAct && notEnded.length > 1 && (
        <div style={{ marginTop: '8px', textAlign: 'center', fontSize: '11px', color: '#94a3b8' }}>
          아직 안 끝낸 사람 {notEnded.length}명 · 모두 끝내거나 시간이 지나면 적이 행동해요
        </div>
      )}
    </>,
    true
  )
}
