import React, { useState, useEffect, useRef, useMemo, lazy, Suspense } from 'react'
import './App.css'
import { supabase } from './supabaseClient'
import {
  LogIn, LogOut, Send, Heart, Clock, Trash2, X, Upload, MessageCircle,
  ChevronLeft, ChevronRight, RotateCcw, Shield, ExternalLink, Download, CalendarPlus, ArrowLeft,
  BookOpen, Plus, Pencil
} from 'lucide-react'
import SeasonStats from './SeasonStats'

const AdminPanel = lazy(() => import('./AdminPanel'))
const RaidGame = lazy(() => import('./RaidGame'))
const WeedGarden = lazy(() => import('./WeedGarden'))
const DungeonHub = lazy(() => import('./DungeonHub'))
const GambleBoard = lazy(() => import('./GambleBoard'))

const RAKKO_MASTER_IMAGE = '/rakko.png'

const TEAM_CONFIG = {
  rakko: { name: '랏코', image: '/rakko.png', accent: '#F4B942', pastel: '#FFF5D6' },
  chiikawa: { name: '치이카와', image: '/chiikawa.png', accent: '#FF9BB0', pastel: '#FFEFF3' },
  hachiware: { name: '하치와레', image: '/hachiware.png', accent: '#76BEF7', pastel: '#EAF6FF' },
  usagi: { name: '우사기', image: '/usagi.png', accent: '#FFD15C', pastel: '#FFF9DE' },
  momonga: { name: '모몽가', image: '/momonga.png', accent: '#B69CFF', pastel: '#F3EEFF' },
  kurimanju: { name: '카니', image: '/kurimanju.png', accent: '#FFA570', pastel: '#FFF0E5' },
  shisa: { name: '시사', image: '/shisa.png', accent: '#7BD389', pastel: '#EAF9EC' },
  // 공개 전 종족: soon: true 면 순위·게시판 선택에서 숨겨요.
  anoko: { name: '아노코', image: '/anoko.png', accent: '#C4B5A5', pastel: '#F7F2EC' },
}

const OPEN_TEAMS = Object.entries(TEAM_CONFIG).filter(([, info]) => !info.soon)
const SOON_TEAMS = Object.entries(TEAM_CONFIG).filter(([, info]) => info.soon)

const RAKKO_QUOTES = [
  '기본 자세가 제일 중요하다! 오늘도 사스마타는 잘 챙겼느냐?',
  '수련이 끝나면 달콤한 딸기 파르페를 먹으러 가자꾸나.',
  '풀이 무성하게 자랐군. 제초밭을 돌보며 마음을 다스려 보거라.',
  '혼자서 버거운 괴수도 제자들이 힘을 합치면 거뜬히 토벌할 수 있다!',
  '쉬는 것도 수련의 일부다. 따뜻한 차 한 잔 마시며 마을 회관도 둘러보거라.',
]

const getTitleByPoints = (points = 0) => {
  if (points >= 200000) return { name: '특급 제초 달인', stamp: '특급', color: '#6B3FA0', bg: '#F3EAFF' }
  if (points >= 100000) return { name: '사스마타 명수', stamp: '명수', color: '#B45309', bg: '#FFF3C4' }
  if (points >= 50000) return { name: '파르페 단골손님', stamp: '단골', color: '#BE185D', bg: '#FFE4EE' }
  if (points >= 10000) return { name: '제초 검정 1급', stamp: '1급', color: '#2F6B25', bg: '#E3F7D8' }
  return { name: '견습 제초사', stamp: '견습', color: '#6E5643', bg: '#F5EFE6' }
}

// 옵치 점수 → 티어 (봇과 같은 기준: 등급 시작점 + 디비전당 100점)
const OW_RANKS = [
  ['브론즈', 500], ['실버', 1000], ['골드', 1500], ['플래티넘', 2000],
  ['에메랄드', 2500], ['다이아', 3000], ['마스터', 3500], ['그랜드마스터', 4000], ['챔피언', 4500]
]
const owTier = (mmr) => {
  const v = Number(mmr) || 0
  let [name, base] = OW_RANKS[0]
  OW_RANKS.forEach(([n, b]) => { if (v >= b) { name = n; base = b } })
  return `${name} ${5 - Math.min(Math.max(Math.floor((v - base) / 100), 0), 4)}`
}
const OW_ROLE_LABEL = { tank: '탱', deal: '딜', heal: '힐' }
const getOwSummary = (profile) => {
  const prefs = profile?.ow_prefs
  const roles = prefs ? ['tank', 'deal', 'heal'].filter((r) => prefs[r] && prefs[r] !== 'no') : []
  if (roles.length === 0) return '미등록'
  const best = roles.reduce((a, b) => ((profile[`${b}_mmr`] || 0) > (profile[`${a}_mmr`] || 0) ? b : a))
  return `${OW_ROLE_LABEL[best]} ${owTier(profile[`${best}_mmr`])}`
}

const PROFILE_LIST_COLUMNS = 'user_id, discord_id, username, avatar_url, team_id, points'

const getMMDD = (dateStr) => {
  if (!dateStr) return ''
  const clean = String(dateStr).split('T')[0].split(' ')[0].trim()
  const parts = clean.split(/[-/.]/)
  if (parts.length >= 2) {
    const m = parts[parts.length - 2].padStart(2, '0')
    const d = parts[parts.length - 1].padStart(2, '0')
    return `${m}-${d}`
  }
  return ''
}

const getTimeStr = (dateStr) => {
  if (!dateStr) return ''
  const str = String(dateStr).trim()
  let timePart = ''
  if (str.includes('T')) {
    timePart = str.split('T')[1]
  } else if (str.includes(' ') && str.split(' ').length > 1 && str.split(' ')[1].includes(':')) {
    timePart = str.split(' ')[1]
  }
  if (!timePart) return ''
  const parts = timePart.split(':')
  if (parts.length >= 2) {
    const hh = parts[0].padStart(2, '0')
    const mm = parts[1].padStart(2, '0')
    if (hh === '00' && mm === '00') return ''
    return `${hh}:${mm}`
  }
  return ''
}

const isScheduleForDate = (schedule, targetDateStr) => {
  if (!schedule || !schedule.event_date) return false
  const isBirthday = schedule.category && schedule.category.includes('생일')
  if (isBirthday) return getMMDD(schedule.event_date) === getMMDD(targetDateStr)
  const cleanEventDate = String(schedule.event_date).split('T')[0].split(' ')[0].trim()
  const cleanTargetDate = String(targetDateStr).split('T')[0].split(' ')[0].trim()
  return cleanEventDate === cleanTargetDate
}

const DISCORD_GUILD_ID = '1529434801134637106'
const getKstToday = () => new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10)

const useIsMobile = (breakpoint = 640) => {
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== 'undefined' && window.innerWidth <= breakpoint
  )
  useEffect(() => {
    const mq = window.matchMedia(`(max-width: ${breakpoint}px)`)
    const onChange = (e) => setIsMobile(e.matches)
    setIsMobile(mq.matches)
    if (mq.addEventListener) mq.addEventListener('change', onChange)
    else mq.addListener(onChange)
    return () => {
      if (mq.removeEventListener) mq.removeEventListener('change', onChange)
      else mq.removeListener(onChange)
    }
  }, [breakpoint])
  return isMobile
}

const CATEGORY_STYLE = {
  '발로란트': { bg: '#FFE2E7', color: '#9E2A3B' },
  '오버워치': { bg: '#FFE8CC', color: '#9A4A12' },
  '종합게임': { bg: '#DCF0FF', color: '#1F5E8E' },
  '술캠': { bg: '#ECE4FF', color: '#58389E' },
  '공구': { bg: '#E2F6D5', color: '#2C6A24' },
}
const getCategoryStyle = (category) => CATEGORY_STYLE[category] || { bg: '#F5EFE6', color: '#5E4938' }

const DIARY_MOODS = [
  { id: '여행 기록', emoji: '✈️', bg: '#DCF0FF', color: '#1F5E8E' },
  { id: '하루 일기', emoji: '📖', bg: '#FFF2B8', color: '#7D4E12' },
  { id: '맛집 · 일상', emoji: '🍜', bg: '#FFE2E7', color: '#9E2A3B' },
  { id: '추억 · 사진', emoji: '📸', bg: '#E2F6D5', color: '#2C6A24' },
]
const getDiaryMood = (mood) => DIARY_MOODS.find((m) => m.id === mood) || DIARY_MOODS[0]

const parseScheduleStart = (dateStr) => {
  const m = String(dateStr || '').trim().match(/(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/)
  if (!m) return null
  return { y: +m[1], mo: +m[2], d: +m[3], hh: m[4] != null ? +m[4] : null, mm: m[5] != null ? +m[5] : null }
}

const getDDay = (dateStr) => {
  const st = parseScheduleStart(dateStr)
  if (!st) return null
  const [ty, tm, td] = getKstToday().split('-').map(Number)
  const diff = Math.round((Date.UTC(st.y, st.mo - 1, st.d) - Date.UTC(ty, tm - 1, td)) / 86400000)
  if (diff === 0) return { label: '오늘!', bg: '#FFD6E0', color: '#9E2A3B', diff }
  if (diff > 0) return { label: `D-${diff}`, bg: '#FFF2B8', color: '#7D4E12', diff }
  return { label: '지남', bg: '#F3ECE2', color: '#8F7A68', diff }
}

const pad2 = (n) => String(n).padStart(2, '0')
const getCalendarRange = (dateStr) => {
  const st = parseScheduleStart(dateStr)
  if (!st) return null
  const hasTime = st.hh != null && !(st.hh === 0 && st.mm === 0)
  if (!hasTime) {
    const next = new Date(Date.UTC(st.y, st.mo - 1, st.d + 1))
    return {
      allDay: true,
      start: `${st.y}${pad2(st.mo)}${pad2(st.d)}`,
      end: `${next.getUTCFullYear()}${pad2(next.getUTCMonth() + 1)}${pad2(next.getUTCDate())}`,
    }
  }
  const startMs = Date.UTC(st.y, st.mo - 1, st.d, st.hh, st.mm)
  const fmt = (ms) => {
    const t = new Date(ms)
    return `${t.getUTCFullYear()}${pad2(t.getUTCMonth() + 1)}${pad2(t.getUTCDate())}T${pad2(t.getUTCHours())}${pad2(t.getUTCMinutes())}00`
  }
  return { allDay: false, start: fmt(startMs), end: fmt(startMs + 2 * 3600 * 1000) }
}

const buildGoogleCalendarUrl = (sch) => {
  const range = getCalendarRange(sch.event_date)
  if (!range) return null
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: `[${sch.category || '내전'}] ${sch.title}`,
    dates: `${range.start}/${range.end}`,
    details: `랏코와 제자들 일정${sch.created_by_name ? ` (등록: ${sch.created_by_name})` : ''}`,
  })
  if (!range.allDay) params.set('ctz', 'Asia/Seoul')
  return `https://calendar.google.com/calendar/render?${params.toString()}`
}

