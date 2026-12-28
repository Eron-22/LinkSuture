'use strict';

const { canAttemptRecovery, cooldownRemainingMs } = require('./recovery');
const reliability = require('./reliability');

const VERIFIED_KINDS = new Set(['healthy', 'degraded']);

function candidateView(c, threshold) {
  const kind = c.result?.kind || 'unknown';
  const fails = c.stats?.consecutiveFailures || 0;
  let status = kind;
  if (kind === 'healthy') status = 'healthy';
  else if (kind === 'degraded') status = fails >= threshold ? 'bad' : 'suspect';
  else if (['unverified', 'auth_error', 'config_error'].includes(kind)) status = 'unverified';
  return { ...c, status, healthy: status === 'healthy', bad: status === 'bad' };
}

function pickHealthy(list) {
  return [...list].sort((a, b) =>
    (a.priority ?? 9) - (b.priority ?? 9) ||
    (a.result?.ms ?? 999999) - (b.result?.ms ?? 999999) ||
    String(a.ip).localeCompare(String(b.ip)))[0];
}

/**
 * Pick a replacement using remembered health, not just this round's latency.
 * Only a node with enough history, a reliable EWMA score, and no active
 * failure cooldown is eligible. A replacement must also beat the node it is
 * replacing by switchMargin. This keeps an intermittent but usable pinned
 * node in place while it is healthy, and never promotes an unproven or
 * flapping candidate just because its latest probe was fast.
 */
function chooseByReliability(pinnedCand, healthy, cfg, now = Date.now()) {
  const policy = reliability.policyOf(cfg.reliability);
  const ranked = healthy
    .filter((c) => reliability.levelOf(c.stats, policy) === 'reliable' && !reliability.isCoolingDown(c.stats, now))
    .map((c) => ({ c, level: reliability.levelOf(c.stats, policy), score: reliability.scoreOf(c.stats, policy) }))
    .sort((a, b) =>
      b.score - a.score ||
      (a.c.priority ?? 9) - (b.c.priority ?? 9) ||
      (a.c.result?.ms ?? 999999) - (b.c.result?.ms ?? 999999) ||
      String(a.c.ip).localeCompare(String(b.c.ip)));
  if (!ranked.length) return null;
  const top = ranked[0];
  if (pinnedCand && top.score < reliability.scoreOf(pinnedCand.stats, policy) + policy.switchMargin) return null;
  return top.c;
}

function baseSuggestions() {
  return [
    { title: '让新的请求走修复后的线路', text: '已经断掉的请求无法被迁移或复活；修复只对下一次新建连接生效。直接再发一次消息，或让客户端重试。' },
    { title: '保留回滚', text: '程序停止后如需恢复原来的 hosts，可运行 DSH-Campus-API-Fix.cmd rollback。旧脚本的 hosts 段会在首次被接管前完整备份。' },
  ];
}

