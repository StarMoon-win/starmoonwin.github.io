'use strict';

/* =============================================
 * 配置区（改这里就够了）
 * ============================================= */
const CONFIG = {
    // ★★★ MC 服务器地址（固定） ★★★
    server: 'play.simpfun.cn:22876',

    // 查询接口
    apiBase: 'https://api.mcsrvstat.us/2/',

    // 缓存 / 限流
    cacheKey: 'mc_status_cache_v1',
    cacheTTL: 60 * 1000,        // 缓存有效期 & 手动刷新冷却（毫秒）
    autoRefresh: 65 * 1000,     // 自动刷新间隔（略大于冷却，避免抖动漏刷）
    requestTimeout: 10 * 1000,  // 单次请求超时（毫秒）

    // 联系方式（拆开拼接，避免被简单的正则爬虫直接抓走）
    contacts: {
        qq: '2025' + '612615',
        email: '2025' + '612615' + '@' + 'qq' + '.com'
    }
};

/* =============================================
 * 工具函数
 * ============================================= */

/** HTML 转义：第三方数据（MOTD、玩家名）进 DOM 前必须转义 */
function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (ch) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    }[ch]));
}

/** 两位补零 */
function pad2(n) {
    return String(n).padStart(2, '0');
}

/** 写入剪贴板：优先 Clipboard API，非安全上下文降级 execCommand */
function writeClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) {
        return navigator.clipboard.writeText(text);
    }
    return new Promise((resolve, reject) => {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.top = '-1000px';
        document.body.appendChild(ta);
        ta.select();
        try {
            document.execCommand('copy') ? resolve() : reject(new Error('execCommand failed'));
        } catch (err) {
            reject(err);
        } finally {
            document.body.removeChild(ta);
        }
    });
}

/* =============================================
 * 联系方式：渲染 + 复制
 * ============================================= */
function renderContacts() {
    document.querySelectorAll('[data-contact]').forEach((el) => {
        const value = CONFIG.contacts[el.dataset.contact];
        if (value) el.textContent = value;
    });
}

function flashCopied(button) {
    const label = button.querySelector('.btn-copy__label');
    if (!label) return;
    const original = label.innerHTML;
    button.classList.add('copied');
    label.textContent = '✅ 已复制';
    clearTimeout(button._flashTimer);
    button._flashTimer = setTimeout(() => {
        button.classList.remove('copied');
        label.innerHTML = original;
    }, 1800);
}

async function copyContact(key, button) {
    const text = CONFIG.contacts[key];
    if (!text) return;
    try {
        await writeClipboard(text);
        flashCopied(button);
    } catch (err) {
        // 复制失败时用 prompt 展示原文，方便手动选取
        window.prompt('复制失败，请手动复制：', text);
    }
}

function bindCopyButtons() {
    document.querySelectorAll('.btn-copy[data-copy]').forEach((button) => {
        button.addEventListener('click', () => copyContact(button.dataset.copy, button));
    });
}

/* =============================================
 * MC 服务器状态查询
 * ============================================= */
const panel = document.getElementById('status-panel');
const refreshBtn = document.getElementById('refreshBtn');
const lastUpdateEl = document.getElementById('lastUpdate');
const serverAddrEl = document.getElementById('serverAddr');

let lastFetchAt = 0;   // 最近一次网络请求的时间戳
let inFlight = false;  // 是否有请求进行中

/** 读缓存 */
function readCache() {
    try {
        const raw = localStorage.getItem(CONFIG.cacheKey);
        if (!raw) return null;
        const obj = JSON.parse(raw);
        if (!obj || typeof obj.ts !== 'number' || !obj.data) return null;
        return obj;
    } catch (err) {
        return null;
    }
}

/** 写缓存 */
function writeCache(data) {
    try {
        localStorage.setItem(CONFIG.cacheKey, JSON.stringify({ ts: Date.now(), data }));
    } catch (err) {
        /* 隐私模式 / 配额满，忽略即可 */
    }
}

/** 从 MOTD 里取纯文本 */
function pickMotd(motd) {
    if (!motd) return '暂无欢迎语';
    const clean = motd.clean;
    if (typeof clean === 'string') return clean;
    if (Array.isArray(clean)) return clean.join(' ');
    return '暂无欢迎语';
}

