/**
 * Read-only LinkSuture status card for the LinkSuture bundle's DSH settings detail.
 * Plain browser module in the host's lazy-module format: no bundler, remote
 * assets, cookies, storage, or write actions. The only request is the
 * authenticated same-origin, read-only status resource.
 */
window.__ModuleLoader__.load({
  id: 'linksuture-dsh',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect } = React
    const NS = 'linksuture'
    const POLL_MS = 10000
    const PLUGIN_VERSION = '0.1.1'
    const PLUGIN_PACKAGE = 'linksuture-dsh'

    const zh = {
      localStatus: '本地状态',
      online: '守护在线', stale: '状态数据过期', offline: '守护未运行', waiting: '等待首次巡检',
      refresh: '刷新', refreshAria: '刷新 LinkSuture 状态',
      loading: '正在读取本地守护状态…', loadError: '暂时读不到状态',
      noDataTitle: '还没有守护状态', noDataHint: '启动 LinkSuture 自动修复后，这里会显示实时状态。',
      currentNode: '当前节点', unpinned: '暂未固定节点',
      checks: '巡检与重试', failureRetry: '失败后', secondsUnit: '秒',
      reliabilityRecord: '可靠性记录', cooling: '冷却',
      reliable: '可靠', watching: '观察中', unreliable: '不稳定', unknown: '待评估',
      modelProtection: 'DSH 模型保护', notConfigured: '尚未配置',
      retryMode: '重试模式', normalMode: '有界正常模式', alwaysMode: '持续恢复模式',
      retries: '重试', timesUnit: '次', backoffCap: '退避上限', idleTimeout: '流空闲超时', minutesUnit: '分钟',
      nodeDetails: '节点明细', hideDetails: '收起明细',
      pinnedTag: '已固定', successes: '成功', failures: '失败', samples: '样本',
      updated: '更新', localOnly: '仅读取本机 LinkSuture 状态', providerMissing: '未检测到模型保护配置',
      verdict_healthy_pinned: '当前固定节点健康', verdict_healthy_no_override: '系统 DNS 节点健康，无需改写',
      verdict_pinned_node_unhealthy: '固定节点故障，已评估切换', verdict_no_reliable_alternative: '备选节点不可靠，暂不切换',
      verdict_proactive_pin: '已主动固定可靠节点', verdict_dns_selects_bad_node: 'DNS 选中坏节点，已避开',
      verdict_system_dns_failed: '系统 DNS 失败，使用备用解析结果', verdict_upstream_or_path_outage: '上游或线路整体不可用',
      verdict_probe_unverified: '探测结果未验证', verdict_captive_portal: '需要完成网络认证', verdict_local_network_down: '本地网络未连接',
      verdict_dhcp_lease_issue: 'DHCP 租约异常', verdict_repair_blocked_due_conflict: '旧脚本冲突，已停止改写',
      verdict_legacy_override_adoption: '已接管旧脚本的静态映射', verdict_unknown: '尚无结论',
    }

    const en = {
      localStatus: 'Local status',
      online: 'Guard online', stale: 'Status is stale', offline: 'Guard is not running', waiting: 'Waiting for first check',
      refresh: 'Refresh', refreshAria: 'Refresh LinkSuture status',
      loading: 'Reading the local guard status…', loadError: 'Status is temporarily unavailable',
      noDataTitle: 'No guard status yet', noDataHint: 'Start LinkSuture Auto Fix to see live status here.',
      currentNode: 'Current node', unpinned: 'No pinned node',
      checks: 'Checks and retries', failureRetry: 'retry', secondsUnit: 's',
      reliabilityRecord: 'Reliability record', cooling: 'cooling',
      reliable: 'Reliable', watching: 'Watching', unreliable: 'Unreliable', unknown: 'Unassessed',
      modelProtection: 'DSH model protection', notConfigured: 'Not configured',
      retryMode: 'Retry mode', normalMode: 'Bounded normal mode', alwaysMode: 'Continuous recovery mode',
      retries: 'Retries', timesUnit: '', backoffCap: 'Backoff cap', idleTimeout: 'Stream idle timeout', minutesUnit: 'min',
      nodeDetails: 'Node details', hideDetails: 'Hide details',
      pinnedTag: 'Pinned', successes: 'OK', failures: 'Failed', samples: 'samples',
      updated: 'Updated', localOnly: 'Reads local LinkSuture status only', providerMissing: 'No model protection entries found',
      verdict_healthy_pinned: 'Pinned node is healthy', verdict_healthy_no_override: 'System DNS nodes are healthy; no override',
      verdict_pinned_node_unhealthy: 'Pinned node failed; switch evaluated', verdict_no_reliable_alternative: 'No reliable alternative; staying put',
      verdict_proactive_pin: 'Pinned a reliable node proactively', verdict_dns_selects_bad_node: 'Unhealthy DNS answer avoided',
      verdict_system_dns_failed: 'System DNS failed; fallback used', verdict_upstream_or_path_outage: 'Upstream or path outage',
      verdict_probe_unverified: 'Probe unverified', verdict_captive_portal: 'Network sign-in required', verdict_local_network_down: 'Local network is down',
      verdict_dhcp_lease_issue: 'DHCP lease problem', verdict_repair_blocked_due_conflict: 'Legacy script conflict; writes paused',
      verdict_legacy_override_adoption: 'Adopted the legacy static mapping', verdict_unknown: 'No conclusion yet',
    }

    const COLORS = { reliable: '#1c9a8b', watching: '#d39224', unreliable: '#df6060', unknown: '#8a94a6' }
    const MUTED = 'rgba(127,127,127,0.72)'
    const SOFT = 'rgba(127,127,127,0.085)'
    const LINE = 'rgba(127,127,127,0.22)'
    const MONO = 'ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace'

    function BrandMark() {
      return h('svg', { width: 20, height: 20, viewBox: '0 0 36 36', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M14.7 10.2H12.4C8.3 10.2 5.4 13.3 5.4 17.6C5.4 21.9 8.4 25 12.4 25H17.6', stroke: '#1c9a8b', strokeWidth: 3.4, strokeLinecap: 'round' }),
        h('path', { d: 'M21.3 25.8H23.6C27.7 25.8 30.6 22.7 30.6 18.4C30.6 14.1 27.6 11 23.6 11H18.4', stroke: '#2c7fbc', strokeWidth: 3.4, strokeLinecap: 'round' }),
        h('path', { d: 'M15.2 18H20.8', stroke: '#e4a23a', strokeWidth: 3.4, strokeLinecap: 'round' }))
    }

    function ShieldMark() {
      return h('svg', { width: 15, height: 15, viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': true, style: { flex: '0 0 auto', marginTop: 1 } },
        h('path', { d: 'M10 2.2 16.2 4.6v4.5c0 4.1-2.5 7.1-6.2 8.7-3.7-1.6-6.2-4.6-6.2-8.7V4.6L10 2.2Z', stroke: '#1c9a8b', strokeWidth: 1.6, strokeLinejoin: 'round' }),
        h('path', { d: 'm7.1 9.9 2 2 3.9-4', stroke: '#1c9a8b', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' }))
    }

    function RefreshMark() {
      return h('svg', { width: 12, height: 12, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M13 6.1A5.4 5.4 0 1 0 13.2 10M13 2.8v3.6H9.4', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' }))
    }

    function formatClock(iso, chinese) {
      const d = iso ? new Date(iso) : new Date()
      if (!Number.isFinite(d.getTime())) return '—'
      return d.toLocaleTimeString(chinese ? 'zh-CN' : 'en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
    }

    function formatCooldown(seconds) {
      const s = Math.max(0, Math.round(seconds))
      return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')
    }

    function makeStatusCard(ctx) {
      return function LinkSutureStatusCard() {
        const [, setLocaleRevision] = useState(0)
        const [data, setData] = useState(null)
        const [error, setError] = useState(null)
        const [loading, setLoading] = useState(true)
        const [refreshing, setRefreshing] = useState(false)
        const [open, setOpen] = useState(false)
        const [requestRevision, setRequestRevision] = useState(0)

        useEffect(() => ctx.locale.subscribe(() => setLocaleRevision((n) => n + 1)), [])
        useEffect(() => {
          let live = true
          const read = async () => {
            if (!live) return
            try {
              const response = await fetch('/linksuture/status', { method: 'GET', cache: 'no-store', credentials: 'same-origin' })
              if (!response.ok) throw new Error('HTTP ' + response.status)
              const next = await response.json()
              if (live) { setData(next); setError(null) }
            } catch (cause) {
              if (live) setError(String(cause && cause.message ? cause.message : cause))
            } finally {
              if (live) { setLoading(false); setRefreshing(false) }
            }
          }
          read()
          const timer = setInterval(read, POLL_MS)
          return () => { live = false; clearInterval(timer) }
        }, [requestRevision])

        const t = ctx.locale.bind(NS)
        const chinese = String(ctx.locale.getLocale().active || '').toLowerCase().startsWith('zh')
        const refresh = () => { setRefreshing(true); setRequestRevision((n) => n + 1) }
        const tx = (key) => {
          const lookup = String(key).startsWith('verdict.') ? 'verdict_' + String(key).slice(8) : key
          const value = t(lookup)
          return value === lookup ? String(key).replace(/^verdict\./, '').replace(/_/g, ' ') : value
        }
        const levelLabel = (level) => tx(level in COLORS ? level : 'unknown')
        const tint = (hex, alpha) => hex + alpha
        const status = !data || !data.available ? 'waiting' : (data.guard && data.guard.fresh ? 'online' : data.guard && data.guard.alive ? 'stale' : 'offline')
        const statusColor = status === 'online' ? COLORS.reliable : status === 'stale' ? COLORS.watching : status === 'offline' ? COLORS.unreliable : COLORS.unknown
        const pinnedLevel = data && data.pinned ? data.pinned.level : 'unknown'
        const providers = data && data.dsh && Array.isArray(data.dsh.providers) ? data.dsh.providers : []
        const provider = providers[0] || null
        const retry = provider && provider.retry ? provider.retry : {}
        const retryCount = Number.isFinite(retry.maxRetries) ? retry.maxRetries : (retry.mode === 'always' ? '∞' : '—')
        const backoffSec = Number.isFinite(retry.maxDelayMs) ? Math.round(retry.maxDelayMs / 1000) : '—'
        const idleMin = provider && Number.isFinite(provider.streamIdleTimeoutMs) ? Math.round(provider.streamIdleTimeoutMs / 60000) : '—'
        const verdict = data && data.report && data.report.verdict ? tx('verdict.' + data.report.verdict) : ''
        const updatedAt = data && data.report && data.report.generatedAt ? data.report.generatedAt : (data && data.capturedAt)

        const styles = {
          card: {
            boxSizing: 'border-box', width: '100%', maxWidth: '100%', color: 'inherit', fontFamily: 'inherit',
            fontSize: 13, lineHeight: 1.45, padding: '10px 12px', border: '1px solid ' + LINE,
            borderRadius: 12, background: SOFT, display: 'flex', flexDirection: 'column', gap: 9, textAlign: 'left',
          },
          row: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
          brand: { display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap', minWidth: 0 },
          title: { fontWeight: 700, fontSize: 14, letterSpacing: 0.1 },
          version: { fontSize: 11, color: MUTED, fontFamily: MONO },
          pill: { display: 'inline-flex', alignItems: 'center', gap: 5, borderRadius: 999, padding: '2px 8px', fontSize: 11.5, fontWeight: 600, background: tint(statusColor, '1f'), border: '1px solid ' + tint(statusColor, '55') },
          dot: (color) => ({ display: 'inline-block', width: 7, height: 7, borderRadius: 7, background: color, flex: '0 0 auto' }),
          refresh: { display: 'inline-flex', alignItems: 'center', gap: 5, border: '1px solid ' + LINE, background: 'transparent', color: 'inherit', borderRadius: 999, padding: '3px 10px', fontSize: 12, cursor: 'pointer', fontFamily: 'inherit', opacity: refreshing ? 0.55 : 1 },
          grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(155px, 1fr))', gap: 7 },
          metric: { minWidth: 0, borderRadius: 8, background: 'rgba(127,127,127,0.065)', padding: '7px 9px' },
          label: { fontSize: 11, color: MUTED, marginBottom: 2 },
          value: { fontSize: 13, fontWeight: 600, overflowWrap: 'anywhere', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
          mono: { fontFamily: MONO, fontWeight: 600, fontSize: 12.5 },
          levelTag: (level) => ({ fontSize: 11.5, fontWeight: 600, color: COLORS[level] || COLORS.unknown }),
          protection: { display: 'flex', alignItems: 'flex-start', gap: 7, borderRadius: 8, background: tint(COLORS.reliable, '14'), border: '1px solid ' + tint(COLORS.reliable, '3a'), padding: '7px 9px', fontSize: 12.2, lineHeight: 1.5 },
          footer: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, color: MUTED, fontSize: 11.2 },
          link: { border: 0, padding: 0, margin: 0, background: 'transparent', color: 'inherit', cursor: 'pointer', fontFamily: 'inherit', fontSize: 12, textDecoration: 'underline', textUnderlineOffset: 2, opacity: 0.92 },
          nodes: { display: 'flex', flexDirection: 'column', gap: 3, maxHeight: 228, overflowY: 'auto', paddingRight: 2 },
          node: (pinned) => ({ display: 'grid', gridTemplateColumns: '10px 112px minmax(70px, 1fr) auto', alignItems: 'center', columnGap: 6, padding: '5px 7px', borderRadius: 6, fontSize: 12, background: pinned ? tint(COLORS.reliable, '12') : 'transparent' }),
          monoSmall: { fontFamily: MONO, fontSize: 11.8 },
          muted: { color: MUTED, fontSize: 11.4, marginTop: 1 },
          empty: { fontSize: 12.2, color: MUTED },
        }

        const cardProps = { 'aria-label': 'LinkSuture', style: styles.card, 'data-linksuture-section': 'settings' }
        const header = h('div', { style: styles.row },
          h('div', { style: styles.brand },
            h(BrandMark),
            h('span', { style: styles.title }, 'LinkSuture'),
            h('span', { style: styles.version }, 'v' + (data && data.version ? data.version : PLUGIN_VERSION)),
            h('span', { style: styles.pill, role: 'status' }, h('span', { style: styles.dot(statusColor) }), tx(status))),
          h('button', { type: 'button', style: styles.refresh, onClick: refresh, disabled: refreshing, 'aria-label': tx('refreshAria'), title: tx('refreshAria') },
            h(RefreshMark), tx('refresh')))
        const errorBanner = error && data ? h('div', { style: { fontSize: 11.5, color: COLORS.watching } }, tx('loadError') + ' · ' + error) : null

        const protectionText = providers.length
          ? [
              retry.mode ? tx('retryMode') + ' ' + (retry.mode === 'normal' ? tx('normalMode') : retry.mode === 'always' ? tx('alwaysMode') : retry.mode) + ' · ' : '',
              tx('retries') + ' ' + retryCount + ' ' + tx('timesUnit') + ' · ' + tx('backoffCap') + ' ' + backoffSec + ' ' + tx('secondsUnit') + ' · ' + tx('idleTimeout') + ' ' + idleMin + ' ' + tx('minutesUnit'),
            ].join('')
          : tx('notConfigured')

        if (loading && !data) {
          return h('section', cardProps, header, h('div', { style: styles.empty }, tx('loading')))
        }
        if (!data || !data.available) {
          return h('section', cardProps, header, errorBanner,
            h('div', null,
              h('div', { style: { fontWeight: 600 } }, tx('noDataTitle')),
              h('div', { style: styles.empty }, tx('noDataHint')),
              providers.length ? h('div', { style: { ...styles.protection, marginTop: 8 } }, h(ShieldMark), h('span', null, h('strong', null, tx('modelProtection')), ' · ', protectionText)) : null))
        }

        const candidates = Array.isArray(data.candidates) ? data.candidates : []
        const currentCard = h('div', { style: styles.metric },
          h('div', { style: styles.label }, tx('currentNode')),
          h('div', { style: styles.value },
            data.pinned ? h('span', { style: styles.mono }, data.pinned.ip) : h('span', { style: { fontWeight: 500 } }, tx('unpinned')),
            data.pinned ? h('span', { style: styles.levelTag(pinnedLevel) }, levelLabel(pinnedLevel) + ' ' + Number(data.pinned.score).toFixed(2)) : null),
          data.report && data.report.verdict ? h('div', { style: styles.muted }, verdict) : null)
        const scheduleCard = h('div', { style: styles.metric },
          h('div', { style: styles.label }, tx('checks')),
          h('div', { style: styles.value }, String(data.schedule.intervalSec) + ' ' + tx('secondsUnit') + ' · ' + tx('failureRetry') + ' ' + String(data.schedule.retrySec) + ' ' + tx('secondsUnit')),
          h('div', { style: styles.muted }, tx('updated') + ' ' + formatClock(updatedAt, chinese)))
        const reliabilityCard = h('div', { style: styles.metric },
          h('div', { style: styles.label }, tx('reliabilityRecord')),
          h('div', { style: { ...styles.value, gap: '4px 9px' } },
            h('span', null, h('span', { style: { ...styles.dot(COLORS.reliable), marginRight: 4 } }), tx('reliable') + ' ' + data.totals.reliable),
            h('span', null, h('span', { style: { ...styles.dot(COLORS.watching), marginRight: 4 } }), tx('watching') + ' ' + data.totals.watching),
            h('span', null, h('span', { style: { ...styles.dot(COLORS.unreliable), marginRight: 4 } }), tx('unreliable') + ' ' + data.totals.unreliable)),
          data.totals.cooling > 0 ? h('div', { style: styles.muted }, tx('cooling') + ' ' + data.totals.cooling) : null)
        const protection = h('div', { style: styles.protection },
          h(ShieldMark),
          h('div', { style: { minWidth: 0 } }, h('strong', null, tx('modelProtection')), chinese ? '：' : ': ', protectionText))
        const rows = candidates.map((candidate) => {
          const color = COLORS[candidate.level] || COLORS.unknown
          const pinnedTag = candidate.pinned ? h('span', { style: { fontFamily: 'inherit', fontSize: 10, color: COLORS.reliable, fontWeight: 700 } }, tx('pinnedTag')) : null
          const coolingText = candidate.coolingSec > 0 ? ' · ' + tx('cooling') + ' ' + formatCooldown(candidate.coolingSec) : ''
          return h('div', { key: candidate.ip, role: 'listitem', style: styles.node(candidate.pinned), title: candidate.ip + ' · ' + tx('samples') + ' ' + candidate.samples },
            h('span', { style: styles.dot(color) }),
            h('span', { style: { ...styles.monoSmall, display: 'flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap' } }, candidate.ip, pinnedTag),
            h('span', { style: { color, fontWeight: 600, fontSize: 11.5, whiteSpace: 'nowrap' } }, levelLabel(candidate.level) + ' ' + Number(candidate.score).toFixed(2)),
            h('span', { style: { color: MUTED, fontSize: 11.2, whiteSpace: 'nowrap', justifySelf: 'end' } }, candidate.successes + '/' + candidate.failures + coolingText))
        })
        const details = candidates.length > 0 ? h('div', null,
          h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 } },
            h('button', { type: 'button', style: styles.link, onClick: () => setOpen((was) => !was), 'aria-expanded': open ? 'true' : 'false' },
              (open ? tx('hideDetails') : tx('nodeDetails')) + ' (' + candidates.length + ')'),
            h('span', { style: { color: MUTED, fontSize: 11.2 } }, tx('localOnly'))),
          open ? h('div', { style: { ...styles.nodes, marginTop: 6 }, role: 'list' }, rows) : null) : null
        const footer = h('div', { style: styles.footer },
          h('span', null, data.guard && Number.isInteger(data.guard.pid) ? 'PID ' + data.guard.pid + ' · ' + tx('localStatus') : tx('localStatus')),
          h('span', null, tx('updated') + ' ' + formatClock(data.capturedAt, chinese)))

        return h('section', cardProps, header, errorBanner,
          h('div', { style: styles.grid }, currentCard, scheduleCard, reliabilityCard),
          protection, details, footer)
      }
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'linksuture: locale dictionaries')
        const StatusCard = makeStatusCard(ctx)
        function LinkSuturePluginSettings({ subject }) {
          if (!subject || subject.kind !== 'bundle' || !subject.pkg || subject.pkg.name !== PLUGIN_PACKAGE) return null
          return h(StatusCard)
        }
        // Only contribute to this bundle's own Settings detail, never to the conversation UI.
        ctx.slots.inject('plugins.bundle.settings', () => ctx.slots.register({
          name: 'plugins.bundle.settings',
          id: 'linksuture-status',
          order: 20,
        }, LinkSuturePluginSettings))
      },
    }
  },
})
