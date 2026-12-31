/* ============================================
   Expense Tracker - Expense Detail & Receipt View
   ============================================ */

// Auto-refresh polling handle
let _expenseDetailPollTimer = null;
const _expenseDetailUiState = new Map();

function _getExpenseDetailUiStateKey(id, options = {}) {
    const isShared = !!options.shared;
    const resolvedId = isShared ? (options.shareToken || id) : id;
    return `${isShared ? 'shared' : 'owner'}:${resolvedId}`;
}

function _getExpenseDetailUiState(id, options = {}) {
    const key = _getExpenseDetailUiStateKey(id, options);
    if (!_expenseDetailUiState.has(key)) {
        _expenseDetailUiState.set(key, {
            sharePanelVisible: false,
            sharedBannerDismissed: false
        });
    }
    return _expenseDetailUiState.get(key);
}

function resetExpenseDetailTransientUiState() {
    _expenseDetailUiState.clear();
}

function showExpenseShareStatusCard(expenseUrlId) {
    if (!expenseUrlId) return;
    const state = _getExpenseDetailUiState(expenseUrlId);
    state.sharePanelVisible = true;
}

function dismissExpenseShareStatusCard(expenseUrlId) {
    if (!expenseUrlId) return;
    const state = _getExpenseDetailUiState(expenseUrlId);
    state.sharePanelVisible = false;
    document.querySelector('.share-status-card')?.remove();
}

function dismissSharedExpenseBanner(shareToken) {
    if (!shareToken) return;
    const state = _getExpenseDetailUiState(shareToken, { shared: true, shareToken });
    state.sharedBannerDismissed = true;
    document.querySelector('.shared-expense-banner')?.remove();
}

function _stopExpenseDetailPolling() {
    if (_expenseDetailPollTimer) {
        clearInterval(_expenseDetailPollTimer);
        _expenseDetailPollTimer = null;
    }
}

function refreshExpenseDetail(id, shared = false, shareToken = null) {
    const options = shared ? { shared: true, shareToken: shareToken || id } : {};
    return renderExpenseDetail(document.getElementById('app'), id, options);
}

function _startExpenseDetailPolling(app, id, options = {}) {
    _stopExpenseDetailPolling();
    _expenseDetailPollTimer = setInterval(async () => {
        try {
            const data = await loadExpenseDetail(id, options);
            const status = data && data.expense && data.expense.status;
            if (status && status !== 'PROCESSING') {
                _stopExpenseDetailPolling();
                renderExpenseDetail(app, id, options);
            }
        } catch (e) {
            // ignore polling errors
        }
    }, 5000);
}

function getReceiptUrl(imagePath, options = {}) {
    if (!imagePath) return '';
    if (options.shared && options.shareToken) {
        const filename = imagePath.replace(/\\/g, '/').split('/').pop();
        return `/api/share/${options.shareToken}/receipts/${filename}`;
    }
    const normalized = imagePath.replace(/\\/g, '/');
    const match = normalized.match(/(?:^|.*\/)?receipts\/(\d+)\/(\d{4}_\d{2})\/([^/]+)$/);
    if (!match) return '';
    const [, userId, yearMonth, filename] = match;
    return `/api/attachments/receipts/${userId}/${yearMonth}/${filename}`;
}

function escapeAttachmentText(value) {
    return esc(String(value).replace(/&/g, '&amp;'));
}

async function loadExpenseDetail(id, options = {}) {
    const url = options.shared ? `/api/share/${id}/expense` : `/api/expenses/${id}`;
    return api(url, { noAuthRedirect: true });
}

async function loadExpenseShareStatus(expenseUrlId) {
    const status = await api(`/api/expenses/${expenseUrlId}/share`, { noAuthRedirect: true });
    return status && typeof status === 'object' && Object.prototype.hasOwnProperty.call(status, 'active')
        ? status
        : null;
}

async function loadExpenseReports(expenseUrlId) {
    return api(`/api/expenses/${expenseUrlId}/reports`, { noAuthRedirect: true });
}

async function loadSimilarExpenses(expenseUrlId, limit = 12) {
    return api(`/api/expenses/${expenseUrlId}/similar?limit=${limit}`, { noAuthRedirect: true });
}

function getAbsoluteShareUrl(shareUrl) {
    if (!shareUrl) return '';
    if (/^https?:\/\//i.test(shareUrl)) return shareUrl;
    return `${window.location.origin}${shareUrl.startsWith('/') ? '' : '/'}${shareUrl}`;
}

function formatShareDateTime(dateValue) {
    if (!dateValue) return '';
    const date = new Date(dateValue);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit'
    });
}

function formatShortHumanDateTime(dateValue) {
    if (!dateValue) return '\u2014';
    const date = new Date(dateValue);
    if (Number.isNaN(date.getTime())) return '\u2014';
    return date.toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit'
    });
}