function adviceFor(verdict) {
  const common = [
    { title: 'Wi‑Fi 与驱动排查', text: '在“设备管理器 → 网络适配器 → 属性 → 电源管理”中取消“允许计算机关闭此设备以节约电源”；更新无线网卡驱动；校园网偶发掉线时重新连接或稍后再试。' },
    { title: '不要同时运行旧的修复脚本', text: '旧的 deepseek-fix.py 只看 TCP 且每 5 分钟可能改写 hosts，会和新程序互相抢占。启动 DSH Campus API Fix 前请退出旧脚本。' },
  ];
  const map = {
    local_network_down: [
      { title: '先恢复本地链路', text: '检查无线网卡是否被禁用、飞行模式是否开启、信号是否太弱；检查校园网认证页面是否需要重新登录。' },
      { title: '重新获取网络配置', text: '如果自动重连无效，以管理员身份运行：netsh winsock reset 与 netsh int ip reset 后重启电脑；或重启路由器/换成手机热点做对照。' },
      { title: '驱动与省电', text: '更新无线网卡和主板芯片组驱动；关闭网卡的节能以太网/节电模式；校园网驱动事件反复掉线时，可在设备管理器回退近期更新的驱动。' },
    ],
    captive_portal: [
      { title: '先完成校园网/热点登录', text: '打开手机或电脑浏览器访问任意 HTTP 页面，登录学校门户或接受使用条款。也可以运行 DSH-Campus-API-Fix.cmd portal 打开本次识别到的登录入口。' },
      { title: '程序不会代填密码或绕过认证', text: 'DSH Campus API Fix 只做无凭据的 HTTP 连通性探测，不保存、不提交你的校园网账号、密码或验证码。请在确认是学校或热点的官方页面后自行登录。' },
      { title: '登录后再发起请求', text: '认证通过后运行 DSH-Campus-API-Fix.cmd diagnose；如果 API 节点仍失败，再按报告处理节点或线路问题。认证前不要修改 hosts。' },
    ],
    dhcp_lease_issue: [
      { title: '重新获取本地 IP 与 DNS', text: '网卡拿到了 169.254.x.x 自动私有地址，说明 DHCP 分配没有成功。程序会在允许且未超频时对已保存的接口执行 ipconfig /renew；仍失败时在管理员终端运行 ipconfig /renew 后重新连接 Wi‑Fi。' },
      { title: '检查 DHCP 与地址池', text: '确认网卡 IPv4 设置为自动获得 IP 地址、自动获得 DNS；校园网设备数达到上限时也可能拿不到地址，可先断开其他设备或联系网络中心。' },
      { title: '区分认证门户与 DHCP', text: '能拿到正常私网地址但被重定向，属于认证问题；拿到 169.254 开头的地址，通常是链路或 DHCP 问题。' },
    ],
    upstream_or_path_outage: [
      { title: '先判断是不是远端整体故障', text: '所有候选节点在同一时段都失败，而本机网卡、网关和别的网站正常时，优先等几分钟或重试，不要反复重启电脑或重置网络。' },
      { title: '切换出口或线路', text: '可暂时改用手机热点，或在 DSH 中切换到另一个可用官方线路；不要向非官方地址提交账号口令或密钥。' },
      { title: '保留记录再重试', text: '报告里保存了失败时间、状态码和节点；恢复后继续监控。如果只有某个节点恢复，程序会自动切到健康节点。' },
    ],
    probe_unverified: [
      { title: '健康检查没有有效凭据', text: '没有读到可用的 DSH API Key/账号令牌，或凭据已过期（401/403）。请确认与 DSH 使用同一 Windows 用户运行，或先正常登录 DSH。也可设置环境变量 DEEPSEEK_API_KEY。' },
      { title: '为什么不用 401 当健康', text: '未认证请求返回 401 只说明入口能建立 TLS；程序不会根据这种弱信号自动改 hosts，以免把真实故障误判成健康。' },
    ],
    repair_blocked_due_conflict: [
      { title: '退出旧守护进程后重跑', text: '检测到旧的 deepseek-fix.py 进程仍在运行。先关闭它的窗口或终止该进程，再重新运行 DSH Campus API Fix 的自动修复。' },
    ],
    dns_selects_bad_node: [
      { title: '已自动避开坏节点', text: '程序用真实认证请求识别出系统 DNS 答案中的不健康节点，并把已验证健康的节点临时写入受管理的 hosts 段；网络恢复后该动作仍可一键回滚。' },
      { title: '当前调用仍报错时', text: '应用可能还复用着旧节点的长连接。停止连续重发，等下一次重试/重新发起；必要时在安全时重启客户端，但这会中断正在进行的调用。' },
    ],
    pinned_node_unhealthy: [
      { title: '节点健康会变化', text: '之前健康的节点也可能临时变差。程序会连续探测，结合历史可靠性选择稳定的健康候选，并让刚失败的节点短暂冷却，不依赖一个永久固定的 IP。' },
    ],
    no_reliable_alternative: [
      { title: '备选节点不可靠，暂不切换', text: '近期反复失败和刚失败的节点会进入短暂冷却，可靠性不足的节点不会被选作替代，以免在两个抖动节点之间来回切换。守护保留现映射，15 秒后复测；已断开的请求不会迁移。' },
    ],
    system_dns_failed: [
      { title: 'DNS 没有给出可用答案', text: '系统 DNS 查询失败或没有 A 记录，但备用解析器找到并验证了健康节点；程序会临时固定该节点以先恢复连接。' },
      { title: '检查 DNS 设置', text: '恢复后检查网卡 DNS 是否为自动获取，或手动改用可靠的公共 DNS（如 223.5.5.5、119.29.29.29）。更改全局 DNS 影响所有网站，本程序只修复目标域名的映射。' },
    ],
    legacy_override_adoption: [
      { title: '已接管旧脚本的静态映射', text: '旧脚本把两个 IP 永久写进 hosts，却只看 TCP，节点坏了也不会换。程序会先备份原 hosts，再改成由健康检查驱动的单节点映射，失效时自动切换。' },
      { title: '不要再让旧脚本同时写 hosts', text: '旧程序若仍在运行会在几秒后重新添加自己的段。请关闭旧程序；需要撤销时运行 rollback 可恢复接管前的完整原文。' },
    ],
    proactive_pin: [
      { title: '主动稳定线路', text: '你启用了 proactivePin：即使当前 DNS 节点都正常，也会选择最快且通过认证检查的节点固定使用，降低之后被轮询到坏节点的概率。' },
    ],
    healthy_pinned: [
      { title: '当前固定节点健康', text: '健康巡检只验证当前固定节点，并定时全量复检其他候选；一旦当前节点失效就立即全量诊断并按需切换。无需频繁手工改 IP。' },
    ],
    healthy_no_override: [
      { title: '暂时无需修改 hosts', text: '系统 DNS 当前返回的节点都通过了真实请求。程序继续观察；如某次检测到不健康节点且存在健康备选，会自动切走。也可在配置中开启 proactivePin。' },
      { title: '仍偶发失败但检查时正常', text: '这正说明问题是间歇性的。让守护持续运行，它会保存每次检测和自动修复记录；下次复发时在报告中能看到当时的节点和动作。' },
    ],
  };
  return [...(map[verdict] || []), ...common, ...baseSuggestions()];
}

