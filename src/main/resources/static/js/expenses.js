/* ============================================
   Expense Tracker - Expense List & Table
   ============================================ */

let _expensePage = 0;
const _expensePageSize = 20;
let _expenseSortField = 'transactionDatetime';
let _expenseSortDir = 'desc';
let _allExpenses = [];

// Multi-select filter state (category / country), plus storeName passthrough from deep links.
let _expFilters = { category: [], country: [], storeName: [] };
let _expDateFilters = { startDate: '', endDate: '', createdDateFrom: '', createdDateTo: '' };

async function renderExpenseList(app) {
    const dashData = await api('/api/dashboard');
    const countries = (dashData?.geoByCountry || []).map(c => ({ code: c.country, name: c.countryName || c.country })).filter(c => c.code);
    const seenCodes = new Set();
    const uniqueCountries = countries.filter(c => { if (seenCodes.has(c.code)) return false; seenCodes.add(c.code); return true; });

    cacheCountryNames(dashData?.geoByCountry);
    window._allExpenseCategories = dashData?.categories || [];
    window._expAllCountryCodes = uniqueCountries.map(c => c.code);

    app.innerHTML = `
    <div class="container">
        <div class="action-bar">
            <div class="action-bar-left">
                <h2 style="color:var(--primary-dark)"><i class="fa-solid fa-receipt"></i> Expenses</h2>
            </div>
            <div class="action-bar-right">
                <button class="btn btn-primary btn-sm" type="button" onclick="navigate('#/expenses/new')">
                    <i class="fa-solid fa-plus"></i> New Expense
                </button>
                <button class="btn btn-outline btn-sm expense-desktop-only" onclick="exportExpenses('csv')">
                    <i class="fa-solid fa-file-csv"></i> CSV
                </button>
                <button class="btn btn-outline btn-sm expense-desktop-only" onclick="exportExpenses('json')">
                    <i class="fa-solid fa-file-code"></i> JSON
                </button>
                <label class="btn btn-outline btn-sm expense-desktop-only">
                    <input type="checkbox" id="showDeleted" onchange="loadExpenses()"> <i class="fa-solid fa-trash-can"></i> Deleted
                </label>
            </div>
        </div>
        <div class="expense-filters-bar">
            <div class="exp-search-row">
                <input type="text" class="form-control form-control-sm" id="expenseSearch" placeholder="Search expenses, items, stores..." onkeyup="debounceSearch()">
                <button class="btn btn-outline btn-sm exp-more-filters-btn" id="expMoreFiltersBtn" onclick="openExpenseFilterDialog()">
                    <i class="fa-solid fa-sliders"></i> More Filters
                </button>
            </div>
            <div class="hero-filter-badges" id="expFilterBadges"></div>
        </div>
        <div class="card expense-list-card" id="expenseListCard">
            <div class="expense-desktop-view">
                <div class="table-responsive">
                <table class="expense-table">
                    <thead><tr>
                        <th class="th-status" style="width:36px;"></th>
                        <th class="sortable" data-field="transactionDatetime" onclick="sortExpenses('transactionDatetime')">Date <i class="fa-solid fa-sort" id="sort-transactionDatetime"></i></th>
                        <th class="sortable" data-field="displayName" onclick="sortExpenses('displayName')">Description <i class="fa-solid fa-sort" id="sort-displayName"></i></th>
                        <th class="sortable" data-field="amount" onclick="sortExpenses('amount')">Amount <i class="fa-solid fa-sort" id="sort-amount"></i></th>
                        <th class="sortable" data-field="amountInBase" onclick="sortExpenses('amountInBase')">Base <i class="fa-solid fa-sort" id="sort-amountInBase"></i></th>
                        <th>Actions</th>
                    </tr></thead>
                    <tbody id="expenseTableBody"></tbody>
                </table>
            </div>
            </div>
            <div class="expense-mobile-view">
                <div class="expense-mobile-sortbar" id="expenseMobileSortbar"></div>
                <div id="expenseMobileList"></div>
            </div>
            <div class="pagination-bar" id="expensePagination"></div>
        </div>
    </div>`;
    _expensePage = 0;
    _expFilters = { category: [], country: [], storeName: [] };
    _expDateFilters = { startDate: '', endDate: '', createdDateFrom: '', createdDateTo: '' };

    // Pre-fill filters from URL hash params (e.g. #/expenses?startDate=...&category=...)
    const hashQuery = window.location.hash.split('?')[1];
    if (hashQuery) {
        const hp = new URLSearchParams(hashQuery);
        if (hp.get('search')) {
            const searchEl = document.getElementById('expenseSearch');
            if (searchEl) searchEl.value = hp.get('search');
        }
        _expDateFilters.startDate = hp.get('startDate') || '';
        _expDateFilters.endDate = hp.get('endDate') || '';
        _expDateFilters.createdDateFrom = hp.get('createdDateFrom') || '';
        _expDateFilters.createdDateTo = hp.get('createdDateTo') || '';
        if (hp.getAll('category').length) _expFilters.category = hp.getAll('category');
        if (hp.getAll('country').length) _expFilters.country = hp.getAll('country');
        if (hp.getAll('storeName').length) _expFilters.storeName = hp.getAll('storeName');
    }

    renderExpenseFilterBadges();
    await loadExpenses();
}