function toDateTimeLocalValue(dateValue) {
    if (!dateValue) return '';
    const date = new Date(dateValue);
    if (Number.isNaN(date.getTime())) return '';
    const pad = n => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function normalizeWebsiteUrl(url) {
    if (!url) return '';
    return /^https?:\/\//i.test(url) ? url : `https://${url}`;
}

function formatAmountCurrency(value, currency) {
    if (value == null || value === '') return '\u2014';
    return `${Number(value).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency || ''}`.trim();
}

function formatRelativeTimeFromNow(dateValue) {
    if (!dateValue) return '';
    const target = new Date(dateValue);
    if (Number.isNaN(target.getTime())) return '';

    let diffMs = target.getTime() - Date.now();
    const isFuture = diffMs >= 0;
    diffMs = Math.abs(diffMs);

    const units = [
        { label: 'day', ms: 24 * 60 * 60 * 1000 },
        { label: 'hour', ms: 60 * 60 * 1000 },
        { label: 'minute', ms: 60 * 1000 }
    ];

    for (const unit of units) {
        if (diffMs >= unit.ms || unit.label === 'minute') {
            const value = Math.max(1, Math.round(diffMs / unit.ms));
            const suffix = value === 1 ? '' : 's';
            return isFuture
                ? `in ${value} ${unit.label}${suffix}`
                : `${value} ${unit.label}${suffix} ago`;
        }
    }

    return isFuture ? 'in moments' : 'moments ago';
}

function renderSharedExpenseBanner(options = {}) {
    if (!options.shared) return '';

    return `<div class="card shared-expense-banner">
        <button type="button" class="share-card-dismiss-btn" onclick="dismissSharedExpenseBanner('${options.shareToken || options.expenseId || ''}')" aria-label="Hide shared expense banner">
            <i class="fa-solid fa-xmark"></i>
        </button>
        <div class="shared-expense-banner-main">
            <div class="shared-expense-banner-icon"><i class="fa-solid fa-share-nodes"></i></div>
            <div>
                <div class="shared-expense-banner-title">Shared expense link</div>
                <div class="shared-expense-banner-text">
                    You are viewing a shared expense. Anyone with this link can view the expense details and receipt files until the owner revokes access or the link expires.
                </div>
            </div>
        </div>
        ${!currentUser ? `<div class="shared-expense-banner-actions">
            <a href="#/login" class="btn btn-primary btn-sm"><i class="fa-solid fa-right-to-bracket"></i> Sign in to track your own expenses</a>
        </div>` : ''}
    </div>`;
}

function getShareTtlSelectId(expenseUrlId) {
    return `shareTtlDays_${expenseUrlId}`;
}

function getShareTtlOptions(defaultTtlDays) {
    const values = [1, 7, defaultTtlDays]
        .map(v => Number(v))
        .filter(v => Number.isFinite(v) && v > 0);
    return [...new Set(values)].sort((a, b) => a - b);
}

function getSelectedShareTtlDays(expenseUrlId) {
    const select = document.getElementById(getShareTtlSelectId(expenseUrlId));
    const value = Number(select?.value);
    return Number.isFinite(value) && value > 0 ? value : null;
}

function renderOwnerSharePanel(expenseUrlId, shareStatus) {
    const defaultTtlDays = Number(appConfig.sharingDefaultTtlDays) || 30;
    const hasNativeShare = typeof navigator.share === 'function';

    if (shareStatus && shareStatus.active && shareStatus.shareUrl) {
        const absoluteUrl = getAbsoluteShareUrl(shareStatus.shareUrl);
        const expiryRelative = formatRelativeTimeFromNow(shareStatus.expiresAt);
        const expiryAbsolute = formatShareDateTime(shareStatus.expiresAt);
        const expiryLabel = `Expires ${expiryRelative || `in ${defaultTtlDays} days`}`;

        return `<div class="card share-status-card share-status-card-active">
            <button type="button" class="share-card-dismiss-btn" onclick="dismissExpenseShareStatusCard('${expenseUrlId}')" aria-label="Hide share access card">
                <i class="fa-solid fa-xmark"></i>
            </button>
            <div class="share-status-header-row">
                <div>
                    <h3 class="card-title"><i class="fa-solid fa-share-nodes"></i> Share access <span class="share-status-pill share-status-pill-active"><i class="fa-solid fa-check"></i> Active</span></h3>
                    <p class="share-status-subtitle">Anyone with the link below can open this expense and its receipts without signing in.</p>
                </div>
                
            </div>

            <div class="share-status-link-row">
                <input class="share-status-link-input" type="text" readonly value="${esc(absoluteUrl)}" onclick="this.select()" aria-label="Share link">
                <button class="btn btn-outline btn-sm" onclick="copyExpenseLink('${expenseUrlId}', true)"><i class="fa-solid fa-copy"></i> Copy</button>
                ${hasNativeShare ? `<button class="btn btn-primary btn-sm" onclick="nativeShareExpense('${expenseUrlId}', true)"><i class="fa-solid fa-paper-plane"></i> Share</button>` : ''}
            </div>
            <span class="share-status-meta-subvalue">${esc(expiryLabel)}</span> -- 
            ${expiryAbsolute ? `<span class="share-status-meta-subvalue">${esc(expiryAbsolute)}</span> --` : ''}
            <span class="share-status-meta-subvalue"><a class="share-status-preview-link" href="${esc(absoluteUrl)}" target="_blank" rel="noopener noreferrer">Open shared view</a></span>


            <div class="share-status-actions">
                <button class="btn btn-danger btn-sm" onclick="revokeExpenseShare('${expenseUrlId}', true)"><i class="fa-solid fa-ban"></i> Revoke link</button>
            </div>
        </div>`;
    }

    let statusHint = `New share links expire automatically after ${defaultTtlDays} day${defaultTtlDays === 1 ? '' : 's'}.`;
    if (shareStatus && shareStatus.revokedAt) {
        statusHint = `Your last share link was revoked on ${formatShareDateTime(shareStatus.revokedAt) || 'a previous date'}.`;
    } else if (shareStatus && shareStatus.expiresAt) {
        statusHint = `Your last share link expired on ${formatShareDateTime(shareStatus.expiresAt) || 'a previous date'}.`;
    }

    const ttlSelectId = getShareTtlSelectId(expenseUrlId);
    const ttlOptions = getShareTtlOptions(defaultTtlDays);

    return `<div class="card share-status-card share-status-card-inactive">
        <button type="button" class="share-card-dismiss-btn" onclick="dismissExpenseShareStatusCard('${expenseUrlId}')" aria-label="Hide share access card">
            <i class="fa-solid fa-xmark"></i>
        </button>
        <div class="share-status-header-row">
            <div>
                <h3 class="card-title"><i class="fa-solid fa-share-nodes"></i> Share access <span class="share-status-pill share-status-pill-inactive"><i class="fa-solid fa-lock"></i> Not shared</span></h3>
                <p class="share-status-subtitle">Create a temporary link so someone can view this expense and its receipt files.</p>
            </div>
        </div>

        <div class="share-status-empty-state">
            <div class="share-status-empty-copy">
                <p>${esc(statusHint)}</p>
                <div class="share-status-ttl-row">
                    <label class="share-status-ttl-label" for="${ttlSelectId}">Link expiry</label>
                    <select id="${ttlSelectId}" class="share-status-ttl-select">
                        ${ttlOptions.map(days => `<option value="${days}" ${days === defaultTtlDays ? 'selected' : ''}>${days === 1 ? '24 hours' : `${days} days`}</option>`).join('')}
                    </select>
                </div>
            </div>
            <button class="btn btn-primary" onclick="createExpenseShare('${expenseUrlId}', true, getSelectedShareTtlDays('${expenseUrlId}'))"><i class="fa-solid fa-link"></i> Create share link</button>
        </div>
    </div>`;
}

function renderReceiptDetailsHeader(expenseId, isOwner, showScanToggle = false, isPdf = false, isProcessing, isManual = false) {
    return `<div class="card-title-row">
        <h3 class="card-title"><i class="fa-solid fa-receipt"></i> Receipt Details</h3>
        <div class="receipt-header-actions">
            ${showScanToggle ? `<button class="btn btn-outline btn-sm receipt-scan-toggle-btn" onclick="toggleScannedReceipt()">
                <i class="fa-solid fa-${isPdf ? 'file-pdf' : 'image'}"></i> ${isManual ? 'View Receipt' : 'View Scan'}
            </button>` : ''}
            ${isOwner && !isProcessing ? `<div class="action-menu-wrap" id="receiptSectionMenuWrap">
                <button class="btn btn-outline btn-sm btn-icon" onclick="toggleReceiptSectionMenu()" title="Receipt actions"><i class="fa-solid fa-ellipsis-vertical"></i></button>
                <div class="action-dropdown" id="receiptSectionMenuDropdown" style="display:none;">
                    <button class="action-dropdown-item" onclick="closeReceiptSectionMenu(); openChangeStoreDialog('${expenseId}')"><i class="fa-solid fa-store"></i> Update Store</button>
                    <button class="action-dropdown-item" onclick="closeReceiptSectionMenu(); openExpenseDetailsDialog('${expenseId}')"><i class="fa-solid fa-pen-to-square"></i> Update Details</button>
                    <button class="action-dropdown-item" onclick="closeReceiptSectionMenu(); openItemDialog('${expenseId}')"><i class="fa-solid fa-plus"></i> Add Item</button>
                </div>
            </div>` : ''}
        </div>
    </div>`;
}

function renderExpenseReportsSection(reports) {
    const safe = Array.isArray(reports) ? reports : [];
    return `<div class="card">
        <h3 class="card-title"><i class="fa-solid fa-chart-line"></i> Reports</h3>
        ${safe.length === 0 ? '<p class="receipt-section-empty">This expense is not included in any report yet.</p>' : `<div class="expense-reports-list">${safe.map(r => `
            <a href="#/reports/${r.id}" class="expense-report-link">
                <span class="expense-report-link-title">${esc(r.title || `Report #${r.id}`)}</span>
                <span class="expense-report-link-meta">${esc(typeof formatGroupBy === 'function' ? formatGroupBy(r.groupBy) : (r.groupBy || 'Report'))} \u00b7 ${Number(r.expenseCount || 0)} expense${Number(r.expenseCount || 0) === 1 ? '' : 's'}</span>
            </a>`).join('')}</div>`}
    </div>`;
}

function renderSimilarExpensesSection(similar, options = {}) {
    const safe = Array.isArray(similar) ? similar : [];
    return `<div class="card">
        <h3 class="card-title"><i class="fa-solid fa-clone"></i> Similar Expenses</h3>
        ${safe.length === 0 ? '<p class="receipt-section-empty">No similar expenses found.</p>' : `<div class="similar-expenses-row">${safe.map(exp => {
            const href = options.shared ? `#/shared/${exp.urlId || ''}` : `#/expenses/${exp.urlId || ''}`;
            const imagePath = exp.imagePath || '';
            const isPdf = /\.pdf$/i.test(imagePath.split('?')[0] || '');
            const receiptThumbUrl = imagePath && !isPdf ? getReceiptUrl(imagePath, options) : '';
            const logoUrl = getLogoProxyUrlForWebsite(exp.storeWebsite);
            const thumb = `
                <div class="similar-expense-thumb-wrap">
                    ${receiptThumbUrl ? `<img src="${receiptThumbUrl}" alt="Receipt preview" class="similar-expense-thumb similar-expense-receipt-thumb" onerror="handleSimilarExpenseReceiptError(this)">` : ''}
                    <div class="similar-expense-thumb similar-expense-thumb-placeholder${receiptThumbUrl ? ' similar-expense-thumb-hidden' : ''}" data-logo-src="${esc(logoUrl)}" data-category-icon="${esc(categoryIcon(exp.category))}">
                        <i class="fa-solid fa-${categoryIcon(exp.category)} similar-expense-thumb-category-icon"></i>
                    </div>
                </div>`;
            return `<a class="similar-expense-card" href="${href}">
                ${thumb}
                <div class="similar-expense-store" title="${esc(exp.storeName || 'Store')}">${esc(exp.storeName || 'Store')}</div>
                <div class="similar-expense-total">${formatAmountCurrency(exp.amount, exp.currency)}</div>
                <div class="similar-expense-date">${formatShortHumanDateTime(exp.transactionDatetime)}</div>
            </a>`;
        }).join('')}</div>`}
    </div>`;
}

