/* ============================================
   Expense Tracker - New Expense (Manual + Scan)
   ============================================ */

function renderNewExpense(app, embedded = false) {
    const container = embedded ? app : app;
    container.innerHTML = `
    <div class="${embedded ? '' : 'container'}">
        <h2 style="color:var(--primary-dark); margin-bottom:1rem"><i class="fa-solid fa-plus-circle"></i> New Expense</h2>
        <div class="tabs">
            <div class="tab active" data-tab="manual" onclick="switchTab('manual', this)"><i class="fa-solid fa-pen"></i> Manual Entry</div>
            <div class="tab" data-tab="scan" onclick="switchTab('scan', this)"><i class="fa-solid fa-camera"></i> Scan Receipt</div>
            <div class="tab" data-tab="import" onclick="switchTab('import', this)"><i class="fa-solid fa-file-import"></i> Import Data</div>
        </div>
        <div id="tab-manual" class="tab-content active">
            <div class="card">
                <form id="manualForm">
                    <div style="display:grid; grid-template-columns:3fr 1fr; gap:0.75rem;">
                        <div class="form-group">
                            <label>Amount <span style="color:var(--danger)">*</span></label>
                            <input type="number" step="0.01" min="0" max="9999999999" class="form-control" id="mAmount" required placeholder="0.00">
                        </div>
                        <div class="form-group">
                            <label>Currency <span style="color:var(--danger)">*</span></label>
                            <input type="text" class="form-control" id="mCurrency" list="mCurrencyList" placeholder="USD" maxlength="3" required>
                            <datalist id="mCurrencyList">
                                <option value="USD"></option><option value="EUR"></option>
                                <option value="GBP"></option><option value="SGD"></option>
                                <option value="JPY"></option><option value="AUD"></option>
                                <option value="CAD"></option><option value="CHF"></option>
                            </datalist>
                        </div>
                    </div>
                    <div class="form-group">
                        <label>Notes</label>
                        <textarea class="form-control" id="mNotes" maxlength="500" placeholder="What was this expense for?"></textarea>
                    </div>
                    <div class="form-group">
                        <label for="mReceiptFile">Receipt image or PDF (optional)</label>
                        <input type="file" class="form-control" id="mReceiptFile" accept="image/jpeg,image/png,image/gif,image/webp,application/pdf">
                    </div>
                    <div class="expand-toggle" onclick="toggleNewExpenseDetails()">
                        <i class="fa-solid fa-chevron-down" id="expandIcon"></i> <span id="expandLabel">More details</span>
                    </div>
                    <div class="expandable-section" id="newExpenseDetails" style="display:none;">
                        <div class="form-row">
                            <div class="form-group">
                                <label>Date & Time</label>
                                <input type="datetime-local" class="form-control" id="mDate">
                            </div>
                            <div class="form-group">
                                <label>Category</label>
                                <input type="text" class="form-control" id="mCategory" maxlength="50" placeholder="e.g. Food, Transport" list="mCategoryList" autocomplete="off">
                                <datalist id="mCategoryList"></datalist>
                            </div>
                        </div>
                        <div style="display:grid; grid-template-columns:2fr 1fr; gap:0.75rem;">
                            <div class="form-group">
                                <label>Receipt Number</label>
                                <input type="text" class="form-control" id="mReceipt" maxlength="50">
                            </div>
                            <div class="form-group">
                                <label>Exchange Rate</label>
                                <input type="number" step="0.000001" min="0" max="999999" class="form-control" id="mExRate" placeholder="Auto-fetched">
                            </div>
                        </div>
                        <div class="form-group">
                            <label>Tags (press Enter to add)</label>
                            <div class="tags-container" id="mTagsContainer">
                                <input type="text" class="tag-input" id="mTagInput" placeholder="Add tag...">
                            </div>
                        </div>
                        <div class="form-group">
                            <label>Items</label>
                            <div id="mItemsList" class="new-expense-items-list"></div>
                            <button type="button" class="btn btn-outline btn-sm" onclick="addNewExpenseItem()" style="margin-top:0.5rem;">
                                <i class="fa-solid fa-plus"></i> Add Item
                            </button>
                        </div>
                        <div class="form-group">
                            <label>Store</label>
                            <div id="mStorePreview" class="new-expense-store-preview">
                                <span class="text-light">No store set</span>
                            </div>
                            <button type="button" class="btn btn-outline btn-sm" onclick="openNewExpenseStoreDialog()" style="margin-top:0.5rem;">
                                <i class="fa-solid fa-store"></i> Set Store
                            </button>
                        </div>
                        <div class="form-group">
                            <label>Attachments (maximum 3, separate from the receipt)</label>
                            <input type="file" class="form-control" id="mAttachments" multiple>
                        </div>
                    </div>
                    <button type="submit" class="btn btn-primary" style="margin-top:1rem;"><i class="fa-solid fa-save"></i> Save Expense</button>
                </form>
            </div>
        </div>
        <div id="tab-scan" class="tab-content">
            <div class="card">
                <div id="ocrQuotaBanner" class="ocr-quota-banner" style="display:none;"></div>
                <div class="upload-zone" id="uploadZone" onclick="triggerReceiptFilePicker()">
                    <i class="fa-solid fa-cloud-arrow-up"></i>
                    <p>Click or drag & drop receipt images here</p>
                    <p style="font-size:0.8rem; margin-top:0.5rem">Supported: JPG, PNG, PDF &middot; Up to 20 files</p>
                    <input type="file" id="receiptFile" style="display:none" accept="image/*,.pdf" multiple onchange="handleReceiptFiles(this.files)">
                </div>
                <div style="text-align:center; margin-top:1rem">
                    <span style="color:var(--text-light)">\u2014 or \u2014</span>
                </div>
                <div style="text-align:center; margin-top:1rem">
                    <button class="btn btn-secondary" id="desktopCameraBtn" onclick="openDesktopCamera()">
                        <i class="fa-solid fa-camera"></i> Use Camera
                    </button>
                </div>
                <div id="desktopCameraContainer" style="display:none; margin-top:1rem; position:relative;">
                    <video id="desktopCameraPreview" autoplay playsinline muted style="width:100%; border-radius:var(--radius); background:#000; display:block;"></video>
                    <canvas id="desktopCameraCanvas" style="display:none;"></canvas>
                    <div style="position:absolute; bottom:1rem; left:0; right:0; display:flex; gap:0.75rem; justify-content:center; z-index:10;">
                        <button class="btn btn-primary camera-overlay-btn" onclick="desktopCapturePhoto()"><i class="fa-solid fa-circle-dot"></i> Capture</button>
                        <button class="btn camera-overlay-btn camera-cancel-btn" onclick="closeDesktopCamera()"><i class="fa-solid fa-xmark"></i> Cancel</button>
                    </div>
                </div>
                <div id="receiptFileList" style="display:none; margin-top:1rem;"></div>
                <div id="uploadStatus" style="margin-top:1rem; display:none"></div>
            </div>
        </div>
        <div id="tab-import" class="tab-content">
            <div class="card">
                <div style="display:flex; align-items:center; justify-content:space-between; gap:0.75rem; flex-wrap:wrap;">
                    <div style="font-size:0.92rem; color:var(--text-light);">
                        <i class="fa-solid fa-file-import" style="color:var(--primary)"></i>
                        Import and create multiple expenses from one CSV or JSON file.
                    </div>
                    <div>
                        <input type="file" id="bulkImportFile" accept=".csv,.json,text/csv,application/json" style="display:none" onchange="handleBulkExpenseImportFiles(this.files); this.value='';">
                        <button type="button" class="btn btn-outline btn-sm" onclick="triggerBulkExpenseImportPicker()">
                            <i class="fa-solid fa-upload"></i> Select CSV/JSON
                        </button>
                    </div>
                </div>
                <details style="margin-top:0.65rem;">
                    <summary style="cursor:pointer; color:var(--primary-dark); font-weight:600;">Format instructions (CSV and JSON)</summary>
                    <div style="margin-top:0.6rem; font-size:0.86rem; color:var(--text-light); line-height:1.5;">
                        <p style="margin:0 0 0.5rem 0;"><strong>Required:</strong> <code>amount</code> (number), <code>currency</code> (3-letter code).</p>
                        <p style="margin:0 0 0.5rem 0;"><strong>Optional:</strong> <code>transaction_datetime</code>, <code>category</code>, <code>receipt_number</code>, <code>notes</code>, <code>tags</code>, <code>items</code>, <code>store_*</code>.</p>
                        <p style="margin:0 0 0.5rem 0;"><strong>CSV items format:</strong> <code>itemName:quantity:unitPrice:adjustment</code>, separated by <code>|</code>. Example: <code>Coffee:2:3.50:0|Cake:1:4.20:-0.50</code>. Adjustment is optional.</p>
                        <p style="margin:0 0 0.5rem 0;"><strong>CSV tags format:</strong> values separated by <code>|</code> or <code>,</code>.</p>
                        <p style="margin:0 0 0.5rem 0;"><strong>Store fields:</strong> <code>store_name</code>, <code>store_address</code>, <code>store_city</code>, <code>store_country</code>, <code>store_postal_code</code>, <code>store_phone</code>, <code>store_website</code> (all optional).</p>
                        <p style="margin:0 0 0.5rem 0;"><strong>Validation rule:</strong> any unsupported CSV column or JSON attribute is treated as invalid, and the import is rejected.</p>
                        <p style="margin:0 0 0.5rem 0;"><strong>Multi-expense behavior:</strong> each CSV row creates one expense; JSON can be a single object, an array, or an object with <code>expenses</code> array.</p>
                    </div>
                </details>
                <div id="bulkImportSummary" style="margin-top:0.85rem; color:var(--text-light);">No file selected.</div>
                <div id="bulkImportPreview" style="margin-top:0.65rem;"></div>
                <div style="margin-top:0.85rem; display:flex; gap:0.5rem; flex-wrap:wrap;">
                    <button type="button" id="bulkImportSubmitBtn" class="btn btn-primary" onclick="submitBulkExpenseImport()" disabled>
                        <i class="fa-solid fa-file-circle-plus"></i> Import Expenses
                    </button>
                    <button type="button" class="btn btn-outline" onclick="clearBulkExpenseImport()">
                        <i class="fa-solid fa-eraser"></i> Clear
                    </button>
                </div>
                <div id="bulkImportStatus" style="margin-top:0.75rem; display:none;"></div>
            </div>
        </div>
    </div>`;

    // Set date default to local time (not UTC)
    const _now = new Date();
    document.getElementById('mDate').value = new Date(_now - _now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    // Set user's base currency as default
    if (currentUser?.baseCurrency) {
        const currSel = document.getElementById('mCurrency');
        if (currSel) currSel.value = currentUser.baseCurrency;
    }

    // Populate category datalist
    (async () => {
        const cats = (await api('/api/expenses/categories')) || [];
        const dl = document.getElementById('mCategoryList');
        if (dl) dl.innerHTML = cats.map(c => `<option value="${esc(c)}">`).join('');
    })();

    // Populate currency datalist from server
    populateCurrencyDatalist('mCurrencyList', 'mCurrency', currentUser?.baseCurrency);

    window._newExpenseManualTags = [];
    window._newExpenseItems = [];
    _pendingReceiptFiles = [];
    window._newExpenseStore = null;
    window._bulkExpenseImportExpenses = [];
    window._bulkExpenseImportFileName = '';

    document.getElementById('mTagInput').addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            const val = e.target.value.trim();
            if (val && !window._newExpenseManualTags.includes(val)) {
                window._newExpenseManualTags.push(val);
                renderTags('mTagsContainer', 'mTagInput', window._newExpenseManualTags);
            }
            e.target.value = '';
        }
    });

    document.getElementById('manualForm').onsubmit = async (ev) => {
        ev.preventDefault();
        const attachmentFiles = document.getElementById('mAttachments').files;
        if (attachmentFiles.length > 3) {
            toast('Maximum 3 attachments allowed', 'error');
            return;
        }
        commitPendingTag('mTagInput', window._newExpenseManualTags);
        const _n = new Date();
        const _localNow = new Date(_n - _n.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
        const expense = {
            transactionDatetime: (document.getElementById('mDate').value || _localNow) + ':00',
            amount: parseFloat(document.getElementById('mAmount').value),
            currency: document.getElementById('mCurrency').value,
            category: document.getElementById('mCategory').value,
            receiptNumber: document.getElementById('mReceipt').value,
            tags: window._newExpenseManualTags,
            notes: document.getElementById('mNotes').value
        };
        const exRate = document.getElementById('mExRate').value;
        if (exRate) expense.exchangeRate = parseFloat(exRate);

        const saved = await api('/api/expenses/manual', { method: 'POST', body: expense });
        if (saved && saved.id) {
            // Save items
            for (const item of window._newExpenseItems) {
                await api(`/api/expenses/${saved.urlId}/items`, { method: 'POST', body: item });
            }
            // Save store
            if (window._newExpenseStore) {
                await api(`/api/expenses/${saved.urlId}/store`, { method: 'PUT', body: window._newExpenseStore });
            }
            let uploadError = false;
            try {
                const receipt = document.getElementById('mReceiptFile').files[0];
                if (receipt) {
                    const fd = new FormData(); fd.append('file', receipt);
                    const result = await apiResult(`/api/expenses/${saved.urlId}/receipt`, { method: 'POST', body: fd });
                    if (!result.ok) {
                        toast(`Expense created, but receipt upload failed: ${esc(result.data?.error || 'Please retry on the expense page')}`, 'error');
                        uploadError = true;
                    }
                }
                for (const f of attachmentFiles) {
                    const fd = new FormData(); fd.append('file', f);
                    const result = await apiResult(`/api/expenses/${saved.urlId}/attachments`, { method: 'POST', body: fd });
                    if (!result.ok) {
                        toast(`Expense created, but attachment upload failed: ${esc(result.data?.error || 'Please retry on the expense page')}`, 'error');
                        uploadError = true;
                        break;
                    }
                }
            } catch (error) {
                toast('Expense created, but a file upload failed. Please retry on the expense page.', 'error');
                uploadError = true;
            }
            if (!uploadError) toast('Expense created!', 'success');
            navigate('#/expenses/' + saved.urlId);
        } else {
            toast('Failed to create expense', 'error');
        }
    };

    const zone = document.getElementById('uploadZone');
    zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.style.borderColor = 'var(--primary)'; });
    zone.addEventListener('dragleave', () => { zone.style.borderColor = 'var(--primary-pale)'; });
    zone.addEventListener('drop', (e) => {
        e.preventDefault(); zone.style.borderColor = 'var(--primary-pale)';
        if (e.dataTransfer.files.length > 0) handleReceiptFiles(e.dataTransfer.files);
    });

    applyOcrQuotaState();

    // Auto-switch to Scan tab if ?tab=scan in the URL hash
    if (window.location.hash.includes('tab=scan')) {
        const scanTabEl = container.querySelector('.tab[data-tab="scan"]');
        switchTab('scan', scanTabEl);
        if (window.location.hash.includes('camera=1')) {
            const uploadZone = document.getElementById('uploadZone');
            if (uploadZone) uploadZone.style.display = 'none';
            const orDivider = uploadZone?.nextElementSibling;
            if (orDivider) orDivider.style.display = 'none';
            setTimeout(() => openDesktopCamera(), 300);
        }
    } else if (window.location.hash.includes('tab=import')) {
        const importTabEl = container.querySelector('.tab[data-tab="import"]');
        switchTab('import', importTabEl);
    }
}

