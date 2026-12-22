import React, { useCallback, useEffect, useRef, useState } from 'react'

// 대형 괴수 토벌대 (종족 합동 보스 레이드)
// - 데미지/크리티컬/공격권/팀 참여 보너스/막타 보너스는 전부 서버(raid_attack)가 판정합니다.

const SKILLS = [
  { id: 'basic', name: '사스마타 찌르기', cost: 1, mult: '×1.0', crit: '10%', bg: '#DCF0FF', accent: '#1F5E8E' },
  { id: 'strong', name: '힘껏 내려치기', cost: 2, mult: '×2.3', crit: '25%', bg: '#FFE79B', accent: '#9A4A12' },
  { id: 'ultimate', name: '랏코류 비기', cost: 3, mult: '×4.0', crit: '35%', bg: '#FFD6E0', accent: '#9E2A3B' },
]
const SKILL_NAME = { basic: '사스마타 찌르기', strong: '힘껏 내려치기', ultimate: '랏코류 비기' }

const TEAM_COLORS = {
  rakko: '#E5A220', chiikawa: '#F27D9C', hachiware: '#4FA8EB', usagi: '#E8B828',
  momonga: '#9B7CF2', kurimanju: '#F08C4B', shisa: '#58B868',
}
const teamColor = (id) => TEAM_COLORS[id] || '#8F7A68'

const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif'
const fmt = (n) => Number(n || 0).toLocaleString()

const reasonText = (res) => {
  switch (res?.reason) {
    case 'no_tickets': return `토벌권이 모자라요! (남은 ${res.attacks_left}장 / 필요 ${res.cost}장)`
    case 'defeated': return '이미 모든 제자들이 힘을 모아 괴수를 물리쳤어요!'
    case 'boss_gone': return '괴수가 멀리 달아났어요. 내일 새 괴수가 나타납니다.'
    case 'no_team': return '소속된 종족이 없어요. 디스코드에서 종족 역할을 받고 채팅을 남겨 주세요!'
    case 'not_logged_in': return '로그인이 필요해요.'
    default: return '공격하지 못했어요. 잠시 후 다시 시도해 주세요.'
  }
}

const playSfx = (type) => {
  const sfxMap = {
    hit: '/sounds/hit.wav',
    crit: '/sounds/crit.wav',
    defeat: '/sounds/defeat.wav',
  }
  const url = sfxMap[type]
  if (!url) return
  const audio = new Audio(url)
  audio.volume = 0.5
  audio.play().catch(() => {})
}