function handleSimilarExpenseReceiptError(imgEl) {
    if (!imgEl) return;
    imgEl.style.display = 'none';
    const wrap = imgEl.parentElement;
    const placeholder = wrap?.querySelector('.similar-expense-thumb-placeholder');
    if (placeholder) placeholder.classList.remove('similar-expense-thumb-hidden');
}

function initSimilarExpenseThumbs() {
    document.querySelectorAll('.similar-expense-thumb-placeholder').forEach(placeholder => {
        if (placeholder.dataset.initialized === 'true') return;
        placeholder.dataset.initialized = 'true';

        const categoryIconEl = placeholder.querySelector('.similar-expense-thumb-category-icon');
        const logoSrc = placeholder.dataset.logoSrc || '';
        if (!logoSrc) {
            if (categoryIconEl) categoryIconEl.style.display = 'inline-block';
            return;
        }

        if (categoryIconEl) categoryIconEl.style.display = 'none';
        const logoImg = document.createElement('img');
        logoImg.src = logoSrc;
        logoImg.alt = 'Store logo';
        logoImg.className = 'similar-expense-thumb-logo';
        logoImg.addEventListener('error', () => {
            logoImg.remove();
            if (categoryIconEl) categoryIconEl.style.display = 'inline-block';
        }, { once: true });
        placeholder.prepend(logoImg);
    });
}

function openDateTimePicker(displayId, pickerId) {
    const picker = document.getElementById(pickerId);
    if (!picker) return;
    if (typeof picker.showPicker === 'function') picker.showPicker();
    else picker.click();
    picker.focus();
}

function syncDisplayDateTimeFromPicker(displayId, pickerId) {
    const display = document.getElementById(displayId);
    const picker = document.getElementById(pickerId);
    if (!display || !picker) return;
    display.value = picker.value ? formatShortHumanDateTime(picker.value) : '';
}

function syncPickerDateTimeFromDisplay(displayId, pickerId) {
    const display = document.getElementById(displayId);
    const picker = document.getElementById(pickerId);
    if (!display || !picker) return;
    const parsed = new Date(display.value);
    if (!Number.isNaN(parsed.getTime())) {
        picker.value = toDateTimeLocalValue(parsed.toISOString());
        display.value = formatShortHumanDateTime(parsed.toISOString());
    }
}