function triggerBulkExpenseImportPicker() {
    document.getElementById('bulkImportFile')?.click();
}

async function handleBulkExpenseImportFiles(fileList) {
    const file = fileList && fileList[0];
    if (!file) return;

    try {
        const text = await _readNewExpenseImportFile(file);
        const parsed = parseNewExpenseImportData(text, file.name || '');
        window._bulkExpenseImportExpenses = parsed.expenses;
        window._bulkExpenseImportFileName = file.name || '';
        renderBulkExpenseImportSummary();
        toast(`${parsed.recordCount} expense${parsed.recordCount === 1 ? '' : 's'} ready to import.`, 'success');
    } catch (e) {
        clearBulkExpenseImport(false);
        toast(e?.message || 'Failed to import file.', 'error');
    }
}

function clearBulkExpenseImport(showToast = true) {
    window._bulkExpenseImportExpenses = [];
    window._bulkExpenseImportFileName = '';
    renderBulkExpenseImportSummary();
    if (showToast) toast('Import selection cleared.', 'info');
}

function renderBulkExpenseImportSummary() {
    const summary = document.getElementById('bulkImportSummary');
    const preview = document.getElementById('bulkImportPreview');
    const submitBtn = document.getElementById('bulkImportSubmitBtn');
    const expenses = Array.isArray(window._bulkExpenseImportExpenses) ? window._bulkExpenseImportExpenses : [];
    const fileName = window._bulkExpenseImportFileName || '';

    if (summary) {
        summary.innerHTML = expenses.length
            ? `<strong>${expenses.length}</strong> expense${expenses.length === 1 ? '' : 's'} parsed from <code>${esc(fileName)}</code>.`
            : 'No file selected.';
    }
    if (submitBtn) submitBtn.disabled = expenses.length === 0;

    if (!preview) return;
    if (expenses.length === 0) {
        preview.innerHTML = '';
        return;
    }

    const maxRows = 5;
    preview.innerHTML = `<div style="font-size:0.85rem; color:var(--text-light); margin-bottom:0.3rem;">Preview (first ${Math.min(maxRows, expenses.length)}):</div>
        <div style="border:1px solid var(--border-color); border-radius:var(--radius); overflow:auto;">
            <table class="expense-table" style="min-width:540px;">
                <thead><tr><th>#</th><th>Date</th><th>Amount</th><th>Category</th><th>Store</th><th>Items</th></tr></thead>
                <tbody>
                    ${expenses.slice(0, maxRows).map((exp, idx) => `<tr>
                        <td>${idx + 1}</td>
                        <td>${esc(exp.transactionDatetime || '-')}</td>
                        <td>${Number(exp.amount).toFixed(2)} ${esc(exp.currency || '')}</td>
                        <td>${esc(exp.category || '-')}</td>
                        <td>${esc(exp.store?.name || '-')}</td>
                        <td>${Array.isArray(exp.items) ? exp.items.length : 0}</td>
                    </tr>`).join('')}
                </tbody>
            </table>
        </div>`;
}

