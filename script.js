'use strict';

/* =============================================
 * 配置区（改这里就够了）
 * ============================================= */
const CONFIG = {
    // 联系方式（拆开拼接，避免被简单的正则爬虫直接抓走）
    contacts: {
        qq: '2025' + '612615',
        email: '2025' + '612615' + '@' + 'qq' + '.com'
    }
};

/* =============================================
 * 工具函数
 * ============================================= */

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
 * 初始化
 * ============================================= */
function init() {
    renderContacts();
    bindCopyButtons();

    // 清理已移除的 MC 服务器状态模块遗留的本地缓存
    try {
        localStorage.removeItem('mc_status_cache_v1');
    } catch (err) {
        /* 隐私模式下不可用，忽略即可 */
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init();
}