function getDateTimeForApi(displayId, pickerId) {
    const picker = document.getElementById(pickerId);
    if (picker?.value) return `${picker.value}:00`;
    const display = document.getElementById(displayId);
    const parsed = new Date(display?.value || '');
    if (Number.isNaN(parsed.getTime())) return null;
    const pad = n => String(n).padStart(2, '0');
    return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}T${pad(parsed.getHours())}:${pad(parsed.getMinutes())}:00`;
}

function bindExchangeRateRefreshOnCurrencyChange(currencyInputId, exchangeRateInputId) {
    const currencyInput = document.getElementById(currencyInputId);
    const exchangeRateInput = document.getElementById(exchangeRateInputId);
    if (!currencyInput || !exchangeRateInput) return;

    const initialCurrency = (currencyInput.value || '').trim().toUpperCase();
    const initialRate = (exchangeRateInput.value || '').trim();

    const onCurrencyChanged = () => {
        const currentCurrency = (currencyInput.value || '').trim().toUpperCase();
        if (currentCurrency && currentCurrency !== initialCurrency) {
            exchangeRateInput.value = '';
            exchangeRateInput.placeholder = 'Auto-fetched on save';
        } else {
            exchangeRateInput.placeholder = 'Auto-fetched';
            if (!exchangeRateInput.value && initialRate) exchangeRateInput.value = initialRate;
        }
    };

    currencyInput.removeEventListener('change', onCurrencyChanged);
    currencyInput.addEventListener('change', onCurrencyChanged);
}

function scrollToStoreMapFromReceiptAddress() {
    const section = document.getElementById('otherDetailsSection');
    if (section && section.style.display === 'none') toggleOtherDetails();
    const map = document.getElementById('storeOtherDetailsMap');
    if (!map) return;
    setTimeout(() => {
        map.scrollIntoView({ behavior: 'smooth', block: 'center' });
        map.classList.add('store-map-highlight');
        setTimeout(() => map.classList.remove('store-map-highlight'), 1400);
    }, 120);
}

async function renderExpenseDetail(app, id, options = {}) {
    const resolvedOptions = options.shared && !options.shareToken
        ? { ...options, shareToken: id }
        : options;
    _stopExpenseDetailPolling();
    const data = await loadExpenseDetail(id, resolvedOptions);
    if (!data || !data.expense) {
        const expiredMessage = resolvedOptions.shared
            ? 'This link has expired or was revoked.'
            : 'Expense not found.';
        app.innerHTML = `${!currentUser ? `<div class="shared-header"><a href="/" class="brand"><img src="/images/logo192.png" alt="logo"> Expense Tracker</a></div>` : ''}
            <div class="container"><div class="card shared-expense-empty-state">
                <div class="shared-expense-empty-icon"><i class="fa-solid fa-link-slash"></i></div>
                <h2>${resolvedOptions.shared ? 'Shared link unavailable' : 'Expense not found'}</h2>
                <p>${expiredMessage}</p>
                <div class="shared-expense-empty-actions">
                    ${currentUser
                        ? `<a href="#/expenses" class="btn btn-outline"><i class="fa-solid fa-arrow-left"></i> Back to Expenses</a>`
                        : `<a href="#/login" class="btn btn-primary"><i class="fa-solid fa-right-to-bracket"></i> Sign in</a>`}
                    ${!currentUser ? `<a href="/" class="btn btn-outline"><i class="fa-solid fa-house"></i> Go to home page</a>` : ''}
                </div>
            </div></div>`;
        return;
    }
    const e = data.expense;
    const items = data.items || [];
    const store = data.store;
    const isOwner = !!data.isOwner;
    const shareStatus = isOwner && e.urlId ? await loadExpenseShareStatus(e.urlId) : null;
    const expenseDetailUiState = _getExpenseDetailUiState(id, resolvedOptions);
    window._expenseIsOwner = isOwner;

    const expenseType = String(e.type || 'MANUAL').toUpperCase();
    const isReceiptScan = expenseType === 'RECEIPT_SCAN';
    const isChatbot = expenseType === 'CHATBOT';
    const isProcessing = e.status === 'PROCESSING';
    const linkedReports = isOwner && e.urlId ? await loadExpenseReports(e.urlId) : [];
    const similarExpenses = isOwner && e.urlId ? await loadSimilarExpenses(e.urlId, 12) : [];

    if (isOwner && (!window._allExpenseCategories || window._allExpenseCategories.length === 0)) {
        window._allExpenseCategories = (await api('/api/expenses/categories')) || [];
    }

    let html = '';
    // Show branded header for shared (non-owner/non-logged-in) views
    if (!currentUser) {
        html += `<div class="shared-header"><a href="/" class="brand"><img src="/images/logo192.png" alt="logo"> Expense Tracker</a></div>`;
    }
    html += `<div class="container">
        <div class="action-bar">
            <div class="action-bar-left">
                <h2 style="color:var(--primary-dark)">Expense Detail</h2>
                <span class="badge badge-${(e.status||'').toLowerCase()}">${statusIcon(e.status)} ${e.status}</span>
            </div>
            <div class="action-bar-right">
                <div class="action-menu-wrap" id="actionMenuWrap">
                    <button class="btn btn-outline btn-sm btn-icon" onclick="toggleActionMenu()" title="Actions"><i class="fa-solid fa-ellipsis-vertical"></i></button>
                    <div class="action-dropdown" id="actionDropdown" style="display:none;">
                        ${isOwner && isReceiptScan && !isProcessing ? `<button class="action-dropdown-item" onclick="toggleActionMenu(); retryExpenseWithConfirm('${e.urlId}', '${e.status}')"><i class="fa-solid fa-rotate"></i> Retry Scan</button>` : ''}
                        ${isOwner && !isProcessing ? `<button class="action-dropdown-item" onclick="toggleActionMenu(); openShareMenu('${e.urlId}', document.getElementById('actionMenuWrap'))"><i class="fa-solid fa-share-nodes"></i> Share</button>` : ''}
                        ${isOwner && !isProcessing ? `<button class="action-dropdown-item" onclick="toggleActionMenu(); duplicateExpenseFromDetail('${e.urlId}')"><i class="fa-solid fa-copy"></i> Duplicate</button>` : ''}
                        ${isOwner ? `<button class="action-dropdown-item action-dropdown-danger" onclick="toggleActionMenu(); deleteExpenseFromDetail('${e.urlId}')"><i class="fa-solid fa-trash"></i> Delete</button>` : ''}
                    </div>
                </div>
            </div>
        </div>`;

    if (!expenseDetailUiState.sharedBannerDismissed) {
        html += renderSharedExpenseBanner({ ...resolvedOptions, expenseId: id });
    }
    if (isOwner && !isProcessing && expenseDetailUiState.sharePanelVisible) {
        html += renderOwnerSharePanel(e.urlId, shareStatus);
    }

    if (isProcessing && isReceiptScan && e.imagePath) {
        const receiptUrl = getReceiptUrl(e.imagePath, resolvedOptions);
        const imgFilename = e.imagePath.replace(/\\/g, '/').split('/').pop();
        const ext = (imgFilename.split('.').pop() || '').toLowerCase();
        const isPdf = ext === 'pdf';
        html += `<div class="side-by-side">
            <div class="card receipt-details-card">
                ${renderReceiptDetailsHeader(id, isOwner, true, isPdf, isProcessing)}
                <div style="text-align:center; padding:2rem 1rem;">
                    <i class="fa-solid fa-spinner fa-spin" style="font-size:2.5rem; color:var(--primary)"></i>
                    <p style="margin-top:1rem; color:var(--text-light)">Processing receipt...<br>This may take less than a minute.</p>
                    <div style="display:flex; gap:0.75rem; justify-content:center; flex-wrap:wrap; margin-top:1rem;">
                        <button class="btn btn-primary btn-sm" onclick="refreshExpenseDetail('${id}', ${resolvedOptions.shared ? 'true' : 'false'}, ${resolvedOptions.shareToken ? `'${resolvedOptions.shareToken}'` : 'null'})">
                            <i class="fa-solid fa-rotate"></i> Refresh
                        </button>
                        ${isOwner ? `<button class="btn btn-outline btn-sm" onclick="navigate('#/expenses/new?tab=scan')">
                            <i class="fa-solid fa-camera"></i> Scan another
                        </button>` : ''}
                    </div>
                </div>
            </div>
            <div class="card scanned-receipt-card">
                <div class="card-title-row">
                    <h3 class="card-title"><i class="fa-solid ${isPdf ? 'fa-file-pdf' : 'fa-image'}"></i> Scanned Receipt</h3>
                    <button class="btn btn-outline btn-sm receipt-scan-toggle-btn" onclick="toggleScannedReceipt()">
                        <i class="fa-solid fa-eye-slash"></i> Hide Scan
                    </button>
                </div>
                ${isPdf ? `
                    <iframe src="/pdfjs-5.6.205-dist/web/viewer.html?file=${encodeURIComponent(receiptUrl)}" style="width:100%; height:600px; border:0;"></iframe>
                ` : `
                    <div class="receipt-zoom-container" id="receiptZoomContainer">
                        <img src="${receiptUrl}" class="receipt-image" id="receiptImg" alt="Receipt">
                    </div>
                `}
            </div>
        </div>`;
        html += '</div>';
        app.innerHTML = html;
        initReceiptZoom();
        _startExpenseDetailPolling(app, id, resolvedOptions);
        return;
    }

    if (isProcessing) {
        html += `<div class="card" style="text-align:center; padding:3rem">
            <i class="fa-solid fa-spinner fa-spin" style="font-size:3rem; color:var(--primary)"></i>
            <p style="margin-top:1rem; color:var(--text-light)">Processing receipt... This may take less than a minute.</p>
            <div style="display:flex; gap:0.75rem; justify-content:center; flex-wrap:wrap; margin-top:1rem;">
                <button class="btn btn-primary" onclick="refreshExpenseDetail('${id}', ${resolvedOptions.shared ? 'true' : 'false'}, ${resolvedOptions.shareToken ? `'${resolvedOptions.shareToken}'` : 'null'})">
                    <i class="fa-solid fa-rotate"></i> Refresh
                </button>
                ${isOwner ? `<button class="btn btn-outline" onclick="navigate('#/expenses/new?tab=scan')">
                    <i class="fa-solid fa-camera"></i> Scan another receipt
                </button>` : ''}
            </div>
        </div></div>`;
        app.innerHTML = html;
        _startExpenseDetailPolling(app, id, resolvedOptions);
        return;
    }

    if ((isReceiptScan || expenseType === 'MANUAL') && !isProcessing && e.imagePath) {
        const receiptUrl = getReceiptUrl(e.imagePath, resolvedOptions);
        const imgFilename = e.imagePath.replace(/\\/g, '/').split('/').pop();
        const ext = (imgFilename.split('.').pop() || '').toLowerCase();
        const isPdf = ext === 'pdf';
        html += `<div class="side-by-side">
            <div class="card receipt-details-card">
                ${renderReceiptDetailsHeader(id, isOwner, true, isPdf, isProcessing, expenseType === 'MANUAL')}
                ${renderReceiptView(e, items, store, id, isOwner)}
            </div>
            <div class="card scanned-receipt-card">
                <div class="card-title-row">
                    <h3 class="card-title"><i class="fa-solid ${isPdf ? 'fa-file-pdf' : 'fa-image'}"></i> ${isReceiptScan ? 'Scanned Receipt' : 'Receipt'}</h3>
                    <button class="btn btn-outline btn-sm receipt-scan-toggle-btn" onclick="toggleScannedReceipt()">
                        <i class="fa-solid fa-eye-slash"></i> ${isReceiptScan ? 'Hide Scan' : 'Hide Receipt'}
                    </button>
                </div>
                ${isPdf ? `
                    <iframe src="/pdfjs-5.6.205-dist/web/viewer.html?file=${encodeURIComponent(receiptUrl)}" style="width:100%; height:600px; border:0;"></iframe>
                ` : `
                    <div class="receipt-zoom-container" id="receiptZoomContainer">
                        <img src="${receiptUrl}" class="receipt-image" id="receiptImg" alt="Receipt">
                    </div>
                `}
            </div>
        </div>`;
    } else {
        html += `<div class="card">
            ${renderReceiptDetailsHeader(id, isOwner, false, false, isProcessing)}
            ${renderReceiptView(e, items, store, id, isOwner)}
        </div>`;
    }

    const attachments = e.attachments || [];
    html += `<div class="card">
        <h3 class="card-title"><i class="fa-solid fa-paperclip"></i> Attachments</h3>
        <ul class="attachment-list" id="attachmentList">
            ${attachments.map(a => {
                const fname = a.replace(/\\/g, '/').split('/').pop();
                const attachmentUrl = resolvedOptions.shared && resolvedOptions.shareToken
                    ? `/api/share/${resolvedOptions.shareToken}/receipts/${encodeURIComponent(fname)}`
                    : `/api/attachments/${e.urlId}/${encodeURIComponent(fname)}`;
                return `<li>
                    <a href="${esc(attachmentUrl)}" target="_blank" rel="noopener"><i class="fa-solid fa-file"></i> ${escapeAttachmentText(fname)}</a>
                    ${isOwner ? `<button type="button" class="btn btn-danger btn-sm btn-icon remove-attachment" data-filename="${escapeAttachmentText(fname)}" aria-label="Remove attachment"><i class="fa-solid fa-xmark"></i></button>` : ''}
                </li>`;
            }).join('')}
        </ul>
        ${isOwner ? `<div style="margin-top:0.75rem">
            <p class="text-light">${attachments.length} of 3 attachments (receipt is separate)</p>
            <input type="file" id="newAttachment" multiple ${attachments.length >= 3 ? 'disabled' : ''}>
            <button class="btn btn-outline btn-sm" onclick="uploadAttachments('${e.urlId}', ${attachments.length})" ${attachments.length >= 3 ? 'disabled' : ''}><i class="fa-solid fa-upload"></i> Upload</button>
        </div>` : ''}
    </div>`;

    // Other Details collapsed section
    const storeHasMap = (store?.latitude != null && store?.longitude != null) || store?.name;
    html += `<div class="card">
        <div class="expand-toggle" onclick="toggleOtherDetails()" style="font-size:1.1rem; font-weight:600; color:var(--primary-dark); border-top:none; margin-top:0; padding-bottom:0;">
            <i class="fa-solid fa-chevron-down" id="otherDetailsIcon" style="font-size:0.85rem;"></i>
            <span id="otherDetailsLabel">Other details</span>
        </div>
        <div id="otherDetailsSection" style="display:none;">
            <div class="other-details-grid">
                <div class="other-detail-row">
                    <span class="other-detail-label">Type</span>
                    <span class="badge badge-${isReceiptScan ? 'scan' : 'manual'}">
                        <i class="fa-solid fa-${isReceiptScan ? 'camera' : (isChatbot ? 'robot' : (expenseType === 'DATA_IMPORT' ? 'file-import' : 'pen'))}"></i> ${isReceiptScan ? 'Receipt Scan' : (isChatbot ? 'Chatbot' : (expenseType === 'DATA_IMPORT' ? 'Data Import' : 'Manual'))}
                    </span>
                </div>
                ${e.scannedAt ? `<div class="other-detail-row">
                    <span class="other-detail-label">Scanned</span>
                    <span>${new Date(e.scannedAt).toLocaleString()}</span>
                </div>` : ''}
                ${e.createdAt ? `<div class="other-detail-row">
                    <span class="other-detail-label">Created</span>
                    <span>${new Date(e.createdAt).toLocaleString()}</span>
                </div>` : ''}
                ${e.updatedAt ? `<div class="other-detail-row">
                    <span class="other-detail-label">Updated</span>
                    <span>${new Date(e.updatedAt).toLocaleString()}</span>
                </div>` : ''}
                ${storeHasMap ? `<div class="other-detail-row">
                    <span class="other-detail-label"><i class="fa-solid fa-map-location-dot" style="color:var(--primary); margin-right:0.25rem;"></i> Store location</span>
                </div>
                <div id="storeOtherDetailsMap" style="height:200px; border-radius:var(--radius); margin-top:0.4rem; border:1px solid var(--border-color);"></div>` : ''}
            </div>
        </div>
    </div>`;

    if (isOwner) {
        html += renderExpenseReportsSection(linkedReports);
        html += renderSimilarExpensesSection(similarExpenses, resolvedOptions);
    }

    html += '</div>';
    app.innerHTML = html;
    initSimilarExpenseThumbs();
    app.querySelectorAll('.remove-attachment').forEach(button => {
        button.addEventListener('click', () => removeAttachment(e.urlId, button.dataset.filename));
    });

    const editForm = document.getElementById('expenseEditForm');
    if (editForm) {
        bindExchangeRateRefreshOnCurrencyChange('eCurrency', 'eExRate');
        editForm.onsubmit = async (ev) => {
            ev.preventDefault();
            commitPendingTag('eTagInput', window._editTags || []);
            const transactionDatetime = getDateTimeForApi('eDateDisplay', 'eDate');
            const updates = {
                transactionDatetime,
                amount: parseFloat(document.getElementById('eAmount').value),
                currency: document.getElementById('eCurrency').value,
                category: document.getElementById('eCategory').value,
                receiptNumber: document.getElementById('eReceipt').value,
                notes: document.getElementById('eNotes').value,
                tags: window._editTags || []
            };
            const exRate = (document.getElementById('eExRate').value || '').trim();
            if (exRate) updates.exchangeRate = parseFloat(exRate);
            const data = await api(`/api/expenses/${id}`, { method: 'PUT', body: updates });
            if (data && data.error) toast(data.error, 'error');
            else { toast('Expense updated!', 'success'); return; }
            window._allExpenseCategories = null;
            renderExpenseDetail(app, id);
        };

        window._editTags = [...(e.tags || [])];
        renderTags('eTagsContainer', 'eTagInput', window._editTags);
    }

    await initStoreOtherDetailsMap(store);
    initReceiptZoom();
}

async function initStoreOtherDetailsMap(store) {
    const mapEl = document.getElementById('storeOtherDetailsMap');
    if (!mapEl) return;

    try {
        await ensureLeafletLoaded();
    } catch (e) {
        toast('Map failed to load. Please try again.', 'error');
        return;
    }
    const leaflet = window.L;
    if (!leaflet) {
        toast('Map library is unavailable.', 'error');
        return;
    }

    if (window._storeOtherDetailsMap) {
        try { window._storeOtherDetailsMap.remove(); } catch(e) {}
        window._storeOtherDetailsMap = null;
    }

    const lat = store?.latitude || 0;
    const lng = store?.longitude || 0;
    const hasCoords = store?.latitude != null && store?.longitude != null;
    const zoom = hasCoords ? 15 : 2;
    const name = store?.name || 'Store';

    window._storeOtherDetailsMap = leaflet.map('storeOtherDetailsMap', { scrollWheelZoom: false, dragging: true, zoomControl: true }).setView([lat, lng], zoom);
    leaflet.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '\u00a9 OpenStreetMap'
    }).addTo(window._storeOtherDetailsMap);

    if (hasCoords) {
        const marker = leaflet.marker([lat, lng]).addTo(window._storeOtherDetailsMap);
        marker.bindTooltip(name, { permanent: true, direction: 'top', offset: [0, -10] });
        marker.on('click', function() {
            window.open(`https://www.google.com/maps?q=${lat},${lng}`, '_blank');
        });
    }
    setTimeout(() => window._storeOtherDetailsMap && window._storeOtherDetailsMap.invalidateSize(), 300);
}