async function submitBulkExpenseImport() {
    const expenses = Array.isArray(window._bulkExpenseImportExpenses) ? window._bulkExpenseImportExpenses : [];
    if (expenses.length === 0) {
        toast('Select a CSV or JSON file first.', 'error');
        return;
    }

    const submitBtn = document.getElementById('bulkImportSubmitBtn');
    const statusEl = document.getElementById('bulkImportStatus');
    if (submitBtn) submitBtn.disabled = true;
    if (statusEl) {
        statusEl.style.display = 'block';
        statusEl.innerHTML = `<div class="badge badge-processing"><i class="fa-solid fa-spinner fa-spin"></i> Importing 0/${expenses.length}...</div>`;
    }

    let success = 0;
    const failures = [];

    for (let i = 0; i < expenses.length; i++) {
        try {
            await createImportedManualExpense(expenses[i]);
            success++;
        } catch (e) {
            failures.push({ index: i + 1, error: e?.message || 'Import failed' });
        }
        if (statusEl) {
            statusEl.innerHTML = `<div class="badge badge-processing"><i class="fa-solid fa-spinner fa-spin"></i> Importing ${i + 1}/${expenses.length}...</div>`;
        }
    }

    if (statusEl) {
        if (failures.length === 0) {
            statusEl.innerHTML = `<div class="badge badge-completed"><i class="fa-solid fa-check"></i> Imported ${success}/${expenses.length} expense${expenses.length === 1 ? '' : 's'}.</div>`;
        } else {
            const first = failures[0];
            statusEl.innerHTML = `<div class="badge badge-failed"><i class="fa-solid fa-triangle-exclamation"></i> Imported ${success}/${expenses.length}. Failed rows: ${failures.length}. First failure row ${first.index}: ${esc(first.error)}</div>`;
        }
    }

    if (success > 0 && failures.length === 0) {
        toast(`Imported ${success} expense${success === 1 ? '' : 's'}.`, 'success');
        navigate('#/expenses');
        return;
    }
    if (success > 0) {
        toast(`Imported ${success} expense${success === 1 ? '' : 's'} with ${failures.length} failure${failures.length === 1 ? '' : 's'}.`, 'info');
    } else {
        toast('No expenses were imported.', 'error');
    }
    if (submitBtn) submitBtn.disabled = false;
}

async function createImportedManualExpense(expenseInput) {
    const _n = new Date();
    const _localNow = new Date(_n - _n.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    const transactionDatetime = _normalizeImportDateTimeForApi(expenseInput.transactionDatetime) || `${_localNow}:00`;

    const expense = {
        transactionDatetime,
        amount: Number(expenseInput.amount),
        currency: String(expenseInput.currency || '').trim().toUpperCase(),
        category: expenseInput.category || '',
        receiptNumber: expenseInput.receiptNumber || '',
        tags: Array.isArray(expenseInput.tags) ? expenseInput.tags : [],
        notes: expenseInput.notes || ''
    };

    const saved = await api('/api/expenses/manual/import', { method: 'POST', body: expense });
    if (!saved || !saved.id || !saved.urlId) {
        throw new Error(saved?.error || 'Failed to create expense');
    }

    for (const item of expenseInput.items || []) {
        await api(`/api/expenses/${saved.urlId}/items`, { method: 'POST', body: item });
    }
    if (expenseInput.store) {
        await api(`/api/expenses/${saved.urlId}/store`, { method: 'PUT', body: expenseInput.store });
    }
}

function _readNewExpenseImportFile(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Could not read the selected file.'));
        reader.readAsText(file);
    });
}

function parseNewExpenseImportData(text, fileName = '') {
    const source = String(text || '').trim();
    if (!source) throw new Error('Import file is empty.');

    const isJson = fileName.toLowerCase().endsWith('.json') || source.startsWith('{') || source.startsWith('[');
    if (isJson) return _parseNewExpenseImportJson(source);
    return _parseNewExpenseImportCsv(source);
}

const NEW_EXPENSE_IMPORT_ALLOWED_CSV_HEADERS = new Set([
    'amount', 'currency', 'transaction_datetime', 'category', 'receipt_number',
    'notes', 'tags', 'items', 'store_name', 'store_address', 'store_city', 'store_country',
    'store_postal_code', 'store_phone', 'store_website'
]);

const NEW_EXPENSE_IMPORT_ALLOWED_JSON_ROOT_KEYS = new Set([
    'amount', 'total', 'currency', 'curr',
    'transactiondatetime', 'transaction_datetime', 'datetime', 'date',
    'category', 'receiptnumber', 'receipt_number',
    'notes', 'note', 'tags', 'tag',
    'items', 'expenseitems', 'expense_items',
    'store',
    'storename', 'store_name', 'storeaddress', 'store_address', 'storecity', 'store_city',
    'storecountry', 'store_country', 'storepostalcode', 'store_postal_code',
    'storephonenumber', 'store_phone', 'storewebsite', 'store_website'
]);

const NEW_EXPENSE_IMPORT_ALLOWED_JSON_STORE_KEYS = new Set([
    'name', 'address', 'city', 'country', 'postalcode', 'postal_code',
    'phonenumber', 'phone_number', 'website'
]);