/** 渲染状态面板 */
function renderStatus(data) {
    if (!data || data.online !== true) {
        panel.innerHTML = `
            <div class="status-badge status-offline">❌ 服务器离线</div>
            <p class="status-sub">服务器未响应，稍后会自动重试</p>
        `;
        return;
    }

    const onlineCount = data.players?.online ?? 0;
    const maxCount = data.players?.max ?? '?';
    const playerList = Array.isArray(data.players?.list) ? data.players.list : [];
    const motdText = pickMotd(data.motd);

    const playerListHtml = playerList.length > 0
        ? `<div class="player-list">
               <div class="player-list__title">👥 在线玩家（${playerList.length} 人）</div>
               <div class="player-list__items">
                   ${playerList.map((name) => `<span class="player-chip">🎮 ${escapeHtml(name)}</span>`).join('')}
               </div>
           </div>`
        : `<p class="player-empty">🌙 服务器空无一人，等待冒险者…</p>`;

    panel.innerHTML = `
        <div class="status-badge status-online">✅ 服务器在线</div>
        <div class="player-count">${onlineCount} <span>/ ${escapeHtml(maxCount)}</span></div>
        <p class="player-count__caption">✦ 当前在线人数 ✦</p>
        <p class="motd-text">📢 ${escapeHtml(motdText)}</p>
        ${playerListHtml}
    `;
}

/** 更新时间戳显示 */
function updateLastUpdate(ts, failed) {
    if (!lastUpdateEl) return;
    const d = new Date(ts);
    const time = `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
    lastUpdateEl.textContent = failed ? `⚠️ 更新失败 · ${time}` : `🕒 更新于 ${time}`;
}

/** 真正发起请求 */
async function fetchStatus() {
    inFlight = true;
    panel.setAttribute('aria-busy', 'true');
    panel.innerHTML = `
        <p class="status-hint">⏳ 查询中…正在连接服务器</p>
    `;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), CONFIG.requestTimeout);

    try {
        const url = CONFIG.apiBase + encodeURIComponent(CONFIG.server);
        const response = await fetch(url, { signal: controller.signal, cache: 'no-store' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);

        const data = await response.json();
        lastFetchAt = Date.now();
        writeCache(data);
        renderStatus(data);
        updateLastUpdate(lastFetchAt, false);
    } catch (error) {
        const isTimeout = error.name === 'AbortError';
        const message = isTimeout ? '请求超时，请稍后重试' : (error.message || '网络异常');
        panel.innerHTML = `
            <div class="status-badge status-offline">⚠️ 请求失败</div>
            <p class="status-sub">${escapeHtml(message)}</p>
        `;
        // 失败也计入冷却，避免连续重试把接口打爆
        lastFetchAt = Date.now();
        updateLastUpdate(lastFetchAt, true);
    } finally {
        clearTimeout(timeoutId);
        inFlight = false;
        panel.setAttribute('aria-busy', 'false');
    }
}

/** 请求入口：带冷却判断 */
function refreshStatus() {
    if (inFlight) return;
    if (Date.now() - lastFetchAt < CONFIG.cacheTTL) return; // 冷却中，按钮也是禁用的
    fetchStatus();
}

/** 按钮状态机：每秒钟根据状态刷新文案与可用性 */
function tickButton() {
    if (!refreshBtn) return;
    const label = refreshBtn.querySelector('.btn-mc__label');
    const remain = Math.ceil((CONFIG.cacheTTL - (Date.now() - lastFetchAt)) / 1000);

    if (inFlight) {
        refreshBtn.disabled = true;
        label.textContent = '⏳ 查询中…';
    } else if (remain > 0) {
        refreshBtn.disabled = true;
        label.textContent = `⏳ 冷却中 ${remain}s`;
    } else {
        refreshBtn.disabled = false;
        label.textContent = '🔄 刷新状态';
    }
}

/* =============================================
 * 初始化
 * ============================================= */
function init() {
    renderContacts();
    bindCopyButtons();

    if (serverAddrEl) serverAddrEl.textContent = CONFIG.server;

    if (refreshBtn) {
        refreshBtn.addEventListener('click', refreshStatus);
    }

    // 先用缓存秒开，缓存过期或不存在再发请求
    const cached = readCache();
    if (cached && Date.now() - cached.ts < CONFIG.cacheTTL) {
        lastFetchAt = cached.ts;
        renderStatus(cached.data);
        updateLastUpdate(cached.ts, false);
        panel.setAttribute('aria-busy', 'false');
    } else {
        refreshStatus();
    }

    tickButton();
    setInterval(tickButton, 1000);

    // 定时自动刷新（页面不可见时跳过，省流量也省接口额度）
    setInterval(() => {
        if (document.visibilityState === 'visible') refreshStatus();
    }, CONFIG.autoRefresh);

    // 从后台切回前台时，若数据已过期则立刻刷新
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' &&
            Date.now() - lastFetchAt >= CONFIG.cacheTTL) {
            refreshStatus();
        }
    });
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init();
}