/**
 * Pure decision function. No I/O, so every branch is unit-testable.
 * obs: { candidates:[{ip,priority,sources,result,stats}], network:{available,adaptersUp,gatewayReachable}, hosts:{...}, conflicts:[], now }
 */
function evaluate(obs, state, cfg) {
  state = state || {};
  const now = obs.now || Date.now();
  const threshold = cfg.failureThreshold;
  const cands = obs.candidates.map((c) => candidateView(c, threshold));
  const healthy = cands.filter((c) => c.healthy);
  const bad = cands.filter((c) => c.bad);
  const verified = cands.filter((c) => VERIFIED_KINDS.has(c.result?.kind));
  const pinned = obs.hosts.hasOwn ? obs.hosts.ownIps[0] || null : null;
  const legacy = obs.hosts.hasLegacy;
  const adaptersUp = obs.network?.adaptersUp ?? (obs.network?.available === false ? 1 : 0);
  const gatewayReachable = obs.network?.gatewayReachable;
  const portalState = obs.portal?.state || 'inconclusive';
  const ipv4Rows = Array.isArray(obs.network?.ipv4Addresses) ? obs.network.ipv4Addresses : [];
  const apipa = obs.network?.apipa === true || ipv4Rows.some((a) => String(a.address || '').startsWith('169.254.'));
  // ICMP is often filtered. A successful neutral HTTP connectivity check is
  // stronger evidence than a failed ping and prevents calling that local down.
  const gatewayDead = gatewayReachable === false && portalState !== 'online';
  const localLinkDown = adaptersUp === 0 || apipa || gatewayDead;
  let verdict = 'healthy_no_override';
  const actions = [];
  let summary = '';
  const notes = [];

  function planPin(ip, reason) {
    actions.push({ type: 'pin_hosts', ip, reason });
  }

  if (legacy && !cfg.repair.adoptLegacyBlock) notes.push('检测到旧版 static hosts 段；adoptLegacyBlock 已关闭，程序不会改写它。');
  const legacyRunners = (obs.conflicts || []).filter((p) => p.legacy === true || p.kind === 'legacy-fix-script');
  if (legacyRunners.length) {
    verdict = 'repair_blocked_due_conflict';
    summary = `检测到旧修复脚本仍在运行（PID ${legacyRunners.map((p) => p.pid).join(', ')}），为避免两个程序争抢 hosts，本次不自动改写。`;
    return { verdict, summary, actions, notes, suggestions: adviceFor(verdict), pinned, healthyIp: null };
  }

  if (verified.length === 0) {
    if (portalState === 'portal' && adaptersUp > 0) {
      verdict = 'captive_portal';
      summary = `HTTP 连通性检查被拦截${obs.portal.loginUrl ? `（疑似登录入口 ${obs.portal.loginUrl}）` : ''}。当前更像校园网/热点的认证门户尚未登录，真实 API 请求因此无法完成；先认证，不要改 hosts 或固定节点。`;
    } else if (localLinkDown) {
      verdict = apipa ? 'dhcp_lease_issue' : 'local_network_down';
      if (apipa) summary = '网卡仍在线，但只拿到 169.254.x.x 自动私有地址（DHCP 未成功）。先在安全前提下重新获取租约；此时改 hosts 或换 API 节点没有意义。';
      else summary = '所有物理网卡均未连接，或无法通过默认网关到达互联网；真实 API 请求没有可判断的目标节点。先恢复本地 Wi‑Fi/有线连接。';
      addLocalActions(actions, obs, state, cfg, now, notes);
    } else {
      verdict = 'probe_unverified';
      const kinds = [...new Set(cands.map((c) => c.result?.kind || 'unknown'))];
      summary = `没有获得可用的真实 API 健康结果（${kinds.join(', ')}）。可能是健康检查凭据缺失/过期，或所有探测尚未完成；程序不会在未确认节点好坏时改 hosts。`;
    }
    return { verdict, summary, actions, notes, suggestions: adviceFor(verdict), pinned, healthyIp: null };
  }

  if (healthy.length === 0) {
    if (portalState === 'portal' && adaptersUp > 0) {
      verdict = 'captive_portal';
      summary = `真实 API 请求全部失败，同时无凭据 HTTP 检查被重定向/返回了门户页面${obs.portal.loginUrl ? `（疑似登录入口 ${obs.portal.loginUrl}）` : ''}。先完成校园网/热点认证，不要把这误判成 DeepSeek 节点故障。`;
    } else if (localLinkDown) {
      verdict = apipa ? 'dhcp_lease_issue' : 'local_network_down';
      summary = apipa
        ? '真实 API 请求全部失败，且接口拿到了 169.254.x.x 自动私有地址；这是本地 DHCP/链路问题，不应改 hosts。'
        : '网卡/网关层已经不通，且真实 API 请求全部失败；暂不把问题归咎于 DNS 节点。';
      addLocalActions(actions, obs, state, cfg, now, notes);
    } else {
      verdict = 'upstream_or_path_outage';
      const statuses = [...new Set(cands.filter((c) => c.result?.kind === 'degraded').map((c) => c.result.status ? `HTTP ${c.result.status}` : c.result.error || 'transport error'))];
      summary = `所有被真实请求验证的候选节点都失败了${statuses.length ? `（${statuses.join('、')}）` : ''}，但本地网卡仍连接。这更像共同上游或校园网到 DeepSeek 的整段路径故障，换 hosts 固定另一个 IP 也不能解决。`;
      notes.push('监控会继续运行；一旦出现健康备选，或当前固定节点失效而其他节点可用，才会自动切路由。');
    }
    return { verdict, summary, actions, notes, suggestions: adviceFor(verdict), pinned, healthyIp: null };
  }

  const pinnedCand = pinned ? cands.find((c) => c.ip === pinned) : null;
  const best = chooseByReliability(null, healthy, cfg, now);
  const replacement = chooseByReliability(pinnedCand?.status === 'bad' ? pinnedCand : null, healthy, cfg, now);
  const systemCands = cands.filter((c) => c.priority === 0);
  const systemBad = systemCands.filter((c) => c.bad);

  if (pinned && pinnedCand?.status === 'unverified') {
    verdict = 'probe_unverified';
    summary = `当前固定的 ${pinned} 本轮没有得到有效健康结论（${pinnedCand.result?.detail || pinnedCand.result?.kind}）；这通常是探测凭据或响应格式问题，不会据此改路由。`;
  } else if (pinned && pinnedCand?.healthy && legacy && cfg.repair.adoptLegacyBlock) {
    verdict = 'legacy_override_adoption';
    summary = `当前固定节点 ${pinned} 健康，但 hosts 里还有旧脚本的静态段；自动整理为仅由 DSH Campus API Fix 管理的动态映射。`;
    planPin(pinned, '清理重新出现的旧版 hosts 段');
  } else if (pinned && pinnedCand?.healthy) {
    verdict = 'healthy_pinned';
    summary = `当前固定的 ${pinned} 通过真实请求；健康周期仅巡检当前节点，守护会定期全量复检其他候选，并在当前节点失效时自动切换。${legacy ? ' 旧版 hosts 段仍在，但 adoptLegacyBlock=false，未改动它。' : ''}`;
  } else if (pinned && ['suspect'].includes(pinnedCand?.status)) {
    verdict = pinnedCand.healthy ? 'healthy_pinned' : 'pinned_node_unhealthy';
    summary = `当前固定的 ${pinned} 本轮失败（${pinnedCand.result?.detail || pinnedCand.result?.kind}），但还没达到连续 ${threshold} 次的切换阈值；先观察一轮，避免被偶发抖动导致频繁切换。`;
  } else if (pinned && pinnedCand?.status === 'bad') {
    if (replacement) {
      verdict = 'pinned_node_unhealthy';
      const r = reliability.profileOf(replacement.stats, cfg.reliability);
      summary = `当前固定节点 ${pinned} 连续 ${pinnedCand.stats.consecutiveFailures} 次失败；${replacement.ip} 本轮健康且可靠性评分 ${r.score.toFixed(2)}（${r.label}），自动切换过去。`;
      planPin(replacement.ip, `固定节点 ${pinned} 连续失败；替代节点可靠性 ${r.score.toFixed(2)}`);
    } else {
      verdict = 'no_reliable_alternative';
      summary = `当前固定节点 ${pinned} 连续 ${pinnedCand.stats.consecutiveFailures} 次失败，但其余健康候选均不可靠、样本不足或刚失败仍在冷却；为避免来回跳节点，暂保留现映射，稍后复测。`;
      notes.push('防抖策略：不可靠或冷却中的节点不会被选作替代；冷却期和观察间隔结束后会重新评估。');
    }
  } else if (!pinned && legacy) {
    if (cfg.repair.adoptLegacyBlock && best) {
      verdict = 'legacy_override_adoption';
      summary = `检测到旧脚本留下/正在使用的静态 hosts 段（${(obs.hosts.legacyIps || []).join(', ') || '无 IP'}）；它不按真实健康切换。将先备份原 hosts，再接管为由认证健康检查驱动的映射 ${best.ip}。`;
      // If the old block already has exactly our chosen healthy IP, still adopt it into the managed format.
      planPin(best.ip, '接管旧版静态 hosts 映射');
    } else if (cfg.repair.adoptLegacyBlock) {
      verdict = 'no_reliable_alternative';
      summary = '检测到旧脚本的静态 hosts 段，但本轮健康候选的可靠性不足或仍在冷却；暂不接管，稍后复测以免固定到另一个抖动节点。';
    } else {
      verdict = 'healthy_no_override';
      summary = '真实节点检查通过；但旧脚本的 hosts 段仍存在，且配置要求不改写它。';
    }
  } else if (!pinned && systemBad.length > 0) {
    if (best) {
      verdict = 'dns_selects_bad_node';
      summary = `系统 DNS 返回的 ${systemBad.map((c) => c.ip).join('、')} 未通过真实健康检查；${best.ip} 健康且可靠性足够。自动把目标域名暂时固定到 ${best.ip}，避开坏节点。`;
      planPin(best.ip, '系统 DNS 答案中包含不健康节点');
    } else {
      verdict = 'no_reliable_alternative';
      summary = '系统 DNS 返回了不健康节点，但其余候选也不可靠或正处于失败冷却期；暂不改写 hosts，防止从一组抖动节点跳到另一组。';
    }
  } else if (!pinned && obs.dns && (!obs.dns.system?.ok || (obs.dns.system?.ips || []).length === 0)) {
    if (best) {
      verdict = 'system_dns_failed';
      summary = `系统 DNS 没有给出可用 A 记录（${obs.dns.system?.error || '空答案'}）；备用解析器发现了健康且足够可靠的节点 ${best.ip}，将临时固定该节点先恢复连接。`;
      planPin(best.ip, '系统 DNS 解析失败，备用解析器找到可靠健康节点');
    } else {
      verdict = 'no_reliable_alternative';
      summary = '系统 DNS 没有给出可用 A 记录，备用候选虽有一个健康回答，但可靠性不足或刚经历失败；暂不固定，稍后复测。';
    }
  } else if (!pinned && cfg.repair.proactivePin) {
    if (best) {
      verdict = 'proactive_pin';
      summary = `当前系统 DNS 的已验证节点都健康；配置启用了 proactivePin，主动固定到可靠性较高的 ${best.ip} 并持续检查。`;
      planPin(best.ip, '按配置主动稳定到可靠健康节点');
    } else {
      verdict = 'no_reliable_alternative';
      summary = '已启用 proactivePin，但健康候选的可靠性不足或仍在冷却；暂不固定，避免锁到一个会抖动的节点。';
    }
  } else {
    verdict = 'healthy_no_override';
    summary = `系统 DNS 当前返回且已验证的节点均健康；未改 hosts。其他非系统候选中有 ${bad.length} 个不健康节点，但它们当前不在系统 DNS 答案里，程序继续观察。`;
  }

  if (cfg.repair.manageHosts === false && actions.length) {
    notes.push('manageHosts=false：只给出诊断，不写入 hosts。');
    actions.length = 0;
  }
  const chosen = pinned ? replacement : best;
  return { verdict, summary, actions, notes, suggestions: adviceFor(verdict), pinned, healthyIp: chosen?.ip || null };
}