function _normalizeImportKey(key) {
    return String(key || '').toLowerCase().replace(/[^a-z0-9_]/g, '');
}

function _normalizeImportFlatKey(key) {
    return String(key || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function _validateCsvImportHeaders(headers) {
    const invalid = headers
        .map(h => String(h || '').trim())
        .filter(Boolean)
        .filter(h => !NEW_EXPENSE_IMPORT_ALLOWED_CSV_HEADERS.has(_normalizeImportKey(h)));
    if (invalid.length) {
        throw new Error(`Unsupported CSV column(s): ${invalid.join(', ')}`);
    }
}

function _validateJsonImportAttributes(record) {
    const invalidRootKeys = Object.keys(record || {}).filter(key => {
        return !NEW_EXPENSE_IMPORT_ALLOWED_JSON_ROOT_KEYS.has(_normalizeImportFlatKey(key));
    });
    if (invalidRootKeys.length) {
        throw new Error(`Unsupported JSON attribute(s): ${invalidRootKeys.join(', ')}`);
    }

    if (record?.store && typeof record.store === 'object' && !Array.isArray(record.store)) {
        const invalidStoreKeys = Object.keys(record.store).filter(key => {
            return !NEW_EXPENSE_IMPORT_ALLOWED_JSON_STORE_KEYS.has(_normalizeImportFlatKey(key));
        });
        if (invalidStoreKeys.length) {
            throw new Error(`Unsupported JSON store attribute(s): ${invalidStoreKeys.join(', ')}`);
        }
    }
}

function _parseNewExpenseImportJson(text) {
    let parsed;
    try {
        parsed = JSON.parse(text);
    } catch (e) {
        throw new Error('Invalid JSON format.');
    }

    let records = [];
    if (Array.isArray(parsed)) records = parsed;
    else if (parsed && Array.isArray(parsed.expenses)) records = parsed.expenses;
    else if (parsed && typeof parsed === 'object') records = [parsed];

    const candidates = records.filter(r => r && typeof r === 'object');
    if (candidates.length === 0) throw new Error('JSON file must contain an expense object or an array of expense objects.');

    const expenses = candidates.map((record, idx) => {
        _validateJsonImportAttributes(record);
        try {
            return _normalizeImportedExpense(record);
        } catch (e) {
            throw new Error(`Invalid JSON record #${idx + 1}: ${e?.message || 'Invalid expense data.'}`);
        }
    });

    return {
        expenses,
        recordCount: expenses.length
    };
}

function _parseNewExpenseImportCsv(text) {
    const rows = _parseCsvRows(text);
    if (rows.length < 2) throw new Error('CSV file must include a header row and at least one data row.');

    const headers = rows[0].map(h => String(h || '').trim());
    if (headers.length === 0) throw new Error('CSV header row is empty.');
    _validateCsvImportHeaders(headers);

    const records = rows.slice(1)
        .map(row => {
            const obj = {};
            headers.forEach((header, idx) => {
                if (header) obj[header] = row[idx] == null ? '' : String(row[idx]).trim();
            });
            return obj;
        })
        .filter(record => Object.values(record).some(v => String(v || '').trim() !== ''));

    if (records.length === 0) throw new Error('CSV file has no importable data rows.');

    const expenses = records.map((record, idx) => {
        try {
            return _normalizeImportedExpense(record);
        } catch (e) {
            throw new Error(`Invalid CSV row #${idx + 2}: ${e?.message || 'Invalid expense data.'}`);
        }
    });

    return { expenses, recordCount: expenses.length };
}

function _parseCsvRows(text) {
    const rows = [];
    let row = [];
    let cell = '';
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (ch === '"') {
            if (inQuotes && text[i + 1] === '"') {
                cell += '"';
                i++;
            } else {
                inQuotes = !inQuotes;
            }
        } else if (ch === ',' && !inQuotes) {
            row.push(cell);
            cell = '';
        } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
            if (ch === '\r' && text[i + 1] === '\n') i++;
            row.push(cell);
            if (row.some(v => String(v || '').trim() !== '')) rows.push(row);
            row = [];
            cell = '';
        } else {
            cell += ch;
        }
    }

    row.push(cell);
    if (row.some(v => String(v || '').trim() !== '')) rows.push(row);
    return rows;
}

function _normalizeImportedExpense(raw) {
    const flat = {};
    Object.entries(raw || {}).forEach(([key, value]) => {
        flat[_normalizeImportFlatKey(key)] = value;
    });

    const pick = (...keys) => {
        for (const key of keys) {
            const normalized = _normalizeImportFlatKey(key);
            if (Object.prototype.hasOwnProperty.call(flat, normalized)) return flat[normalized];
        }
        return null;
    };

    const parseNumber = value => {
        if (value == null || value === '') return null;
        const parsed = Number(String(value).replace(/,/g, '.'));
        return Number.isFinite(parsed) ? parsed : null;
    };

    const amount = parseNumber(pick('amount', 'total'));
    const currency = String(pick('currency', 'curr') || '').trim().toUpperCase();
    if (amount == null || amount < 0) throw new Error('Import requires a valid non-negative amount.');
    if (!currency) throw new Error('Import requires a currency value.');

    const nestedStore = raw?.store && typeof raw.store === 'object' ? raw.store : {};
    const store = {
        name: String(pick('store_name', 'storename') || nestedStore.name || '').trim(),
        address: String(pick('store_address', 'storeaddress') || nestedStore.address || '').trim(),
        city: String(pick('store_city', 'storecity') || nestedStore.city || '').trim(),
        country: String(pick('store_country', 'storecountry') || nestedStore.country || '').trim().toUpperCase(),
        postalCode: String(pick('store_postal_code', 'storepostalcode') || nestedStore.postalCode || '').trim(),
        phoneNumber: String(pick('store_phone', 'storephonenumber') || nestedStore.phoneNumber || '').trim(),
        website: String(pick('store_website', 'storewebsite') || nestedStore.website || '').trim()
    };

    const tags = _parseImportedTags(pick('tags', 'tag') ?? raw?.tags);
    const items = _parseImportedItems(pick('items', 'expense_items', 'expenseitems') ?? raw?.items);

    return {
        transactionDatetime: String(pick('transaction_datetime', 'transactiondatetime', 'datetime', 'date') || raw?.transactionDatetime || '').trim(),
        amount,
        currency,
        category: String(pick('category') || raw?.category || '').trim(),
        receiptNumber: String(pick('receipt_number', 'receiptnumber') || raw?.receiptNumber || '').trim(),
        notes: String(pick('notes', 'note') || raw?.notes || '').trim(),
        tags,
        items,
        store: Object.values(store).some(Boolean) ? store : null
    };
}

function _parseImportedTags(value) {
    if (Array.isArray(value)) return value.map(v => String(v || '').trim()).filter(Boolean);
    const raw = String(value || '').trim();
    if (!raw) return [];
    return raw.split(/[|,]/).map(v => v.trim()).filter(Boolean);
}

function _parseImportedItems(value) {
    const parseNumber = (input, fallback) => {
        const n = Number(input);
        return Number.isFinite(n) ? n : fallback;
    };

    const normalizeItem = item => {
        const name = String(item?.itemName ?? item?.name ?? '').trim();
        if (!name) return null;
        const quantity = parseNumber(item?.quantity, 1);
        const unitPrice = parseNumber(item?.unitPrice ?? item?.price, 0);
        const adjustment = item?.adjustment == null || item?.adjustment === '' ? null : parseNumber(item.adjustment, 0);
        const totalPrice = Number((quantity * unitPrice + (adjustment || 0)).toFixed(2));
        return { itemName: name, quantity, unitPrice, adjustment, totalPrice };
    };

    if (Array.isArray(value)) return value.map(normalizeItem).filter(Boolean);

    const raw = String(value || '').trim();
    if (!raw) return [];

    return raw
        .split('|')
        .map(part => part.trim())
        .filter(Boolean)
        .map(part => {
            const segments = part.split(':').map(s => s.trim());
            if (segments.length < 3) return null;
            return normalizeItem({
                itemName: segments[0],
                quantity: segments[1],
                unitPrice: segments[2],
                adjustment: segments.length > 3 ? segments[3] : null
            });
        })
        .filter(Boolean);
}