let searchTimeout;
function debounceSearch() { clearTimeout(searchTimeout); searchTimeout = setTimeout(() => { _expensePage = 0; loadExpenses(); }, 400); }

function sortExpenses(field) {
    if (_expenseSortField === field) {
        _expenseSortDir = _expenseSortDir === 'asc' ? 'desc' : 'asc';
    } else {
        _expenseSortField = field;
        _expenseSortDir = field === 'transactionDatetime' ? 'desc' : 'asc';
    }
    _expensePage = 0;
    renderExpenseTable();
}

function getSortIconClass(field) {
    if (_expenseSortField !== field) return 'fa-sort';
    return _expenseSortDir === 'asc' ? 'fa-sort-up' : 'fa-sort-down';
}

function getSortedExpenses() {
    const sorted = [..._allExpenses];
    sorted.sort((a, b) => {
        // PROCESSING always floats to the top
        const aProc = a.status === 'PROCESSING';
        const bProc = b.status === 'PROCESSING';
        if (aProc !== bProc) return aProc ? -1 : 1;

        let va = a[_expenseSortField];
        let vb = b[_expenseSortField];
        if (va == null && vb == null) return 0;
        if (va == null) return 1;
        if (vb == null) return -1;
        if (_expenseSortField === 'transactionDatetime') {
            const ta = va ? new Date(va).getTime() : 0;
            const tb = vb ? new Date(vb).getTime() : 0;
            return _expenseSortDir === 'asc' ? ta - tb : tb - ta;
        }
        if (typeof va === 'number' || (_expenseSortField === 'amount' || _expenseSortField === 'amountInBase')) {
            va = Number(va) || 0;
            vb = Number(vb) || 0;
            return _expenseSortDir === 'asc' ? va - vb : vb - va;
        }
        va = String(va).toLowerCase();
        vb = String(vb).toLowerCase();
        if (va < vb) return _expenseSortDir === 'asc' ? -1 : 1;
        if (va > vb) return _expenseSortDir === 'asc' ? 1 : -1;
        return 0;
    });
    return sorted;
}

async function loadExpenses() {
    const params = collectExpenseQueryParams();
    const expenses = await api('/api/expenses?' + params.toString());
    if (!expenses || !Array.isArray(expenses)) return;

    // Silently update the URL hash so filters survive a page refresh
    const newHash = '#/expenses' + (params.toString() ? '?' + params.toString() : '');
    if (window.location.hash !== newHash) {
        history.replaceState(null, '', newHash);
    }

    _allExpenses = expenses;
    renderExpenseTable();
}

// ============================================
// CATEGORY / COUNTRY FILTER DIALOG (multi-select)
// ============================================
function renderExpenseFilterCheckboxList(name, items, selected) {
    if (!items || items.length === 0) {
        return `<div class="filter-checkbox-list"><div class="filter-checkbox-empty">No options available</div></div>`;
    }
    const rows = items.map(v => `
        <label class="filter-checkbox-item" data-filter-text="${esc(String(v).toLowerCase())}">
            <input type="checkbox" name="${name}" value="${esc(v)}" ${selected.includes(v) ? 'checked' : ''}>
            ${esc(v)}
        </label>`).join('');
    return `<div class="filter-checkbox-list" id="${name}List">${rows}</div>`;
}