function initReceiptZoom() {
    const container = document.getElementById('receiptZoomContainer');
    const img = document.getElementById('receiptImg');
    if (!container || !img) return;

    let scale = 1;
    let lastDist = 0;
    let translateX = 0, translateY = 0;
    let lastTouchX = 0, lastTouchY = 0;
    let isPanning = false;

    function applyTransform() {
        img.style.transform = `translate(${translateX}px, ${translateY}px) scale(${scale})`;
    }

    container.addEventListener('touchstart', (e) => {
        if (e.touches.length === 2) {
            lastDist = Math.hypot(
                e.touches[0].clientX - e.touches[1].clientX,
                e.touches[0].clientY - e.touches[1].clientY
            );
            e.preventDefault();
        } else if (e.touches.length === 1 && scale > 1) {
            isPanning = true;
            lastTouchX = e.touches[0].clientX;
            lastTouchY = e.touches[0].clientY;
            e.preventDefault();
        }
    }, { passive: false });

    container.addEventListener('touchmove', (e) => {
        if (e.touches.length === 2) {
            e.preventDefault();
            const dist = Math.hypot(
                e.touches[0].clientX - e.touches[1].clientX,
                e.touches[0].clientY - e.touches[1].clientY
            );
            if (lastDist > 0) {
                scale = Math.max(1, Math.min(5, scale * (dist / lastDist)));
                applyTransform();
            }
            lastDist = dist;
        } else if (e.touches.length === 1 && isPanning && scale > 1) {
            e.preventDefault();
            translateX += e.touches[0].clientX - lastTouchX;
            translateY += e.touches[0].clientY - lastTouchY;
            lastTouchX = e.touches[0].clientX;
            lastTouchY = e.touches[0].clientY;
            applyTransform();
        }
    }, { passive: false });

    container.addEventListener('touchend', (e) => {
        if (e.touches.length < 2) lastDist = 0;
        if (e.touches.length === 0) isPanning = false;
        if (scale <= 1) { scale = 1; translateX = 0; translateY = 0; applyTransform(); }
    });

    // Double-tap to reset
    let lastTap = 0;
    container.addEventListener('touchend', (e) => {
        if (e.touches.length > 0) return;
        const now = Date.now();
        if (now - lastTap < 300) {
            scale = 1; translateX = 0; translateY = 0;
            applyTransform();
        }
        lastTap = now;
    });
}