function _normalizeImportDateTimeForApi(value) {
    if (!value) return '';
    const raw = String(value).trim().replace(' ', 'T');
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(raw)) return raw;
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(raw)) return `${raw}:00`;

    const parsed = new Date(raw);
    if (Number.isNaN(parsed.getTime())) return '';
    const pad = n => String(n).padStart(2, '0');
    return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}T${pad(parsed.getHours())}:${pad(parsed.getMinutes())}:00`;
}

function toggleNewExpenseDetails() {
    const section = document.getElementById('newExpenseDetails');
    const icon = document.getElementById('expandIcon');
    const label = document.getElementById('expandLabel');
    if (section.style.display === 'none') {
        section.style.display = 'block';
        icon.className = 'fa-solid fa-chevron-up';
        label.textContent = 'Less details';
    } else {
        section.style.display = 'none';
        icon.className = 'fa-solid fa-chevron-down';
        label.textContent = 'More details';
    }
}

function switchTab(tab, el) {
    const root = el ? el.closest('.tabs')?.parentElement : document;
    const tabs = root ? root.querySelectorAll('.tab') : document.querySelectorAll('.tab');
    const contents = root ? root.querySelectorAll('.tab-content') : document.querySelectorAll('.tab-content');
    tabs.forEach(t => t.classList.toggle('active', t.getAttribute('data-tab') === tab));
    contents.forEach(tc => tc.classList.toggle('active', tc.id === 'tab-' + tab));
}

const RECEIPT_MAX_FILES = 20;
let _pendingReceiptFiles = [];

function getCurrentOcrLine() {
    return currentAiStatus?.ocr || null;
}

function isOcrBlocked() {
    return !!currentAiStatus && !currentAiStatus.ocrAllowed;
}

function triggerReceiptFilePicker() {
    if (isOcrBlocked()) {
        applyOcrQuotaState();
        toast('Your monthly OCR quota has been reached.', 'error');
        return;
    }
    document.getElementById('receiptFile')?.click();
}

function applyOcrQuotaState() {
    const banner = document.getElementById('ocrQuotaBanner');
    const uploadZone = document.getElementById('uploadZone');
    const fileInput = document.getElementById('receiptFile');
    const cameraBtn = document.getElementById('desktopCameraBtn');
    const ocr = getCurrentOcrLine();
    const blocked = isOcrBlocked();

    if (banner) {
        if (blocked) {
            banner.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i> Your monthly OCR quota has been reached. Receipt scanning is temporarily unavailable until next month.`;
            banner.style.display = 'flex';
            banner.classList.add('quota-exceeded');
        } else if (ocr) {
            banner.innerHTML = `<i class="fa-solid fa-sparkles"></i> OCR usage this month: <strong>${ocr.usageCount} / ${ocr.quota}</strong> &middot; Remaining scans: <strong>${ocr.remaining}</strong>`;
            banner.style.display = 'flex';
            banner.classList.remove('quota-exceeded');
        } else {
            banner.style.display = 'none';
            banner.innerHTML = '';
            banner.classList.remove('quota-exceeded');
        }
    }

    if (uploadZone) uploadZone.classList.toggle('disabled', blocked);
    if (fileInput) fileInput.disabled = blocked;
    if (cameraBtn) cameraBtn.disabled = blocked;
    if (blocked) closeDesktopCamera();

    const submitBtn = document.getElementById('receiptBatchSubmitBtn');
    if (submitBtn && ocr) {
        submitBtn.disabled = blocked || _pendingReceiptFiles.length > ocr.remaining;
    }
}

function handleReceiptFiles(fileList) {
    if (isOcrBlocked()) {
        applyOcrQuotaState();
        toast('Your monthly OCR quota has been reached.', 'error');
        return;
    }
    const files = Array.from(fileList).filter(f => {
        const ext = f.name.split('.').pop().toLowerCase();
        return ['jpg','jpeg','png','gif','webp','pdf'].includes(ext) || f.type.startsWith('image/');
    });
    if (files.length === 0) { toast('No supported files selected', 'error'); return; }

    // Append to pending (dedupe by name+size)
    for (const f of files) {
        if (_pendingReceiptFiles.length >= RECEIPT_MAX_FILES) {
            toast(`Maximum ${RECEIPT_MAX_FILES} files allowed`, 'error');
            break;
        }
        const exists = _pendingReceiptFiles.some(p => p.name === f.name && p.size === f.size);
        if (!exists) _pendingReceiptFiles.push(f);
    }
    const remaining = getCurrentOcrLine()?.remaining;
    if (typeof remaining === 'number' && _pendingReceiptFiles.length > remaining) {
        toast(`You only have ${remaining} OCR scan${remaining === 1 ? '' : 's'} remaining this month.`, 'info');
    }
    renderReceiptFileList();
}

function renderReceiptFileList() {
    const listEl = document.getElementById('receiptFileList');
    if (!listEl) return;
    if (_pendingReceiptFiles.length === 0) {
        listEl.style.display = 'none';
        listEl.innerHTML = '';
        return;
    }
    listEl.style.display = 'block';
    const formatSize = (bytes) => bytes < 1024 * 1024 ? (bytes / 1024).toFixed(0) + ' KB' : (bytes / (1024 * 1024)).toFixed(1) + ' MB';
    const remaining = getCurrentOcrLine()?.remaining;
    const overRemaining = typeof remaining === 'number' && _pendingReceiptFiles.length > remaining;
    listEl.innerHTML = `
        <div class="receipt-file-list-header">
            <span><strong>${_pendingReceiptFiles.length}</strong> file${_pendingReceiptFiles.length > 1 ? 's' : ''} selected</span>
            <button class="btn btn-outline btn-sm" onclick="triggerReceiptFilePicker()"><i class="fa-solid fa-plus"></i> Add more</button>
        </div>
        <div class="receipt-file-items">
            ${_pendingReceiptFiles.map((f, i) => {
                const ext = f.name.split('.').pop().toLowerCase();
                const icon = ext === 'pdf' ? 'fa-file-pdf' : 'fa-image';
                return `<div class="receipt-file-item">
                    <i class="fa-solid ${icon}"></i>
                    <span class="receipt-file-name">${esc(f.name)}</span>
                    <span class="receipt-file-size">${formatSize(f.size)}</span>
                    <button class="btn btn-outline btn-sm btn-icon" onclick="removeReceiptFile(${i})"><i class="fa-solid fa-xmark"></i></button>
                </div>`;
            }).join('')}
        </div>
        ${overRemaining ? `<div class="receipt-file-warning"><i class="fa-solid fa-circle-info"></i> You selected ${_pendingReceiptFiles.length} files but only ${remaining} OCR scan${remaining === 1 ? '' : 's'} remain this month.</div>` : ''}
        <div class="receipt-file-actions">
            <button class="btn btn-primary" id="receiptBatchSubmitBtn" onclick="submitReceiptBatch()" ${isOcrBlocked() || overRemaining ? 'disabled' : ''}><i class="fa-solid fa-upload"></i> Submit ${_pendingReceiptFiles.length} receipt${_pendingReceiptFiles.length > 1 ? 's' : ''}</button>
            <button class="btn btn-outline" onclick="cancelReceiptBatch()"><i class="fa-solid fa-xmark"></i> Cancel</button>
        </div>`;
    applyOcrQuotaState();
}

function removeReceiptFile(index) {
    _pendingReceiptFiles.splice(index, 1);
    renderReceiptFileList();
}

function cancelReceiptBatch() {
    _pendingReceiptFiles = [];
    renderReceiptFileList();
    document.getElementById('receiptFile').value = '';
}