function renderExpenseFilterCountryCheckboxList(name, codes, selected) {
    if (!codes || codes.length === 0) {
        return `<div class="filter-checkbox-list"><div class="filter-checkbox-empty">No options available</div></div>`;
    }
    const rows = codes.map(code => {
        const label = getCountryName(code) || code;
        const filterText = `${code} ${label}`.toLowerCase();
        return `<label class="filter-checkbox-item" data-filter-text="${esc(filterText)}">
            <input type="checkbox" name="${name}" value="${esc(code)}" ${selected.includes(code) ? 'checked' : ''}>
            ${countryCodeToFlag(code)} ${esc(label)}
        </label>`;
    }).join('');
    return `<div class="filter-checkbox-list" id="${name}List">${rows}</div>`;
}

function filterExpenseFilterOptions(listName, query) {
    const listEl = document.getElementById(`${listName}List`);
    if (!listEl) return;
    const needle = String(query || '').trim().toLowerCase();
    listEl.querySelectorAll('.filter-checkbox-item').forEach(row => {
        const text = row.dataset.filterText || row.textContent.toLowerCase();
        row.style.display = !needle || text.includes(needle) ? '' : 'none';
    });
}

function readExpenseFilterCheckboxes(name) {
    return Array.from(document.querySelectorAll(`input[name="${name}"]:checked`)).map(cb => cb.value);
}

function openExpenseFilterDialog() {
    const existing = document.getElementById('expFilterDialog');
    if (existing) existing.remove();

    const cats = Array.isArray(window._allExpenseCategories) ? window._allExpenseCategories : Array.from(window._allExpenseCategories || []);
    const countryCodes = window._expAllCountryCodes || [];
    const selCat = _expFilters.category || [];
    const selCountry = _expFilters.country || [];

    const dialog = document.createElement('div');
    dialog.id = 'expFilterDialog';
    dialog.className = 'modal-overlay';
    dialog.innerHTML = `
        <div class="modal-content" style="max-width:420px; max-height:80vh; display:flex; flex-direction:column; padding:0; overflow:hidden;">
            <div class="modal-header" style="padding:1.25rem 1.5rem 1rem; flex-shrink:0;">
                <h3><i class="fa-solid fa-filter"></i> Filter Expenses</h3>
                <button class="modal-close" onclick="closeExpenseFilterDialog()">&times;</button>
            </div>
            <div style="overflow-y:auto; flex:1; min-height:0; padding:0 1.5rem;">
                <div class="form-group">
                    <label>Transaction Date</label>
                    <div class="expense-filter-date-range">
                        <label>From<input type="date" class="form-control form-control-sm" id="efStartDate" value="${esc(_expDateFilters.startDate)}"></label>
                        <label>To<input type="date" class="form-control form-control-sm" id="efEndDate" value="${esc(_expDateFilters.endDate)}"></label>
                    </div>
                </div>
                <div class="form-group">
                    <label>Creation Date</label>
                    <div class="expense-filter-date-range">
                        <label>From<input type="date" class="form-control form-control-sm" id="efCreatedFrom" value="${esc(_expDateFilters.createdDateFrom)}"></label>
                        <label>To<input type="date" class="form-control form-control-sm" id="efCreatedTo" value="${esc(_expDateFilters.createdDateTo)}"></label>
                    </div>
                </div>
                <div class="form-group">
                    <div class="expense-filter-heading-row">
                        <label>Category</label>
                        <input type="text" class="form-control form-control-sm expense-filter-search" placeholder="Search" oninput="filterExpenseFilterOptions('efCategory', this.value)">
                    </div>
                    ${renderExpenseFilterCheckboxList('efCategory', cats, selCat)}
                </div>
                <div class="form-group">
                    <div class="expense-filter-heading-row">
                        <label>Country</label>
                        <input type="text" class="form-control form-control-sm expense-filter-search" placeholder="Search" oninput="filterExpenseFilterOptions('efCountry', this.value)">
                    </div>
                    ${renderExpenseFilterCountryCheckboxList('efCountry', countryCodes, selCountry)}
                </div>
            </div>
            <div style="display:flex; gap:0.5rem; padding:1rem 1.5rem; flex-shrink:0; border-top:1px solid var(--border-color); background:var(--bg-card);">
                <button class="btn btn-primary" onclick="saveExpenseFilters()"><i class="fa-solid fa-check"></i> Apply</button>
                <button class="btn btn-outline" onclick="clearExpenseFilters()"><i class="fa-solid fa-eraser"></i> Clear</button>
                <button class="btn btn-outline" onclick="closeExpenseFilterDialog()">Cancel</button>
            </div>
        </div>`;
    dialog.addEventListener('click', e => { if (e.target === dialog) closeExpenseFilterDialog(); });
    document.body.appendChild(dialog);
}