function addLocalActions(actions, obs, state, cfg, now, notes = []) {
  if (!state) return;
  if (!cfg.repair.allowWifiReconnect && !cfg.repair.allowDhcpRenew && !cfg.repair.allowAdapterRestart) return;
  if (!canAttemptRecovery(state, cfg, now)) {
    const wait = cooldownRemainingMs(state, cfg, now);
    if (wait > 0) notes.push(`本地恢复动作处于退避冷却期，约 ${Math.ceil(wait / 1000)} 秒后再评估；不会高频重连。`);
    else notes.push('最近一小时自动恢复尝试已达上限，先停止自动操作以避免反复断网；请按建议手动排查。');
    return;
  }
  const wifi = state.wifiProfile;
  const adapters = Array.isArray(obs.network?.adapters) ? obs.network.adapters : [];
  const ipv4Rows = Array.isArray(obs.network?.ipv4Addresses) ? obs.network.ipv4Addresses : [];
  const apipa = obs.network?.apipa === true || ipv4Rows.some((a) => String(a.address || '').startsWith('169.254.'));
  const upAdapters = adapters.filter((a) => a.status === 'Up');
  const alias = wifi?.alias || upAdapters[0]?.name || adapters[0]?.name || null;

  // 1) DHCP failure is distinct from Wi-Fi association failure: renew the
  // lease on the connected interface instead of blindly toggling the radio.
  if (apipa && cfg.repair.allowDhcpRenew && alias && upAdapters.some((a) => a.name === alias || !wifi?.alias)) {
    actions.push({ type: 'renew_dhcp', alias, reason: '接口拿到 169.254.x.x 自动私有地址，尝试重新获取 DHCP 租约' });
    return;
  }
  // 2) If a previous reconnect did not restore connectivity, only an explicit
  // aggressive configuration allows the more disruptive adapter restart.
  if (state.lastRecoveryType === 'reconnect_wifi' && (state.consecutiveRecoveries || 0) >= 1 && cfg.repair.allowAdapterRestart && upAdapters.length === 0) {
    const target = adapters.find((a) => a.name === wifi?.alias) || adapters[0];
    if (target) {
      actions.push({ type: 'restart_adapter', name: target.name, reason: '重连 Wi‑Fi 后仍无在线网卡，按 --aggressive 配置尝试重启网卡' });
      return;
    }
  }
  // 3) Normal safe first step: reconnect the last known good Wi-Fi profile.
  if (cfg.repair.allowWifiReconnect && wifi?.name && wifi?.alias) {
    actions.push({ type: 'reconnect_wifi', profile: wifi.name, alias: wifi.alias, reason: '本地网络/Gateway 不可用，尝试重连上次有效的 Wi‑Fi 配置' });
    return;
  }
  if (cfg.repair.allowDhcpRenew && alias && upAdapters.length > 0 && state.lastRecoveryType === 'reconnect_wifi') {
    actions.push({ type: 'renew_dhcp', alias, reason: '重连后接口在线但仍无法访问网关，尝试刷新 DHCP 租约' });
    return;
  }
  // 4) No saved wireless profile: restart only when explicitly allowed.
  if (cfg.repair.allowAdapterRestart) {
    const adapter = adapters.find((a) => a.status !== 'Up') || upAdapters[0];
    if (adapter) actions.push({ type: 'restart_adapter', name: adapter.name, reason: '本地网络不可用且没有可用的 Wi‑Fi 配置，按配置尝试重启网卡' });
  }
}

module.exports = { evaluate, candidateView, pickHealthy, chooseByReliability, adviceFor, VERIFIED_KINDS };