async function submitReceiptBatch() {
    if (_pendingReceiptFiles.length === 0) return;
    if (isOcrBlocked()) {
        applyOcrQuotaState();
        toast('Your monthly OCR quota has been reached.', 'error');
        return;
    }

    const remaining = getCurrentOcrLine()?.remaining;
    if (typeof remaining === 'number' && _pendingReceiptFiles.length > remaining) {
        toast(`Only ${remaining} OCR scan${remaining === 1 ? '' : 's'} remain this month.`, 'error');
        renderReceiptFileList();
        return;
    }

    const statusEl = document.getElementById('uploadStatus');
    statusEl.style.display = 'block';
    statusEl.innerHTML = `<div class="badge badge-processing"><i class="fa-solid fa-spinner fa-spin"></i> Uploading ${_pendingReceiptFiles.length} receipt${_pendingReceiptFiles.length > 1 ? 's' : ''}...</div>`;

    const listEl = document.getElementById('receiptFileList');
    if (listEl) listEl.style.display = 'none';

    if (_pendingReceiptFiles.length === 1) {
        // Single file: immediate single endpoint
        const fd = new FormData();
        fd.append('file', _pendingReceiptFiles[0]);
        const result = await api('/api/expenses/scan', { method: 'POST', body: fd });
        if (result && result.id) {
            _pendingReceiptFiles = [];
            await loadAiStatus(true);
            toast('Receipt uploaded! Processing...', 'info');
            navigate('#/expenses/' + result.urlId);
        } else if (result?.code === 'AI_OCR_QUOTA_EXCEEDED') {
            statusEl.innerHTML = `<div class="badge badge-failed"><i class="fa-solid fa-triangle-exclamation"></i> ${esc(result.error || 'OCR quota exceeded')}</div>`;
            await loadAiStatus(true);
            applyOcrQuotaState();
            renderReceiptFileList();
            toast(result.error || 'Your monthly OCR quota has been reached.', 'error');
        } else {
            _pendingReceiptFiles = [];
            statusEl.innerHTML = '<div class="badge badge-failed"><i class="fa-solid fa-xmark"></i> Upload failed</div>';
            toast('Upload failed', 'error');
        }
    } else {
        // Multiple files: always use batch endpoint; server decides queued vs immediate via config
        const fd = new FormData();
        for (const f of _pendingReceiptFiles) fd.append('files', f);
        const results = await api('/api/expenses/scan/batch', { method: 'POST', body: fd });
        if (results && Array.isArray(results) && results.length > 0) {
            _pendingReceiptFiles = [];
            await loadAiStatus(true);
            toast(`${results.length} receipts uploaded! Processing...`, 'info');
            navigate('#/expenses');
        } else if (results?.code === 'AI_OCR_QUOTA_EXCEEDED') {
            statusEl.innerHTML = `<div class="badge badge-failed"><i class="fa-solid fa-triangle-exclamation"></i> ${esc(results.error || 'OCR quota exceeded')}</div>`;
            await loadAiStatus(true);
            applyOcrQuotaState();
            renderReceiptFileList();
            toast(results.error || 'Your monthly OCR quota has been reached.', 'error');
        } else {
            _pendingReceiptFiles = [];
            statusEl.innerHTML = '<div class="badge badge-failed"><i class="fa-solid fa-xmark"></i> Upload failed</div>';
            toast('Upload failed', 'error');
        }
    }
}

// Desktop camera for new expense page
let desktopCameraStream = null;

async function openDesktopCamera() {
    if (isOcrBlocked()) {
        applyOcrQuotaState();
        toast('Your monthly OCR quota has been reached.', 'error');
        return;
    }
    try {
        const video = document.getElementById('desktopCameraPreview');
        const container = document.getElementById('desktopCameraContainer');

        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            toast('Camera requires HTTPS or localhost', 'error');
            return;
        }

        try {
            desktopCameraStream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }
            });
        } catch (envErr) {
            desktopCameraStream = await navigator.mediaDevices.getUserMedia({ video: true });
        }

        video.srcObject = desktopCameraStream;
        await video.play();
        container.style.display = 'block';
        document.getElementById('desktopCameraBtn').style.display = 'none';

        // Hide drag & drop area and "or" divider, reduce padding for mobile
        const uploadZone = document.getElementById('uploadZone');
        if (uploadZone) uploadZone.style.display = 'none';
        const orDivider = uploadZone?.nextElementSibling;
        if (orDivider) orDivider.style.display = 'none';
        const scanCard = container.closest('.card');
        if (scanCard && isMobile()) {
            scanCard.style.padding = '0';
            scanCard.style.boxShadow = 'none';
            scanCard.style.background = 'transparent';
            // Also reduce padding on parent wrappers
            const tabContent = scanCard.closest('.tab-content');
            if (tabContent) tabContent.style.padding = '0';
            // Hide the heading and tabs bar
            const parentContainer = scanCard.closest('#mobileNewExpenseContent') || scanCard.closest('.container');
            if (parentContainer) {
                parentContainer.style.padding = '0';
                const h2 = parentContainer.querySelector('h2');
                if (h2) h2.style.display = 'none';
                const tabs = parentContainer.querySelector('.tabs');
                if (tabs) tabs.style.display = 'none';
            }
        }

        // On mobile, constrain the camera container so buttons are always visible
        if (isMobile()) {
            container.style.height = '80dvh';
            video.style.height = '100%';
            video.style.objectFit = 'cover';
        }
    } catch (err) {
        let msg = 'Camera access denied or not available';
        if (err.name === 'NotAllowedError') msg = 'Camera permission denied. Allow access in browser settings.';
        else if (err.name === 'NotFoundError') msg = 'No camera found on this device.';
        toast(msg, 'error');
    }
}

function closeDesktopCamera() {
    if (desktopCameraStream) {
        desktopCameraStream.getTracks().forEach(t => t.stop());
        desktopCameraStream = null;
    }
    const container = document.getElementById('desktopCameraContainer');
    if (container) {
        container.style.height = '';
        const video = document.getElementById('desktopCameraPreview');
        if (video) { video.style.height = ''; video.style.objectFit = ''; }
        const scanCard = container.closest('.card');
        if (scanCard) {
            scanCard.style.padding = '';
            scanCard.style.boxShadow = '';
            scanCard.style.background = '';
        }
        const parentContainer = container.closest('#mobileNewExpenseContent') || container.closest('.container');
        if (parentContainer) {
            parentContainer.style.padding = '';
            const h2 = parentContainer.querySelector('h2');
            if (h2) h2.style.display = '';
            const tabs = parentContainer.querySelector('.tabs');
            if (tabs) tabs.style.display = '';
        }
        container.style.display = 'none';
    }
    const btn = document.getElementById('desktopCameraBtn');
    if (btn) btn.style.display = '';
    const uploadZone = document.getElementById('uploadZone');
    if (uploadZone) uploadZone.style.display = '';
    const orDivider = uploadZone?.nextElementSibling;
    if (orDivider && orDivider.tagName === 'DIV') orDivider.style.display = '';
}

async function desktopCapturePhoto() {
    const video = document.getElementById('desktopCameraPreview');
    const canvas = document.getElementById('desktopCameraCanvas');
    const scale = 0.75; // 1/4 total size (0.5 × 0.5)
    canvas.width = video.videoWidth * scale;
    canvas.height = video.videoHeight * scale;
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.95);
    const overlay = document.createElement('div');
    overlay.className = 'capture-overlay';
    overlay.id = 'captureOverlay';
    overlay.innerHTML = `
        <div class="capture-preview-container">
            <img src="${dataUrl}" class="capture-preview-img" alt="Captured photo">
            <p class="capture-prompt">Use this photo?</p>
            <div class="capture-actions">
                <button class="btn btn-secondary" onclick="captureRetry()"><i class="fa-solid fa-rotate"></i> Retry</button>
                <button class="btn btn-primary" onclick="captureSubmit()"><i class="fa-solid fa-check"></i> Submit</button>
                <button class="btn btn-outline" onclick="captureCancel()"><i class="fa-solid fa-xmark"></i> Cancel</button>
            </div>
        </div>`;
    document.body.appendChild(overlay);
}