const downloadIcs = (sch) => {
  const range = getCalendarRange(sch.event_date)
  if (!range) return
  const esc = (t) => String(t || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n')
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//rakko-disciples//schedule//KO',
    'BEGIN:VEVENT',
    `UID:schedule-${sch.id}@rakko-disciples`,
    `DTSTAMP:${stamp}`,
    range.allDay ? `DTSTART;VALUE=DATE:${range.start}` : `DTSTART;TZID=Asia/Seoul:${range.start}`,
    range.allDay ? `DTEND;VALUE=DATE:${range.end}` : `DTEND;TZID=Asia/Seoul:${range.end}`,
    `SUMMARY:${esc(`[${sch.category || '내전'}] ${sch.title}`)}`,
    `DESCRIPTION:${esc('랏코와 제자들 일정')}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ]
  const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${String(sch.title || 'schedule').replace(/[\\/:*?"<>|]/g, '_').slice(0, 40)}.ics`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

const TRAINING_SPOTS = [
  {
    id: 'weed',
    title: '초록 제초밭',
    badge: '텃밭 6칸',
    desc: '무성해진 풀을 쏙쏙 뽑아요. 운이 좋으면 반짝이는 황금 풀이 자라나요!',
    cta: '밭으로 가기',
    bg: '#EDF9E6',
    btnBg: '#A6E388',
    tagBg: '#D3F2C2',
  },
  {
    id: 'raid',
    title: '대형 괴수 토벌대',
    badge: '합동 레이드',
    desc: '모든 종족 제자들이 힘을 합쳐 오늘 나타난 거대 괴수를 물리쳐요.',
    cta: '토벌 합류하기',
    bg: '#FFF0F3',
    btnBg: '#FFB3C3',
    tagBg: '#FFD8E1',
  },
  {
    id: 'dungeon',
    title: '이상한 동굴 던전',
    badge: '솔로 · 4인 파티',
    desc: '카드를 골라 덱을 꾸리고 10층 깊은 곳의 잡초왕에게 도전해 보세요.',
    cta: '동굴 들어가기',
    bg: '#F3EEFF',
    btnBg: '#CEBFFF',
    tagBg: '#E3DAFF',
  },
  {
    id: 'subjugation',
    title: '사스마타 순발력 훈련',
    badge: '일일 보상 20회',
    desc: '수풀 속에서 괴수가 불쑥 튀어나오는 순간 재빠르게 사스마타로 찌르기!',
    cta: '훈련 시작하기',
    bg: '#FFF6E3',
    btnBg: '#FFD88A',
    tagBg: '#FFEAB8',
  },
]

export default function App() {
  const [session, setSession] = useState(null)
  const [activeTab, setActiveTab] = useState('home')
  const [trainingSpot, setTrainingSpot] = useState(null) // null(간판 허브) | weed | raid | dungeon | subjugation
  const [communityView, setCommunityView] = useState('board') // board | gamble
  const isMobile = useIsMobile()
  const [isAdmin, setIsAdmin] = useState(false)

  // 스승 랏코 대사 & 말풍선 토스트 알림
  const [quoteIdx, setQuoteIdx] = useState(0)
  const [toast, setToast] = useState('')
  const toastTimer = useRef(null)

  const notify = (msg) => {
    setToast(msg)
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(''), 3200)
  }

  const [teams, setTeams] = useState([])
  const [allProfiles, setAllProfiles] = useState([])
  const [openTeams, setOpenTeams] = useState({})
  const rankingRefreshTimer = useRef(null)

  const [subjugationStatus, setSubjugationStatus] = useState('idle')
  const [subjugationResult, setSubjugationResult] = useState(null)
  const [monsterStartTime, setMonsterStartTime] = useState(null)
  const [subjugationTimer, setSubjugationTimer] = useState(null)

  const [myTeamInfo, setMyTeamInfo] = useState(null)

  const [selectedProfileModal, setSelectedProfileModal] = useState({
    isOpen: false, loading: false, profile: null, userPosts: []
  })

  const [posts, setPosts] = useState([])
  const [postsLoaded, setPostsLoaded] = useState(false)
  const [visiblePostCount, setVisiblePostCount] = useState(10)
  const [selectedTeamFilter, setSelectedTeamFilter] = useState('all')
  const [newTitle, setNewTitle] = useState('')
  const [newContent, setNewContent] = useState('')
  const [newCategory, setNewCategory] = useState('자유')
  const [syncedTeamId, setSyncedTeamId] = useState(null)

  const [imageFile, setImageFile] = useState(null)
  const [imagePreview, setImagePreview] = useState(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const [expandedPostIds, setExpandedPostIds] = useState([])
  const [commentsMap, setCommentsMap] = useState({})
  const [commentInputs, setCommentInputs] = useState({})
  const [likedPostIds, setLikedPostIds] = useState([])

  const [schedules, setSchedules] = useState([])
  const [diaries, setDiaries] = useState([])
  const [diariesLoaded, setDiariesLoaded] = useState(false)
  const [diaryViewMode, setDiaryViewMode] = useState('day') // day | month
  const [diaryFormOpen, setDiaryFormOpen] = useState(false)
  const [editingDiaryId, setEditingDiaryId] = useState(null)
  const [diaryMood, setDiaryMood] = useState('여행 기록')
  const [diaryDateInput, setDiaryDateInput] = useState(getKstToday())
  const [diaryTitle, setDiaryTitle] = useState('')
  const [diaryContent, setDiaryContent] = useState('')
  const [diaryImageFile, setDiaryImageFile] = useState(null)
  const [diaryImagePreview, setDiaryImagePreview] = useState(null)
  const [diaryExistingImage, setDiaryExistingImage] = useState(null)
  const [diarySubmitting, setDiarySubmitting] = useState(false)

  const [currentDate, setCurrentDate] = useState(new Date())
  const [selectedDateStr, setSelectedDateStr] = useState(getKstToday())

  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current)
    if (subjugationTimer) clearTimeout(subjugationTimer)
    if (rankingRefreshTimer.current) clearTimeout(rankingRefreshTimer.current)
  }, [subjugationTimer])

  useEffect(() => {
    let cancelled = false
    const checkAdmin = async () => {
      if (!session) {
        setIsAdmin(false)
        return
      }
      const { data, error } = await supabase.rpc('is_admin')
      if (!cancelled) setIsAdmin(!error && data === true)
    }
    checkAdmin()
    return () => { cancelled = true }
  }, [session?.user?.id])

  useEffect(() => {
    if (!isAdmin && activeTab === 'admin') setActiveTab('home')
  }, [isAdmin, activeTab])

  // 커뮤니티 탭에 처음 들어갈 때만 게시글 목록 로딩 (초기 접속 최적화)
  useEffect(() => {
    if (activeTab === 'community' && !postsLoaded) {
      fetchPosts()
    }
  }, [activeTab, postsLoaded])

  // 사스마타 훈련 화면을 벗어나면 대기 타이머 정리
  useEffect(() => {
    if ((activeTab !== 'training' || trainingSpot !== 'subjugation') && subjugationStatus === 'waiting') {
      if (subjugationTimer) clearTimeout(subjugationTimer)
      setSubjugationStatus('idle')
    }
  }, [activeTab, trainingSpot, subjugationStatus, subjugationTimer])

  useEffect(() => {
    const syncUserProfile = async (currentSession) => {
      if (!currentSession?.user) return
      const user = currentSession.user
      const discordId = user.user_metadata?.provider_id || user.user_metadata?.sub || ''
      const username = user.user_metadata?.full_name || user.user_metadata?.name || '익명'
      const avatarUrl = user.user_metadata?.avatar_url || ''

      if (!discordId) return

      try {
        const { data: profiles, error } = await supabase
          .from('user_profiles')
          .select('user_id, discord_id, username, avatar_url, team_id')
          .or(`user_id.eq.${user.id},discord_id.eq.${discordId}`)

        if (error) return

        const existingProfile = profiles && profiles.length > 0 ? profiles[0] : null

        if (existingProfile) {
          if (existingProfile.username !== username || (existingProfile.avatar_url || '') !== avatarUrl) {
            await supabase.from('user_profiles').update({
              username,
              avatar_url: avatarUrl
            }).or(`user_id.eq.${user.id},discord_id.eq.${discordId}`)
          }

          if (existingProfile.team_id) {
            setSyncedTeamId(existingProfile.team_id)
            fetchMyTeamInfo(existingProfile.team_id)
          } else {
            setSyncedTeamId(null)
          }
        } else {
          await supabase.from('user_profiles').insert({
            user_id: user.id,
            discord_id: discordId,
            username,
            avatar_url: avatarUrl,
            points: 0,
            chat_count: 0
          })
        }
        const likes = await supabase.rpc('site_my_likes')
        if (Array.isArray(likes.data)) setLikedPostIds(likes.data)
      } catch (err) {}
    }

    supabase.auth.getSession().then(({ data: { session: initSession } }) => {
      setSession(initSession)
      if (initSession) syncUserProfile(initSession)
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession)
      if (newSession) syncUserProfile(newSession)
    })

    fetchTeamScores()
    fetchUserProfiles()
    fetchSchedules()
    fetchDiaries()

    return () => subscription.unsubscribe()
  }, [])

  const fetchMyTeamInfo = async (teamId) => {
    if (!teamId) return
    const { data } = await supabase
      .from('team_scores')
      .select('*')
      .eq('team_id', teamId)
      .maybeSingle()

    if (data) setMyTeamInfo(data)
  }

  const scheduleRankingRefresh = () => {
    if (rankingRefreshTimer.current) return
    rankingRefreshTimer.current = setTimeout(() => {
      rankingRefreshTimer.current = null
      fetchTeamScores()
      fetchUserProfiles()
    }, 20000)
  }

  const handleWeeded = (res) => {
    setMyTeamInfo((prev) => prev ? { ...prev, total_points: res.team_points ?? prev.total_points, weed_count: res.team_weed_count ?? prev.weed_count } : prev)
    setTeams((prev) => prev.map((t) => (t.team_id === myTeamInfo?.team_id ? { ...t, total_points: res.team_points ?? t.total_points, weed_count: res.team_weed_count ?? t.weed_count } : t)))
    scheduleRankingRefresh()
  }

  const refreshScores = () => {
    fetchTeamScores()
    fetchUserProfiles()
  }

  const fetchTeamScores = async () => {
    const { data, error } = await supabase
      .from('team_scores')
      .select('*')
      .order('total_points', { ascending: false })
    if (!error && data) setTeams(data)
  }

  const fetchUserProfiles = async () => {
    const { data, error } = await supabase
      .from('user_profiles')
      .select(PROFILE_LIST_COLUMNS)
      .eq('in_guild', true)
      .order('points', { ascending: false })
    if (!error && data) setAllProfiles(data)
  }

  const fetchPosts = async () => {
    const { data, error } = await supabase
      .from('posts')
      .select('*, comments(count)')
      .order('created_at', { ascending: false })
    if (!error && data) {
      setPosts(data)
      setPostsLoaded(true)
    }
  }

  const fetchSchedules = async () => {
    try {
      const [{ data: scheduleData, error: scheduleError }, { data: profileData, error: profileError }] = await Promise.all([
        supabase.from('schedules').select('*').order('event_date', { ascending: true }),
        supabase.from('user_profiles').select('user_id, discord_id, username, avatar_url, birthday').not('birthday', 'is', null),
      ])

      let combinedSchedules = []
      if (!scheduleError && scheduleData) combinedSchedules = [...scheduleData]

      if (!profileError && profileData) {
        const profileBirthdays = profileData
          .filter((p) => p.birthday && String(p.birthday).trim() !== '')
          .map((p) => ({
            id: `profile-bday-${p.discord_id || p.user_id}`,
            title: `${p.username} 생일`,
            category: '생일',
            event_date: p.birthday,
            created_by_name: p.username,
            created_by_avatar: p.avatar_url || RAKKO_MASTER_IMAGE
          }))

        combinedSchedules = [...combinedSchedules, ...profileBirthdays]
      }

      setSchedules(combinedSchedules)
    } catch (err) {}
  }

  const fetchDiaries = async () => {
    const { data, error } = await supabase
      .from('calendar_diaries')
      .select('*')
      .order('entry_date', { ascending: false })
      .order('id', { ascending: false })
    if (!error && data) {
      setDiaries(data)
      setDiariesLoaded(true)
    }
  }

  const handleOpenProfileModal = async (userId, authorName, authorAvatar) => {
    setSelectedProfileModal({ isOpen: true, loading: true, profile: null, userPosts: [] })
    let profileData = null
    try {
      if (userId) {
        const { data } = await supabase
          .from('user_profiles')
          .select('*')
          .or(`user_id.eq.${userId},discord_id.eq.${userId}`)
          .maybeSingle()
        profileData = data
      }
      if (!profileData && authorName) {
        const { data } = await supabase
          .from('user_profiles')
          .select('*')
          .eq('username', authorName)
          .maybeSingle()
        profileData = data
      }
    } catch (err) {}

    let postsData = []
    try {
      let query = supabase.from('posts').select('*').order('created_at', { ascending: false }).limit(5)
      if (userId) query = query.or(`user_id.eq.${userId}`)
      else if (authorName) query = query.eq('author_name', authorName)
      const { data } = await query
      if (data) postsData = data
    } catch (err) {}

    setSelectedProfileModal({
      isOpen: true,
      loading: false,
      profile: profileData || {
        username: authorName || '익명 제자',
        avatar_url: authorAvatar || RAKKO_MASTER_IMAGE,
        points: 0,
        team_id: 'rakko'
      },
      userPosts: postsData
    })
  }

  const handleCloseProfileModal = () => {
    setSelectedProfileModal({ isOpen: false, loading: false, profile: null, userPosts: [] })
  }

  const handleStartSubjugation = () => {
    if (!session) { notify('로그인이 필요한 수련이다! 오른쪽 위에서 로그인해 다오.'); return }
    setSubjugationStatus('waiting')
    const randomDelay = Math.floor(Math.random() * 2000) + 1500
    const timer = setTimeout(() => {
      setSubjugationStatus('ready')
      setMonsterStartTime(Date.now())
    }, randomDelay)
    setSubjugationTimer(timer)
  }

  const handleMonsterClick = async () => {
    if (subjugationStatus === 'waiting') {
      clearTimeout(subjugationTimer)
      notify('앗! 아직 수풀이 흔들리기만 했다. 괴수가 나온 뒤에 찔러야 한다!')
      setSubjugationStatus('idle')
      return
    }

    if (subjugationStatus === 'ready') {
      const reactionTime = Date.now() - monsterStartTime
      setSubjugationStatus('finished')
      setSubjugationResult({ reactionTime, grade: '판정 중…', points: 0 })
      const { data, error } = await supabase.rpc('site_subjugation_reward', { p_ms: reactionTime })
      if (error || !data?.ok) {
        setSubjugationResult({ reactionTime, grade: '오류', points: 0, note: error?.message || '잠시 후 다시 시도해 주세요.' })
        return
      }
      const note = data.reason === 'daily_limit' ? '오늘 보상 횟수를 다 채웠구나! (연습 수련 모드)'
        : data.reason === 'too_fast' ? '너무 성급했다! 괴수가 모습을 드러낸 뒤 눌러 다오.'
        : (data.left !== undefined ? `오늘 남은 보상 수련 ${data.left}회` : '')
      setSubjugationResult({ reactionTime, grade: data.grade, points: data.points, note })
      if (data.points > 0) scheduleRankingRefresh()
    }
  }

  const handleRetrySubjugation = () => {
    setSubjugationStatus('idle')
    setSubjugationResult(null)
  }

  const fetchCommentsForPost = async (postId) => {
    const { data, error } = await supabase
      .from('comments')
      .select('*')
      .eq('post_id', postId)
      .order('created_at', { ascending: true })

    if (!error && data) {
      setCommentsMap((prev) => ({ ...prev, [postId]: data }))
    }
  }

  const toggleComments = (postId) => {
    if (expandedPostIds.includes(postId)) {
      setExpandedPostIds(expandedPostIds.filter((id) => id !== postId))
    } else {
      setExpandedPostIds([...expandedPostIds, postId])
      fetchCommentsForPost(postId)
    }
  }

  const handleCreateComment = async (postId, e) => {
    e.preventDefault()
    if (!session) { notify('로그인한 뒤에 댓글을 남길 수 있어요!'); return }

    const content = (commentInputs[postId] || '').trim()
    if (!content) { notify('댓글 내용을 적어 주세요.'); return }

    const authorName = session.user.user_metadata?.full_name || session.user.user_metadata?.name || '무명 제자'
    const avatarUrl = session.user.user_metadata?.avatar_url || ''

    const { error } = await supabase.from('comments').insert([
      {
        post_id: postId,
        user_id: session.user.id,
        author_name: authorName,
        avatar_url: avatarUrl,
        content,
      }
    ])

    if (error) {
      notify('댓글 등록에 실패했어요: ' + error.message)
    } else {
      setCommentInputs((prev) => ({ ...prev, [postId]: '' }))
      fetchCommentsForPost(postId)
      fetchPosts()
    }
  }

  const handleDeleteComment = async (commentId, postId, commentUserId) => {
    if (!session) return
    if (session.user.id !== commentUserId) {
      notify('내가 적은 댓글만 지울 수 있어요.')
      return
    }
    if (!window.confirm('이 댓글을 지울까요?')) return

    const { error } = await supabase.from('comments').delete().eq('id', commentId)
    if (error) {
      notify('삭제 중 문제가 생겼어요: ' + error.message)
    } else {
      fetchCommentsForPost(postId)
      fetchPosts()
    }
  }

  const handleImageChange = (e) => {
    const file = e.target.files[0]
    if (!file) return
    if (!file.type.startsWith('image/')) { notify('그림(이미지) 파일만 올릴 수 있어요.'); return }
    if (file.size > 5 * 1024 * 1024) { notify('사진 크기는 5MB 이하만 올릴 수 있어요.'); return }

    setImageFile(file)
    setImagePreview(URL.createObjectURL(file))
  }

  const handleRemoveImage = () => {
    setImageFile(null)
    setImagePreview(null)
  }

  const handleCreatePost = async (e) => {
    e.preventDefault()
    if (!session) { notify('로그인한 뒤에 글을 남길 수 있어요!'); return }
    if (!myTeamId) { notify('소속 종족이 없어 글을 작성할 수 없어요. 디스코드에서 종족 역할을 확인해 주세요!'); return }
    if (!newTitle.trim() || !newContent.trim()) { notify('제목과 이야기를 모두 적어 주세요.'); return }

    setIsSubmitting(true)
    const authorName = session.user.user_metadata?.full_name || session.user.user_metadata?.name || '무명 제자'
    const userId = session.user.id

    let uploadedImageUrl = null
    if (imageFile) {
      const fileExt = imageFile.name.split('.').pop()
      const fileName = `${Date.now()}_${Math.random().toString(36).substring(2)}.${fileExt}`

      const { error: uploadError } = await supabase.storage.from('post-images').upload(fileName, imageFile)
      if (uploadError) {
        notify('사진 업로드 실패: ' + uploadError.message)
        setIsSubmitting(false)
        return
      }
      const { data: urlData } = supabase.storage.from('post-images').getPublicUrl(fileName)
      uploadedImageUrl = urlData.publicUrl
    }

    const { error } = await supabase.from('posts').insert([
      {
        user_id: userId,
        author_name: authorName,
        team_id: myTeamId,
        category: newCategory,
        title: newTitle.trim(),
        content: newContent.trim(),
        image_url: uploadedImageUrl
      }
    ])

    setIsSubmitting(false)
    if (error) {
      notify('글 작성 중 문제가 생겼어요: ' + error.message)
    } else {
      setNewTitle('')
      setNewContent('')
      setImageFile(null)
      setImagePreview(null)
      notify('내 종족 담벼락에 새 글을 붙였어요!')
      fetchPosts()
    }
  }

  const resetDiaryForm = () => {
    setDiaryFormOpen(false)
    setEditingDiaryId(null)
    setDiaryMood('여행 기록')
    setDiaryDateInput(selectedDateStr || kstTodayStr)
    setDiaryTitle('')
    setDiaryContent('')
    setDiaryImageFile(null)
    setDiaryImagePreview(null)
    setDiaryExistingImage(null)
  }

  const openNewDiaryForm = (dateStr = selectedDateStr) => {
    if (!session) { notify('로그인한 뒤에 일기를 남길 수 있어요!'); return }
    setEditingDiaryId(null)
    setDiaryMood('여행 기록')
    setDiaryDateInput(dateStr || kstTodayStr)
    setDiaryTitle('')
    setDiaryContent('')
    setDiaryImageFile(null)
    setDiaryImagePreview(null)
    setDiaryExistingImage(null)
    setDiaryFormOpen(true)
  }

  const openEditDiaryForm = (entry) => {
    setEditingDiaryId(entry.id)
    setDiaryMood(entry.mood || '여행 기록')
    setDiaryDateInput(String(entry.entry_date).slice(0, 10))
    setDiaryTitle(entry.title || '')
    setDiaryContent(entry.content || '')
    setDiaryImageFile(null)
    setDiaryImagePreview(entry.image_url || null)
    setDiaryExistingImage(entry.image_url || null)
    setDiaryFormOpen(true)
  }

  const handleDiaryImageChange = (e) => {
    const file = e.target.files[0]
    if (!file) return
    if (!file.type.startsWith('image/')) { notify('그림(이미지) 파일만 올릴 수 있어요.'); return }
    if (file.size > 5 * 1024 * 1024) { notify('사진 크기는 5MB 이하만 올릴 수 있어요.'); return }
    setDiaryImageFile(file)
    setDiaryImagePreview(URL.createObjectURL(file))
  }

  const handleRemoveDiaryImage = () => {
    setDiaryImageFile(null)
    setDiaryImagePreview(null)
    setDiaryExistingImage(null)
  }

  const handleSaveDiary = async (e) => {
    e.preventDefault()
    if (!session) { notify('로그인한 뒤에 일기를 남길 수 있어요!'); return }
    if (!diaryDateInput) { notify('날짜를 선택해 주세요.'); return }
    if (!diaryTitle.trim() || !diaryContent.trim()) { notify('제목과 일기 내용을 모두 적어 주세요.'); return }

    setDiarySubmitting(true)
    let finalImageUrl = diaryExistingImage
    if (diaryImageFile) {
      const fileExt = diaryImageFile.name.split('.').pop()
      const fileName = `diary/${Date.now()}_${Math.random().toString(36).substring(2)}.${fileExt}`
      const { error: uploadError } = await supabase.storage.from('post-images').upload(fileName, diaryImageFile)
      if (uploadError) {
        notify('사진 업로드 실패: ' + uploadError.message)
        setDiarySubmitting(false)
        return
      }
      const { data: urlData } = supabase.storage.from('post-images').getPublicUrl(fileName)
      finalImageUrl = urlData.publicUrl
    }

    const authorName = session.user.user_metadata?.full_name || session.user.user_metadata?.name || '무명 제자'
    const avatarUrl = session.user.user_metadata?.avatar_url || ''
    let error = null

    if (editingDiaryId) {
      const res = await supabase
        .from('calendar_diaries')
        .update({
          entry_date: diaryDateInput,
          mood: diaryMood,
          title: diaryTitle.trim(),
          content: diaryContent.trim(),
          image_url: finalImageUrl,
          updated_at: new Date().toISOString(),
        })
        .eq('id', editingDiaryId)
      error = res.error
    } else {
      const res = await supabase.from('calendar_diaries').insert([
        {
          entry_date: diaryDateInput,
          user_id: session.user.id,
          discord_id: myDiscordId || null,
          author_name: authorName,
          author_avatar: avatarUrl,
          team_id: myTeamId,
          mood: diaryMood,
          title: diaryTitle.trim(),
          content: diaryContent.trim(),
          image_url: finalImageUrl,
        }
      ])
      error = res.error
    }

    setDiarySubmitting(false)
    if (error) {
      notify('일기 저장 실패: ' + error.message)
    } else {
      setSelectedDateStr(diaryDateInput)
      const [yy, mm] = diaryDateInput.split('-').map(Number)
      if (yy && mm) setCurrentDate(new Date(yy, mm - 1, 1))
      notify(editingDiaryId ? '일기를 수정했어요!' : '수첩에 새 일기를 남겼어요!')
      resetDiaryForm()
      fetchDiaries()
    }
  }

  const handleDeleteDiary = async (entry) => {
    if (!session) return
    if (session.user.id !== entry.user_id && !isAdmin) {
      notify('내가 쓴 일기만 지울 수 있어요.')
      return
    }
    if (!window.confirm(`'${entry.title}' 일기를 지울까요?`)) return

    const { error } = await supabase.from('calendar_diaries').delete().eq('id', entry.id)
    if (error) notify('삭제 실패: ' + error.message)
    else {
      notify('일기를 지웠어요.')
      fetchDiaries()
    }
  }

  const handleDeletePost = async (postId, postUserId) => {
    if (!session) return
    if (session.user.id !== postUserId) { notify('내가 쓴 글만 지울 수 있어요.'); return }
    if (!window.confirm('정말 이 게시글을 지울까요?')) return

    const { error } = await supabase.from('posts').delete().eq('id', postId)
    if (error) notify('삭제 실패: ' + error.message)
    else {
      notify('게시글을 떼어냈어요.')
      fetchPosts()
    }
  }

  const handleLikePost = async (postId) => {
    if (!session) { notify('로그인하면 하트를 누를 수 있어요!'); return }
    const { data, error } = await supabase.rpc('site_toggle_like', { p_post_id: postId })
    if (error || !data?.ok) return
    setLikedPostIds((prev) => (data.liked ? [...new Set([...prev, postId])] : prev.filter((id) => id !== postId)))
    setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, likes: data.likes } : p)))
  }

  const handleDiscordLogin = async () => {
    await supabase.auth.signInWithOAuth({
      provider: 'discord',
      options: { redirectTo: window.location.origin },
    })
  }

  const handleLogout = async () => { await supabase.auth.signOut() }

  const filteredPosts = useMemo(() => (
    selectedTeamFilter === 'all'
      ? posts
      : posts.filter((p) => p.team_id === selectedTeamFilter)
  ), [posts, selectedTeamFilter])

  const shownPosts = useMemo(
    () => filteredPosts.slice(0, visiblePostCount),
    [filteredPosts, visiblePostCount]
  )

  const year = currentDate.getFullYear()
  const month = currentDate.getMonth()
  const firstDayOfWeek = new Date(year, month, 1).getDay()
  const daysInMonth = new Date(year, month + 1, 0).getDate()

  const prevMonth = () => setCurrentDate(new Date(year, month - 1, 1))
  const nextMonth = () => setCurrentDate(new Date(year, month + 1, 1))

  const currentTeamWeedCount = myTeamInfo?.weed_count || 0
  const membersByTeam = useMemo(() => {
    const map = {}
    allProfiles.forEach((p) => { if (p.team_id) (map[p.team_id] = map[p.team_id] || []).push(p) })
    return map
  }, [allProfiles])

  const kstTodayStr = getKstToday()
  const currentMonthPrefix = `${year}-${String(month + 1).padStart(2, '0')}`
  const selectedSchedules = useMemo(
    () => schedules.filter((s) => isScheduleForDate(s, selectedDateStr)),
    [schedules, selectedDateStr]
  )
  const selectedDiaries = useMemo(
    () => diaries.filter((d) => String(d.entry_date).slice(0, 10) === selectedDateStr),
    [diaries, selectedDateStr]
  )
  const monthDiaries = useMemo(
    () => diaries.filter((d) => String(d.entry_date).slice(0, 7) === currentMonthPrefix),
    [diaries, currentMonthPrefix]
  )

  // 광장 상단에 띄워줄 오늘·다가오는 일정 (7일 이내 최대 2개)
  const upcomingSchedules = useMemo(() => {
    const todayMMDD = getMMDD(kstTodayStr)
    const list = []
    schedules.forEach((s) => {
      const isBday = s.category && s.category.includes('생일')
      if (isBday) {
        if (getMMDD(s.event_date) === todayMMDD) list.push({ ...s, _diff: 0, _label: '오늘 생일!' })
      } else {
        const d = getDDay(s.event_date)
        if (d && d.diff >= 0 && d.diff <= 7) list.push({ ...s, _diff: d.diff, _label: d.label })
      }
    })
    return list.sort((a, b) => a._diff - b._diff).slice(0, 2)
  }, [schedules, kstTodayStr])

  const myDiscordId = session?.user?.user_metadata?.provider_id || session?.user?.user_metadata?.sub || ''
  const myProfileInList = useMemo(() => {
    if (!session?.user?.id) return null
    return allProfiles.find(
      (p) => p.user_id === session.user.id || (myDiscordId && p.discord_id === myDiscordId)
    ) || null
  }, [allProfiles, session?.user?.id, myDiscordId])
  const myTeamId = myProfileInList?.team_id || syncedTeamId || null

  const renderScheduleCard = (sch) => {
    const isBirthday = sch.category && sch.category.includes('생일')
    const timeStr = !isBirthday ? getTimeStr(sch.event_date) : ''
    const dday = !isBirthday ? getDDay(sch.event_date) : null
    const catStyle = getCategoryStyle(sch.category)
    const isPast = dday && dday.diff < 0
    const discordUrl = DISCORD_GUILD_ID && sch.discord_thread_id
      ? `https://discord.com/channels/${DISCORD_GUILD_ID}/${sch.discord_thread_id}`
      : null
    const googleUrl = !isBirthday ? buildGoogleCalendarUrl(sch) : null

    return (
      <div
        key={sch.id}
        className="ck-subcard-white"
        style={{
          background: isBirthday ? '#FFF3F6' : '#FFFEFA',
          opacity: isPast ? 0.72 : 1,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
          {isBirthday ? (
            <img
              src={sch.created_by_avatar || RAKKO_MASTER_IMAGE}
              alt="생일자"
              style={{ width: '44px', height: '44px', borderRadius: '50%', border: '2px solid var(--ck-ink)', objectFit: 'cover', flexShrink: 0, background: '#fff' }}
            />
          ) : (
            <div className="ck-title" style={{
              width: '44px', height: '44px', borderRadius: '14px', background: catStyle.bg,
              border: '2px solid var(--ck-ink)', display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: '13px', color: catStyle.color, flexShrink: 0
            }}>
              {String(sch.category || '일정').slice(0, 2)}
            </div>
          )}

          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="ck-title" style={{ fontSize: '16px', color: 'var(--ck-ink)', wordBreak: 'break-word', lineHeight: 1.35 }}>
              {sch.title}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginTop: '6px' }}>
              <span className="ck-badge" style={{ background: isBirthday ? '#FFD9E5' : catStyle.bg, color: isBirthday ? '#9E2A4B' : catStyle.color }}>
                {isBirthday ? '생일 축하' : (sch.category || '모임')}
              </span>
              {timeStr && (
                <span className="ck-badge" style={{ background: '#FFFDF7' }}>
                  <Clock size={11} /> {timeStr}
                </span>
              )}
              {dday && (
                <span className="ck-badge" style={{ background: dday.bg, color: dday.color }}>
                  {dday.label}
                </span>
              )}
            </div>

            {sch.created_by_name && (
              <div style={{ marginTop: '7px', display: 'flex', alignItems: 'center', gap: '5px', fontSize: '12px', color: 'var(--ck-ink-soft)', fontWeight: 700 }}>
                {sch.created_by_avatar && (
                  <img src={sch.created_by_avatar} alt="" style={{ width: '16px', height: '16px', borderRadius: '50%', border: '1px solid var(--ck-ink)' }} />
                )}
                <span>적어둔 제자: {sch.created_by_name}</span>
              </div>
            )}
          </div>
        </div>

        {(discordUrl || googleUrl) && (
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '11px', paddingTop: '10px', borderTop: '1.5px dashed var(--ck-line)' }}>
            {discordUrl && (
              <a href={discordUrl} target="_blank" rel="noopener noreferrer" className="ck-btn ck-btn-sky" style={{ padding: '6px 12px', fontSize: '12px' }}>
                <ExternalLink size={13} /> 디스코드 모임방
              </a>
            )}
            {googleUrl && (
              <a href={googleUrl} target="_blank" rel="noopener noreferrer" className="ck-btn ck-btn-white" style={{ padding: '6px 12px', fontSize: '12px' }}>
                <CalendarPlus size={13} /> 구글 캘린더
              </a>
            )}
            {googleUrl && (
              <button type="button" onClick={() => downloadIcs(sch)} className="ck-btn ck-btn-white" style={{ padding: '6px 12px', fontSize: '12px' }}>
                <Download size={13} /> 일정 파일(.ics)
              </button>
            )}
          </div>
        )}
      </div>
    )
  }

  const communityToggle = (
    <div style={{ display: 'flex', gap: '8px', marginBottom: '14px' }}>
      {[
        ['board', '마을 담벼락 (게시판)', '#FFE79B'],
        ['gamble', '도토리 주사위장', '#FFD6E0'],
      ].map(([id, label, bg]) => {
        const active = communityView === id
        return (
          <button
            key={id}
            type="button"
            onClick={() => setCommunityView(id)}
            className="ck-title"
            style={{
              flex: 1, padding: '10px 12px', borderRadius: '14px', fontSize: '14px', cursor: 'pointer',
              border: '2px solid var(--ck-ink)',
              background: active ? bg : '#FFFFFF',
              color: active ? 'var(--ck-ink)' : 'var(--ck-ink-soft)',
              boxShadow: active ? '0 2px 0 var(--ck-ink)' : '0 3px 0 var(--ck-ink)',
              transform: active ? 'translateY(1px)' : 'none',
            }}
          >
            {label}
          </button>
        )
      })}
    </div>
  )

  const lazyFallback = (
    <div className="card" style={{ textAlign: 'center', padding: '32px 16px', background: '#FFFDF7' }}>
      <div className="ck-title" style={{ fontSize: '16px', color: 'var(--ck-ink)' }}>잠시만 기다려 주세요…</div>
      <p style={{ margin: '4px 0 0', fontSize: '12px', color: 'var(--ck-ink-soft)', fontWeight: 700 }}>마을 장비를 꺼내오고 있어요!</p>
    </div>
  )

  return (
    <div style={{ maxWidth: '840px', margin: '0 auto', padding: isMobile ? '12px 10px 36px' : '22px 16px 48px' }}>
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Gowun+Dodum&family=Jua&display=swap" />
      {/* 1. 상단 마을 간판 헤더 */}
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: isMobile ? '14px' : '18px', gap: '10px' }}>
        <div
          onClick={() => { setActiveTab('home'); setTrainingSpot(null) }}
          style={{ display: 'flex', alignItems: 'center', gap: '11px', cursor: 'pointer' }}
        >
          <div style={{
            width: isMobile ? '48px' : '54px', height: isMobile ? '48px' : '54px',
            borderRadius: '18px', background: '#FFE79B', border: '2.5px solid var(--ck-ink)',
            boxShadow: '0 3px 0 var(--ck-ink)', padding: '3px', flexShrink: 0, overflow: 'hidden'
          }}>
            <img
              src={RAKKO_MASTER_IMAGE}
              alt="스승 랏코"
              style={{ width: '100%', height: '100%', borderRadius: '13px', objectFit: 'cover', background: '#fff' }}
            />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <h1 className="ck-title" style={{ margin: 0, fontSize: isMobile ? '20px' : '24px', color: 'var(--ck-ink)' }}>
                랏코와 제자들
              </h1>
              {!isMobile && <span className="ck-tape">제초 & 토벌 수련장</span>}
            </div>
            <p style={{ margin: '2px 0 0 0', color: 'var(--ck-ink-soft)', fontSize: isMobile ? '11px' : '12.5px', fontWeight: 700 }}>
              오늘도 달콤한 파르페 한 입, 힘차게 수련해요!
            </p>
          </div>
        </div>

        {session ? (
          <div
            onClick={() => handleOpenProfileModal(session.user.id, session.user.user_metadata?.full_name, session.user.user_metadata?.avatar_url)}
            style={{
              display: 'flex', alignItems: 'center', gap: '8px', background: '#FFFFFF',
              padding: '5px 11px 5px 6px', borderRadius: '999px', border: '2px solid var(--ck-ink)',
              boxShadow: '0 3px 0 var(--ck-ink)', cursor: 'pointer'
            }}
            title="내 제자 수첩 열기"
          >
            <img
              src={session.user.user_metadata?.avatar_url || RAKKO_MASTER_IMAGE}
              alt="내 프로필"
              style={{ width: '30px', height: '30px', borderRadius: '50%', border: '1.5px solid var(--ck-ink)', objectFit: 'cover' }}
            />
            <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.15 }}>
              <span style={{ fontWeight: 800, fontSize: '12.5px', maxWidth: isMobile ? '76px' : '150px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {session.user.user_metadata?.full_name}
              </span>
              {myProfileInList && (
                <span style={{ fontSize: '10.5px', fontWeight: 800, color: '#B45309' }}>
                  {Number(myProfileInList.points || 0).toLocaleString()} pt
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); handleLogout() }}
              aria-label="로그아웃"
              style={{ border: 'none', background: '#FFE4E8', borderRadius: '50%', width: '24px', height: '24px', cursor: 'pointer', color: '#9E2A3B', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0 }}
            >
              <LogOut size={13} />
            </button>
          </div>
        ) : (
          <button onClick={handleDiscordLogin} className="ck-btn ck-btn-pink">
            <LogIn size={15} /> 디스코드 입장
          </button>
        )}
      </header>

      {/* 2. 메인 네비게이션 탭 (이모지+아이콘 중복 제거, 깔끔한 스티커 탭) */}
      <nav className="ck-nav">
        {[
          { id: 'home', label: '마을 광장', bg: '#FFE79B' },
          { id: 'training', label: '수련터', bg: '#E2F6D5' },
          { id: 'community', label: '마을 회관', bg: '#FFD9E2' },
          { id: 'calendar', label: '일정 수첩', bg: '#DCF0FF' },
        ].map((t) => {
          const active = activeTab === t.id
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`ck-tab ${active ? 'is-active' : ''}`}
              style={{ background: active ? t.bg : '#FFFFFF' }}
            >
              {t.label}
            </button>
          )
        })}

        {isAdmin && (
          <button
            type="button"
            onClick={() => setActiveTab('admin')}
            className={`ck-tab ${activeTab === 'admin' ? 'is-active' : ''}`}
            style={{ background: activeTab === 'admin' ? '#ECE4FF' : '#FFFFFF' }}
          >
            <Shield size={14} /> 관리실
          </button>
        )}
      </nav>

      {/* ========================================================= */}
      {/* [PAGE 1] 마을 광장 (홈) */}
      {/* ========================================================= */}
      {activeTab === 'home' && (
        <>
          {/* 스승 랏코의 말풍선 & 다가오는 일정 미니 보드 */}
          <section className="card" style={{ background: '#FFFCF2', padding: isMobile ? '14px' : '16px 18px' }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
              <div style={{ textAlign: 'center', flexShrink: 0 }}>
                <img
                  src={RAKKO_MASTER_IMAGE}
                  alt="랏코 스승"
                  style={{ width: '48px', height: '48px', borderRadius: '50%', border: '2px solid var(--ck-ink)', background: '#FFE79B', objectFit: 'cover' }}
                />
                <div className="ck-title" style={{ fontSize: '11px', marginTop: '2px', color: 'var(--ck-ink)' }}>랏코 스승</div>
              </div>

              <div className="ck-bubble" style={{ flex: 1 }}>
                <div style={{ fontSize: '13.5px', fontWeight: 800, lineHeight: 1.5, color: 'var(--ck-ink)' }}>
                  “{RAKKO_QUOTES[quoteIdx]}”
                </div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '9px' }}>
                  <button
                    type="button"
                    onClick={() => setQuoteIdx((i) => (i + 1) % RAKKO_QUOTES.length)}
                    className="ck-btn ck-btn-white"
                    style={{ padding: '4px 11px', fontSize: '11.5px' }}
                  >
                    다른 조언 듣기
                  </button>
                  <button
                    type="button"
                    onClick={() => { setActiveTab('training'); setTrainingSpot(null) }}
                    className="ck-btn ck-btn-mint"
                    style={{ padding: '4px 12px', fontSize: '11.5px' }}
                  >
                    수련터로 출발 →
                  </button>
                </div>
              </div>
            </div>

            {upcomingSchedules.length > 0 && (
              <div style={{ marginTop: '12px', paddingTop: '11px', borderTop: '1.5px dashed var(--ck-line)', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="ck-title" style={{ fontSize: '13px', color: 'var(--ck-ink-soft)' }}>곧 열리는 마을 모임</span>
                  <button
                    type="button"
                    onClick={() => setActiveTab('calendar')}
                    style={{ border: 'none', background: 'none', fontSize: '12px', fontWeight: 800, color: '#9A4A12', cursor: 'pointer', padding: 0 }}
                  >
                    일정 수첩 보기 ›
                  </button>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: isMobile || upcomingSchedules.length === 1 ? '1fr' : '1fr 1fr', gap: '8px' }}>
                  {upcomingSchedules.map((s) => {
                    const st = getCategoryStyle(s.category)
                    const tm = getTimeStr(s.event_date)
                    return (
                      <div
                        key={s.id}
                        onClick={() => {
                          if (!s.category?.includes('생일') && s.event_date) {
                            setSelectedDateStr(String(s.event_date).slice(0, 10))
                          }
                          setActiveTab('calendar')
                        }}
                        style={{
                          display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px',
                          background: '#FFFFFF', border: '1.5px solid var(--ck-ink)', borderRadius: '12px',
                          padding: '8px 11px', cursor: 'pointer'
                        }}
                      >
                        <div style={{ minWidth: 0, display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <span className="ck-badge" style={{ background: st.bg, color: st.color }}>{s.category || '모임'}</span>
                          <span style={{ fontSize: '12.5px', fontWeight: 800, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {s.title}
                          </span>
                        </div>
                        <span className="ck-badge" style={{ background: '#FFF2B8', flexShrink: 0 }}>
                          {s._label}{tm ? ` · ${tm}` : ''}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
          </section>

          <SeasonStats supabase={supabase} teamConfig={TEAM_CONFIG} isMobile={isMobile} />

          {/* 종족별 순위표 */}
          {(() => {
            const rankTeams = teams.filter((t) => !TEAM_CONFIG[t.team_id]?.soon)
            const topPts = Math.max(1, ...rankTeams.map((t) => t.total_points || 0))
            const RANK_TAG = ['1위', '2위', '3위']
            const RANK_BG = ['#FFD86B', '#DCEBFF', '#FFC9A3']
            const SHOW = 6
            return (
              <section className="card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '14px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <h2 className="ck-title" style={{ margin: 0, fontSize: '20px', color: 'var(--ck-ink)' }}>
                      이달의 종족 수련 순위
                    </h2>
                    <span className="ck-tape" style={{ background: '#FFF2B8' }}>실시간 집계</span>
                  </div>
                  <span style={{ fontSize: '12px', color: 'var(--ck-ink-soft)', fontWeight: 700 }}>
                    제자 이름을 누르면 수련 수첩이 열려요
                  </span>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {rankTeams.map((team, index) => {
                    const cfg = TEAM_CONFIG[team.team_id] || TEAM_CONFIG.rakko
                    const members = membersByTeam[team.team_id] || []
                    const pts = team.total_points || 0
                    const pct = Math.max(3, Math.round((pts / topPts) * 100))
                    const open = !!openTeams[team.team_id]
                    const shown = open ? members : members.slice(0, SHOW)
                    const first = index === 0
                    return (
                      <div
                        key={team.team_id}
                        style={{
                          padding: '14px',
                          borderRadius: '18px',
                          background: first ? '#FFF8DC' : cfg.pastel || '#FFFEFA',
                          border: '2px solid var(--ck-ink)',
                          boxShadow: first ? '0 3px 0 var(--ck-ink)' : '0 2px 0 var(--ck-line)',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                          <div
                            className="ck-title"
                            style={{
                              minWidth: '40px', padding: '4px 8px', textAlign: 'center', borderRadius: '999px',
                              border: '2px solid var(--ck-ink)',
                              background: index < 3 ? RANK_BG[index] : '#FFFFFF',
                              fontSize: '13px', color: 'var(--ck-ink)', flexShrink: 0
                            }}
                          >
                            {index < 3 ? RANK_TAG[index] : `${index + 1}위`}
                          </div>

                          <img
                            src={cfg.image || RAKKO_MASTER_IMAGE}
                            alt={team.team_name}
                            style={{
                              width: '46px', height: '46px', borderRadius: '50%',
                              border: '2px solid var(--ck-ink)', objectFit: 'cover',
                              backgroundColor: '#fff', flexShrink: 0
                            }}
                          />

                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div className="ck-title" style={{ fontSize: '17px', color: 'var(--ck-ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {team.team_name}
                            </div>
                            <div style={{ fontSize: '12px', color: 'var(--ck-ink-soft)', fontWeight: 700 }}>
                              소속 제자 {members.length}명
                            </div>
                          </div>

                          <div style={{ textAlign: 'right', flexShrink: 0 }}>
                            <span className="ck-title" style={{ fontSize: isMobile ? '20px' : '23px', color: first ? '#B45309' : 'var(--ck-ink)' }}>
                              {pts.toLocaleString()}
                            </span>
                            <span className="ck-title" style={{ fontSize: '12px', color: 'var(--ck-ink-soft)', marginLeft: '3px' }}>pt</span>
                          </div>
                        </div>

                        <div className="ck-meter" style={{ margin: '11px 0 10px' }}>
                          <div
                            className="ck-meter-fill"
                            style={{ width: `${pct}%`, background: cfg.accent || '#F4B942' }}
                          />
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          {members.length === 0 ? (
                            <span style={{ fontSize: '12px', color: 'var(--ck-ink-faint)', fontWeight: 700 }}>아직 합류한 제자가 없어요.</span>
                          ) : (
                            shown.map((member) => (
                              <button
                                type="button"
                                key={member.id || member.user_id || member.discord_id}
                                onClick={() => handleOpenProfileModal(member.user_id, member.username, member.avatar_url)}
                                style={{
                                  display: 'inline-flex', alignItems: 'center', gap: '5px',
                                  background: '#FFFFFF', border: '1.5px solid var(--ck-ink)',
                                  padding: '3px 10px 3px 4px', borderRadius: '999px',
                                  cursor: 'pointer', fontSize: '12px', fontWeight: 800, color: 'var(--ck-ink)'
                                }}
                              >
                                <img src={member.avatar_url || RAKKO_MASTER_IMAGE} alt="" style={{ width: '18px', height: '18px', borderRadius: '50%', objectFit: 'cover', border: '1px solid var(--ck-ink)' }} />
                                <span>{member.username}</span>
                              </button>
                            ))
                          )}
                          {members.length > SHOW && (
                            <button
                              type="button"
                              onClick={() => setOpenTeams((o) => ({ ...o, [team.team_id]: !o[team.team_id] }))}
                              style={{ border: 'none', background: 'transparent', color: '#9A4A12', fontSize: '12px', fontWeight: 800, cursor: 'pointer', padding: '3px 6px', textDecoration: 'underline' }}
                            >
                              {open ? '접어두기' : `+${members.length - SHOW}명 더 보기`}
                            </button>
                          )}
                        </div>
                      </div>
                    )
                  })}

                  {SOON_TEAMS.map(([id, info]) => (
                    <div key={id} style={{
                      display: 'flex', alignItems: 'center', gap: '12px', padding: '12px 14px', borderRadius: '18px',
                      background: '#F7F2EA', border: '2px dashed var(--ck-ink-faint)',
                    }}>
                      <div className="ck-title" style={{ width: '40px', textAlign: 'center', fontSize: '13px', color: 'var(--ck-ink-soft)' }}>비밀</div>
                      <div className="ck-title" style={{ width: '44px', height: '44px', borderRadius: '50%', background: '#E9DFD3', border: '2px dashed var(--ck-ink-soft)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '20px', color: 'var(--ck-ink-soft)', flexShrink: 0 }}>?</div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="ck-title" style={{ fontSize: '16px', color: 'var(--ck-ink-soft)' }}>{info.name}</div>
                        <div style={{ fontSize: '12px', color: 'var(--ck-ink-faint)', fontWeight: 700 }}>곧 마을에 찾아옵니다</div>
                      </div>
                      <span className="ck-badge" style={{ background: '#EFE6DA', color: 'var(--ck-ink-soft)' }}>준비 중</span>
                    </div>
                  ))}
                </div>
              </section>
            )
          })()}
        </>
      )}

      {/* ========================================================= */}
      {/* [PAGE 2] 수련터 (간판형 입장 허브 — 선택한 게임만 마운트) */}
      {/* ========================================================= */}
      {activeTab === 'training' && (
        <>
          {trainingSpot === null ? (
            <section className="card" style={{ background: '#FFFCF2' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '14px' }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <h2 className="ck-title" style={{ margin: 0, fontSize: '20px' }}>마을 수련터 이정표</h2>
                    <span className="ck-tape" style={{ background: '#E2F6D5' }}>원하는 곳으로 입장!</span>
                  </div>
                  <p style={{ margin: '3px 0 0', fontSize: '12.5px', color: 'var(--ck-ink-soft)', fontWeight: 700 }}>
                    수련하고 싶은 간판을 골라 눌러 보세요. 모은 포인트는 우리 종족 점수에 더해져요!
                  </p>
                </div>
              </div>

              <div className="ck-signboard-grid">
                {TRAINING_SPOTS.map((spot) => (
                  <div
                    key={spot.id}
                    onClick={() => setTrainingSpot(spot.id)}
                    className="ck-signboard"
                    style={{ background: spot.bg }}
                  >
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
                        <span className="ck-title" style={{ fontSize: '18px', color: 'var(--ck-ink)' }}>{spot.title}</span>
                        <span className="ck-badge" style={{ background: spot.tagBg }}>{spot.badge}</span>
                      </div>
                      <p style={{ margin: 0, fontSize: '13px', color: 'var(--ck-ink-soft)', fontWeight: 700, lineHeight: 1.5 }}>
                        {spot.desc}
                      </p>
                    </div>

                    <div style={{ marginTop: '14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      {spot.id === 'weed' && myTeamInfo ? (
                        <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#2F6B25' }}>
                          우리 종족 누적 {Number(currentTeamWeedCount).toLocaleString()}회
                        </span>
                      ) : <span />}
                      <span className="ck-btn" style={{ background: spot.btnBg, padding: '6px 14px', fontSize: '12.5px' }}>
                        {spot.cta} →
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : (
            <>
              {/* 수련터 내부 빠른 이동 바 */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap', marginBottom: '12px' }}>
                <button
                  type="button"
                  onClick={() => setTrainingSpot(null)}
                  className="ck-btn ck-btn-white"
                  style={{ padding: '7px 13px', fontSize: '12.5px' }}
                >
                  <ArrowLeft size={14} /> 수련터 간판으로
                </button>

                <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', paddingBottom: '2px' }}>
                  {TRAINING_SPOTS.map((s) => {
                    const on = trainingSpot === s.id
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setTrainingSpot(s.id)}
                        className="ck-badge"
                        style={{
                          padding: '5px 11px', fontSize: '12px', cursor: 'pointer',
                          background: on ? s.btnBg : '#FFFFFF',
                          boxShadow: on ? '0 2px 0 var(--ck-ink)' : 'none',
                        }}
                      >
                        {s.title}
                      </button>
                    )
                  })}
                </div>
              </div>

              <Suspense fallback={lazyFallback}>
                {trainingSpot === 'weed' && (
                  <WeedGarden
                    supabase={supabase}
                    session={session}
                    teamWeedCount={currentTeamWeedCount}
                    onWeeded={handleWeeded}
                    onNotify={notify}
                  />
                )}

                {trainingSpot === 'raid' && (
                  <RaidGame
                    supabase={supabase}
                    session={session}
                    teamConfig={TEAM_CONFIG}
                    isMobile={isMobile}
                    onChanged={refreshScores}
                  />
                )}

                {trainingSpot === 'dungeon' && (
                  <DungeonHub
                    supabase={supabase}
                    session={session}
                    teamId={myTeamInfo?.team_id}
                    onChanged={refreshScores}
                    onNotify={notify}
                  />
                )}
              </Suspense>

              {trainingSpot === 'subjugation' && (
                <section className="card" style={{ background: '#FFF8EB' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <h2 className="ck-title" style={{ margin: 0, fontSize: '19px' }}>사스마타 순발력 훈련</h2>
                        <span className="ck-badge" style={{ background: '#FFE79B' }}>하루 20회 보상</span>
                      </div>
                      <p style={{ margin: '3px 0 0', color: 'var(--ck-ink-soft)', fontSize: '13px', fontWeight: 700 }}>
                        수풀이 잠잠하다가 괴수가 튀어나오면 가장 빠르게 눌러 찌르세요!
                      </p>
                    </div>

                    {subjugationStatus === 'idle' && (
                      <button type="button" onClick={handleStartSubjugation} className="ck-btn ck-btn-peach">
                        사스마타 고쳐 잡기!
                      </button>
                    )}
                  </div>

                  {subjugationStatus === 'idle' && (
                    <div
                      onClick={handleStartSubjugation}
                      className="ck-subcard-white"
                      style={{ padding: '28px 16px', textAlign: 'center', cursor: 'pointer', background: '#FFFEFA' }}
                    >
                      <div className="ck-title" style={{ fontSize: '17px', color: 'var(--ck-ink)' }}>
                        여기를 눌러 수풀 앞에서 잠복을 시작하세요
                      </div>
                      <div style={{ fontSize: '12px', color: 'var(--ck-ink-soft)', marginTop: '4px', fontWeight: 700 }}>
                        20회를 모두 채운 뒤에도 연습 모드로 반응 속도를 잴 수 있어요
                      </div>
                    </div>
                  )}

                  {subjugationStatus === 'waiting' && (
                    <div
                      onClick={handleMonsterClick}
                      style={{
                        background: '#EEF9E6', border: '2.5px dashed var(--ck-ink)', padding: '32px 18px',
                        borderRadius: '18px', textAlign: 'center', cursor: 'pointer'
                      }}
                    >
                      <div className="ck-title" style={{ fontSize: '18px', color: '#2F6B25' }}>
                        부스럭… 수풀 너머로 기척이 느껴진다!
                      </div>
                      <p style={{ margin: '4px 0 0', fontSize: '12.5px', fontWeight: 800, color: '#4E7C44' }}>
                        아직 누르지 마세요! 괴수가 모습을 드러낼 때까지 침착하게 대기…
                      </p>
                    </div>
                  )}

                  {subjugationStatus === 'ready' && (
                    <div
                      onClick={handleMonsterClick}
                      className="ck-pop"
                      style={{
                        background: '#FF9BB0', border: '2.5px solid var(--ck-ink)',
                        boxShadow: '0 4px 0 var(--ck-ink)', padding: '34px 18px',
                        borderRadius: '18px', textAlign: 'center', cursor: 'pointer'
                      }}
                    >
                      <div className="ck-title" style={{ fontSize: '23px', color: 'var(--ck-ink)' }}>
                        앗! 괴수 출현!! 지금 찌르기!!!
                      </div>
                    </div>
                  )}

                  {subjugationStatus === 'finished' && subjugationResult && (
                    <div className="ck-subcard-white ck-pop" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span className="ck-badge" style={{ background: '#FFE79B', fontSize: '12.5px', padding: '4px 10px' }}>
                            {subjugationResult.grade}
                          </span>
                          <span style={{ fontSize: '14px', fontWeight: 800 }}>
                            반응 기록: <b>{subjugationResult.reactionTime} ms</b>
                          </span>
                        </div>
                        <span className="ck-title" style={{ fontSize: '18px', color: '#B45309' }}>
                          +{subjugationResult.points} pt
                        </span>
                      </div>

                      {subjugationResult.note && (
                        <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--ck-ink-soft)' }}>
                          {subjugationResult.note}
                        </div>
                      )}

                      <button type="button" onClick={handleRetrySubjugation} className="ck-btn" style={{ width: '100%', padding: '10px' }}>
                        <RotateCcw size={14} /> 한 번 더 수련하기
                      </button>
                    </div>
                  )}
                </section>
              )}
            </>
          )}
        </>
      )}

      {/* ========================================================= */}
      {/* [PAGE 3] 마을 회관 (게시판 & 도토리 주사위장) */}
      {/* ========================================================= */}
      {activeTab === 'community' && communityView === 'board' && (
        <section className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '6px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <h2 className="ck-title" style={{ margin: 0, fontSize: '20px' }}>마을 회관</h2>
              <span className="ck-tape">제자들의 담벼락</span>
            </div>
          </div>
          {communityToggle}

          {/* 종족 필터 스티커 칩 */}
          <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', paddingBottom: '10px', marginBottom: '14px' }}>
            <button
              type="button"
              onClick={() => { setSelectedTeamFilter('all'); setVisiblePostCount(10) }}
              className="ck-badge"
              style={{
                padding: '6px 13px', fontSize: '12px', cursor: 'pointer',
                background: selectedTeamFilter === 'all' ? '#FFE79B' : '#FFFFFF',
                boxShadow: selectedTeamFilter === 'all' ? '0 2px 0 var(--ck-ink)' : 'none',
              }}
            >
              모두 보기
            </button>
            {OPEN_TEAMS.map(([id, info]) => {
              const on = selectedTeamFilter === id
              return (
                <button
                  type="button"
                  key={id}
                  onClick={() => { setSelectedTeamFilter(id); setVisiblePostCount(10) }}
                  className="ck-badge"
                  style={{
                    padding: '5px 12px', fontSize: '12px', cursor: 'pointer',
                    background: on ? (info.pastel || '#FFE79B') : '#FFFFFF',
                    boxShadow: on ? '0 2px 0 var(--ck-ink)' : 'none',
                  }}
                >
                  <img src={info.image} alt={info.name} style={{ width: '16px', height: '16px', borderRadius: '50%', objectFit: 'cover', border: '1px solid var(--ck-ink)' }} />
                  {info.name}
                </button>
              )
            })}
          </div>

          {/* 글쓰기 메모지 (무조건 본인 종족 게시판으로 등록) */}
          <form onSubmit={handleCreatePost} className="ck-subcard" style={{ marginBottom: '20px' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '8px' }}>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <div style={{
                  flex: '1 1 160px', display: 'flex', alignItems: 'center', gap: '7px',
                  padding: '8px 12px', borderRadius: '12px', border: '2px solid var(--ck-ink)',
                  background: myTeamId ? (TEAM_CONFIG[myTeamId]?.pastel || '#FFF5D6') : '#F8FAFC',
                  fontSize: '13px', fontWeight: 800, color: 'var(--ck-ink)'
                }}>
                  {myTeamId ? (
                    <>
                      <img src={TEAM_CONFIG[myTeamId]?.image || RAKKO_MASTER_IMAGE} alt="" style={{ width: '18px', height: '18px', borderRadius: '50%', objectFit: 'cover', border: '1px solid var(--ck-ink)' }} />
                      <span>[{TEAM_CONFIG[myTeamId]?.name || myTeamId}] 담벼락</span>
                    </>
                  ) : (
                    <span style={{ color: 'var(--ck-ink-soft)' }}>
                      {session ? '소속 종족 없음 (디스코드 역할 필요)' : '내 종족 담벼락 자동 배정'}
                    </span>
                  )}
                </div>

                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                  className="ck-select"
                  style={{ flex: '1 1 120px' }}
                >
                  <option value="자유">일상 이야기</option>
                  <option value="질문">궁금해요</option>
                </select>
              </div>

              <input
                type="text"
                placeholder={!session ? '로그인하면 내 종족 담벼락에 쪽지를 붙일 수 있어요' : !myTeamId ? '디스코드에서 종족 역할을 받은 후 작성할 수 있어요' : '제목을 적어 주세요'}
                value={newTitle}
                disabled={!session || !myTeamId || isSubmitting}
                onChange={(e) => setNewTitle(e.target.value)}
                className="ck-input"
              />
            </div>

            <textarea
              placeholder={!session ? '오른쪽 위에서 디스코드로 입장해 보세요!' : !myTeamId ? '소속 종족이 확인되면 글을 작성할 수 있어요.' : '오늘 있었던 이야기나 종족 소식을 자유롭게 남겨 보세요…'}
              value={newContent}
              disabled={!session || !myTeamId || isSubmitting}
              onChange={(e) => setNewContent(e.target.value)}
              rows={3}
              className="ck-textarea"
              style={{ resize: 'vertical', marginBottom: '10px' }}
            />

            {imagePreview && (
              <div style={{ position: 'relative', display: 'inline-block', marginBottom: '10px' }}>
                <img
                  src={imagePreview}
                  alt="첨부 미리보기"
                  style={{ width: '104px', height: '104px', objectFit: 'cover', borderRadius: '14px', border: '2px solid var(--ck-ink)' }}
                />
                <button
                  type="button"
                  onClick={handleRemoveImage}
                  style={{
                    position: 'absolute', top: '-7px', right: '-7px', background: '#FF9BB0',
                    color: 'var(--ck-ink)', border: '2px solid var(--ck-ink)', borderRadius: '50%',
                    width: '24px', height: '24px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center'
                  }}
                >
                  <X size={13} />
                </button>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              <label className="ck-btn ck-btn-white" style={{ padding: '6px 12px', fontSize: '12.5px', opacity: session && myTeamId ? 1 : 0.55, cursor: session && myTeamId ? 'pointer' : 'not-allowed' }}>
                <Upload size={14} />
                <span>사진 붙이기</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleImageChange}
                  disabled={!session || !myTeamId || isSubmitting}
                  style={{ display: 'none' }}
                />
              </label>

              <button
                type="submit"
                disabled={!session || !myTeamId || isSubmitting}
                className="ck-btn ck-btn-pink"
              >
                <Send size={14} /> {isSubmitting ? '붙이는 중…' : '쪽지 붙이기'}
              </button>
            </div>
          </form>

          {/* 게시글 목록 */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {!postsLoaded ? (
              <p style={{ textAlign: 'center', color: 'var(--ck-ink-soft)', padding: '24px 0', fontSize: '13px', fontWeight: 700 }}>
                담벼락 쪽지를 읽어오는 중이에요…
              </p>
            ) : shownPosts.length === 0 ? (
              <div className="ck-subcard" style={{ textAlign: 'center', padding: '28px 14px', background: '#FFFEFA' }}>
                <div className="ck-title" style={{ fontSize: '16px' }}>아직 붙어 있는 쪽지가 없어요</div>
                <p style={{ margin: '4px 0 0', fontSize: '12.5px', color: 'var(--ck-ink-soft)', fontWeight: 700 }}>
                  우리 종족의 첫 번째 이야기를 남겨 보세요!
                </p>
              </div>
            ) : (
              <>
                {shownPosts.map((post) => {
                  const teamInfo = TEAM_CONFIG[post.team_id] || TEAM_CONFIG.rakko
                  const isLiked = likedPostIds.includes(post.id)
                  const isCommentsExpanded = expandedPostIds.includes(post.id)
                  const postComments = commentsMap[post.id] || []
                  const commentCount = post.comments?.[0]?.count || 0

                  return (
                    <article key={post.id} className="ck-subcard-white">
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px', marginBottom: '8px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          <span className="ck-badge" style={{ background: teamInfo.pastel || '#FFF5D6' }}>
                            <img src={teamInfo.image} alt="" style={{ width: '14px', height: '14px', borderRadius: '50%', objectFit: 'cover' }} />
                            {teamInfo.name}
                          </span>
                          <span className="ck-badge" style={{ background: '#F7F1E7', color: 'var(--ck-ink-soft)' }}>
                            {post.category || '자유'}
                          </span>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <button
                            type="button"
                            onClick={() => toggleComments(post.id)}
                            className="ck-badge"
                            style={{
                              padding: '4px 10px', cursor: 'pointer', fontSize: '12px',
                              background: isCommentsExpanded ? '#DCF0FF' : '#FFFDF7'
                            }}
                          >
                            <MessageCircle size={13} /> {commentCount}
                          </button>

                          <button
                            type="button"
                            onClick={() => handleLikePost(post.id)}
                            className="ck-badge"
                            style={{
                              padding: '4px 10px', cursor: 'pointer', fontSize: '12px',
                              background: isLiked ? '#FFD9E2' : '#FFFDF7',
                              color: isLiked ? '#B81D47' : 'var(--ck-ink)'
                            }}
                          >
                            <Heart size={13} fill={isLiked ? '#E11D48' : 'none'} color={isLiked ? '#E11D48' : 'var(--ck-ink)'} />
                            {post.likes || 0}
                          </button>

                          {session && session.user.id === post.user_id && (
                            <button
                              type="button"
                              onClick={() => handleDeletePost(post.id, post.user_id)}
                              style={{ border: '1.5px solid var(--ck-ink)', background: '#FFE4E8', color: '#9E2A3B', padding: '3px 8px', borderRadius: '999px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '3px', fontSize: '11px', fontWeight: 800 }}
                            >
                              <Trash2 size={11} /> 지우기
                            </button>
                          )}
                        </div>
                      </div>

                      <h3 className="ck-title" style={{ margin: '0 0 6px 0', fontSize: '17px', color: 'var(--ck-ink)', lineHeight: 1.4, wordBreak: 'break-word' }}>
                        {post.title}
                      </h3>

                      <p style={{ margin: '0 0 11px 0', fontSize: '13.5px', color: 'var(--ck-ink)', lineHeight: 1.65, wordBreak: 'break-word', whiteSpace: 'pre-wrap', fontWeight: 600 }}>
                        {post.content}
                      </p>

                      {post.image_url && (
                        <div style={{ marginBottom: '10px' }}>
                          <a href={post.image_url} target="_blank" rel="noopener noreferrer">
                            <img
                              src={post.image_url}
                              alt="첨부 사진"
                              loading="lazy"
                              style={{ maxWidth: '100%', maxHeight: '320px', height: 'auto', borderRadius: '14px', border: '2px solid var(--ck-ink)', objectFit: 'cover' }}
                            />
                          </a>
                        </div>
                      )}

                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '11.5px', color: 'var(--ck-ink-soft)', fontWeight: 700 }}>
                        <span
                          onClick={() => handleOpenProfileModal(post.user_id, post.author_name)}
                          style={{ cursor: 'pointer', textDecoration: 'underline' }}
                        >
                          {post.author_name}
                        </span>
                        <span>· {new Date(post.created_at).toLocaleDateString('ko-KR')}</span>
                      </div>

                      {isCommentsExpanded && (
                        <div style={{ marginTop: '12px', paddingTop: '12px', borderTop: '1.5px dashed var(--ck-line)' }}>
                          <form onSubmit={(e) => handleCreateComment(post.id, e)} style={{ display: 'flex', gap: '6px', marginBottom: '10px' }}>
                            <input
                              type="text"
                              placeholder={session ? '다정한 한마디 남기기…' : '로그인 후 남길 수 있어요'}
                              disabled={!session}
                              value={commentInputs[post.id] || ''}
                              onChange={(e) => setCommentInputs({ ...commentInputs, [post.id]: e.target.value })}
                              className="ck-input"
                              style={{ flex: 1, padding: '7px 11px', fontSize: '12.5px' }}
                            />
                            <button type="submit" disabled={!session} className="ck-btn" style={{ padding: '6px 12px', fontSize: '12px' }}>
                              남기기
                            </button>
                          </form>

                          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                            {postComments.length === 0 ? (
                              <p style={{ fontSize: '12px', color: 'var(--ck-ink-faint)', margin: '2px 0', fontWeight: 700 }}>첫 발자국을 남겨 보세요!</p>
                            ) : (
                              postComments.map((comment) => (
                                <div key={comment.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', background: '#FFF9EC', border: '1.5px solid var(--ck-line)', padding: '8px 11px', borderRadius: '12px' }}>
                                  <div style={{ flex: 1 }}>
                                    <div
                                      onClick={() => handleOpenProfileModal(comment.user_id, comment.author_name, comment.avatar_url)}
                                      style={{ display: 'flex', alignItems: 'center', gap: '5px', marginBottom: '3px', cursor: 'pointer' }}
                                    >
                                      {comment.avatar_url && (
                                        <img src={comment.avatar_url} alt="" style={{ width: '16px', height: '16px', borderRadius: '50%', border: '1px solid var(--ck-ink)' }} />
                                      )}
                                      <span style={{ fontWeight: 800, fontSize: '12px', color: 'var(--ck-ink)', textDecoration: 'underline' }}>{comment.author_name}</span>
                                      <span style={{ fontSize: '10.5px', color: 'var(--ck-ink-faint)', fontWeight: 700 }}>
                                        {new Date(comment.created_at).toLocaleDateString('ko-KR')}
                                      </span>
                                    </div>
                                    <p style={{ margin: 0, fontSize: '12.5px', color: 'var(--ck-ink)', lineHeight: 1.45, wordBreak: 'break-word', whiteSpace: 'pre-wrap', fontWeight: 600 }}>
                                      {comment.content}
                                    </p>
                                  </div>

                                  {session && session.user.id === comment.user_id && (
                                    <button type="button" onClick={() => handleDeleteComment(comment.id, post.id, comment.user_id)} style={{ border: 'none', background: 'transparent', color: '#B81D47', cursor: 'pointer', padding: '2px' }}>
                                      <Trash2 size={13} />
                                    </button>
                                  )}
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      )}
                    </article>
                  )
                })}

                {filteredPosts.length > visiblePostCount && (
                  <button
                    type="button"
                    onClick={() => setVisiblePostCount((c) => c + 10)}
                    className="ck-btn ck-btn-white"
                    style={{ width: '100%', padding: '10px' }}
                  >
                    이전 쪽지 더 펼쳐보기 ({filteredPosts.length - visiblePostCount}개 남음)
                  </button>
                )}
              </>
            )}
          </div>
        </section>
      )}

      {/* ========================================================= */}
      {/* [PAGE 3-B] 마을 회관 > 도토리 주사위장 */}
      {/* ========================================================= */}
      {activeTab === 'community' && communityView === 'gamble' && (
        <>
          <section className="card" style={{ marginBottom: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
              <h2 className="ck-title" style={{ margin: 0, fontSize: '20px' }}>마을 회관</h2>
              <span className="ck-tape" style={{ background: '#FFD9E2' }}>도토리 주사위 놀이터</span>
            </div>
            {communityToggle}
          </section>
          <Suspense fallback={lazyFallback}>
            <GambleBoard
              supabase={supabase}
              session={session}
              teamConfig={TEAM_CONFIG}
              isMobile={isMobile}
              onChanged={refreshScores}
            />
          </Suspense>
        </>
      )}

      {/* ========================================================= */}
      {/* [PAGE 4] 일정 수첩 (여행 기록 · 일기 캘린더) */}
      {/* ========================================================= */}
      {activeTab === 'calendar' && (
        <section className="card" style={{ background: '#FFFEFA' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <h2 className="ck-title" style={{ margin: 0, fontSize: '21px', color: 'var(--ck-ink)' }}>
                {year}년 {month + 1}월 수첩
              </h2>
              <span className="ck-tape" style={{ background: '#DCF0FF' }}>여행 일기 · 생일</span>
            </div>
            <div style={{ display: 'flex', gap: '6px' }}>
              <button type="button" onClick={prevMonth} className="ck-btn ck-btn-white" style={{ padding: '6px 10px' }}>
                <ChevronLeft size={16} />
              </button>
              <button type="button" onClick={() => { setCurrentDate(new Date()); setSelectedDateStr(kstTodayStr) }} className="ck-btn ck-btn-white" style={{ padding: '6px 11px', fontSize: '12px' }}>
                오늘
              </button>
              <button type="button" onClick={nextMonth} className="ck-btn ck-btn-white" style={{ padding: '6px 10px' }}>
                <ChevronRight size={16} />
              </button>
            </div>
          </div>

          <div className="ck-title" style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '5px', textAlign: 'center', fontSize: '13px', color: 'var(--ck-ink-soft)', marginBottom: '8px' }}>
            <div style={{ color: '#C93B52' }}>일</div>
            <div>월</div><div>화</div><div>수</div><div>목</div><div>금</div>
            <div style={{ color: '#2B72B8' }}>토</div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '5px' }}>
            {Array.from({ length: firstDayOfWeek }).map((_, i) => (
              <div key={`empty-${i}`} style={{ height: isMobile ? '54px' : '78px', background: '#FAF4E8', borderRadius: '12px', border: '1.5px dashed #E8D9C5' }} />
            ))}

            {Array.from({ length: daysInMonth }).map((_, i) => {
              const dayNum = i + 1
              const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`
              const daySchedules = schedules.filter((s) => isScheduleForDate(s, dateStr))
              const dayDiaries = diaries.filter((d) => String(d.entry_date).slice(0, 10) === dateStr)
              const isSelected = selectedDateStr === dateStr
              const isToday = dateStr === kstTodayStr

              return (
                <div
                  key={dateStr}
                  onClick={() => {
                    setSelectedDateStr(dateStr)
                    if (diaryFormOpen && !editingDiaryId) setDiaryDateInput(dateStr)
                  }}
                  style={{
                    height: isMobile ? '54px' : '78px',
                    padding: '5px',
                    borderRadius: '12px',
                    border: isSelected ? '2.5px solid var(--ck-ink)' : isToday ? '2px solid #F4B942' : '1.5px solid var(--ck-line)',
                    background: isSelected ? '#FFF3C4' : isToday ? '#FFFDF0' : '#FFFFFF',
                    boxShadow: isSelected ? '0 2px 0 var(--ck-ink)' : 'none',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    overflow: 'hidden'
                  }}
                >
                  <span className="ck-title" style={{ fontSize: '12px', color: isSelected ? '#9A4A12' : 'var(--ck-ink)' }}>
                    {dayNum}
                  </span>

                  {isMobile ? (
                    <div style={{ display: 'flex', gap: '3px', flexWrap: 'wrap', marginTop: '4px', alignItems: 'center' }}>
                      {dayDiaries.slice(0, 2).map((d) => (
                        <span
                          key={`d-${d.id}`}
                          style={{
                            width: '8px', height: '8px', borderRadius: '50%',
                            border: '1px solid var(--ck-ink)',
                            background: '#A6E388'
                          }}
                        />
                      ))}
                      {daySchedules.slice(0, 2).map((sch) => (
                        <span
                          key={sch.id}
                          style={{
                            width: '8px', height: '8px', borderRadius: '50%',
                            border: '1px solid var(--ck-ink)',
                            background: sch.category === '생일' ? '#FF9BB0' : '#76BEF7'
                          }}
                        />
                      ))}
                      {(dayDiaries.length + daySchedules.length) > 3 && (
                        <span style={{ fontSize: '9px', fontWeight: 800, color: 'var(--ck-ink-soft)' }}>+</span>
                      )}
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', marginTop: '3px', overflowY: 'auto' }}>
                      {dayDiaries.map((d) => {
                        const moodInfo = getDiaryMood(d.mood)
                        return (
                          <div
                            key={`d-${d.id}`}
                            style={{
                              fontSize: '10px', padding: '1px 5px', borderRadius: '6px',
                              background: moodInfo.bg,
                              color: moodInfo.color,
                              fontWeight: 800, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                            }}
                          >
                            {moodInfo.emoji} {d.title}
                          </div>
                        )
                      })}
                      {daySchedules.map((sch) => {
                        const isBirthday = sch.category === '생일'
                        const timeStr = !isBirthday ? getTimeStr(sch.event_date) : ''
                        const displayTitle = timeStr ? `${timeStr} ${sch.title}` : sch.title
                        return (
                          <div
                            key={sch.id}
                            style={{
                              fontSize: '10px', padding: '1px 5px', borderRadius: '6px',
                              background: isBirthday ? '#FFD9E5' : '#DCF0FF',
                              color: isBirthday ? '#9E2A4B' : '#1F5E8E',
                              fontWeight: 800, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                            }}
                          >
                            {displayTitle}
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          {/* 📓 여행 기록 · 일기 공간 */}
          <div style={{ marginTop: '18px', paddingTop: '16px', borderTop: '2px dashed var(--ck-line)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <h3 className="ck-title" style={{ margin: 0, fontSize: '17px', color: 'var(--ck-ink)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <BookOpen size={17} />
                  {diaryViewMode === 'month' ? `${year}년 ${month + 1}월 기록 모음` : `${selectedDateStr}의 기록`}
                </h3>
                <div style={{ display: 'flex', gap: '4px' }}>
                  <button
                    type="button"
                    onClick={() => setDiaryViewMode('day')}
                    className="ck-badge"
                    style={{
                      padding: '4px 10px', cursor: 'pointer', fontSize: '11.5px',
                      background: diaryViewMode === 'day' ? '#FFE79B' : '#FFFFFF',
                      boxShadow: diaryViewMode === 'day' ? '0 1.5px 0 var(--ck-ink)' : 'none',
                    }}
                  >
                    이 날 ({selectedDiaries.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDiaryViewMode('month')}
                    className="ck-badge"
                    style={{
                      padding: '4px 10px', cursor: 'pointer', fontSize: '11.5px',
                      background: diaryViewMode === 'month' ? '#DCF0FF' : '#FFFFFF',
                      boxShadow: diaryViewMode === 'month' ? '0 1.5px 0 var(--ck-ink)' : 'none',
                    }}
                  >
                    이달 전체 ({monthDiaries.length})
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={() => (diaryFormOpen ? resetDiaryForm() : openNewDiaryForm(selectedDateStr))}
                className="ck-btn ck-btn-mint"
                style={{ padding: '7px 13px', fontSize: '12.5px' }}
              >
                {diaryFormOpen ? <><X size={14} /> 닫기</> : <><Plus size={14} /> 일기 · 여행 기록 쓰기</>}
              </button>
            </div>

            {diaryFormOpen && (
              <form onSubmit={handleSaveDiary} className="ck-subcard" style={{ marginBottom: '14px', background: '#FFFDF7' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    {DIARY_MOODS.map((m) => {
                      const active = diaryMood === m.id
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setDiaryMood(m.id)}
                          className="ck-badge"
                          style={{
                            padding: '5px 10px', fontSize: '12px', cursor: 'pointer',
                            background: active ? m.bg : '#FFFFFF',
                            color: active ? m.color : 'var(--ck-ink-soft)',
                            boxShadow: active ? '0 2px 0 var(--ck-ink)' : 'none',
                          }}
                        >
                          {m.emoji} {m.id}
                        </button>
                      )
                    })}
                  </div>
                  <input
                    type="date"
                    value={diaryDateInput}
                    onChange={(e) => setDiaryDateInput(e.target.value)}
                    className="ck-input"
                    style={{ width: 'auto', padding: '6px 10px', fontSize: '12.5px' }}
                  />
                </div>

                <input
                  type="text"
                  placeholder="제목 (예: 제주도 2박 3일, 오늘의 산책 일기)"
                  value={diaryTitle}
                  disabled={diarySubmitting}
                  onChange={(e) => setDiaryTitle(e.target.value)}
                  className="ck-input"
                  style={{ marginBottom: '8px' }}
                />

                <textarea
                  placeholder="다녀온 여행지, 사진 속 이야기, 오늘의 기록을 깔끔하게 남겨 보세요…"
                  value={diaryContent}
                  disabled={diarySubmitting}
                  onChange={(e) => setDiaryContent(e.target.value)}
                  rows={4}
                  className="ck-textarea"
                  style={{ resize: 'vertical', marginBottom: '10px' }}
                />

                {diaryImagePreview && (
                  <div style={{ position: 'relative', display: 'inline-block', marginBottom: '10px' }}>
                    <img
                      src={diaryImagePreview}
                      alt="일기 사진 미리보기"
                      style={{ width: '120px', height: '120px', objectFit: 'cover', borderRadius: '14px', border: '2px solid var(--ck-ink)' }}
                    />
                    <button
                      type="button"
                      onClick={handleRemoveDiaryImage}
                      style={{
                        position: 'absolute', top: '-7px', right: '-7px', background: '#FF9BB0',
                        color: 'var(--ck-ink)', border: '2px solid var(--ck-ink)', borderRadius: '50%',
                        width: '24px', height: '24px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center'
                      }}
                    >
                      <X size={13} />
                    </button>
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                  <label className="ck-btn ck-btn-white" style={{ padding: '6px 12px', fontSize: '12.5px', cursor: 'pointer' }}>
                    <Upload size={14} />
                    <span>사진 첨부</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleDiaryImageChange}
                      disabled={diarySubmitting}
                      style={{ display: 'none' }}
                    />
                  </label>

                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button type="button" onClick={resetDiaryForm} className="ck-btn ck-btn-white" style={{ padding: '7px 12px', fontSize: '12.5px' }}>
                      취소
                    </button>
                    <button type="submit" disabled={diarySubmitting} className="ck-btn ck-btn-pink" style={{ padding: '7px 14px', fontSize: '12.5px' }}>
                      <Send size={13} /> {diarySubmitting ? '저장 중…' : (editingDiaryId ? '수정 저장' : '수첩에 남기기')}
                    </button>
                  </div>
                </div>
              </form>
            )}

            {(() => {
              const list = diaryViewMode === 'month' ? monthDiaries : selectedDiaries
              if (!diariesLoaded) {
                return (
                  <p style={{ textAlign: 'center', color: 'var(--ck-ink-soft)', padding: '16px 0', fontSize: '13px', fontWeight: 700 }}>
                    수첩 기록을 불러오는 중이에요…
                  </p>
                )
              }
              if (list.length === 0) {
                return (
                  <div className="ck-subcard" style={{ background: '#FFFEFA', textAlign: 'center', padding: '24px 14px', color: 'var(--ck-ink-soft)', fontSize: '13px', fontWeight: 700 }}>
                    {diaryViewMode === 'month'
                      ? '이번 달에는 아직 적혀 있는 여행 기록이나 일기가 없어요.'
                      : '이 날에는 아직 적혀 있는 일기가 없어요. 첫 기록을 남겨 보세요!'}
                  </div>
                )
              }
              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {list.map((entry) => {
                    const moodInfo = getDiaryMood(entry.mood)
                    const tInfo = entry.team_id ? TEAM_CONFIG[entry.team_id] : null
                    const isMine = session && session.user.id === entry.user_id
                    return (
                      <article key={entry.id} className="ck-subcard-white" style={{ background: '#FFFFFF' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px', marginBottom: '8px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                            <span className="ck-badge" style={{ background: moodInfo.bg, color: moodInfo.color }}>
                              {moodInfo.emoji} {entry.mood || '여행 기록'}
                            </span>
                            {diaryViewMode === 'month' && (
                              <span className="ck-badge" style={{ background: '#FFFDF7', color: 'var(--ck-ink-soft)' }}>
                                {String(entry.entry_date).slice(0, 10)}
                              </span>
                            )}
                            {tInfo && (
                              <span className="ck-badge" style={{ background: tInfo.pastel || '#FFF5D6' }}>
                                <img src={tInfo.image} alt="" style={{ width: '14px', height: '14px', borderRadius: '50%', objectFit: 'cover' }} />
                                {tInfo.name}
                              </span>
                            )}
                          </div>

                          {(isMine || isAdmin) && (
                            <div style={{ display: 'flex', gap: '5px' }}>
                              {isMine && (
                                <button
                                  type="button"
                                  onClick={() => openEditDiaryForm(entry)}
                                  className="ck-btn ck-btn-white"
                                  style={{ padding: '3px 9px', fontSize: '11px' }}
                                >
                                  <Pencil size={11} /> 수정
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleDeleteDiary(entry)}
                                style={{ border: '1.5px solid var(--ck-ink)', background: '#FFE4E8', color: '#9E2A3B', padding: '3px 8px', borderRadius: '999px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '3px', fontSize: '11px', fontWeight: 800 }}
                              >
                                <Trash2 size={11} /> 지우기
                              </button>
                            </div>
                          )}
                        </div>

                        <h4 className="ck-title" style={{ margin: '0 0 6px 0', fontSize: '17px', color: 'var(--ck-ink)', lineHeight: 1.4, wordBreak: 'break-word' }}>
                          {entry.title}
                        </h4>

                        <p style={{ margin: '0 0 10px 0', fontSize: '13.5px', color: 'var(--ck-ink)', lineHeight: 1.65, wordBreak: 'break-word', whiteSpace: 'pre-wrap', fontWeight: 600 }}>
                          {entry.content}
                        </p>

                        {entry.image_url && (
                          <div style={{ marginBottom: '10px' }}>
                            <a href={entry.image_url} target="_blank" rel="noopener noreferrer">
                              <img
                                src={entry.image_url}
                                alt="여행 일기 사진"
                                loading="lazy"
                                style={{ maxWidth: '100%', maxHeight: '360px', height: 'auto', borderRadius: '14px', border: '2px solid var(--ck-ink)', objectFit: 'cover' }}
                              />
                            </a>
                          </div>
                        )}

                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', color: 'var(--ck-ink-soft)', fontWeight: 700 }}>
                          {entry.author_avatar && (
                            <img src={entry.author_avatar} alt="" style={{ width: '16px', height: '16px', borderRadius: '50%', border: '1px solid var(--ck-ink)' }} />
                          )}
                          <span
                            onClick={() => handleOpenProfileModal(entry.discord_id || entry.user_id, entry.author_name, entry.author_avatar)}
                            style={{ cursor: 'pointer', textDecoration: 'underline' }}
                          >
                            {entry.author_name}
                          </span>
                          <span>· {String(entry.entry_date).slice(0, 10)}</span>
                        </div>
                      </article>
                    )
                  })}
                </div>
              )
            })()}

            {selectedSchedules.length > 0 && (
              <div style={{ marginTop: '16px', paddingTop: '14px', borderTop: '1.5px dashed var(--ck-line)' }}>
                <h4 className="ck-title" style={{ margin: '0 0 8px 0', fontSize: '14px', color: 'var(--ck-ink-soft)' }}>
                  {selectedDateStr} 생일 · 일정 ({selectedSchedules.length}건)
                </h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {selectedSchedules.map((sch) => renderScheduleCard(sch))}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* ========================================================= */}
      {/* [PAGE 5] 관리자 페이지 */}
      {/* ========================================================= */}
      {activeTab === 'admin' && isAdmin && (
        <Suspense fallback={lazyFallback}>
          <AdminPanel
            supabase={supabase}
            teamConfig={TEAM_CONFIG}
            isMobile={isMobile}
            onDataChanged={() => {
              fetchSchedules()
              fetchTeamScores()
              fetchUserProfiles()
              fetchPosts()
            }}
          />
        </Suspense>
      )}

      {/* ========================================================= */}
      {/* [MODAL] 치이카와 제초 검정 자격증 / 제자 수련 수첩 */}
      {/* ========================================================= */}
      {selectedProfileModal.isOpen && (
        <div
          onClick={handleCloseProfileModal}
          style={{
            position: 'fixed', inset: 0,
            backgroundColor: 'rgba(74, 53, 37, 0.52)', backdropFilter: 'blur(3px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '16px'
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="ck-pop"
            style={{
              width: '100%', maxWidth: '372px', backgroundColor: '#FFFDF7',
              borderRadius: '24px', border: '3px solid var(--ck-ink)',
              boxShadow: '0 8px 0 var(--ck-ink), 0 20px 40px rgba(0,0,0,0.22)',
              overflow: 'hidden', position: 'relative'
            }}
          >
            <button
              type="button"
              onClick={handleCloseProfileModal}
              aria-label="닫기"
              style={{
                position: 'absolute', top: '12px', right: '12px', background: '#FFFFFF',
                color: 'var(--ck-ink)', border: '2px solid var(--ck-ink)', borderRadius: '50%',
                width: '30px', height: '30px', display: 'flex', alignItems: 'center', justifyContent: 'center',
                cursor: 'pointer', zIndex: 10
              }}
            >
              <X size={15} />
            </button>

            {/* 자격증 상단 헤더 */}
            {(() => {
              const p = selectedProfileModal.profile
              const tCfg = TEAM_CONFIG[p?.team_id] || TEAM_CONFIG.rakko
              const title = getTitleByPoints(p?.points || 0)
              return (
                <div style={{
                  background: tCfg.pastel || '#FFF5D6',
                  borderBottom: '2.5px solid var(--ck-ink)',
                  padding: '20px 16px 16px',
                  textAlign: 'center',
                  position: 'relative'
                }}>
                  <span className="ck-tape" style={{ marginBottom: '8px', background: '#FFFFFF' }}>
                    제초·토벌 수련 자격증
                  </span>

                  <div style={{ position: 'relative', width: '82px', margin: '4px auto 8px' }}>
                    <img
                      src={p?.avatar_url || RAKKO_MASTER_IMAGE}
                      alt="제자 프로필"
                      style={{
                        width: '80px', height: '80px', borderRadius: '50%',
                        border: '2.5px solid var(--ck-ink)', backgroundColor: '#fff',
                        objectFit: 'cover', boxShadow: '0 3px 0 var(--ck-ink)'
                      }}
                    />
                    <span
                      className="ck-title"
                      style={{
                        position: 'absolute', right: '-8px', bottom: '0',
                        background: title.bg, color: title.color,
                        border: '2px solid var(--ck-ink)', borderRadius: '999px',
                        padding: '2px 7px', fontSize: '11px', transform: 'rotate(-8deg)'
                      }}
                    >
                      {title.stamp}
                    </span>
                  </div>

                  <h3 className="ck-title" style={{ margin: '0 0 6px 0', fontSize: '20px', color: 'var(--ck-ink)' }}>
                    {p?.username || '익명 제자'}
                  </h3>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', flexWrap: 'wrap' }}>
                    {p?.team_id && (
                      <span className="ck-badge" style={{ background: '#FFFFFF' }}>
                        <img src={tCfg.image || RAKKO_MASTER_IMAGE} alt="" style={{ width: '14px', height: '14px', borderRadius: '50%', objectFit: 'cover' }} />
                        {tCfg.name}족
                      </span>
                    )}
                    <span className="ck-badge" style={{ background: title.bg, color: title.color }}>
                      {title.name}
                    </span>
                  </div>
                </div>
              )
            })()}

            {selectedProfileModal.loading ? (
              <div style={{ padding: '32px', textAlign: 'center', color: 'var(--ck-ink-soft)', fontSize: '13px', fontWeight: 700 }}>
                수련 기록을 펼쳐보는 중…
              </div>
            ) : (
              <div style={{ padding: '16px' }}>
                <div className="ck-subcard" style={{ textAlign: 'center', marginBottom: '12px', background: '#FFF8E2' }}>
                  <span style={{ fontSize: '11.5px', fontWeight: 800, color: 'var(--ck-ink-soft)' }}>이번 달 모은 수련 포인트</span>
                  <div className="ck-title" style={{ fontSize: '22px', color: '#B45309', marginTop: '2px' }}>
                    {(selectedProfileModal.profile?.points || 0).toLocaleString()} <span style={{ fontSize: '13px' }}>pt</span>
                  </div>
                </div>

                <div style={{ marginBottom: '14px' }}>
                  <div className="ck-title" style={{ margin: '0 0 6px 0', fontSize: '13.5px', color: 'var(--ck-ink)' }}>
                    내전 전투력 기록
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', textAlign: 'center' }}>
                    <div className="ck-subcard-white" style={{ padding: '8px 6px' }}>
                      <div style={{ fontSize: '11px', fontWeight: 800, color: 'var(--ck-ink-soft)' }}>오버워치</div>
                      <div className="ck-title" style={{ fontSize: '13px', color: '#1F5E8E', marginTop: '3px' }}>
                        {getOwSummary(selectedProfileModal.profile)}
                      </div>
                    </div>

                    <div className="ck-subcard-white" style={{ padding: '8px 6px' }}>
                      <div style={{ fontSize: '11px', fontWeight: 800, color: 'var(--ck-ink-soft)' }}>발로란트</div>
                      <div className="ck-title" style={{ fontSize: '13px', color: '#9E2A3B', marginTop: '3px' }}>
                        {selectedProfileModal.profile?.val_tier || '미등록'}
                      </div>
                    </div>
                  </div>
                </div>

                <div>
                  <div className="ck-title" style={{ margin: '0 0 6px 0', fontSize: '13.5px', color: 'var(--ck-ink)' }}>
                    최근 담벼락에 붙인 쪽지 ({selectedProfileModal.userPosts.length})
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', maxHeight: '116px', overflowY: 'auto' }}>
                    {selectedProfileModal.userPosts.length === 0 ? (
                      <p style={{ margin: 0, fontSize: '12px', color: 'var(--ck-ink-faint)', textAlign: 'center', padding: '10px 0', fontWeight: 700 }}>
                        아직 붙여둔 쪽지가 없어요.
                      </p>
                    ) : (
                      selectedProfileModal.userPosts.map((post) => (
                        <div
                          key={post.id}
                          style={{
                            padding: '6px 10px', background: '#FFFFFF', borderRadius: '10px',
                            border: '1.5px solid var(--ck-line)', display: 'flex', justifyContent: 'space-between', alignItems: 'center'
                          }}
                        >
                          <span style={{ fontSize: '12px', fontWeight: 800, color: 'var(--ck-ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '210px' }}>
                            {post.title}
                          </span>
                          <span style={{ fontSize: '11px', color: 'var(--ck-ink-faint)', fontWeight: 700 }}>
                            {new Date(post.created_at).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' })}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 말풍선 토스트 알림 (브라우저 alert 대체) */}
      {toast && (
        <div className="ck-toast" role="status">
          <img
            src={RAKKO_MASTER_IMAGE}
            alt=""
            style={{ width: '28px', height: '28px', borderRadius: '50%', border: '1.5px solid var(--ck-ink)', background: '#FFE79B', objectFit: 'cover', flexShrink: 0 }}
          />
          <span>{toast}</span>
        </div>
      )}
    </div>
  )
}