function toggleOtherDetails() {
    const section = document.getElementById('otherDetailsSection');
    const icon = document.getElementById('otherDetailsIcon');
    const label = document.getElementById('otherDetailsLabel');
    if (section.style.display === 'none') {
        section.style.display = 'block';
        icon.className = 'fa-solid fa-chevron-up';
        label.textContent = 'Hide details';
        setTimeout(() => {
            if (window._storeOtherDetailsMap) window._storeOtherDetailsMap.invalidateSize();
        }, 100);
    } else {
        section.style.display = 'none';
        icon.className = 'fa-solid fa-chevron-down';
        label.textContent = 'Other details';
    }
}

// --- Receipt view rendering ---
function renderReceiptView(e, items, store, id, isOwner) {
    const storeName = store?.name || '';
    const addressParts = [store?.address, store?.city, getCountryName(store?.country), store?.postalCode].filter(Boolean);
    const addressStr = addressParts.join(', ');
    const phone = store?.phoneNumber || '';
    const website = store?.website || '';

    const dateTimeStr = formatShortHumanDateTime(e.transactionDatetime);
    const receiptNum = e.receiptNumber || '';

    const activeItems = (items || []).filter(i => !i.deleted);
    const currency = e.currency || '';
    const total = e.amount != null ? Number(e.amount).toFixed(2) : '\u2014';

    const baseCurr = currentUser?.baseCurrency || '';
    let amountInBase = e.amountInBase != null ? Number(e.amountInBase) : null;
    if (amountInBase === null && e.amount != null && e.exchangeRate != null && baseCurr && baseCurr !== currency) {
        amountInBase = Number(e.amount) * Number(e.exchangeRate);
    }
    const showBase = amountInBase != null && baseCurr && baseCurr !== currency;

    let html = `<div class="receipt-paper">`;

    // Store header
    html += `<div class="receipt-store-section">`;
    if (storeName) {
        const storeLogoUrl = getLogoProxyUrlForWebsite(website);
        if (storeLogoUrl) {
            html += `<img id="storeFavicon" src="${storeLogoUrl}"
                alt="" class="receipt-store-favicon" style="display:none;"
                onload="checkFaviconDefault(this)" onerror="this.style.display='none'">`;
        }
        html += `<div class="receipt-store-name">${esc(storeName)}</div>`;
        if (addressStr) html += `<button type="button" class="receipt-store-address receipt-map-link" onclick="scrollToStoreMapFromReceiptAddress()" title="Show store location map">${esc(addressStr)}</button>`;
        if (phone || website) {
            html += `<div class="receipt-store-contact">`;
            if (phone) html += `<a href="tel:${esc(phone)}" class="receipt-store-link">${esc(phone)}</a>`;
            if (phone && website) html += ' \u00b7 ';
            if (website) html += `<a href="${esc(normalizeWebsiteUrl(website))}" target="_blank" rel="noopener noreferrer" class="receipt-store-link">${esc(website)}</a>`;
            html += `</div>`;
        }
    } else {
        html += `<div class="receipt-store-placeholder">No store info</div>`;
    }
    html += `</div><div class="receipt-divider"></div>`;

    // Receipt number + date/time (stacked to avoid wrapping conflicts on long values)
    html += `<div class="receipt-meta-section">
        <div class="receipt-meta-line">
            <span>${receiptNum ? '#' + esc(receiptNum) : '<span style="color:var(--text-light);font-style:italic">No receipt #</span>'}</span>
        </div>
        <div class="receipt-meta-line receipt-meta-line-secondary">
            <span>${dateTimeStr}</span>
        </div>
    </div><div class="receipt-divider"></div>`;

    // Items
    html += `<div class="receipt-items-section">`;
    html += `<div class="receipt-items-count">${activeItems.length} item${activeItems.length !== 1 ? 's' : ''}</div>`;
    if (activeItems.length > 0) {
        activeItems.forEach(i => {
            const qty = Number(i.quantity);
            const qtyStr = formatQty(qty);
            const unitPrice = Number(i.unitPrice).toFixed(2);
            const itemTotal = i.totalPrice != null ? Number(i.totalPrice).toFixed(2) : '\u2014';
            const adj = i.adjustment != null ? Number(i.adjustment) : 0;
            const hasAdj = adj !== 0;
            const adjStr = adj > 0 ? `+${adj.toFixed(2)}` : adj.toFixed(2);
            const itemClick = isOwner
                ? `onclick="openItemDialog('${id}','${i.id}','${esc(i.itemName).replace(/'/g, "\\'")}',${i.quantity},${i.unitPrice},${i.adjustment != null ? i.adjustment : 0})" title="Click to edit item"`
                : '';
            html += `<div class="receipt-item-row${isOwner ? ' receipt-clickable' : ''}" ${itemClick}>
                <div class="receipt-item-name">${esc(i.itemName)}</div>
                <div class="receipt-item-detail">
                    <span class="receipt-item-qty">${qtyStr} \u00d7 ${unitPrice}</span>
                    ${hasAdj ? `<span class="receipt-item-adjustment">${adjStr}</span>` : ''}
                    <span class="receipt-item-total">${itemTotal}</span>
                </div>
            </div>`;
        });
    } else if (e.notes) {
        html += `<div class="receipt-notes-in-items">${esc(e.notes)}</div>`;
    } else {
        html += `<div class="receipt-no-items">No items</div>`;
    }
    html += `</div>`;

    html += `<div class="receipt-divider receipt-divider-thick"></div>`;

    // Total
    html += `<div class="receipt-total-section">
        <div class="receipt-total-line">
            <span class="receipt-total-label">TOTAL</span>
            <span class="receipt-total-amount">${total} ${esc(currency)}</span>
        </div>
        ${showBase ? `<div class="receipt-base-amount"><i class="fa-solid fa-exchange-alt" style="font-size:0.7rem"></i> ${amountInBase.toFixed(2)} ${esc(baseCurr)}</div>` : ''}
    </div>`;

    // Footer
    const notesShownInItems = activeItems.length === 0 && !!e.notes;
    if (e.category || (e.tags && e.tags.length) || (e.notes && !notesShownInItems)) {
        html += `<div class="receipt-divider"></div>`;
        html += `<div class="receipt-footer-section">`;
        if (e.category) html += `<div class="receipt-footer-line"><span class="receipt-footer-label">Category:</span> ${esc(e.category)}</div>`;
        if (e.tags && e.tags.length) html += `<div class="receipt-footer-line"><span class="receipt-footer-label">Tags:</span> ${e.tags.map(t => esc(t)).join(', ')}</div>`;
        if (e.notes && !notesShownInItems) html += `<div class="receipt-footer-line"><span class="receipt-footer-label">Notes:</span> ${esc(e.notes)}</div>`;
        html += `</div>`;
    }

    html += `</div>`;
    return html;
}