function closeExpenseFilterDialog() {
    const d = document.getElementById('expFilterDialog');
    if (d) d.remove();
}

function saveExpenseFilters() {
    const cats = readExpenseFilterCheckboxes('efCategory');
    const countries = readExpenseFilterCheckboxes('efCountry');
    _expDateFilters = {
        startDate: document.getElementById('efStartDate')?.value || '',
        endDate: document.getElementById('efEndDate')?.value || '',
        createdDateFrom: document.getElementById('efCreatedFrom')?.value || '',
        createdDateTo: document.getElementById('efCreatedTo')?.value || ''
    };
    _expFilters.category = cats;
    _expFilters.country = countries;
    closeExpenseFilterDialog();
    renderExpenseFilterBadges();
    _expensePage = 0;
    loadExpenses();
}

function clearExpenseFilters() {
    _expFilters = { category: [], country: [], storeName: [] };
    _expDateFilters = { startDate: '', endDate: '', createdDateFrom: '', createdDateTo: '' };
    closeExpenseFilterDialog();
    renderExpenseFilterBadges();
    _expensePage = 0;
    loadExpenses();
}

function removeExpenseFilterValue(key, value) {
    if (Object.hasOwn(_expDateFilters, key)) {
        _expDateFilters[key] = '';
        renderExpenseFilterBadges();
        _expensePage = 0;
        loadExpenses();
        return;
    }
    const arr = _expFilters[key] || [];
    _expFilters[key] = arr.filter(v => v !== value);
    renderExpenseFilterBadges();
    _expensePage = 0;
    loadExpenses();
}

function renderExpenseFilterBadges() {
    const el = document.getElementById('expFilterBadges');
    if (!el) return;
    const badges = [];
    (_expFilters.category || []).forEach(v => badges.push({ key: 'category', label: 'Category', value: v }));
    (_expFilters.country || []).forEach(v => badges.push({ key: 'country', label: 'Country', value: v, display: getCountryName(v) || v }));
    (_expFilters.storeName || []).forEach(v => badges.push({ key: 'storeName', label: 'Store', value: v }));
    if (_expDateFilters.startDate) badges.push({ key: 'startDate', label: 'Transaction from', value: _expDateFilters.startDate });
    if (_expDateFilters.endDate) badges.push({ key: 'endDate', label: 'Transaction to', value: _expDateFilters.endDate });
    if (_expDateFilters.createdDateFrom) badges.push({ key: 'createdDateFrom', label: 'Created from', value: _expDateFilters.createdDateFrom });
    if (_expDateFilters.createdDateTo) badges.push({ key: 'createdDateTo', label: 'Created to', value: _expDateFilters.createdDateTo });
    el.innerHTML = badges.map(b =>
        `<span class="filter-badge">${b.label}: <strong>${esc(b.display || b.value)}</strong>
            <button class="filter-badge-x" onclick="removeExpenseFilterValue('${b.key}','${esc(b.value)}')">&times;</button>
        </span>`
    ).join('');
}