export default function RaidGame({ supabase, session, teamConfig = {}, isMobile, onChanged }) {
  const [state, setState] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  const wrapRef = useRef(null)
  const canvasRef = useRef(null)
  const stateRef = useRef(null)
  const refreshTimer = useRef(null)
  const sceneRef = useRef({
    hpDisplay: 1, hpTarget: 1, shake: 0, flash: 0, t: 0,
    floaters: [], particles: [], stars: [], defeated: false, defeatT: 0,
    w: 600, h: 300, img: null, imgUrl: '', ready: false,
  })

  stateRef.current = state
  const myId = state?.me?.user_id

  const loadState = useCallback(async () => {
    const { data, error } = await supabase.rpc('raid_get_state')
    if (error) { setLoadError(error.message); return }
    setLoadError('')
    setState(data)
    const s = sceneRef.current
    const ratio = data.max_hp > 0 ? data.hp / data.max_hp : 0
    s.hpTarget = ratio
    if (!s.ready) { s.hpDisplay = ratio; s.ready = true }
    s.defeated = data.status === 'defeated'
    if (data.boss?.image_url && s.imgUrl !== data.boss.image_url) {
      const url = data.boss.image_url
      s.imgUrl = url
      s.img = null
      const tryLoad = (n) => {
        const img = new Image()
        img.referrerPolicy = 'no-referrer'
        img.decoding = 'async'
        img.onload = () => { if (s.imgUrl === url) s.img = img }
        img.onerror = () => {
          if (s.imgUrl !== url || n >= 3) return
          setTimeout(() => tryLoad(n + 1), 1500 * (n + 1))
        }
        img.src = n === 0 ? url : url + (url.includes('?') ? '&' : '?') + 'r=' + n
      }
      tryLoad(0)
    } else if (!data.boss?.image_url) {
      s.img = null
      s.imgUrl = ''
    }
  }, [supabase])

  const refreshAt = useRef(0)
  const refreshSoon = useCallback((ms = 1200) => {
    const at = Date.now() + ms
    if (refreshTimer.current && refreshAt.current <= at) return
    if (refreshTimer.current) clearTimeout(refreshTimer.current)
    refreshAt.current = at
    refreshTimer.current = setTimeout(() => { refreshTimer.current = null; loadState() }, ms)
  }, [loadState])
  const lastFocusLoad = useRef(0)

  const spawnHit = useCallback((damage, crit, mine) => {
    const s = sceneRef.current
    const cx = s.w / 2
    const cy = s.h * 0.5
    s.floaters.push({
      x: cx + (Math.random() - 0.5) * s.w * 0.28,
      y: cy - 20 + (Math.random() - 0.5) * 40,
      vy: -38 - Math.random() * 18,
      life: 1,
      text: fmt(damage),
      crit,
      mine,
    })
    const n = crit ? 22 : 10
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2
      const sp = 60 + Math.random() * (crit ? 220 : 130)
      s.particles.push({
        x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 30,
        life: 1, r: 2 + Math.random() * (crit ? 4 : 3), color: crit ? '#FFE066' : '#FFFDF7',
      })
    }
    s.shake = Math.max(s.shake, crit ? 1.6 : 1)
    s.flash = Math.max(s.flash, crit ? 1 : 0.55)
  }, [])

  const spawnDefeat = useCallback(() => {
    playSfx('defeat')
    const s = sceneRef.current
    s.defeated = true
    s.defeatT = 0
    for (let i = 0; i < 90; i++) {
      const a = Math.random() * Math.PI * 2
      const sp = 80 + Math.random() * 320
      s.particles.push({
        x: s.w / 2, y: s.h * 0.5, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 60, life: 1.4,
        r: 3 + Math.random() * 5, color: ['#FFE066', '#FF9BB0', '#76BEF7', '#FFFFFF'][i % 4],
      })
    }
    s.shake = 2.4
    s.flash = 1
  }, [])

  useEffect(() => {
    if (!session) return undefined
    loadState()

    const onFocus = () => {
      if (Date.now() - lastFocusLoad.current < 10000) return
      lastFocusLoad.current = Date.now()
      loadState()
    }
    window.addEventListener('focus', onFocus)

    const channel = supabase
      .channel('raid-live')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'raid_attacks' }, (payload) => {
        const row = payload.new
        const cur = stateRef.current
        if (!cur || String(row.day) !== String(cur.day)) return
        if (row.user_id === cur.me?.user_id) return

        spawnHit(row.damage, row.crit, false)
        setState((prev) => prev && ({
          ...prev,
          recent: [
            { id: row.id, username: row.username, team_id: row.team_id, skill: row.skill, damage: row.damage, crit: row.crit, at: Math.floor(new Date(row.created_at).getTime() / 1000) },
            ...(prev.recent || []),
          ].slice(0, 15),
        }))
        refreshSoon(8000)
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'raid_days' }, (payload) => {
        const row = payload.new
        const cur = stateRef.current
        if (!cur || String(row.day) !== String(cur.day)) return
        const s = sceneRef.current
        s.hpTarget = row.max_hp > 0 ? row.hp / row.max_hp : 0
        if (row.status === 'defeated' && cur.status !== 'defeated') { spawnDefeat(); refreshSoon() }
        setState((prev) => prev && ({ ...prev, hp: row.hp, status: row.status }))
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'raid_days' }, () => loadState())
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'raid_attacks' }, () => loadState())
      .subscribe()

    const interval = setInterval(() => { if (!document.hidden) loadState() }, 60000)
    return () => {
      clearInterval(interval)
      window.removeEventListener('focus', onFocus)
      supabase.removeChannel(channel)
      if (refreshTimer.current) clearTimeout(refreshTimer.current)
    }
  }, [session, supabase, spawnHit, spawnDefeat, refreshSoon, loadState])

  useEffect(() => {
    const canvas = canvasRef.current
    const wrap = wrapRef.current
    if (!canvas || !wrap) return undefined
    const ctx = canvas.getContext('2d')
    const s = sceneRef.current
    if (s.stars.length === 0) {
      for (let i = 0; i < 36; i++) s.stars.push({ x: Math.random(), y: Math.random() * 0.72, p: Math.random() * 6, r: 0.8 + Math.random() * 1.5 })
    }

    const resize = () => {
      const w = Math.max(240, wrap.clientWidth)
      const h = isMobile ? 246 : 304
      const dpr = window.devicePixelRatio || 1
      canvas.width = Math.floor(w * dpr)
      canvas.height = Math.floor(h * dpr)
      canvas.style.width = `${w}px`
      canvas.style.height = `${h}px`
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      s.w = w
      s.h = h
    }
    resize()
    let ro = null
    if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(resize); ro.observe(wrap) }

    let raf = 0
    let last = performance.now()

    const roundRect = (x, y, w, h, r) => {
      ctx.beginPath()
      ctx.moveTo(x + r, y)
      ctx.arcTo(x + w, y, x + w, y + h, r)
      ctx.arcTo(x + w, y + h, x, y + h, r)
      ctx.arcTo(x, y + h, x, y, r)
      ctx.arcTo(x, y, x + w, y, r)
      ctx.closePath()
    }

    const frame = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      s.t += dt
      const st = stateRef.current
      const color = st?.boss?.color || '#E07A9A'
      const { w, h } = s

      s.hpDisplay += (s.hpTarget - s.hpDisplay) * (1 - Math.exp(-7 * dt))
      s.shake = Math.max(0, s.shake - dt * 4.5)
      s.flash = Math.max(0, s.flash - dt * 3.2)
      if (s.defeated) s.defeatT += dt

      ctx.clearRect(0, 0, w, h)

      // 따뜻한 밤하늘 들판 톤 배경
      const bg = ctx.createLinearGradient(0, 0, 0, h)
      bg.addColorStop(0, '#2B2138')
      bg.addColorStop(0.75, '#3E2E47')
      bg.addColorStop(1, '#2F3E2E')
      ctx.fillStyle = bg
      roundRect(0, 0, w, h, 16)
      ctx.fill()
      ctx.save()
      roundRect(0, 0, w, h, 16)
      ctx.clip()

      // 잔디 언덕 실루엣
      ctx.fillStyle = '#384D34'
      ctx.beginPath()
      ctx.ellipse(w / 2, h * 1.04, w * 0.7, h * 0.28, 0, 0, Math.PI * 2)
      ctx.fill()

      s.stars.forEach((star) => {
        ctx.globalAlpha = 0.35 + 0.35 * Math.sin(s.t * 1.6 + star.p)
        ctx.fillStyle = '#FFF6D6'
        ctx.beginPath()
        ctx.arc(star.x * w, star.y * h, star.r, 0, Math.PI * 2)
        ctx.fill()
      })
      ctx.globalAlpha = 1

      const cx = w / 2
      const cy = h * 0.54
      const size = Math.min(w, h) * 0.5
      const aura = ctx.createRadialGradient(cx, cy, size * 0.1, cx, cy, size * 1.05)
      aura.addColorStop(0, `${color}77`)
      aura.addColorStop(1, `${color}00`)
      ctx.fillStyle = aura
      ctx.fillRect(0, 0, w, h)

      ctx.fillStyle = 'rgba(26, 18, 12, 0.38)'
      ctx.beginPath()
      ctx.ellipse(cx, h * 0.86, size * 0.55, size * 0.1, 0, 0, Math.PI * 2)
      ctx.fill()

      const gone = s.defeated
      const fall = gone ? Math.min(1, s.defeatT / 1.2) : 0
      const breathe = gone ? 1 : 1 + Math.sin(s.t * 2.2) * 0.035
      const dx = (Math.random() - 0.5) * s.shake * 14
      const dy = (Math.random() - 0.5) * s.shake * 10
      ctx.save()
      ctx.translate(cx + dx, cy + dy + fall * size * 0.35)
      ctx.rotate(fall * 0.5)
      ctx.scale(breathe, breathe)
      ctx.globalAlpha = gone ? Math.max(0, 1 - fall) : 1
      if (s.img && s.img.complete && s.img.naturalWidth > 0) {
        const ratio = s.img.naturalWidth / s.img.naturalHeight
        const ih = size * 1.1
        ctx.drawImage(s.img, -ih * ratio / 2, -ih / 2, ih * ratio, ih)
      } else {
        ctx.font = `${size}px ${EMOJI_FONT}`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(st?.boss?.emoji || '👹', 0, 0)
      }
      ctx.restore()
      ctx.globalAlpha = 1

      if (s.flash > 0) {
        ctx.globalCompositeOperation = 'lighter'
        const fl = ctx.createRadialGradient(cx, cy, 0, cx, cy, size * 0.8)
        fl.addColorStop(0, `rgba(255,250,235,${0.55 * s.flash})`)
        fl.addColorStop(1, 'rgba(255,250,235,0)')
        ctx.fillStyle = fl
        ctx.fillRect(0, 0, w, h)
        ctx.globalCompositeOperation = 'source-over'
      }

      for (let i = s.particles.length - 1; i >= 0; i--) {
        const p = s.particles[i]
        p.life -= dt * 1.4
        if (p.life <= 0) { s.particles.splice(i, 1); continue }
        p.vy += 380 * dt
        p.x += p.vx * dt
        p.y += p.vy * dt
        ctx.globalAlpha = Math.min(1, p.life)
        ctx.fillStyle = p.color
        ctx.beginPath()
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.globalAlpha = 1

      for (let i = s.floaters.length - 1; i >= 0; i--) {
        const f = s.floaters[i]
        f.life -= dt * 0.85
        if (f.life <= 0) { s.floaters.splice(i, 1); continue }
        f.y += f.vy * dt
        ctx.globalAlpha = Math.min(1, f.life * 1.6)
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        const fs = f.crit ? 33 : f.mine ? 24 : 18
        ctx.font = `900 ${fs}px "Jua","Pretendard",sans-serif`
        ctx.lineWidth = 5
        ctx.strokeStyle = '#4A3525'
        ctx.strokeText(f.text, f.x, f.y)
        ctx.fillStyle = f.crit ? '#FFE066' : f.mine ? '#FFFDF7' : '#FFD9E2'
        ctx.fillText(f.text, f.x, f.y)
        if (f.crit) {
          ctx.font = '800 12px "Jua",sans-serif'
          ctx.fillStyle = '#FFB3C3'
          ctx.fillText('회심의 일격!', f.x, f.y - fs * 0.78)
        }
      }
      ctx.globalAlpha = 1

      // 치이카와 잉크 테두리 체력바
      const barX = 14
      const barY = 14
      const barW = w - 28
      const barH = 22
      ctx.fillStyle = '#FFFDF7'
      roundRect(barX, barY, barW, barH, 11)
      ctx.fill()
      const ratio = Math.max(0, Math.min(1, s.hpDisplay))
      if (ratio > 0.002) {
        const hg = ctx.createLinearGradient(barX, 0, barX + barW, 0)
        hg.addColorStop(0, '#FF8FA3')
        hg.addColorStop(1, ratio > 0.5 ? '#FFB36B' : '#F25C78')
        ctx.fillStyle = hg
        roundRect(barX, barY, Math.max(barH, barW * ratio), barH, 11)
        ctx.fill()
      }
      ctx.strokeStyle = '#4A3525'
      ctx.lineWidth = 2.5
      roundRect(barX, barY, barW, barH, 11)
      ctx.stroke()

      const hpNow = st ? Math.round(s.hpDisplay * st.max_hp) : 0
      const hpText = st ? `괴수 체력 ${fmt(hpNow)} / ${fmt(st.max_hp)}` : '체력 측정 중…'
      ctx.font = '800 12px "Jua","Pretendard",sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.lineWidth = 3.5
      ctx.strokeStyle = '#4A3525'
      ctx.strokeText(hpText, w / 2, barY + barH / 2 + 1)
      ctx.fillStyle = '#FFFDF7'
      ctx.fillText(hpText, w / 2, barY + barH / 2 + 1)

      if (st?.status === 'defeated' && s.defeatT > 0.6) {
        ctx.globalAlpha = Math.min(1, (s.defeatT - 0.6) * 1.5)
        ctx.font = '900 32px "Jua","Pretendard",sans-serif'
        ctx.lineWidth = 6
        ctx.strokeStyle = '#4A3525'
        ctx.strokeText('토벌 대성공!', w / 2, h * 0.5)
        ctx.fillStyle = '#FFE79B'
        ctx.fillText('토벌 대성공!', w / 2, h * 0.5)
        ctx.globalAlpha = 1
      } else if (st?.status === 'escaped') {
        ctx.font = '900 24px "Jua","Pretendard",sans-serif'
        ctx.fillStyle = '#FFFDF7'
        ctx.fillText('괴수가 달아났어요…', w / 2, h * 0.5)
      }

      ctx.restore()
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => { cancelAnimationFrame(raf); if (ro) ro.disconnect() }
  }, [isMobile, session])

  const attack = async (skill) => {
    if (busy || !state?.me) return
    setBusy(true)
    setMessage('')
    try {
      const { data, error } = await supabase.rpc('raid_attack', { p_skill: skill.id })
      if (error) { setMessage(`오류: ${error.message}`); return }
      if (!data?.ok) {
        setMessage(reasonText(data))
        if (data?.reason === 'defeated' || data?.reason === 'boss_gone') loadState()
        return
      }

      playSfx(data.crit ? 'crit' : 'hit')
      spawnHit(data.damage, data.crit, true)
      sceneRef.current.hpTarget = data.max_hp > 0 ? data.hp / data.max_hp : 0
      setState((prev) => prev && ({
        ...prev,
        hp: data.hp,
        status: data.defeated ? 'defeated' : prev.status,
        rewards: data.rewards || prev.rewards,
        me: {
          ...prev.me,
          level: data.level, exp: data.exp, exp_to_next: data.exp_to_next,
          attacks_left: data.attacks_left,
          base_damage: 100 + (data.level - 1) * 20,
          my_damage: (prev.me.my_damage || 0) + data.damage,
        },
      }))

      let msg = `${data.crit ? '회심의 일격! ' : ''}${SKILL_NAME[skill.id]}로 ${fmt(data.damage)} 피해를 입혔어요!`
      if (data.team_bonus_added > 0) msg += ' (종족 첫 합류 보너스 +300pt!)'
      if (data.is_last_hit) msg += ' · 마무리 일격 성공! (+200pt)'
      if (data.leveled_up) msg += ` · 수련 레벨 업! Lv.${data.level}`
      setMessage(msg)

      if (data.defeated) { spawnDefeat(); if (onChanged) onChanged() }
      refreshSoon(data.defeated ? 1200 : 4000)
    } finally {
      setBusy(false)
    }
  }

  const me = state?.me
  const active = state?.status === 'active'
  const expPct = me ? Math.min(100, Math.round((me.exp / me.exp_to_next) * 100)) : 0
  const maxTeamDmg = Math.max(1, ...(state?.team_damage || []).map((t) => Number(t.damage)))
  const rewards = state?.rewards
  const iParticipated = me && Number(me.my_damage) > 0
  const myReward = rewards && iParticipated
    ? Number(rewards.base)
      + (rewards.mvp?.user_id === myId ? Number(rewards.mvp_bonus) : 0)
      + (rewards.last_hit?.user_id === myId ? Number(rewards.last_hit_bonus) : 0)
    : 0

  const statusBadge = state && (
    <span className="ck-badge" style={{
      background: state.status === 'active' ? '#FFD6E0' : state.status === 'defeated' ? '#E2F6D5' : '#F3ECE2',
      color: state.status === 'active' ? '#9E2A3B' : state.status === 'defeated' ? '#2F6B25' : 'var(--ck-ink-soft)',
      padding: '4px 10px'
    }}>
      {state.status === 'active' ? '토벌 진행 중' : state.status === 'defeated' ? '토벌 성공!' : '달아남'}
    </span>
  )

  return (
    <section className="card" style={{ background: '#FFF3F6' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <h2 className="ck-title" style={{ margin: 0, fontSize: '20px' }}>대형 괴수 토벌대</h2>
            {statusBadge}
          </div>
          <p style={{ margin: '3px 0 0', fontSize: '13px', color: 'var(--ck-ink-soft)', fontWeight: 700 }}>
            {state ? `오늘 출몰한 괴수: ${state.boss.emoji} ${state.boss.name}` : '모든 종족 제자들이 힘을 합쳐 거대 괴수를 물리쳐요!'}
          </p>
        </div>

        <button type="button" onClick={loadState} className="ck-btn ck-btn-white" style={{ padding: '5px 11px', fontSize: '12px' }}>
          전황 새로고침
        </button>
      </div>

      {!session ? (
        <div className="ck-subcard-white" style={{ textAlign: 'center', padding: '22px', fontSize: '13.5px', fontWeight: 800 }}>
          디스코드로 입장하면 우리 종족 토벌대에 합류할 수 있어요!
        </div>
      ) : (
        <>
          {loadError && (
            <div className="ck-subcard" style={{ marginBottom: '10px', background: '#FFE4E8', color: '#9E2A3B', fontSize: '12.5px', fontWeight: 800 }}>
              토벌 정보를 불러오지 못했어요: {loadError}
            </div>
          )}

          <div
            ref={wrapRef}
            style={{
              width: '100%', borderRadius: '18px', overflow: 'hidden', lineHeight: 0,
              border: '2.5px solid var(--ck-ink)', boxShadow: '0 4px 0 var(--ck-ink)'
            }}
          >
            <canvas ref={canvasRef} style={{ display: 'block' }} />
          </div>

          {state?.boss?.description && (
            <p style={{ margin: '9px 4px 0', fontSize: '12.5px', color: 'var(--ck-ink-soft)', fontWeight: 700 }}>
              “{state.boss.description}”
            </p>
          )}

          {me ? (
            <div className="ck-subcard-white" style={{ marginTop: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                <div style={{ fontSize: '13.5px', fontWeight: 800 }}>
                  <span className="ck-badge" style={{ background: '#FFE79B', marginRight: '6px' }}>Lv.{me.level}</span>
                  기본 공격력 <b>{fmt(me.base_damage)}</b> · 오늘 내 기여 <b>{fmt(me.my_damage)}</b>
                </div>
                <div style={{ fontSize: '12.5px', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '5px' }}>
                  <span>토벌권</span>
                  <span style={{ letterSpacing: '2px' }}>
                    {Array.from({ length: me.attacks_max }, (_, i) => (
                      <span key={i} style={{ color: i < me.attacks_left ? '#E11D48' : '#E2D4C4' }}>●</span>
                    ))}
                  </span>
                  <span style={{ color: 'var(--ck-ink-soft)' }}>({me.attacks_left}/{me.attacks_max})</span>
                </div>
              </div>

              <div className="ck-meter" style={{ marginTop: '9px', height: '9px' }}>
                <div className="ck-meter-fill" style={{ width: `${expPct}%`, background: '#FF9BB0' }} />
              </div>
              <div style={{ fontSize: '10.5px', color: 'var(--ck-ink-soft)', marginTop: '3px', textAlign: 'right', fontWeight: 700 }}>
                수련 경험치 {me.exp} / {me.exp_to_next}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(3, 1fr)', gap: '9px', marginTop: '10px' }}>
                {SKILLS.map((sk) => {
                  const disabled = busy || !active || me.attacks_left < sk.cost
                  return (
                    <button
                      key={sk.id}
                      type="button"
                      disabled={disabled}
                      onClick={() => attack(sk)}
                      style={{
                        padding: '11px 12px',
                        borderRadius: '16px',
                        border: '2px solid var(--ck-ink)',
                        background: disabled ? '#F5EFE6' : sk.bg,
                        color: disabled ? 'var(--ck-ink-faint)' : 'var(--ck-ink)',
                        boxShadow: disabled ? 'none' : '0 3px 0 var(--ck-ink)',
                        cursor: disabled ? 'not-allowed' : 'pointer',
                        textAlign: 'left',
                        display: 'flex',
                        flexDirection: isMobile ? 'row' : 'column',
                        justifyContent: 'space-between',
                        alignItems: isMobile ? 'center' : 'flex-start',
                        gap: '4px',
                      }}
                    >
                      <span className="ck-title" style={{ fontSize: '15px', color: disabled ? 'var(--ck-ink-faint)' : sk.accent }}>
                        {sk.name}
                      </span>
                      <span style={{ fontSize: '11.5px', fontWeight: 800 }}>
                        토벌권 {sk.cost}장 · 위력 {sk.mult} · 치명타 {sk.crit}
                      </span>
                    </button>
                  )
                })}
              </div>

              {message && (
                <div style={{ marginTop: '10px', padding: '8px 12px', borderRadius: '12px', background: '#FFF8E2', border: '1.5px solid var(--ck-ink)', fontSize: '12.5px', fontWeight: 800 }}>
                  {message}
                </div>
              )}
            </div>
          ) : state && (
            <div className="ck-subcard-white" style={{ marginTop: '12px', fontSize: '13px', fontWeight: 700, color: 'var(--ck-ink-soft)' }}>
              아직 소속 종족이 없어 구경만 가능해요. 디스코드에서 종족 역할을 받고 채팅을 남기면 함께 싸울 수 있어요!
            </div>
          )}

          {state?.status === 'defeated' && rewards && (
            <div className="ck-subcard-white" style={{ marginTop: '12px', background: '#EDF9E6' }}>
              <div className="ck-title" style={{ fontSize: '16px', color: '#2F6B25', marginBottom: '6px' }}>오늘의 괴수 토벌 완료!</div>
              <div style={{ fontSize: '12.5px', color: 'var(--ck-ink)', lineHeight: 1.7, fontWeight: 700 }}>
                수훈 제자(MVP): <b>{rewards.mvp?.username}</b> ({fmt(rewards.mvp?.damage)} 피해) · 마무리 일격: <b>{rewards.last_hit?.username}</b><br />
                최다 피해 종족: <b>{teamConfig[rewards.top_team?.team_id]?.name || rewards.top_team?.team_id}</b> (종족 보너스 +{rewards.team_top_bonus}pt)<br />
                참가 제자 전원 +{rewards.base}pt · MVP +{rewards.mvp_bonus}pt · 마무리 +{rewards.last_hit_bonus}pt
                {myReward > 0 && <><br /><b style={{ color: '#2F6B25' }}>내가 받은 토벌 보수: +{myReward}pt</b></>}
              </div>
            </div>
          )}

          {state && (
            <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr 1fr', gap: '10px', marginTop: '12px' }}>
              <div className="ck-subcard-white">
                <div className="ck-title" style={{ fontSize: '14px', marginBottom: '8px' }}>종족별 토벌 기여도</div>
                {(state.team_damage || []).length === 0 ? (
                  <div style={{ fontSize: '12px', color: 'var(--ck-ink-faint)', fontWeight: 700 }}>아직 첫 공격 전이에요.</div>
                ) : state.team_damage.map((t) => (
                  <div key={t.team_id} style={{ marginBottom: '7px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11.5px', fontWeight: 800 }}>
                      <span>{teamConfig[t.team_id]?.name || t.team_id}</span>
                      <span>{fmt(t.damage)} <b style={{ color: '#B45309' }}>(+{fmt(t.raid_points)}pt)</b></span>
                    </div>
                    <div className="ck-meter" style={{ height: '7px', marginTop: '3px' }}>
                      <div className="ck-meter-fill" style={{ width: `${(Number(t.damage) / maxTeamDmg) * 100}%`, background: teamColor(t.team_id) }} />
                    </div>
                  </div>
                ))}
              </div>

              <div className="ck-subcard-white">
                <div className="ck-title" style={{ fontSize: '14px', marginBottom: '8px' }}>오늘의 수훈 제자 TOP 5</div>
                {(state.top_players || []).length === 0 ? (
                  <div style={{ fontSize: '12px', color: 'var(--ck-ink-faint)', fontWeight: 700 }}>아직 기록이 없어요.</div>
                ) : state.top_players.slice(0, 5).map((p, i) => (
                  <div key={`${p.username}-${i}`} style={{ display: 'flex', justifyContent: 'space-between', gap: '6px', fontSize: '12px', marginBottom: '5px', fontWeight: 800 }}>
                    <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {i + 1}위 · {p.username}
                    </span>
                    <span style={{ color: '#9A4A12' }}>{fmt(p.damage)}</span>
                  </div>
                ))}
              </div>

              <div className="ck-subcard-white">
                <div className="ck-title" style={{ fontSize: '14px', marginBottom: '8px' }}>실시간 토벌 중계</div>
                {(state.recent || []).length === 0 ? (
                  <div style={{ fontSize: '12px', color: 'var(--ck-ink-faint)', fontWeight: 700 }}>조용한 들판이에요…</div>
                ) : (
                  <div style={{ maxHeight: '150px', overflowY: 'auto' }}>
                    {state.recent.map((r) => (
                      <div key={r.id} style={{ fontSize: '11.5px', marginBottom: '4px', lineHeight: 1.4, fontWeight: 700 }}>
                        <b style={{ color: teamColor(r.team_id) }}>{r.username}</b> · {SKILL_NAME[r.skill] || r.skill}{' '}
                        <b style={{ color: r.crit ? '#B45309' : 'var(--ck-ink)' }}>{fmt(r.damage)}{r.crit ? '!' : ''}</b>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          <p style={{ margin: '11px 2px 0', fontSize: '11.5px', color: 'var(--ck-ink-soft)', fontWeight: 700 }}>
            매일 자정(한국 시간) 새 괴수가 출몰하며 토벌권 5장이 지급돼요. 첫 공격 시 소속 종족에 +300pt가 곧바로 보태집니다!
          </p>
        </>
      )}
    </section>
  )
}