// --- Expense edit form helper ---
function expenseForm(e, id, isOwner = true) {
    const allCats = window._allExpenseCategories || [];
    const ro = isOwner ? '' : 'readonly disabled';
    return `<form ${isOwner ? 'id="expenseEditForm"' : ''}>
        <div class="form-row">
            <div class="form-group"><label>Date & Time</label>
                <div class="detail-datetime-wrap">
                    <input type="text" class="form-control detail-datetime" id="eDateDisplay" value="${e.transactionDatetime ? esc(formatShortHumanDateTime(e.transactionDatetime)) : ''}" placeholder="e.g. Oct 13, 2026, 3:45 PM" ${ro} onblur="syncPickerDateTimeFromDisplay('eDateDisplay','eDate')">
                    <input type="datetime-local" id="eDate" value="${toDateTimeLocalValue(e.transactionDatetime)}" style="position:absolute; opacity:0; pointer-events:none; width:1px; height:1px;" onchange="syncDisplayDateTimeFromPicker('eDateDisplay','eDate')" ${isOwner ? '' : 'disabled'}>
                    ${isOwner ? `<button type="button" class="btn btn-outline btn-sm" onclick="openDateTimePicker('eDateDisplay','eDate')"><i class="fa-solid fa-calendar-days"></i></button>` : ''}
                </div>
            </div>
            <div class="form-group"><label>Category</label>
                <input type="text" class="form-control" id="eCategory" maxlength="50" value="${esc(e.category)}" list="eCategoryList" autocomplete="off" ${ro}>
                <datalist id="eCategoryList">
                    ${allCats.map(c => `<option value="${esc(c)}">`).join('')}
                </datalist>
            </div>
        </div>
        <div class="form-row detail-amount-row">
            <div class="form-group"><label>Amount</label>
                <input type="number" step="0.01" min="0" max="9999999999" class="form-control" id="eAmount" value="${e.amount||''}" ${ro}>
            </div>
            <div class="form-group"><label>Currency</label>
                <input type="text" class="form-control" id="eCurrency" maxlength="3" value="${esc(e.currency)}" list="eCurrencyList" autocomplete="off" ${ro}>
                <datalist id="eCurrencyList">
                    <option value="USD"></option><option value="EUR"></option>
                    <option value="GBP"></option><option value="SGD"></option>
                    <option value="JPY"></option><option value="AUD"></option>
                    <option value="CAD"></option><option value="CHF"></option>
                </datalist>
            </div>
            <div class="form-group"><label>Exchange Rate</label>
                <input type="number" step="0.000001" min="0" max="999999" class="form-control" id="eExRate" value="${e.exchangeRate||''}" placeholder="Auto-fetched" ${ro}>
            </div>
        </div>
        ${e.amountInBase ? `<p class="amount-secondary" style="margin-bottom:1rem"><i class="fa-solid fa-exchange-alt"></i> ${Number(e.amountInBase).toFixed(2)} ${currentUser?.baseCurrency||''}</p>` : ''}
        <div class="form-group"><label>Receipt Number</label>
            <input type="text" class="form-control" id="eReceipt" maxlength="50" value="${esc(e.receiptNumber)}" ${ro}>
        </div>
        <div class="form-group"><label>Tags</label>
            <div class="tags-container" id="eTagsContainer">
                <input type="text" class="tag-input" id="eTagInput" placeholder="Add tag..." ${ro}>
            </div>
        </div>
        <div class="form-group"><label>Notes</label>
            <textarea class="form-control" id="eNotes" rows="2" maxlength="500" ${ro}>${esc(e.notes)}</textarea>
        </div>
        ${isOwner ? `<button type="submit" class="btn btn-primary"><i class="fa-solid fa-save"></i> Save Changes</button>` : ''}
    </form>`;
}

