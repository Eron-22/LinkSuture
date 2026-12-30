/**
 * DSH Campus API Fix status card and scoped settings form for this plugin's
 * own DSH settings detail. Plain browser module in the host's lazy-module
 * format: no bundler, remote assets, cookies, or browser storage. Requests are
 * limited to the authenticated same-origin status and guard-settings routes.
 * Read once when the detail view mounts, then only on an explicit user refresh:
 * no timers or background polling.
 */
window.__ModuleLoader__.load({
  id: 'dsh-campus-api-fix-plugin',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect } = React
    const NS = 'dsh-campus-api-fix'
    const PLUGIN_VERSION = '0.2.3'
    const PLUGIN_PACKAGE = 'dsh-campus-api-fix-plugin'

    const zh = {
      localStatus: '本地状态',
      online: '守护在线', starting: '守护启动中，等待首轮巡检', stale: '状态数据过期', offline: '守护未运行', waiting: '等待首次巡检',
      refresh: '刷新', refreshAria: '刷新 DSH Campus API Fix 状态',
      loading: '正在读取本地守护状态…', loadError: '暂时读不到状态',
      noDataTitle: '还没有守护状态', noDataHint: '守护会随 DSH 自动启动，首轮巡检完成后这里会显示实时状态。',
      currentNode: '当前节点', unpinned: '暂未固定节点',
      checks: '巡检与重试', failureRetry: '失败后', secondsUnit: '秒',
      reliabilityRecord: '可靠性记录', cooling: '冷却',
      reliable: '可靠', watching: '观察中', unreliable: '不稳定', unknown: '待评估',
      modelProtection: 'DSH 模型保护', notConfigured: '尚未配置',
      retryMode: '重试模式', normalMode: '有界正常模式', alwaysMode: '持续恢复模式',
      retries: '重试', timesUnit: '次', backoffCap: '退避上限', idleTimeout: '流空闲超时', minutesUnit: '分钟',
      nodeDetails: '节点明细', hideDetails: '收起明细',
      pinnedTag: '已固定', successes: '成功', failures: '失败', samples: '样本',
      updated: '更新', localOnly: '仅打开或手动刷新时读取 · 不后台轮询', providerMissing: '未检测到模型保护配置',
      verdict_healthy_pinned: '当前固定节点健康', verdict_healthy_no_override: '系统 DNS 节点健康，无需改写',
      verdict_pinned_node_unhealthy: '固定节点故障，已评估切换', verdict_no_reliable_alternative: '备选节点不可靠，暂不切换',
      verdict_proactive_pin: '已主动固定可靠节点', verdict_dns_selects_bad_node: 'DNS 选中坏节点，已避开',
      verdict_system_dns_failed: '系统 DNS 失败，使用备用解析结果', verdict_upstream_or_path_outage: '上游或线路整体不可用',
      verdict_probe_unverified: '探测结果未验证', verdict_captive_portal: '需要完成网络认证', verdict_local_network_down: '本地网络未连接',
      verdict_dhcp_lease_issue: 'DHCP 租约异常', verdict_repair_blocked_due_conflict: '旧脚本冲突，已停止改写',
      verdict_legacy_override_adoption: '已接管旧脚本的静态映射', verdict_unknown: '尚无结论',
      settingsTitle: '巡检与恢复设置', settingsScope: '仅调整巡检节奏与自动修复节奏；保存后由本机守护在下一轮热加载。DSH 模型保护与网络/凭据设置不在此处修改。',
      setGroupChecks: '巡检与判定', setGroupReliability: '节点可靠性', setGroupRepair: '自动修复节奏',
      setIntervalSec: '常规巡检间隔', setRetrySec: '失败或切换后的复测间隔', setProbeTimeoutMs: '单节点探测超时',
      setDnsQueryTimeoutMs: 'DNS 查询超时', setPortalTimeoutMs: '登录门户检测超时', setFailureThreshold: '连续失败判定阈值',
      setMinSamples: '评为“可靠”的最少样本', setCooldownSec: '失败节点冷却时间',
      setActionCooldownSec: '自动修复冷却时间', setBackoffMaxSec: '指数退避上限', setPostActionCheckSec: '修复动作后复测等待', setMaxRecoveryAttemptsPerHour: '每小时恢复尝试上限',
      unitMs: '毫秒', unitCount: '次', unitSamples: '个样本',
      saveSettings: '保存设置', saving: '保存中…', resetDefaults: '恢复默认', savedOk: '已保存，守护会在下一轮读取。', resetOk: '已恢复默认设置，守护会在下一轮读取。',
      settingsDirty: '有未保存的修改', settingsInvalid: '现有配置文件不是有效的 JSON 对象，请先修复该文件。', settingsDisabled: '设置接口未返回可编辑字段。',
      err_BAD_REQUEST: '提交的数据无效', err_UNKNOWN_FIELD: '包含不允许在此修改的字段', err_INVALID_VALUE: '请输入整数', err_OUT_OF_RANGE: '数值超出允许范围', err_BACKOFF_LT_COOLDOWN: '指数退避上限不能小于自动修复冷却时间', err_CONFIG_UNREADABLE: '现有配置文件无法读取，未保存', err_NETWORK: '无法连接本机设置接口', err_SETTINGS_WRITE_FAILED: '写入本机用户配置失败',
    }

    const en = {
      localStatus: 'Local status',
      online: 'Guard online', starting: 'Guard starting; waiting for the first check', stale: 'Status is stale', offline: 'Guard is not running', waiting: 'Waiting for first check',
      refresh: 'Refresh', refreshAria: 'Refresh DSH Campus API Fix status',
      loading: 'Reading the local guard status…', loadError: 'Status is temporarily unavailable',
      noDataTitle: 'No guard status yet', noDataHint: 'The guard starts automatically with DSH. Live status appears after the first check finishes.',
      currentNode: 'Current node', unpinned: 'No pinned node',
      checks: 'Checks and retries', failureRetry: 'retry', secondsUnit: 's',
      reliabilityRecord: 'Reliability record', cooling: 'cooling',
      reliable: 'Reliable', watching: 'Watching', unreliable: 'Unreliable', unknown: 'Unassessed',
      modelProtection: 'DSH model protection', notConfigured: 'Not configured',
      retryMode: 'Retry mode', normalMode: 'Bounded normal mode', alwaysMode: 'Continuous recovery mode',
      retries: 'Retries', timesUnit: '', backoffCap: 'Backoff cap', idleTimeout: 'Stream idle timeout', minutesUnit: 'min',
      nodeDetails: 'Node details', hideDetails: 'Hide details',
      pinnedTag: 'Pinned', successes: 'OK', failures: 'Failed', samples: 'samples',
      updated: 'Updated', localOnly: 'Reads on open or manual refresh only · no background polling', providerMissing: 'No model protection entries found',
      verdict_healthy_pinned: 'Pinned node is healthy', verdict_healthy_no_override: 'System DNS nodes are healthy; no override',
      verdict_pinned_node_unhealthy: 'Pinned node failed; switch evaluated', verdict_no_reliable_alternative: 'No reliable alternative; staying put',
      verdict_proactive_pin: 'Pinned a reliable node proactively', verdict_dns_selects_bad_node: 'Unhealthy DNS answer avoided',
      verdict_system_dns_failed: 'System DNS failed; fallback used', verdict_upstream_or_path_outage: 'Upstream or path outage',
      verdict_probe_unverified: 'Probe unverified', verdict_captive_portal: 'Network sign-in required', verdict_local_network_down: 'Local network is down',
      verdict_dhcp_lease_issue: 'DHCP lease problem', verdict_repair_blocked_due_conflict: 'Legacy script conflict; writes paused',
      verdict_legacy_override_adoption: 'Adopted the legacy static mapping', verdict_unknown: 'No conclusion yet',
      settingsTitle: 'Check and recovery settings', settingsScope: 'Changes only pacing. The local guard hot-reloads them for its next cycle. DSH model protection, networking, and credentials are not edited here.',
      setGroupChecks: 'Checks and evaluation', setGroupReliability: 'Node reliability', setGroupRepair: 'Recovery pacing',
      setIntervalSec: 'Regular check interval', setRetrySec: 'Retry after failure or switch', setProbeTimeoutMs: 'Per-node probe timeout',
      setDnsQueryTimeoutMs: 'DNS query timeout', setPortalTimeoutMs: 'Captive-portal probe timeout', setFailureThreshold: 'Consecutive failures to act',
      setMinSamples: 'Minimum samples for Reliable', setCooldownSec: 'Failed-node cooldown',
      setActionCooldownSec: 'Auto-repair cooldown', setBackoffMaxSec: 'Maximum exponential backoff', setPostActionCheckSec: 'Post-repair verification delay', setMaxRecoveryAttemptsPerHour: 'Recovery attempts per hour',
      unitMs: 'ms', unitCount: 'times', unitSamples: 'samples',
      saveSettings: 'Save settings', saving: 'Saving…', resetDefaults: 'Restore defaults', savedOk: 'Saved. The guard will read this on its next cycle.', resetOk: 'Defaults restored. The guard will read this on its next cycle.',
      settingsDirty: 'Unsaved changes', settingsInvalid: 'The existing config file is not a valid JSON object. Repair it first.', settingsDisabled: 'The settings route returned no editable fields.',
      err_BAD_REQUEST: 'The submitted data was invalid', err_UNKNOWN_FIELD: 'A field cannot be changed here', err_INVALID_VALUE: 'Enter a whole number', err_OUT_OF_RANGE: 'Value is outside the allowed range', err_BACKOFF_LT_COOLDOWN: 'Maximum backoff must be at least the auto-repair cooldown', err_CONFIG_UNREADABLE: 'The existing config cannot be read; nothing was saved', err_NETWORK: 'Cannot reach the local settings route', err_SETTINGS_WRITE_FAILED: 'The local user config could not be written',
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
      return function DshCampusApiFixStatusCard() {
        const [, setLocaleRevision] = useState(0)
        const [data, setData] = useState(null)
        const [error, setError] = useState(null)
        const [loading, setLoading] = useState(true)
        const [refreshing, setRefreshing] = useState(false)
        const [open, setOpen] = useState(false)
        const [requestRevision, setRequestRevision] = useState(0)
        const [settings, setSettings] = useState(null)
        const [draft, setDraft] = useState({})
        const [settingsRevision, setSettingsRevision] = useState(0)
        const [settingsLoading, setSettingsLoading] = useState(true)
        const [settingsError, setSettingsError] = useState(null)
        const [settingsNotice, setSettingsNotice] = useState(null)
        const [saving, setSaving] = useState(false)
        const [dirty, setDirty] = useState(false)

        useEffect(() => ctx.locale.subscribe(() => setLocaleRevision((n) => n + 1)), [])
        useEffect(() => {
          let live = true
          const read = async () => {
            if (!live) return
            try {
              const response = await fetch('/dsh-campus-api-fix/status', { method: 'GET', cache: 'no-store', credentials: 'same-origin' })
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
          return () => { live = false }
        }, [requestRevision])
        useEffect(() => {
          let live = true
          const readSettings = async () => {
            try {
              const response = await fetch('/dsh-campus-api-fix/settings', { method: 'GET', cache: 'no-store', credentials: 'same-origin' })
              const next = await response.json().catch(() => null)
              if (!response.ok || !next || next.ok !== true) throw Object.assign(new Error('settings'), { code: next && next.error ? next.error.code : 'NETWORK' })
              if (!live) return
              setSettings(next)
              setDraft(next.values || {})
              setDirty(false)
              if (next.valid === false) setSettingsError({ code: 'CONFIG_UNREADABLE' })
              else setSettingsError(null)
            } catch (cause) {
              if (live) setSettingsError({ code: cause && cause.code ? cause.code : 'NETWORK' })
            } finally {
              if (live) setSettingsLoading(false)
            }
          }
          readSettings()
          return () => { live = false }
        }, [settingsRevision])

        const t = ctx.locale.bind(NS)
        const chinese = String(ctx.locale.getLocale().active || '').toLowerCase().startsWith('zh')
        const refresh = () => {
          setRefreshing(true)
          setRequestRevision((n) => n + 1)
          if (!dirty) setSettingsRevision((n) => n + 1)
        }
        const tx = (key) => {
          const lookup = String(key).startsWith('verdict.') ? 'verdict_' + String(key).slice(8) : key
          const value = t(lookup)
          return value === lookup ? String(key).replace(/^verdict\./, '').replace(/_/g, ' ') : value
        }
        const levelLabel = (level) => tx(level in COLORS ? level : 'unknown')
        const tint = (hex, alpha) => hex + alpha
        const guardStartedMs = data && data.guard && data.guard.startedAt ? Date.parse(data.guard.startedAt) : NaN
        const guardStarting = Boolean(data && data.guard && data.guard.alive && !data.guard.fresh && Number.isFinite(guardStartedMs)
          && Date.now() - guardStartedMs >= 0 && Date.now() - guardStartedMs <= 90000)
        const status = !data || !data.available ? 'waiting' : (data.guard && data.guard.fresh ? 'online' : guardStarting ? 'starting' : data.guard && data.guard.alive ? 'stale' : 'offline')
        const statusColor = status === 'online' ? COLORS.reliable : status === 'starting' || status === 'stale' ? COLORS.watching : status === 'offline' ? COLORS.unreliable : COLORS.unknown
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
          settings: { borderTop: '1px solid ' + LINE, paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 9 },
          settingsHead: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 },
          settingsTitle: { fontWeight: 700, fontSize: 13 },
          settingsScope: { color: MUTED, fontSize: 11.6, lineHeight: 1.5 },
          settingsGroup: { display: 'flex', flexDirection: 'column', gap: 6 },
          settingsGroupTitle: { color: MUTED, fontSize: 11.2, fontWeight: 600, letterSpacing: 0.2 },
          settingsGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(215px, 1fr))', gap: '8px 10px' },
          field: { display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 },
          fieldLabel: { fontSize: 11.8, color: 'inherit', display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
          fieldMeta: { color: MUTED, fontSize: 10.6, fontFamily: MONO, whiteSpace: 'nowrap' },
          input: { boxSizing: 'border-box', width: '100%', minWidth: 0, borderRadius: 7, border: '1px solid ' + LINE, background: 'rgba(127,127,127,0.045)', color: 'inherit', padding: '5px 8px', fontFamily: MONO, fontSize: 12.4, outlineOffset: 2 },
          settingsFoot: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
          action: { border: '1px solid ' + LINE, background: 'transparent', color: 'inherit', borderRadius: 8, padding: '5px 11px', fontSize: 12, cursor: 'pointer', fontFamily: 'inherit', opacity: saving ? 0.55 : 1 },
          primaryAction: { border: '1px solid ' + tint(COLORS.reliable, '88'), background: tint(COLORS.reliable, '20'), color: 'inherit', borderRadius: 8, padding: '5px 11px', fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', opacity: saving ? 0.55 : 1 },
          notice: { color: COLORS.reliable, fontSize: 11.5 },
          formError: { color: COLORS.unreliable, fontSize: 11.8 },
        }

        const cardProps = { 'aria-label': 'DSH Campus API Fix', style: styles.card, 'data-dsh-campus-api-fix-section': 'settings' }
        const header = h('div', { style: styles.row },
          h('div', { style: styles.brand },
            h(BrandMark),
            h('span', { style: styles.title }, 'DSH Campus API Fix'),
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

        const fields = settings && Array.isArray(settings.fields) ? settings.fields : []
        const unitText = (unit) => unit === 's' ? tx('secondsUnit') : unit === 'ms' ? tx('unitMs') : unit === 'samples' ? tx('unitSamples') : tx('unitCount')
        const settingsErrorText = (failure) => {
          if (!failure) return ''
          const field = fields.find((item) => item.key === failure.field)
          return tx('err_' + failure.code) + (field ? ' · ' + tx(field.labelKey) : '')
        }
        const editSetting = (key, value) => {
          setDraft((previous) => ({ ...previous, [key]: value }))
          setDirty(true)
          setSettingsNotice(null)
          setSettingsError(null)
        }
        const saveSettings = async () => {
          const values = {}
          for (const field of fields) {
            const rawValue = draft[field.key]
            const value = Number(rawValue)
            if (rawValue === '' || rawValue === null || rawValue === undefined || !Number.isFinite(value) || !Number.isInteger(value)) {
              setSettingsError({ code: 'INVALID_VALUE', field: field.key })
              return
            }
            values[field.key] = value
          }
          setSaving(true)
          setSettingsNotice(null)
          setSettingsError(null)
          try {
            const response = await fetch('/dsh-campus-api-fix/settings', {
              method: 'POST', cache: 'no-store', credentials: 'same-origin',
              headers: { 'content-type': 'application/json' }, body: JSON.stringify({ values }),
            })
            const next = await response.json().catch(() => null)
            if (!response.ok || !next || next.ok !== true) {
              setSettingsError(next && next.error ? next.error : { code: 'NETWORK' })
              return
            }
            setSettings(next)
            setDraft(next.values || {})
            setDirty(false)
            setSettingsNotice('savedOk')
          } catch (_error) {
            setSettingsError({ code: 'NETWORK' })
          } finally {
            setSaving(false)
          }
        }
        const resetSettings = async () => {
          setSaving(true)
          setSettingsNotice(null)
          setSettingsError(null)
          try {
            const response = await fetch('/dsh-campus-api-fix/settings', {
              method: 'POST', cache: 'no-store', credentials: 'same-origin',
              headers: { 'content-type': 'application/json' }, body: JSON.stringify({ reset: true }),
            })
            const next = await response.json().catch(() => null)
            if (!response.ok || !next || next.ok !== true) {
              setSettingsError(next && next.error ? next.error : { code: 'NETWORK' })
              return
            }
            setSettings(next)
            setDraft(next.values || {})
            setDirty(false)
            setSettingsNotice('resetOk')
          } catch (_error) {
            setSettingsError({ code: 'NETWORK' })
          } finally {
            setSaving(false)
          }
        }
        const formLocked = saving || !settings || settings.valid === false
        const groupLabels = { checks: 'setGroupChecks', reliability: 'setGroupReliability', repair: 'setGroupRepair' }
        const fieldGroups = ['checks', 'reliability', 'repair'].map((group) => {
          const items = fields.filter((field) => field.group === group)
          if (!items.length) return null
          return h('div', { key: group, style: styles.settingsGroup },
            h('div', { style: styles.settingsGroupTitle }, tx(groupLabels[group])),
            h('div', { style: styles.settingsGrid }, items.map((field) => h('label', { key: field.key, style: styles.field },
              h('span', { style: styles.fieldLabel },
                h('span', null, tx(field.labelKey)),
                h('span', { style: styles.fieldMeta }, field.min + '–' + field.max + ' ' + unitText(field.unit))),
              h('input', {
                type: 'number', step: 1, min: field.min, max: field.max, name: field.key,
                'aria-label': tx(field.labelKey), value: draft[field.key] === undefined ? '' : draft[field.key],
                disabled: formLocked, style: styles.input,
                onChange: (event) => editSetting(field.key, event.target.value),
              })))))
        }).filter(Boolean)
        const settingsPanel = h('div', { style: styles.settings, 'data-dsh-campus-api-fix-section': 'guard-settings' },
          h('div', { style: styles.settingsHead },
            h('strong', { style: styles.settingsTitle }, tx('settingsTitle')),
            dirty ? h('span', { style: { color: COLORS.watching, fontSize: 11.5, fontWeight: 600 } }, tx('settingsDirty')) : null),
          h('div', { style: styles.settingsScope }, tx('settingsScope')),
          settingsLoading
            ? h('div', { style: styles.empty }, tx('loading'))
            : fields.length === 0
              ? h('div', { role: 'alert', style: styles.formError }, settingsErrorText(settingsError) || tx('settingsDisabled'))
              : [
                  ...fieldGroups,
                  h('div', { key: 'actions', style: styles.settingsFoot },
                    h('button', { type: 'button', style: styles.primaryAction, disabled: formLocked, onClick: saveSettings }, saving ? tx('saving') : tx('saveSettings')),
                    h('button', { type: 'button', style: styles.action, disabled: formLocked, onClick: resetSettings }, tx('resetDefaults')),
                    settingsError ? h('span', { role: 'alert', style: styles.formError }, settingsErrorText(settingsError)) : null,
                    settingsNotice ? h('span', { role: 'status', style: styles.notice }, tx(settingsNotice)) : null),
                ])

        if (loading && !data) {
          return h('section', cardProps, header, h('div', { style: styles.empty }, tx('loading')), settingsPanel)
        }
        if (!data || !data.available) {
          return h('section', cardProps, header, errorBanner,
            h('div', null,
              h('div', { style: { fontWeight: 600 } }, tx('noDataTitle')),
              h('div', { style: styles.empty }, tx('noDataHint')),
              providers.length ? h('div', { style: { ...styles.protection, marginTop: 8 } }, h(ShieldMark), h('span', null, h('strong', null, tx('modelProtection')), ' · ', protectionText)) : null),
            settingsPanel)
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
          protection, details, footer, settingsPanel)
      }
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-campus-api-fix: locale dictionaries')
        const StatusCard = makeStatusCard(ctx)
        function DshCampusApiFixPluginSettings({ subject }) {
          if (!subject || subject.kind !== 'bundle' || !subject.pkg || subject.pkg.name !== PLUGIN_PACKAGE) return null
          return h(StatusCard)
        }
        // Only contribute to this bundle's own Settings detail, never to the conversation UI.
        ctx.slots.inject('plugins.bundle.settings', () => ctx.slots.register({
          name: 'plugins.bundle.settings',
          id: 'dsh-campus-api-fix-status',
          order: 20,
        }, DshCampusApiFixPluginSettings))
      },
    }
  },
})