function renderExpenseTable() {
    const sorted = getSortedExpenses();
    const total = sorted.length;
    const totalPages = Math.max(1, Math.ceil(total / _expensePageSize));
    if (_expensePage >= totalPages) _expensePage = totalPages - 1;
    const start = _expensePage * _expensePageSize;
    const page = sorted.slice(start, start + _expensePageSize);

    const tbody = document.getElementById('expenseTableBody');
    if (!tbody) return;
    tbody.innerHTML = page.map(e => {
        const isFailed = e.status === 'FAILED';
        const failTitle = isFailed && e.notes ? esc(e.notes).replace(/"/g, '&quot;') : '';
        const expenseHref = `#/expenses/${e.urlId}`;
        const dateLabel = e.transactionDatetime ? new Date(e.transactionDatetime).toLocaleDateString() : '-';
        const descriptionLabel = e.displayName || e.category || '-';
        let rows = `
        <tr class="${e.deleted ? 'deleted' : ''} expense-row ${isFailed ? 'row-failed' : ''}"
            onclick="navigate('${expenseHref}')"
            ${isFailed ? `title="${failTitle}"` : ''}>
            <td class="td-status">${statusBadge(e.status, e.category, e.storeName, e.storeWebsite, e.type)}</td>
            <td><a class="expense-entry-link" href="${expenseHref}" onclick="event.stopPropagation()">${esc(dateLabel)}</a></td>
            <td class="td-description"><a class="expense-entry-link" href="${expenseHref}" onclick="event.stopPropagation()">${esc(descriptionLabel)}</a></td>
            <td class="amount-primary">${e.amount != null ? Number(e.amount).toFixed(2) : '-'} ${e.currency || ''}</td>
            <td class="amount-secondary">${e.amountInBase != null ? Number(e.amountInBase).toFixed(2) + ' ' + (currentUser?.baseCurrency||'') : '-'}</td>
            <td class="td-actions" onclick="event.stopPropagation()">
                ${e.deleted ? `<button class="btn btn-success btn-sm btn-icon" onclick="restoreExpense('${e.urlId}')"><i class="fa-solid fa-rotate-left"></i></button>` : `
                    <button class="btn btn-secondary btn-sm btn-icon" onclick="duplicateExpense('${e.urlId}')"><i class="fa-solid fa-copy"></i></button>
                    ${isFailed ? `<button class="btn btn-secondary btn-sm btn-icon" onclick="retryExpense('${e.urlId}')"><i class="fa-solid fa-rotate"></i></button>` : ''}
                    <button class="btn btn-danger btn-sm btn-icon" onclick="deleteExpense('${e.urlId}')"><i class="fa-solid fa-trash"></i></button>
                `}
            </td>
        </tr>`;
        if (e.matchingItems && e.matchingItems.length > 0) {
            for (const item of e.matchingItems) {
                rows += `
                <tr class="item-child-row" onclick="navigate('#/expenses/${e.urlId}')">
                    <td></td><td></td>
                    <td class="td-description item-child-name"><i class="fa-solid fa-arrow-turn-up fa-rotate-90" style="font-size:0.65rem; opacity:0.4; margin-right:0.3rem;"></i> ${esc(item.itemName)}</td>
                    <td class="amount-primary item-child-amount">${item.unitPrice != null ? Number(item.unitPrice).toFixed(2) : '-'} ${e.currency || ''}</td>
                    <td></td><td></td>
                </tr>`;
            }
        }
        return rows;
    }).join('');

    initExpenseStatusIcons();

    const mobileSortbar = document.getElementById('expenseMobileSortbar');
    if (mobileSortbar) {
        mobileSortbar.innerHTML = `
            <button class="expense-sort-btn ${_expenseSortField === 'transactionDatetime' ? 'active' : ''}" onclick="sortExpenses('transactionDatetime')">
                <i class="fa-solid ${getSortIconClass('transactionDatetime')}"></i> Date
            </button>
            <button class="expense-sort-btn ${_expenseSortField === 'displayName' ? 'active' : ''}" onclick="sortExpenses('displayName')">
                <i class="fa-solid ${getSortIconClass('displayName')}"></i> Description
            </button>
            <button class="expense-sort-btn ${_expenseSortField === 'amount' ? 'active' : ''}" onclick="sortExpenses('amount')">
                <i class="fa-solid ${getSortIconClass('amount')}"></i> Amount
            </button>`;
    }

    const mobileList = document.getElementById('expenseMobileList');
    if (mobileList) {
        mobileList.innerHTML = page.length ? page.map(e => {
            const isFailed = e.status === 'FAILED';
            const failTitle = isFailed && e.notes ? esc(e.notes).replace(/"/g, '&quot;') : '';
            const amount = e.amount != null ? `${Number(e.amount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${e.currency || ''}`.trim() : '-';
            const date = e.transactionDatetime ? new Date(e.transactionDatetime).toLocaleDateString() : '-';
            return `<div class="expense-mobile-card ${e.deleted ? 'deleted' : ''} ${isFailed ? 'row-failed' : ''}" role="link" tabindex="0" onclick="navigate('#/expenses/${e.urlId}')" onkeydown="if(event.key==='Enter' || event.key===' '){ event.preventDefault(); navigate('#/expenses/${e.urlId}'); }" ${isFailed ? `title="${failTitle}"` : ''}>
                <div class="expense-mobile-top">
                    <span class="expense-mobile-icon">${statusBadge(e.status, e.category, e.storeName, e.storeWebsite, e.type)}</span>
                    <span class="expense-mobile-description">${esc(e.displayName || e.category || '-')}</span>
                    <span class="expense-mobile-amount">${amount}</span>
                </div>
                <div class="expense-mobile-date">${date}</div>
            </div>`;
        }).join('') : '<div class="expense-empty-state">No expenses found.</div>';
    }

    document.querySelectorAll('.expense-table th .fa-sort, .expense-table th .fa-sort-up, .expense-table th .fa-sort-down').forEach(icon => {
        const field = icon.id.replace('sort-', '');
        icon.className = field === _expenseSortField
            ? (_expenseSortDir === 'asc' ? 'fa-solid fa-sort-up' : 'fa-solid fa-sort-down')
            : 'fa-solid fa-sort';
    });

    renderPagination(totalPages);
}

function statusBadge(status, category, storeName, storeWebsite, type) {
    switch(status) {
        case 'PROCESSING': return '<span class="status-dot status-processing" title="Processing"><i class="fa-solid fa-spinner fa-spin"></i></span>';
        case 'COMPLETED': {
            if (String(type || '').toUpperCase() === 'DATA_IMPORT') {
                return '<span class="status-dot status-completed" title="Completed · Data import"><i class="fa-solid fa-file-import"></i></span>';
            }
            const logoUrl = getLogoProxyUrlForWebsite(storeWebsite);
            if (logoUrl) {
                const label = esc(storeName || 'Store');
                return `<span class="status-dot status-completed" title="Completed · ${label}">
                    <img class="status-inline-logo" data-fallback-selector=".status-fallback-icon" src="${logoUrl}" alt="${label}">
                    <i class="fa-solid fa-store status-fallback-icon" style="display:none"></i>
                </span>`;
            }
            if (storeName) {
                return `<span class="status-dot status-completed" title="Completed"><i class="fa-solid fa-store"></i></span>`;
            }
            return `<span class="status-dot status-completed" title="Completed"><i class="fa-solid fa-${categoryIcon(category)}"></i></span>`;
        }
        case 'FAILED': return '<span class="status-dot status-failed" title="Failed"><i class="fa-solid fa-xmark"></i></span>';
        default: return '<span class="status-dot"></span>';
    }
}

function renderPagination(totalPages) {
    const container = document.getElementById('expensePagination');
    if (!container) return;
    if (totalPages <= 1) { container.innerHTML = `<span class="pagination-info">${_allExpenses.length} expense${_allExpenses.length !== 1 ? 's' : ''}</span>`; return; }

    const mobile = isMobile();
    const maxPageBtns = mobile ? 3 : 5;

    let html = `<span class="pagination-info">${_allExpenses.length} expense${_allExpenses.length !== 1 ? 's' : ''} · Page ${_expensePage + 1}/${totalPages}</span><div class="pagination-btns">`;
    html += `<button class="btn btn-outline btn-sm" ${_expensePage === 0 ? 'disabled' : ''} onclick="goExpensePage(0)"><i class="fa-solid fa-angles-left"></i></button>`;
    html += `<button class="btn btn-outline btn-sm" ${_expensePage === 0 ? 'disabled' : ''} onclick="goExpensePage(${_expensePage - 1})"><i class="fa-solid fa-chevron-left"></i></button>`;

    const half = Math.floor(maxPageBtns / 2);
    const startP = Math.max(0, Math.min(_expensePage - half, totalPages - maxPageBtns));
    const endP = Math.min(totalPages, startP + maxPageBtns);
    for (let i = startP; i < endP; i++) {
        html += `<button class="btn btn-sm ${i === _expensePage ? 'btn-primary' : 'btn-outline'}" onclick="goExpensePage(${i})">${i + 1}</button>`;
    }

    html += `<button class="btn btn-outline btn-sm" ${_expensePage >= totalPages - 1 ? 'disabled' : ''} onclick="goExpensePage(${_expensePage + 1})"><i class="fa-solid fa-chevron-right"></i></button>`;
    html += `<button class="btn btn-outline btn-sm" ${_expensePage >= totalPages - 1 ? 'disabled' : ''} onclick="goExpensePage(${totalPages - 1})"><i class="fa-solid fa-angles-right"></i></button>`;
    html += '</div>';
    container.innerHTML = html;
}

function goExpensePage(p) {
    _expensePage = p;
    renderExpenseTable();
    document.getElementById('expenseListCard')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function initExpenseStatusIcons() {
    document.querySelectorAll('.status-inline-logo').forEach(img => {
        const fallback = img.parentElement?.querySelector(img.dataset.fallbackSelector || '.status-fallback-icon');
        const handleError = () => {
            img.style.display = 'none';
            if (fallback) fallback.style.display = 'inline-block';
        };
        const handleLoad = () => {
            if (fallback) fallback.style.display = 'none';
            img.style.display = 'inline-block';
        };
        img.addEventListener('error', handleError, { once: true });
        img.addEventListener('load', handleLoad, { once: true });
        if (img.complete && img.naturalWidth > 0) handleLoad();
    });
}

async function deleteExpense(id) {
    if (!confirm('Delete this expense?')) return;
    await api(`/api/expenses/${id}`, { method: 'DELETE' });
    toast('Expense deleted', 'success');
    loadExpenses();
}
async function restoreExpense(id) {
    await api(`/api/expenses/${id}/restore`, { method: 'PATCH' });
    toast('Expense restored', 'success');
    loadExpenses();
}
async function duplicateExpense(id) {
    const result = await apiResult(`/api/expenses/${id}/duplicate`, { method: 'POST' });
    const copy = result.data;
    if (result.ok && copy?.id) { toast('Expense duplicated', 'success'); navigate('#/expenses/' + copy.urlId); }
    else toast(esc(copy?.error || 'Expense duplication failed'), 'error');
}
async function retryExpense(id) {
    await api(`/api/expenses/${id}/retry`, { method: 'POST' });
    toast('Retry initiated', 'info');
    loadExpenses();
}
async function exportExpenses(format) {
    const normalizedFormat = String(format || 'json').toLowerCase();
    if (!['csv', 'json'].includes(normalizedFormat)) {
        toast('Unsupported export format', 'error');
        return;
    }

    const params = collectExpenseQueryParams();
    params.set('format', normalizedFormat);

    try {
        const res = await fetch('/api/expenses/export?' + params.toString(), {
            credentials: 'include',
            headers: { Accept: normalizedFormat === 'csv' ? 'text/csv' : 'application/json' }
        });
        if (!res.ok) {
            const errText = await res.text();
            throw new Error(errText || `Export failed (${res.status})`);
        }

        const blob = await res.blob();
        const extension = normalizedFormat === 'csv' ? 'csv' : 'json';
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `expenses.${extension}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        toast(`Exported as ${normalizedFormat.toUpperCase()}`, 'success');
    } catch (e) {
        toast(e?.message || `Failed to export as ${normalizedFormat.toUpperCase()}`, 'error');
    }
}

function collectExpenseQueryParams() {
    const search = document.getElementById('expenseSearch')?.value || '';
    const incDel = document.getElementById('showDeleted')?.checked || false;
    const params = new URLSearchParams();
    if (search) params.set('search', search);
    if (incDel) params.set('includeDeleted', 'true');
    if (_expDateFilters.startDate) params.set('startDate', _expDateFilters.startDate);
    if (_expDateFilters.endDate) params.set('endDate', _expDateFilters.endDate);
    if (_expDateFilters.createdDateFrom) params.set('createdDateFrom', _expDateFilters.createdDateFrom);
    if (_expDateFilters.createdDateTo) params.set('createdDateTo', _expDateFilters.createdDateTo);
    (_expFilters.category || []).forEach(c => params.append('category', c));
    (_expFilters.country || []).forEach(c => params.append('country', c));
    (_expFilters.storeName || []).forEach(s => params.append('storeName', s));
    return params;
}