function captureRetry() {
    const overlay = document.getElementById('captureOverlay');
    if (overlay) overlay.remove();
}

function captureSubmit() {
    const overlay = document.getElementById('captureOverlay');
    if (overlay) overlay.remove();
    const canvas = document.getElementById('desktopCameraCanvas');
    closeDesktopCamera();

    canvas.toBlob(async (blob) => {
        if (!blob) { toast('Failed to capture photo', 'error'); return; }
        const statusEl = document.getElementById('uploadStatus');
        statusEl.style.display = 'block';
        statusEl.innerHTML = '<div class="badge badge-processing"><i class="fa-solid fa-spinner fa-spin"></i> Uploading captured image...</div>';
        const fd = new FormData();
        fd.append('file', blob, 'receipt_' + Date.now() + '.jpg');
        const result = await api('/api/expenses/scan', { method: 'POST', body: fd });
        if (result && result.id) {
            await loadAiStatus(true);
            toast('Photo captured & uploaded! Processing...', 'info');
            navigate('#/expenses/' + result.urlId);
        } else if (result?.code === 'AI_OCR_QUOTA_EXCEEDED') {
            statusEl.innerHTML = `<div class="badge badge-failed"><i class="fa-solid fa-triangle-exclamation"></i> ${esc(result.error || 'OCR quota exceeded')}</div>`;
            await loadAiStatus(true);
            applyOcrQuotaState();
            toast(result.error || 'Your monthly OCR quota has been reached.', 'error');
        } else {
            statusEl.innerHTML = '<div class="badge badge-failed"><i class="fa-solid fa-xmark"></i> Upload failed</div>';
            toast('Upload failed', 'error');
        }
    }, 'image/jpeg', 0.9);
}

function captureCancel() {
    const overlay = document.getElementById('captureOverlay');
    if (overlay) overlay.remove();
    closeDesktopCamera();
}

// ============================================
// NEW EXPENSE - INLINE ITEMS
// ============================================
function addNewExpenseItem() {
    const overlay = document.createElement('div');
    overlay.className = 'item-dialog-overlay';
    overlay.id = 'newItemDialogOverlay';
    overlay.innerHTML = `
        <div class="item-dialog">
            <h3 class="item-dialog-title">Add Item</h3>
            <div class="item-dialog-body">
            <div class="form-group">
                <label>Item Name</label>
                <input type="text" class="form-control" id="newDlgItemName" maxlength="100" placeholder="Item name">
            </div>
            <div class="form-row" style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:0.75rem;">
                <div class="form-group">
                    <label>Quantity</label>
                    <input type="number" step="0.01" min="0" max="9999" class="form-control" id="newDlgItemQty" value="1">
                </div>
                <div class="form-group" style="flex:2;">
                    <label>Unit Price</label>
                    <input type="number" step="0.01" min="0" max="9999999999" class="form-control" id="newDlgItemPrice" placeholder="0.00">
                </div>
                <div class="form-group" style="flex:2;">
                    <label>Adjustment</label>
                    <input type="number" step="0.01" max="9999999999" class="form-control" id="newDlgItemAdjustment" placeholder="0.00">
                </div>
            </div>
            </div>
            <div class="item-dialog-actions">
                <button class="btn btn-primary btn-sm" onclick="saveNewExpenseItem()">
                    <i class="fa-solid fa-plus"></i> Add
                </button>
                <button class="btn btn-outline btn-sm" onclick="document.getElementById('newItemDialogOverlay').remove()">
                    <i class="fa-solid fa-xmark"></i> Cancel
                </button>
            </div>
        </div>`;
    document.body.appendChild(overlay);
    document.getElementById('newDlgItemName').focus();
    _registerEscHandler('newItemDialogOverlay', () => document.getElementById('newItemDialogOverlay')?.remove());
}

function editNewExpenseItem(index) {
    const item = window._newExpenseItems[index];
    if (!item) return;
    const overlay = document.createElement('div');
    overlay.className = 'item-dialog-overlay';
    overlay.id = 'newItemDialogOverlay';
    overlay.innerHTML = `
        <div class="item-dialog">
            <h3 class="item-dialog-title">Edit Item</h3>
            <div class="item-dialog-body">
            <div class="form-group">
                <label>Item Name</label>
                <input type="text" class="form-control" id="newDlgItemName" maxlength="100" value="${esc(item.itemName)}">
            </div>
            <div class="form-row" style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:0.75rem;">
                <div class="form-group">
                    <label>Quantity</label>
                    <input type="number" step="0.01" min="0" max="9999" class="form-control" id="newDlgItemQty" value="${item.quantity}">
                </div>
                <div class="form-group">
                    <label>Unit Price</label>
                    <input type="number" step="0.01" min="0" max="9999999999" class="form-control" id="newDlgItemPrice" value="${item.unitPrice}">
                </div>
                <div class="form-group">
                    <label>Adjustment <span style="font-size:0.7rem; color:var(--text-light)">±</span></label>
                    <input type="number" step="0.01" max="9999999999" class="form-control" id="newDlgItemAdjustment" value="${item.adjustment || ''}" placeholder="0.00">
                </div>
            </div>
            </div>
            <div class="item-dialog-actions">
                <button class="btn btn-primary btn-sm" onclick="updateNewExpenseItem(${index})">
                    <i class="fa-solid fa-save"></i> Save
                </button>
                <button class="btn btn-danger btn-sm" onclick="removeNewExpenseItem(${index})">
                    <i class="fa-solid fa-trash"></i> Delete
                </button>
                <button class="btn btn-outline btn-sm" onclick="document.getElementById('newItemDialogOverlay').remove()">
                    <i class="fa-solid fa-xmark"></i> Cancel
                </button>
            </div>
        </div>`;
    document.body.appendChild(overlay);
    document.getElementById('newDlgItemName').focus();
    _registerEscHandler('newItemDialogOverlay', () => document.getElementById('newItemDialogOverlay')?.remove());
}

function saveNewExpenseItem() {
    const name = document.getElementById('newDlgItemName').value.trim();
    const qty = parseFloat(document.getElementById('newDlgItemQty').value) || 1;
    const price = parseFloat(document.getElementById('newDlgItemPrice').value) || 0;
    const adjVal = document.getElementById('newDlgItemAdjustment').value;
    if (!name) { toast('Item name is required', 'error'); return; }
    const adjustment = adjVal !== '' ? parseFloat(adjVal) : null;
    const totalPrice = parseFloat((qty * price + (adjustment || 0)).toFixed(2));
    window._newExpenseItems.push({ itemName: name, quantity: qty, unitPrice: price, adjustment, totalPrice });
    document.getElementById('newItemDialogOverlay')?.remove();
    renderNewExpenseItems();
}

function updateNewExpenseItem(index) {
    const name = document.getElementById('newDlgItemName').value.trim();
    const qty = parseFloat(document.getElementById('newDlgItemQty').value) || 1;
    const price = parseFloat(document.getElementById('newDlgItemPrice').value) || 0;
    const adjVal = document.getElementById('newDlgItemAdjustment').value;
    if (!name) { toast('Item name is required', 'error'); return; }
    const adjustment = adjVal !== '' ? parseFloat(adjVal) : null;
    const totalPrice = parseFloat((qty * price + (adjustment || 0)).toFixed(2));
    window._newExpenseItems[index] = { itemName: name, quantity: qty, unitPrice: price, adjustment, totalPrice };
    document.getElementById('newItemDialogOverlay')?.remove();
    renderNewExpenseItems();
}

function removeNewExpenseItem(index) {
    window._newExpenseItems.splice(index, 1);
    document.getElementById('newItemDialogOverlay')?.remove();
    renderNewExpenseItems();
}