// --- Attachments ---
async function uploadAttachments(expenseId, currentCount) {
    const files = document.getElementById('newAttachment').files;
    if (!files.length) { toast('Select at least one attachment', 'error'); return; }
    if (currentCount + files.length > 3) { toast('Maximum 3 attachments allowed', 'error'); return; }
    try {
        for (const f of files) {
            const fd = new FormData(); fd.append('file', f);
            const result = await apiResult(`/api/expenses/${expenseId}/attachments`, { method: 'POST', body: fd });
            if (!result.ok) {
                toast(esc(result.data?.error || 'Attachment upload failed'), 'error');
                await renderExpenseDetail(document.getElementById('app'), expenseId);
                return;
            }
        }
        toast('Attachments uploaded', 'success');
    } catch (error) {
        toast('Attachment upload failed', 'error');
    }
    renderExpenseDetail(document.getElementById('app'), expenseId);
}

async function removeAttachment(expenseId, filename) {
    try {
        const result = await apiResult(`/api/expenses/${expenseId}/attachments/${encodeURIComponent(filename)}`, { method: 'DELETE' });
        if (!result.ok) { toast(esc(result.data?.error || 'Attachment removal failed'), 'error'); return; }
        toast('Attachment removed', 'success');
        renderExpenseDetail(document.getElementById('app'), expenseId);
    } catch (error) {
        toast('Attachment removal failed', 'error');
    }
}
function toggleScannedReceipt() {
    const scanCard = document.querySelector('.scanned-receipt-card');
    const detailsCard = document.querySelector('.receipt-details-card');
    if (!scanCard || !detailsCard) return;
    const showingScan = scanCard.classList.contains('show');
    if (showingScan) {
        scanCard.classList.remove('show');
        detailsCard.classList.remove('hidden-mobile');
    } else {
        scanCard.classList.add('show');
        detailsCard.classList.add('hidden-mobile');
    }
}

function toggleActionMenu() {
    const dd = document.getElementById('actionDropdown');
    if (!dd) return;
    const visible = dd.style.display !== 'none';
    dd.style.display = visible ? 'none' : 'block';
    if (!visible) {
        setTimeout(() => {
            document.addEventListener('click', function closeMenu(e) {
                if (!document.getElementById('actionMenuWrap')?.contains(e.target)) {
                    const d = document.getElementById('actionDropdown');
                    if (d) d.style.display = 'none';
                    document.removeEventListener('click', closeMenu);
                }
            });
        }, 10);
    }
}

function toggleReceiptSectionMenu() {
    const dd = document.getElementById('receiptSectionMenuDropdown');
    if (!dd) return;
    const visible = dd.style.display !== 'none';
    dd.style.display = visible ? 'none' : 'block';
    if (!visible) {
        setTimeout(() => {
            document.addEventListener('click', function closeMenu(e) {
                if (!document.getElementById('receiptSectionMenuWrap')?.contains(e.target)) {
                    closeReceiptSectionMenu();
                    document.removeEventListener('click', closeMenu);
                }
            });
        }, 10);
    }
}

function closeReceiptSectionMenu() {
    const dd = document.getElementById('receiptSectionMenuDropdown');
    if (dd) dd.style.display = 'none';
}

async function retryExpenseWithConfirm(id, status) {
    if (status !== 'FAILED') {
        const ok = confirm('This expense has already been processed (status: ' + status + '). Retrying will re-scan the receipt and replace the current data. Continue?');
        if (!ok) return;
    }
    await api(`/api/expenses/${id}/retry`, { method: 'POST' });
    toast('Retry initiated. Refreshing in a moment...', 'info');
    setTimeout(() => renderExpenseDetail(document.getElementById('app'), id), 1500);
}

async function duplicateExpenseFromDetail(id) {
    const result = await apiResult(`/api/expenses/${id}/duplicate`, { method: 'POST' });
    const copy = result.data;
    if (result.ok && copy?.urlId) {
        toast('Expense duplicated', 'success');
        navigate(`#/expenses/${copy.urlId}`);
    } else {
        toast(esc(copy?.error || 'Expense duplication failed'), 'error');
    }
}

async function deleteExpenseFromDetail(id) {
    if (!confirm('Delete this expense?')) return;
    await api(`/api/expenses/${id}`, { method: 'DELETE' });
    toast('Expense deleted', 'success');
    navigate('#/expenses');
}

async function deleteExpense(id) {
    return deleteExpenseFromDetail(id);
}

async function duplicateExpense(id) {
    return duplicateExpenseFromDetail(id);
}