function renderNewExpenseItems() {
    const container = document.getElementById('mItemsList');
    if (!container) return;
    if (window._newExpenseItems.length === 0) {
        container.innerHTML = '';
        return;
    }
    container.innerHTML = window._newExpenseItems.map((item, i) => {
        const total = item.totalPrice != null ? Number(item.totalPrice).toFixed(2) : (item.quantity * item.unitPrice).toFixed(2);
        const qtyStr = formatQty(item.quantity);
        const adj = item.adjustment != null && item.adjustment !== 0 ? Number(item.adjustment) : null;
        const adjStr = adj != null ? (adj > 0 ? ` +${adj.toFixed(2)}` : ` ${adj.toFixed(2)}`) : '';
        return `<div class="new-expense-item-row" onclick="editNewExpenseItem(${i})">
            <span class="new-expense-item-name">${esc(item.itemName)}</span>
            <span class="new-expense-item-detail">${qtyStr} × ${item.unitPrice.toFixed(2)}${adjStr} = ${total}</span>
        </div>`;
    }).join('');

    // Auto-compute Amount from item totals
    const itemsTotal = window._newExpenseItems.reduce((sum, item) => {
        const total = item.totalPrice != null ? Number(item.totalPrice) : item.quantity * item.unitPrice + (item.adjustment || 0);
        return sum + total;
    }, 0);
    const amountField = document.getElementById('mAmount');
    if (amountField) amountField.value = itemsTotal.toFixed(2);
}

// ============================================
// NEW EXPENSE - STORE DIALOG (reuses Change Store pattern)
// ============================================
function openNewExpenseStoreDialog() {
    window._expenseIsOwner = true; // allow editing
    const store = window._newExpenseStore || {};

    const overlay = document.createElement('div');
    overlay.className = 'item-dialog-overlay';
    overlay.id = 'changeStoreOverlay';

    overlay.innerHTML = `
        <div class="change-store-dialog" id="changeStoreDialog">
            <div class="change-store-header" style="padding-top:1.5rem; padding-left:1.5rem; padding-right:1.5rem; flex-shrink:0;">
                <h3 class="item-dialog-title" style="margin-bottom:0"><i class="fa-solid fa-store"></i> Set Store</h3>
                <button class="btn btn-outline btn-sm" onclick="closeNewExpenseStoreDialog()"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <div class="change-store-dialog-body">
            <div class="form-group" style="position:relative; margin-top:0.75rem;">
                <label>Search your stores or an address</label>
                <input type="text" class="form-control" id="nominatimSearch" placeholder="e.g. Starbucks or Rivergate Vienna" oninput="debounceNominatim()" autocomplete="off">
                <div class="nominatim-results" id="nominatimResults" style="display:none;"></div>
            </div>
            <p style="font-size:0.78rem; color:var(--text-light); margin-bottom:0.75rem;"><i class="fa-solid fa-circle-info"></i> Pick an existing store or search to auto-fill fields.</p>
            <div class="form-group">
                <label>Name</label>
                <input type="text" class="form-control" id="csName" maxlength="100" value="${esc(store.name || '')}">
            </div>
            <div class="form-group">
                <label>Address</label>
                <input type="text" class="form-control" id="csAddress" maxlength="200" value="${esc(store.address || '')}">
            </div>
            <div class="form-row-inline">
                <div class="form-group">
                    <label>City</label>
                    <input type="text" class="form-control" id="csCity" maxlength="100" value="${esc(store.city || '')}">
                </div>
                <div class="form-group">
                    <label>Country Code</label>
                    <input type="text" class="form-control" id="csCountry" maxlength="2" value="${esc(store.country || '')}" placeholder="e.g. AT">
                </div>
            </div>
            <div class="form-row-inline">
                <div class="form-group">
                    <label>Postal Code</label>
                    <input type="text" class="form-control" id="csPostal" maxlength="20" value="${esc(store.postalCode || '')}">
                </div>
                <div class="form-group">
                    <label>Phone</label>
                    <input type="text" class="form-control" id="csPhone" maxlength="30" value="${esc(store.phoneNumber || '')}">
                </div>
            </div>
            <div class="form-group">
                <label>Website</label>
                <input type="text" class="form-control" id="csWebsite" value="${esc(store.website || '')}">
            </div>
            <div class="form-group">
                <label>Location <span style="font-weight:normal; color:var(--text-light); font-size:0.8rem;">(drag pin to adjust)</span></label>
                <div id="changeStoreMap" style="height:220px; border-radius:var(--radius); border:1px solid var(--border-color);"></div>
            </div>
            <input type="hidden" id="csLat" value="${store.latitude || ''}">
            <input type="hidden" id="csLng" value="${store.longitude || ''}">
            </div>
            <div class="item-dialog-actions">
                <button class="btn btn-primary" onclick="saveNewExpenseStore()">
                    <i class="fa-solid fa-save"></i> Save
                </button>
                ${window._newExpenseStore ? `<button class="btn btn-danger" onclick="clearNewExpenseStore()">
                    <i class="fa-solid fa-trash"></i> Remove
                </button>` : ''}
                <button class="btn btn-outline" onclick="closeNewExpenseStoreDialog()">
                    <i class="fa-solid fa-xmark"></i> Cancel
                </button>
            </div>
        </div>`;

    document.body.appendChild(overlay);
    document.getElementById('nominatimSearch').focus();
    window._nominatimPlaceId = null;
    window._nominatimSnapshot = null;
    _registerEscHandler('changeStoreOverlay', closeNewExpenseStoreDialog);
    setTimeout(() => initChangeStoreMap(store), 200);
}

function saveNewExpenseStore() {
    let sourceId = null;
    if (window._nominatimPlaceId && window._nominatimSnapshot) {
        const snap = window._nominatimSnapshot;
        const currentAddr = document.getElementById('csAddress')?.value || '';
        const currentCity = document.getElementById('csCity')?.value || '';
        const currentCountry = document.getElementById('csCountry')?.value || '';
        const currentPostal = document.getElementById('csPostal')?.value || '';
        if (currentAddr === snap.address && currentCity === snap.city &&
            currentCountry === snap.country && currentPostal === snap.postalCode) {
            sourceId = 'nominatim-' + window._nominatimPlaceId;
        }
    }

    window._newExpenseStore = {
        name: document.getElementById('csName')?.value || '',
        address: document.getElementById('csAddress')?.value || '',
        city: document.getElementById('csCity')?.value || '',
        country: document.getElementById('csCountry')?.value || '',
        postalCode: document.getElementById('csPostal')?.value || '',
        phoneNumber: document.getElementById('csPhone')?.value || '',
        website: document.getElementById('csWebsite')?.value || '',
        latitude: parseFloat(document.getElementById('csLat')?.value) || null,
        longitude: parseFloat(document.getElementById('csLng')?.value) || null,
        sourceId: sourceId
    };
    toast('Store set!', 'success');
    closeNewExpenseStoreDialog();
    renderNewExpenseStorePreview();
}

function clearNewExpenseStore() {
    window._newExpenseStore = null;
    closeNewExpenseStoreDialog();
    renderNewExpenseStorePreview();
    toast('Store removed', 'info');
}

function closeNewExpenseStoreDialog() {
    _unregisterEscHandler('changeStoreOverlay');
    if (_changeStoreMap) {
        try { _changeStoreMap.remove(); } catch(e) {}
        _changeStoreMap = null; _changeStoreMarker = null;
    }
    const overlay = document.getElementById('changeStoreOverlay');
    if (overlay) overlay.remove();
}

function renderNewExpenseStorePreview() {
    const preview = document.getElementById('mStorePreview');
    if (!preview) return;
    const store = window._newExpenseStore;
    if (!store || !store.name) {
        preview.innerHTML = '<span class="text-light">No store set</span>';
        return;
    }
    const parts = [store.name, store.city, store.country].filter(Boolean);
    preview.innerHTML = `<span><i class="fa-solid fa-store" style="color:var(--primary); margin-right:0.35rem;"></i>${esc(parts.join(', '))}</span>`;
}
