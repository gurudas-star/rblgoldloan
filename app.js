// app.js - RBL Bank Gold Loan Voice Bot Dashboard Controller

// Global Application State
let allLogs = [];
let filteredLogs = [];
let currentPage = 1;
let pageSize = 25;
let isMdnMasked = true;

// ApexCharts Instances
let chartHourlyInstance = null;
let chartOutcomeInstance = null;
let chartDispInstance = null;
let chartAttemptSuccessInstance = null;
let chartDispAnalysisInstance = null;
let activeDispChartView = 'main'; // Track active chart view ('main' or 'query')

// Error Code Mappings
const ERROR_CODE_MAP = {
    0: 'Connected (Success)',
    16: 'User Busy / Call Hung Up',
    19: 'No Answer / Alerted But No Pick Up',
    34: 'Network Congestion / Switched Off / Out of Coverage'
};

// Initialize Application on Window Load
window.addEventListener('DOMContentLoaded', async () => {
    // ── Auth Guard ──────────────────────────────────────────────────────────
    // No session = redirect to login immediately before any data loads
    const userRole = sessionStorage.getItem('userRole');
    if (!userRole) {
        window.location.href = 'login.html';
        return;
    }
    // ────────────────────────────────────────────────────────────────────────

    // Set up splash screen event listeners
    window.addEventListener('db-init-status', (event) => {
        const msgEl = document.getElementById('splash-message');
        if (msgEl) {
            msgEl.textContent = event.detail.message;
        }
        // If DB is empty (cleared / no default file), dismiss splash immediately
        // so the dashboard opens cleanly instead of staying frozen.
        if (event.detail.status === 'empty') {
            const splashEl = document.getElementById('splash-loader');
            if (splashEl) {
                splashEl.classList.add('fade-out');
                setTimeout(() => splashEl.remove(), 600);
            }
        }
    });

    try {
        // Load or initialize IndexedDB
        allLogs = await checkAndInitializeDB();
        
        // Calculate and initialize date range filter bounds
        initializeDateFilters();
        
        // Populate Disposition filter options dynamically
        populateDispositionFilter();
        
        // Apply initial filters to sync metrics with filter panel defaults
        applyFilters();
        
        // Hide loader splash screen
        const splashEl = document.getElementById('splash-loader');
        if (splashEl) {
            splashEl.classList.add('fade-out');
            setTimeout(() => splashEl.remove(), 600); // Remove from DOM after fade-out transition
        }

        // Configure Admin Navigation Elements
        setupAdminNav();

        // Initialize Lucide Icons
        if (window.lucide) {
            lucide.createIcons();
        }

        // Bind DOM Event Handlers
        setupEventBindings();

        // Initialize Charts
        initCharts();

        // Render Dashboard Content
        updateDashboard();

    } catch (err) {
        console.error('Initialization error:', err);
        const splashLoader = document.getElementById('splash-loader');
        
        if (splashLoader) {
            let actionButtons = '';
            let explanation = '';
            
            if (userRole === 'admin') {
                explanation = 'The app failed to load the default call log database. This usually means the default Excel file (<code>rbl_gold_data.xlsx</code>) is missing from your GitHub repository, or cannot be accessed.';
                actionButtons = `
                    <a href="upload.html" class="btn btn-primary">
                        <i data-lucide="upload-cloud"></i> Upload Data
                    </a>
                    <button class="btn btn-secondary" id="splash-error-logout">
                        <i data-lucide="log-out"></i> Log Out
                    </button>
                `;
            } else {
                explanation = 'The voice bot database is currently empty and the default logs could not be fetched. Please contact your system administrator to upload the dialer log files.';
                actionButtons = `
                    <button class="btn btn-secondary" id="splash-error-logout" style="max-width: 100%; width: 100%;">
                        <i data-lucide="log-out"></i> Log Out & Return
                    </button>
                `;
            }
            
            splashLoader.innerHTML = `
                <div class="splash-error-card">
                    <div class="splash-error-icon">
                        <i data-lucide="alert-triangle"></i>
                    </div>
                    <div class="splash-error-title">Database Initialization Failed</div>
                    <div class="splash-error-text">
                        ${explanation}
                        <br><br>
                        <small style="opacity: 0.75; font-family: monospace; display: block; word-break: break-all; background: rgba(0,0,0,0.15); padding: 8px; border-radius: 4px; border: 1px solid var(--border-color); text-align: left; max-height: 120px; overflow-y: auto;">
                            Error Detail: ${err.message}
                        </small>
                    </div>
                    <div class="splash-error-actions">
                        ${actionButtons}
                    </div>
                </div>
            `;
            
            // Re-render Lucide Icons inside the new error card
            if (window.lucide) {
                lucide.createIcons();
            }
            
            // Bind event listener to the error logout button
            const errLogoutBtn = document.getElementById('splash-error-logout');
            if (errLogoutBtn) {
                errLogoutBtn.addEventListener('click', () => {
                    sessionStorage.removeItem('userRole');
                    sessionStorage.removeItem('isAdmin');
                    window.location.href = 'login.html';
                });
            }
        }
    }
});

/**
 * Configure dynamic nav visibility based on user role
 */
function setupAdminNav() {
    const userRole  = sessionStorage.getItem('userRole');
    const uploadBtn = document.getElementById('nav-upload-btn');
    const guideBtn  = document.getElementById('nav-guide-btn');
    const loginBtn  = document.getElementById('nav-login-btn');
    const logoutBtn = document.getElementById('nav-logout-btn');

    if (!uploadBtn || !loginBtn || !logoutBtn) return;

    if (userRole === 'admin') {
        // Admin: sees Upload Portal + Guide + Logout, no login button
        uploadBtn.style.display = 'inline-flex';
        if (guideBtn) guideBtn.style.display = 'inline-flex';
        loginBtn.style.display  = 'none';
        logoutBtn.style.display = 'inline-flex';
    } else if (userRole === 'client') {
        // Client: sees Logout only, no upload, no guide, no login button
        uploadBtn.style.display = 'none';
        if (guideBtn) guideBtn.style.display = 'none';
        loginBtn.style.display  = 'none';
        logoutBtn.style.display = 'inline-flex';
    } else {
        // Unauthenticated fallback (should have been caught by auth guard)
        uploadBtn.style.display = 'none';
        if (guideBtn) guideBtn.style.display = 'none';
        loginBtn.style.display  = 'inline-flex';
        logoutBtn.style.display = 'none';
    }
}

/**
 * Clean up messy Excel strings (like removing weird characters)
 * @param {String} text 
 * @returns {String}
 */
function cleanExcelString(text) {
    if (!text) return '';
    return text
        .replace(/[\uFFFD]/g, '-')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Classify a log row into the main categories (Already Paid, Language Barrier, NA, PTP, RTP, Query)
 * and parse subdivisions under the Query category.
 * @param {Object} log
 * @returns {Object} { main: String, sub: String|null }
 */
function getDispositionCategory(log) {
    if (log.call_status === 'fail') {
        const sub = log.disposition ? cleanExcelString(log.disposition) : (ERROR_CODE_MAP[log.err_code] || 'No Answer');
        return { main: 'Not Connected', sub: sub };
    }
    
    if (!log.disposition) {
        return { main: 'NA', sub: null };
    }
    const cleaned = cleanExcelString(log.disposition);
    const upper = cleaned.toUpperCase();
    
    // Check if Query subdivision
    if (upper.startsWith('QUERY')) {
        // Find separator dash
        const dashIdx = cleaned.indexOf('-');
        if (dashIdx !== -1) {
            const sub = cleaned.substring(dashIdx + 1).trim();
            // Normalize subdivisions
            let normalizedSub = sub;
            const subLower = sub.toLowerCase();
            if (subLower === 'customer to visit branch' || subLower === 'customer to visit branch') {
                normalizedSub = 'Customer to Visit Branch';
            } else if (subLower === 'customer acknowledged, payment date not shared') {
                normalizedSub = 'Customer Acknowledged, Payment Date Not Shared';
            } else {
                normalizedSub = sub.charAt(0).toUpperCase() + sub.slice(1);
            }
            return { main: 'QUERY', sub: normalizedSub };
        }
        return { main: 'QUERY', sub: 'General Query' };
    }
    
    // Normalize main categories
    if (upper === 'ALREADY PAID') return { main: 'ALREADY PAID', sub: null };
    if (upper === 'CALL BACK') return { main: 'CALL BACK', sub: null };
    if (upper === 'LANGUAGE BARRIER') return { main: 'LANGUAGE BARRIER', sub: null };
    if (upper === 'PTP') return { main: 'PTP', sub: null };
    if (upper === 'FUTURE PTP') return { main: 'FUTURE PTP', sub: null };
    if (upper === 'RTP') return { main: 'RTP', sub: null };
    if (upper === 'NA') return { main: 'NA', sub: null };
    
    return { main: cleaned, sub: null };
}

/**
 * Populate Disposition filter dropdown dynamically based on values present in logs
 */
function populateDispositionFilter() {
    const filterSelect = document.getElementById('disposition-filter');
    if (!filterSelect) return;

    // Get unique dispositions, cleaning them up and filtering out null values
    const uniqueDispositions = new Set();
    allLogs.forEach(log => {
        if (log.disposition) {
            uniqueDispositions.add(cleanExcelString(log.disposition));
        }
    });

    const sortedDispositions = Array.from(uniqueDispositions).sort();

    // Reset dropdown to default
    filterSelect.innerHTML = '<option value="all">All Dispositions</option>';

    sortedDispositions.forEach(disp => {
        const option = document.createElement('option');
        option.value = disp;
        option.textContent = disp;
        filterSelect.appendChild(option);
    });
}

/**
 * Calculate and set min/max dates dynamically for input filters
 */
function initializeDateFilters() {
    const startInput = document.getElementById('date-start-filter');
    const endInput = document.getElementById('date-end-filter');
    if (!startInput || !endInput || allLogs.length === 0) return;

    // Extract dates
    const dates = allLogs
        .map(log => log.record_at_queue ? log.record_at_queue.substring(0, 10) : null)
        .filter(Boolean);

    if (dates.length === 0) return;

    dates.sort();
    const minDate = dates[0];
    const maxDate = dates[dates.length - 1];

    startInput.min = minDate;
    startInput.max = maxDate;
    startInput.value = minDate;

    endInput.min = minDate;
    endInput.max = maxDate;
    endInput.value = maxDate;
}

/**
 * Setup DOM event listeners
 */
function setupEventBindings() {
    // Filter controls
    document.getElementById('search-filter').addEventListener('input', debounce(handleFilterChange, 250));
    document.getElementById('date-start-filter').addEventListener('change', handleFilterChange);
    document.getElementById('date-end-filter').addEventListener('change', handleFilterChange);
    document.getElementById('status-filter').addEventListener('change', handleFilterChange);
    document.getElementById('attempt-filter').addEventListener('change', handleFilterChange);
    document.getElementById('disposition-filter').addEventListener('change', handleFilterChange);
    
    // Page controls
    document.getElementById('page-size-selector').addEventListener('change', (e) => {
        pageSize = parseInt(e.target.value);
        currentPage = 1;
        renderLogsTable();
    });

    document.getElementById('btn-reset-filters').addEventListener('click', resetFilters);
    document.getElementById('btn-refresh-data').addEventListener('click', refreshData);
    
    // MDN mask toggle
    document.getElementById('btn-toggle-global-mask').addEventListener('click', toggleMdnMasking);

    // Logout button handler
    const logoutBtn = document.getElementById('nav-logout-btn');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', () => {
            sessionStorage.removeItem('userRole');
            sessionStorage.removeItem('isAdmin');
            window.location.href = 'login.html';
        });
    }

    // Modal drawer close
    document.getElementById('btn-close-modal').addEventListener('click', closeModal);
    document.getElementById('details-modal').addEventListener('click', (e) => {
        if (e.target.id === 'details-modal') closeModal();
    });

    // Handle Escape key to close modal
    window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeModal();
    });

    // Call Disposition Analysis chart toggles
    const btnDispMain = document.getElementById('btn-disp-chart-main');
    const btnDispQuery = document.getElementById('btn-disp-chart-query');
    if (btnDispMain && btnDispQuery) {
        btnDispMain.addEventListener('click', () => {
            btnDispMain.classList.add('active');
            btnDispQuery.classList.remove('active');
            activeDispChartView = 'main';
            updateDispositionChart();
        });
        btnDispQuery.addEventListener('click', () => {
            btnDispQuery.classList.add('active');
            btnDispMain.classList.remove('active');
            activeDispChartView = 'query';
            selectDispositionCategory('QUERY');
        });
    }

    // Listen to theme changed events to redraw ApexCharts
    window.addEventListener('theme-changed', (e) => {
        const theme = e.detail.theme;
        const themeMode = theme;
        const gridColor = theme === 'light' ? 'rgba(15, 23, 42, 0.05)' : 'rgba(255, 255, 255, 0.04)';
        const foreColor = theme === 'light' ? '#475569' : '#94a3b8';

        if (chartHourlyInstance) {
            chartHourlyInstance.updateOptions({
                theme: { mode: themeMode },
                chart: { foreColor: foreColor },
                grid: { borderColor: gridColor }
            });
        }
        if (chartOutcomeInstance) {
            chartOutcomeInstance.updateOptions({
                theme: { mode: themeMode },
                chart: { foreColor: foreColor }
            });
        }
        if (chartDispInstance) {
            chartDispInstance.updateOptions({
                theme: { mode: themeMode },
                chart: { foreColor: foreColor },
                grid: { borderColor: gridColor }
            });
        }
        if (chartAttemptSuccessInstance) {
            chartAttemptSuccessInstance.updateOptions({
                theme: { mode: themeMode },
                chart: { foreColor: foreColor },
                grid: { borderColor: gridColor }
            });
        }
        if (chartDispAnalysisInstance) {
            chartDispAnalysisInstance.updateOptions({
                theme: { mode: themeMode },
                chart: { foreColor: foreColor },
                grid: { borderColor: gridColor }
            });
        }
    });
}

/**
 * Filter handling logic
 */
function handleFilterChange() {
    currentPage = 1;
    applyFilters();
    updateDashboard();
}

/**
 * Reset all filter inputs to default values
 */
function resetFilters() {
    document.getElementById('search-filter').value = '';
    const startInput = document.getElementById('date-start-filter');
    const endInput = document.getElementById('date-end-filter');
    if (startInput && endInput) {
        startInput.value = startInput.min;
        endInput.value = startInput.max;
    }
    document.getElementById('status-filter').value = 'all';
    document.getElementById('attempt-filter').value = 'all';
    document.getElementById('disposition-filter').value = 'all';
    
    handleFilterChange();
}

/**
 * Reload logs from database and refresh dashboard
 */
async function refreshData() {
    const refreshBtn = document.getElementById('btn-refresh-data');
    refreshBtn.disabled = true;
    refreshBtn.innerHTML = '<i data-lucide="refresh-cw" class="spinning"></i> Loading...';
    if (window.lucide) lucide.createIcons();

    try {
        allLogs = await getLogs();
        populateDispositionFilter();
        applyFilters();
        updateDashboard();
        console.log('Logs refreshed from database.');
    } catch (err) {
        alert('Failed to refresh data: ' + err.message);
    } finally {
        refreshBtn.disabled = false;
        refreshBtn.innerHTML = '<i data-lucide="refresh-cw"></i> Refresh Data';
        if (window.lucide) lucide.createIcons();
    }
}

/**
 * Filter logic runner
 */
function applyFilters() {
    const searchQuery = document.getElementById('search-filter').value.trim().toLowerCase();
    const dateStart = document.getElementById('date-start-filter').value;
    const dateEnd = document.getElementById('date-end-filter').value;
    const statusVal = document.getElementById('status-filter').value;
    const attemptVal = document.getElementById('attempt-filter').value;
    const dispositionVal = document.getElementById('disposition-filter').value;

    filteredLogs = allLogs.filter(log => {
        // 1. Search filter (MDN or Account number)
        if (searchQuery) {
            const mdnStr = String(log.msisdn || '');
            const acctStr = String(log.masked_acct_no || '').toLowerCase();
            if (!mdnStr.includes(searchQuery) && !acctStr.includes(searchQuery)) {
                return false;
            }
        }

        // 2. Date range filter
        if (log.record_at_queue) {
            const logDate = log.record_at_queue.substring(0, 10);
            if (dateStart && logDate < dateStart) return false;
            if (dateEnd && logDate > dateEnd) return false;
        }

        // 3. Call status filter
        if (statusVal !== 'all' && log.call_status !== statusVal) {
            return false;
        }

        // 4. Attempt filter
        if (attemptVal !== 'all' && log.attempt !== parseInt(attemptVal)) {
            return false;
        }

        // 5. Disposition filter
        if (dispositionVal !== 'all') {
            const cleanedDisp = cleanExcelString(log.disposition);
            if (cleanedDisp !== dispositionVal) return false;
        }

        return true;
    });
}

/**
 * Update all cards, graphs, and tables on dashboard
 */
function updateDashboard() {
    updateKpiCards();
    renderLogsTable();
    updateCharts();
}

/**
 * Compute and render metric cards
 */
function updateKpiCards() {
    const totalCalls = filteredLogs.length;
    const successCalls = filteredLogs.filter(l => l.call_status === 'succ').length;
    const failedCalls = totalCalls - successCalls;
    const failedRate = totalCalls > 0 ? ((failedCalls / totalCalls) * 100) : 0;
    
    // PTP count: only exact 'PTP' or 'FUTURE PTP' dispositions (as in Excel)
    const ptpCount = filteredLogs.filter(l => {
        if (!l.disposition) return false;
        const dispUpper = l.disposition.trim().toUpperCase();
        return dispUpper === 'PTP' || dispUpper === 'FUTURE PTP';
    }).length;
    
    // Duration stats
    let totalDuration = 0;
    let successWithDurationCount = 0;
    filteredLogs.forEach(l => {
        if (l.call_status === 'succ') {
            totalDuration += (l.duration || 0);
            successWithDurationCount++;
        }
    });
    
    const avgDuration = successWithDurationCount > 0 ? (totalDuration / successWithDurationCount) : 0;

    document.getElementById('kpi-total-calls').textContent = formatNumber(totalCalls);
    document.getElementById('kpi-success-calls').textContent = formatNumber(successCalls);
    document.getElementById('kpi-failed-calls').textContent = formatNumber(failedCalls);
    document.getElementById('kpi-payments-collected').textContent = formatNumber(ptpCount);
    // Show N/A if no duration data exists in the logs
    const hasDurationData = filteredLogs.some(l => l.call_status === 'succ' && l.duration > 0);
    document.getElementById('kpi-avg-duration').textContent = hasDurationData ? `${avgDuration.toFixed(1)}s` : 'N/A';

    // Contactability rate (succ / total)
    const successRate = totalCalls > 0 ? ((successCalls / totalCalls) * 100) : 0;
    document.getElementById('kpi-success-rate').textContent = `${successRate.toFixed(2)}%`;
    document.getElementById('kpi-failed-rate').textContent = `${failedRate.toFixed(2)}%`;

    // PTP rate (PTP / connected calls)
    const paymentRate = successCalls > 0 ? ((ptpCount / successCalls) * 100) : 0;
    document.getElementById('kpi-payment-rate').textContent = `${paymentRate.toFixed(2)}%`;

    // Total Duration formatting
    if (!hasDurationData) {
        document.getElementById('kpi-total-duration').textContent = 'N/A';
    } else {
        const totalMins = totalDuration / 60;
        if (totalMins >= 60) {
            const totalHrs = totalMins / 60;
            document.getElementById('kpi-total-duration').textContent = `${totalHrs.toFixed(1)} hrs`;
        } else {
            document.getElementById('kpi-total-duration').textContent = `${totalMins.toFixed(1)} mins`;
        }
    }

    // Detail breakdown under attempts
    const attemptsCounts = { 1: 0, 2: 0, 3: 0, 4: 0 };
    filteredLogs.forEach(l => {
        if (attemptsCounts[l.attempt] !== undefined) {
            attemptsCounts[l.attempt]++;
        }
    });
    document.getElementById('kpi-attempts-detail').textContent = `Att1:${attemptsCounts[1]} | Att2:${attemptsCounts[2]} | Att3:${attemptsCounts[3]} | Att4:${attemptsCounts[4]}`;
}

/**
 * Toggle privacy phone masking
 */
function toggleMdnMasking() {
    isMdnMasked = !isMdnMasked;
    
    const textEl = document.getElementById('global-mask-text');
    const iconEl = document.getElementById('global-mask-icon');
    
    if (isMdnMasked) {
        textEl.textContent = 'Reveal MDNs';
        iconEl.setAttribute('data-lucide', 'eye-off');
    } else {
        textEl.textContent = 'Mask MDNs';
        iconEl.setAttribute('data-lucide', 'eye');
    }
    
    if (window.lucide) lucide.createIcons();
    renderLogsTable();
}

/**
 * Render paginated logs table
 */
function renderLogsTable() {
    const tableBody = document.getElementById('table-body');
    if (!tableBody) return;

    tableBody.innerHTML = '';

    const totalRecords = filteredLogs.length;
    
    if (totalRecords === 0) {
        tableBody.innerHTML = `
            <tr>
                <td colspan="8" style="text-align: center; color: var(--text-muted); padding: 40px;">
                    <i data-lucide="search-code" style="width: 32px; height: 32px; margin-bottom: 8px; opacity: 0.5;"></i>
                    <p>No matching call records found. Adjust filters and try again.</p>
                </td>
            </tr>
        `;
        document.getElementById('pagination-stats-text').textContent = 'Showing 0 to 0 of 0 entries';
        document.getElementById('pagination-buttons').innerHTML = '';
        if (window.lucide) lucide.createIcons();
        return;
    }

    const totalPages = Math.ceil(totalRecords / pageSize);
    if (currentPage > totalPages) currentPage = totalPages;

    const startIdx = (currentPage - 1) * pageSize;
    const endIdx = Math.min(startIdx + pageSize, totalRecords);
    const paginatedSlice = filteredLogs.slice(startIdx, endIdx);

    paginatedSlice.forEach(log => {
        const tr = document.createElement('tr');
        
        const mdnStr = String(log.msisdn || '');
        const displayMdn = isMdnMasked 
            ? `+91 ******${mdnStr.slice(-4)}` 
            : `+91 ${mdnStr}`;

        const statusBadge = log.call_status === 'succ'
            ? '<span class="badge badge-success">Connected</span>'
            : '<span class="badge badge-danger">Failed</span>';

        const attemptBadge = `<span class="badge badge-accent">Attempt ${log.attempt}</span>`;

        const cleanedDisp = log.disposition ? cleanExcelString(log.disposition) : '';
        const dispositionBadge = cleanedDisp
            ? `<span class="badge badge-disposition" title="${cleanedDisp}">${cleanedDisp}</span>`
            : '<span style="color: var(--text-muted);">-</span>';

        const callTime = log.record_at_queue ? formatDateTime(log.record_at_queue) : '-';
        const errorDesc = `Code ${log.err_code}`;
        const errorMeaning = ERROR_CODE_MAP[log.err_code] || 'Unknown Code';

        tr.innerHTML = `
            <td>
                <div class="phone-cell">
                    <span>${displayMdn}</span>
                </div>
            </td>
            <td><code>${log.masked_acct_no || '-'}</code></td>
            <td>${statusBadge}</td>
            <td>${attemptBadge}</td>
            <td>${log.duration > 0 ? log.duration + 's' : '—'}</td>
            <td>${dispositionBadge}</td>
            <td><span class="badge badge-warning" title="${errorMeaning}">${errorDesc}</span></td>
            <td>${callTime}</td>
        `;

        tr.addEventListener('click', () => openDetailModal(log));
        tableBody.appendChild(tr);
    });

    document.getElementById('pagination-stats-text').textContent = `Showing ${startIdx + 1} to ${endIdx} of ${totalRecords} entries`;
    renderPaginationControls(totalPages);
    if (window.lucide) lucide.createIcons();
}

/**
 * Parse python-dict type transcripts from Excel
 * Handles format: [{'role': 'assistant', 'content': '...'}, {'role': 'user', 'content': '...'}]
 * Also handles multi-line or single-line JSON-like Python string arrays
 * @param {String} rawText 
 * @returns {Array<Object>}
 */
function parseTranscription(rawText) {
    if (!rawText || typeof rawText !== 'string') return [];
    
    const dialogue = [];
    
    // Strategy 1: Try to extract individual dict entries using regex
    // This handles Python single-quoted dicts: {'role': 'assistant', 'content': '...'}
    // And also handles double-quoted JSON dicts: {"role": "assistant", "content": "..."}
    
    // First normalize Python-style single quotes to double-quotes for JSON parsing
    // But be careful: content might contain single quotes
    
    // Use a regex to find all role+content pairs
    // Pattern: look for 'role': 'assistant'/'user' and the associated 'content': '...'
    const entryPattern = /\{[^{}]*?['"]role['"]\s*:\s*['"]([^'"]+)['"][^{}]*?['"]content['"]\s*:\s*'((?:[^'\\]|\\.|'')*)'|\{[^{}]*?['"]role['"]\s*:\s*['"]([^'"]+)['"][^{}]*?['"]content['"]\s*:\s*"((?:[^"\\]|\\.)*)"/g;
    
    let match;
    while ((match = entryPattern.exec(rawText)) !== null) {
        const role = (match[1] || match[3] || '').trim();
        const content = (match[2] !== undefined ? match[2] : (match[4] || '')).trim();
        
        if (role && content) {
            const normalizedRole = role === 'user' ? 'user' : 'assistant';
            dialogue.push({ role: normalizedRole, content: content.replace(/\\'/g, "'").replace(/\\"/g, '"').replace(/\\n/g, '\n') });
        }
    }
    
    if (dialogue.length > 0) return dialogue;
    
    // Strategy 2: Try line-by-line approach (if transcript stored with newlines per entry)
    const lines = rawText.split('\n');
    lines.forEach(line => {
        const trimmed = line.trim();
        if (!trimmed || trimmed === '[' || trimmed === ']') return;
        
        let role = 'assistant';
        if (trimmed.includes("'role': 'user'") || trimmed.includes('"role": "user"')) {
            role = 'user';
        }
        
        let content = '';
        // Try to find content with single quotes
        let contentStartIdx = trimmed.indexOf("'content': '");
        if (contentStartIdx !== -1) {
            const afterKey = trimmed.substring(contentStartIdx + 12);
            // Find the end - last occurrence of '}' preceded by '
            const endsMatch = afterKey.match(/^(.*)'\s*}\s*,?\s*$/);
            if (endsMatch) {
                content = endsMatch[1];
            } else {
                content = afterKey.replace(/'}\s*,?\s*$/, '').replace(/'\s*$/, '');
            }
        } else {
            // Try double quotes
            contentStartIdx = trimmed.indexOf('"content": "');
            if (contentStartIdx !== -1) {
                const afterKey = trimmed.substring(contentStartIdx + 12);
                const endsMatch = afterKey.match(/^(.*)"\s*}\s*,?\s*$/);
                if (endsMatch) {
                    content = endsMatch[1];
                } else {
                    content = afterKey.replace(/"}\s*,?\s*$/, '').replace(/"\s*$/, '');
                }
            }
        }
        
        if (content) {
            content = content.replace(/\\'/g, "'").replace(/\\"/g, '"').replace(/\\n/g, '\n');
            dialogue.push({ role, content });
        }
    });
    
    return dialogue;
}

/**
 * Open detail slide drawer and populate timeline/transcript
 */
function openDetailModal(log) {
    const modal = document.getElementById('details-modal');
    if (!modal) return;

    const mdnStr = String(log.msisdn || '');
    document.getElementById('drawer-mdn-masked').textContent = isMdnMasked 
        ? `+91 ******${mdnStr.slice(-4)}` 
        : `+91 ${mdnStr}`;
    
    document.getElementById('drawer-crn').textContent = `Account No: ${log.masked_acct_no || 'N/A'}`;

    const statusEl = document.getElementById('drawer-status-badge');
    statusEl.textContent = log.call_status === 'succ' ? 'Connected' : 'Failed';
    statusEl.className = log.call_status === 'succ' ? 'badge badge-success' : 'badge badge-danger';

    const avatarEl = document.getElementById('detail-avatar');
    avatarEl.style.background = log.call_status === 'succ' ? 'var(--gradient-success)' : 'var(--gradient-danger)';
    avatarEl.innerHTML = log.call_status === 'succ' ? '<i data-lucide="phone-incoming"></i>' : '<i data-lucide="phone-off"></i>';

    // Core Metrics
    document.getElementById('detail-start-time').textContent = log.record_at_queue ? formatDateTime(log.record_at_queue) : 'N/A';
    const talkTimeSec = log.duration || 0;
    document.getElementById('detail-duration').textContent = talkTimeSec > 0 
        ? `${talkTimeSec} seconds` 
        : (log.call_status === 'succ' ? 'N/A (not captured in log)' : 'N/A (call not connected)');
    document.getElementById('detail-attempt').textContent = `Attempt #${log.attempt}`;
    document.getElementById('detail-error-code').textContent = log.err_code;
    document.getElementById('detail-error-msg').textContent = ERROR_CODE_MAP[log.err_code] || 'Unrecognized telecom code.';

    // Generate process timeline
    const timelineEl = document.getElementById('detail-timeline');
    timelineEl.innerHTML = '';

    const timeStr = log.record_at_queue ? formatDateTime(log.record_at_queue).split(' ')[1] : '';
    
    // Step 1: Queued
    let timelineHTML = `
        <div class="timeline-node active">
            <div class="timeline-icon"><i data-lucide="clock"></i></div>
            <div class="timeline-content">
                <span class="timeline-time">${timeStr}</span>
                <span class="timeline-title">Lead Queued</span>
                <span class="timeline-desc">Call queued for automated processing</span>
            </div>
        </div>
    `;
    
    // Step 2: Dialing
    timelineHTML += `
        <div class="timeline-node active">
            <div class="timeline-icon"><i data-lucide="rss"></i></div>
            <div class="timeline-content">
                <span class="timeline-time">${timeStr}</span>
                <span class="timeline-title">Voice Bot Dialing</span>
                <span class="timeline-desc">Placing attempt #${log.attempt} to customer</span>
            </div>
        </div>
    `;

    // Step 3: Call Status (Connected/Failed)
    if (log.call_status === 'succ') {
        const talkSec = log.duration || 0;
        timelineHTML += `
            <div class="timeline-node success">
                <div class="timeline-icon"><i data-lucide="phone-call"></i></div>
                <div class="timeline-content">
                    <span class="timeline-time">${timeStr}</span>
                    <span class="timeline-title">Call Connected</span>
                    <span class="timeline-desc">Successfully linked. Talk time: ${talkSec}s</span>
                </div>
            </div>
        `;
    } else {
        const reason = ERROR_CODE_MAP[log.err_code] || 'Failed connection attempt';
        timelineHTML += `
            <div class="timeline-node failed">
                <div class="timeline-icon"><i data-lucide="phone-off"></i></div>
                <div class="timeline-content">
                    <span class="timeline-time">${timeStr}</span>
                    <span class="timeline-title">Connection Failed</span>
                    <span class="timeline-desc">${reason} (Code ${log.err_code})</span>
                </div>
            </div>
        `;
    }

    // Step 4: Intent/Disposition (For all calls)
    const dispCleaned = log.disposition ? cleanExcelString(log.disposition) : (log.call_status === 'succ' ? 'Unknown Disposition' : (ERROR_CODE_MAP[log.err_code] || 'No Answer'));
    timelineHTML += `
        <div class="timeline-node active">
            <div class="timeline-icon"><i data-lucide="user-check"></i></div>
            <div class="timeline-content">
                <span class="timeline-time">${timeStr}</span>
                <span class="timeline-title">Disposition Captured</span>
                <span class="timeline-desc">${dispCleaned}</span>
            </div>
        </div>
    `;
    
    timelineEl.innerHTML = timelineHTML;

    // AI Transcript section check
    const transcriptSection = document.getElementById('drawer-transcript-section');
    const summaryBlock = document.getElementById('drawer-summary-block');
    const bubblesContainer = document.getElementById('detail-chat-bubbles');

    if (log.transcription || log.summary) {
        transcriptSection.style.display = 'block';
        
        // AI Summary
        if (log.summary) {
            summaryBlock.style.display = 'block';
            document.getElementById('detail-summary-text').textContent = log.summary;
        } else {
            summaryBlock.style.display = 'none';
        }

        // Dialogue bubbles
        bubblesContainer.innerHTML = '';
        if (log.transcription) {
            const conversation = parseTranscription(log.transcription);
            if (conversation.length > 0) {
                conversation.forEach(chat => {
                    const bubble = document.createElement('div');
                    bubble.className = `chat-bubble ${chat.role}`;
                    
                    const senderLabel = chat.role === 'assistant' ? 'RBL BOT (Priya)' : 'Customer';
                    bubble.innerHTML = `
                        <span class="chat-sender">${senderLabel}</span>
                        <span>${chat.content}</span>
                    `;
                    bubblesContainer.appendChild(bubble);
                });
            } else {
                bubblesContainer.innerHTML = '<div style="color: var(--text-muted); font-size: 0.8rem; text-align: center; padding: 10px;">Raw transcript data unparseable.</div>';
            }
        } else {
            bubblesContainer.innerHTML = '<div style="color: var(--text-muted); font-size: 0.8rem; text-align: center; padding: 10px;">No dialogue transcript text recorded.</div>';
        }
    } else {
        transcriptSection.style.display = 'none';
    }

    modal.classList.add('active');
    if (window.lucide) lucide.createIcons();
}

function closeModal() {
    const modal = document.getElementById('details-modal');
    if (modal) modal.classList.remove('active');
}

/**
 * Generate pagination links list
 */
function renderPaginationControls(totalPages) {
    const container = document.getElementById('pagination-buttons');
    container.innerHTML = '';

    if (totalPages <= 1) return;

    const prevBtn = document.createElement('button');
    prevBtn.className = 'btn-page';
    prevBtn.disabled = currentPage === 1;
    prevBtn.innerHTML = '<i data-lucide="chevron-left" style="width:16px;height:16px;"></i>';
    prevBtn.addEventListener('click', () => {
        if (currentPage > 1) {
            currentPage--;
            renderLogsTable();
        }
    });
    container.appendChild(prevBtn);

    let startPage = Math.max(1, currentPage - 2);
    let endPage = Math.min(totalPages, startPage + 4);
    
    if (endPage - startPage < 4) {
        startPage = Math.max(1, endPage - 4);
    }

    if (startPage > 1) {
        const firstBtn = document.createElement('button');
        firstBtn.className = 'btn-page';
        firstBtn.textContent = '1';
        firstBtn.addEventListener('click', () => {
            currentPage = 1;
            renderLogsTable();
        });
        container.appendChild(firstBtn);

        if (startPage > 2) {
            const ellipsis = document.createElement('span');
            ellipsis.textContent = '...';
            ellipsis.style.color = 'var(--text-muted)';
            ellipsis.style.padding = '0 4px';
            container.appendChild(ellipsis);
        }
    }

    for (let i = startPage; i <= endPage; i++) {
        const pageBtn = document.createElement('button');
        pageBtn.className = `btn-page ${currentPage === i ? 'active' : ''}`;
        pageBtn.textContent = i;
        pageBtn.addEventListener('click', () => {
            currentPage = i;
            renderLogsTable();
        });
        container.appendChild(pageBtn);
    }

    if (endPage < totalPages) {
        if (endPage < totalPages - 1) {
            const ellipsis = document.createElement('span');
            ellipsis.textContent = '...';
            ellipsis.style.color = 'var(--text-muted)';
            ellipsis.style.padding = '0 4px';
            container.appendChild(ellipsis);
        }

        const lastBtn = document.createElement('button');
        lastBtn.className = 'btn-page';
        lastBtn.textContent = totalPages;
        lastBtn.addEventListener('click', () => {
            currentPage = totalPages;
            renderLogsTable();
        });
        container.appendChild(lastBtn);
    }

    const nextBtn = document.createElement('button');
    nextBtn.className = 'btn-page';
    nextBtn.disabled = currentPage === totalPages;
    nextBtn.innerHTML = '<i data-lucide="chevron-right" style="width:16px;height:16px;"></i>';
    nextBtn.addEventListener('click', () => {
        if (currentPage < totalPages) {
            currentPage++;
            renderLogsTable();
        }
    });
    container.appendChild(nextBtn);
}

/**
 * Initialize charts structures
 */
function initCharts() {
    const isLight = document.documentElement.classList.contains('light-theme');
    const currentTheme = isLight ? 'light' : 'dark';
    const gridColor = isLight ? 'rgba(15, 23, 42, 0.05)' : 'rgba(255, 255, 255, 0.04)';
    const foreColor = isLight ? '#475569' : '#94a3b8';

    const baseChartOptions = {
        theme: { mode: currentTheme },
        chart: {
            background: 'transparent',
            foreColor: foreColor,
            toolbar: { show: false }
        },
        grid: {
            borderColor: gridColor,
            strokeDashArray: 4
        }
    };

    // 1. Hourly Call Activity (Area Chart)
    const hourlyOptions = {
        ...baseChartOptions,
        chart: {
            ...baseChartOptions.chart,
            type: 'area',
            height: 320,
            animations: { enabled: true }
        },
        stroke: { curve: 'smooth', width: 2.5 },
        fill: {
            type: 'gradient',
            gradient: {
                shadeIntensity: 1,
                opacityFrom: 0.35,
                opacityTo: 0.05,
                stops: [0, 90, 100]
            }
        },
        colors: ['#3b82f6', '#10b981'],
        series: [],
        xaxis: {
            categories: [],
            axisBorder: { show: false },
            axisTicks: { show: false }
        },
        tooltip: {
            theme: 'dark'
        }
    };
    chartHourlyInstance = new ApexCharts(document.querySelector("#chart-hourly-activity"), hourlyOptions);
    chartHourlyInstance.render();

    // 2. Call Outcomes (Donut Chart)
    const outcomeOptions = {
        ...baseChartOptions,
        chart: {
            type: 'donut',
            height: 320
        },
        stroke: { colors: [isLight ? '#ffffff' : '#060b16'], width: 2 },
        colors: ['#10b981', '#f59e0b', '#ef4444', '#3b82f6'],
        series: [],
        labels: ['Connected (Success)', 'User Busy / Hung Up', 'No Answer', 'Network Congestion'],
        legend: {
            position: 'bottom',
            labels: { colors: foreColor }
        },
        dataLabels: { enabled: false },
        plotOptions: {
            pie: {
                donut: {
                    size: '72%',
                    labels: {
                        show: true,
                        name: { show: true, fontSize: '13px', color: foreColor, offsetY: -5 },
                        value: { show: true, fontSize: '20px', fontWeight: '800', color: isLight ? '#0f172a' : '#ffffff', offsetY: 5 },
                        total: {
                            show: true,
                            label: 'Total Calls',
                            color: foreColor,
                            formatter: function (w) {
                                return w.globals.seriesTotals.reduce((a, b) => a + b, 0);
                            }
                        }
                    }
                }
            }
        }
    };
    chartOutcomeInstance = new ApexCharts(document.querySelector("#chart-payment-breakdown"), outcomeOptions);
    chartOutcomeInstance.render();

    // 3. Successful Call Dispositions (Horizontal Bar Chart)
    const dispOptions = {
        ...baseChartOptions,
        chart: {
            ...baseChartOptions.chart,
            type: 'bar',
            height: 320
        },
        plotOptions: {
            bar: {
                horizontal: true,
                barHeight: '65%',
                borderRadius: 4,
                distributed: true,
                minBarLength: 24  // ensures even 1-count bars are wide enough to hover
            }
        },
        colors: ['#3b82f6', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#a855f7', '#06b6d4', '#f43f5e'],
        series: [{ data: [] }],
        xaxis: {
            categories: [],
            axisBorder: { show: false },
            labels: { formatter: (val) => formatNumber(val) }
        },
        legend: { show: false },
        dataLabels: {
            enabled: true,
            textAnchor: 'start',
            style: { colors: ['#fff'] },
            formatter: function (val, opt) {
                return opt.w.globals.labels[opt.dataPointIndex] + ": " + formatNumber(val);
            },
            offsetX: 10
        },
        tooltip: {
            intersect: false,   // fires on hover anywhere in the row, not just on bar pixel
            followCursor: true, // tooltip follows mouse for easy reading
            y: {
                formatter: (val) => `${formatNumber(val)} calls`
            }
        }
    };
    chartDispInstance = new ApexCharts(document.querySelector("#chart-disposition-breakdown"), dispOptions);
    chartDispInstance.render();

    // 4. Attempt success rate per attempt number (Column Chart)
    const attemptSuccessOptions = {
        ...baseChartOptions,
        chart: {
            ...baseChartOptions.chart,
            type: 'bar',
            height: 320
        },
        plotOptions: {
            bar: {
                horizontal: false,
                columnWidth: '50%',
                borderRadius: 4,
                dataLabels: { position: 'top' }
            }
        },
        colors: ['#3b82f6'],
        series: [{
            name: 'Success Rate (%)',
            data: []
        }],
        xaxis: {
            categories: ['Attempt 1', 'Attempt 2', 'Attempt 3', 'Attempt 4'],
            axisBorder: { show: false }
        },
        yaxis: {
            max: 100,
            labels: { formatter: (val) => `${val}%` }
        },
        dataLabels: {
            enabled: true,
            formatter: (val) => `${val.toFixed(1)}%`,
            offsetY: -20,
            style: { fontSize: '12px', colors: [foreColor] }
        },
        tooltip: {
            y: { formatter: (val) => `${val.toFixed(2)}% Success` }
        }
    };
    chartAttemptSuccessInstance = new ApexCharts(document.querySelector("#chart-attempt-success-breakdown"), attemptSuccessOptions);
    chartAttemptSuccessInstance.render();

    // 5. Call Disposition & Intent Analysis Chart (Initially Donut Chart)
    const dispAnalysisOptions = {
        ...baseChartOptions,
        chart: {
            type: 'donut',
            height: 340,
            id: 'chart-disposition-analysis-id'
        },
        stroke: { colors: [isLight ? '#ffffff' : '#060b16'], width: 2 },
        // Colors mapping: NA, QUERY, PTP, LANGUAGE BARRIER, RTP, ALREADY PAID
        colors: ['#64748b', '#8b5cf6', '#10b981', '#f59e0b', '#ef4444', '#3b82f6'],
        series: [],
        labels: [],
        legend: {
            position: 'bottom',
            labels: { colors: foreColor }
        },
        dataLabels: { enabled: false },
        plotOptions: {
            pie: {
                donut: {
                    size: '72%',
                    labels: {
                        show: true,
                        name: { show: true, fontSize: '13px', color: foreColor, offsetY: -5 },
                        value: { show: true, fontSize: '20px', fontWeight: '800', color: isLight ? '#0f172a' : '#ffffff', offsetY: 5 },
                        total: {
                            show: true,
                            label: 'Total Analyzed',
                            color: foreColor,
                            formatter: function (w) {
                                return w.globals.seriesTotals.reduce((a, b) => a + b, 0);
                            }
                        }
                    }
                }
            }
        },
        tooltip: {
            y: {
                formatter: (val) => `${formatNumber(val)} calls`
            }
        }
    };
    chartDispAnalysisInstance = new ApexCharts(document.querySelector("#chart-disposition-analysis"), dispAnalysisOptions);
    chartDispAnalysisInstance.render();
}

/**
 * Interactive Selection of a call disposition category
 * Highlights card, scrolls list, and updates chart view
 * @param {String} cat 
 */
function selectDispositionCategory(cat) {
    window.selectedDispCat = cat;
    
    // 1. Highlight active card
    document.querySelectorAll('.intent-card').forEach(card => {
        card.classList.remove('active');
    });
    const activeCard = document.getElementById(`intent-card-${cat.replace(/\s+/g, '-')}`);
    if (activeCard) {
        activeCard.classList.add('active');
    }
    
    // 2. Highlight and scroll corresponding table list row
    document.querySelectorAll('.disposition-row-main').forEach(row => {
        row.classList.remove('active');
    });
    const activeRow = document.getElementById(`disp-row-${cat.replace(/\s+/g, '-')}`);
    if (activeRow) {
        activeRow.classList.add('active');
        
        // Expand/collapse logic for Query/Not Connected nested lists
        const rowItem = activeRow.closest('.disposition-row-item');
        if (rowItem) {
            if (cat === 'QUERY' || cat === 'Not Connected') {
                rowItem.classList.add('expanded');
            } else {
                document.querySelectorAll('.disposition-row-item').forEach(item => {
                    const itemCat = item.getAttribute('data-cat');
                    if (itemCat === 'QUERY' || itemCat === 'Not Connected') {
                        item.classList.remove('expanded');
                    }
                });
            }
            
            // Smoothly scroll element into view within the container
            rowItem.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
    }
    
    // 3. Sync Chart toggles and swap displays
    const btnMain = document.getElementById('btn-disp-chart-main');
    const btnQuery = document.getElementById('btn-disp-chart-query');
    
    if (btnQuery) {
        if (cat === 'Not Connected') {
            btnQuery.textContent = 'Not Connected Details';
        } else {
            btnQuery.textContent = 'Query Details';
        }
    }
    
    if (cat === 'QUERY' || cat === 'Not Connected') {
        if (btnQuery && btnMain) {
            btnQuery.classList.add('active');
            btnMain.classList.remove('active');
        }
        activeDispChartView = 'query';
    } else {
        if (btnQuery && btnMain) {
            btnMain.classList.add('active');
            btnQuery.classList.remove('active');
        }
        activeDispChartView = 'main';
    }
    
    updateDispositionChart();
}

/**
 * Update charts visual data
 */
function updateCharts() {
    if (!chartHourlyInstance || !chartOutcomeInstance || !chartDispInstance || !chartAttemptSuccessInstance || !chartDispAnalysisInstance) return;

    // --- Chart 1: Hourly Call Activity ---
    // In our RBL dataset, time is queued across June 5 and June 6.
    // Let's group calls by Date + Hour for fine-grained hourly reports!
    const hourGroups = {};
    filteredLogs.forEach(log => {
        if (log.record_at_queue) {
            const dateStr = log.record_at_queue.substring(5, 10); // "06-05" or "06-06"
            const hourStr = log.record_at_queue.substring(11, 13); // "17", "18", etc.
            
            // Format nice label, e.g. "05-Jun 17:00"
            const labelDay = dateStr === '06-05' ? '05 Jun' : '06 Jun';
            const key = `${labelDay} ${hourStr}:00`;
            
            if (!hourGroups[key]) {
                hourGroups[key] = { total: 0, succ: 0 };
            }
            hourGroups[key].total++;
            if (log.call_status === 'succ') {
                hourGroups[key].succ++;
            }
        }
    });

    // Sort keys alphabetically/chronologically
    const sortedKeys = Object.keys(hourGroups).sort((a, b) => {
        // Simple day/hour sorting comparison
        const dayA = a.substring(0, 2);
        const dayB = b.substring(0, 2);
        if (dayA !== dayB) return dayA - dayB;
        
        const hourA = parseInt(a.substring(7, 9));
        const hourB = parseInt(b.substring(7, 9));
        return hourA - hourB;
    });

    const hourlyCategories = sortedKeys;
    const hourlySeriesTotal = sortedKeys.map(k => hourGroups[k].total);
    const hourlySeriesSucc = sortedKeys.map(k => hourGroups[k].succ);

    chartHourlyInstance.updateSeries([
        { name: 'Total Attempted', data: hourlySeriesTotal },
        { name: 'Connected Calls', data: hourlySeriesSucc }
    ]);
    chartHourlyInstance.updateOptions({
        xaxis: { categories: hourlyCategories }
    });

    // --- Chart 2: Outcome Distribution ---
    // Count of each code: 0 (succ), 16, 19, 34
    const counts = { 0: 0, 16: 0, 19: 0, 34: 0 };
    filteredLogs.forEach(l => {
        const code = l.err_code;
        if (counts[code] !== undefined) {
            counts[code]++;
        } else {
            // Default other failed calls to code 19 (No Answer) or similar
            if (l.call_status === 'succ') {
                counts[0]++;
            } else {
                counts[19]++;
            }
        }
    });

    chartOutcomeInstance.updateSeries([
        counts[0],  // Connected
        counts[16], // Busy / Hung Up
        counts[19], // No Answer
        counts[34]  // Congestion
    ]);

    // --- Chart 3: Call Dispositions Breakdown ---
    const dispCounts = {};
    filteredLogs.forEach(log => {
        if (log.disposition) {
            const cleaned = cleanExcelString(log.disposition);
            dispCounts[cleaned] = (dispCounts[cleaned] || 0) + 1;
        }
    });

    // Sort by count descending and take top 8 for UI aesthetics
    const sortedDisps = Object.entries(dispCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8);

    const dispCategories = sortedDisps.map(entry => entry[0]);
    const dispData = sortedDisps.map(entry => entry[1]);

    chartDispInstance.updateSeries([{ data: dispData }]);
    chartDispInstance.updateOptions({
        xaxis: { categories: dispCategories }
    });

    // --- Chart 4: Success Rate by Attempt ---
    const attemptStats = {
        1: { total: 0, succ: 0 },
        2: { total: 0, succ: 0 },
        3: { total: 0, succ: 0 },
        4: { total: 0, succ: 0 }
    };
    
    filteredLogs.forEach(log => {
        if (attemptStats[log.attempt]) {
            attemptStats[log.attempt].total++;
            if (log.call_status === 'succ') {
                attemptStats[log.attempt].succ++;
            }
        }
    });

    const attemptRates = [1, 2, 3, 4].map(att => {
        const stats = attemptStats[att];
        return stats.total > 0 ? (stats.succ / stats.total) * 100 : 0;
    });

    chartAttemptSuccessInstance.updateSeries([{
        name: 'Success Rate (%)',
        data: attemptRates
    }]);

    // --- Call Disposition & Intent Analysis Section ---
    const totalFiltered = filteredLogs.length;
    
    // Structure of counts
    const mainCategories = ['NA', 'QUERY', 'PTP', 'LANGUAGE BARRIER', 'RTP', 'ALREADY PAID', 'Not Connected'];
    const dispMainCounts = {
        'NA': 0,
        'QUERY': 0,
        'PTP': 0,
        'LANGUAGE BARRIER': 0,
        'RTP': 0,
        'ALREADY PAID': 0,
        'Not Connected': 0
    };
    const querySubCounts = {};
    const notConnectedSubCounts = {};
    
    // Group all filtered logs
    filteredLogs.forEach(log => {
        const { main, sub } = getDispositionCategory(log);
        
        // Accumulate main category counts
        if (dispMainCounts[main] !== undefined) {
            dispMainCounts[main]++;
        } else {
            // In case there is an unexpected main category
            dispMainCounts[main] = (dispMainCounts[main] || 0) + 1;
            if (!mainCategories.includes(main)) {
                mainCategories.push(main);
            }
        }
        
        // Accumulate sub counts if Query
        if (main === 'QUERY' && sub) {
            querySubCounts[sub] = (querySubCounts[sub] || 0) + 1;
        }
        
        // Accumulate sub counts if Not Connected
        if (main === 'Not Connected' && sub) {
            notConnectedSubCounts[sub] = (notConnectedSubCounts[sub] || 0) + 1;
        }
    });
    
    // --- Render Call Intent Summary Cards Grid ---
    const cardsGridContainer = document.getElementById('disposition-cards-container');
    if (cardsGridContainer) {
        cardsGridContainer.innerHTML = '';
        
        // Default select PTP or first category
        if (!window.selectedDispCat) {
            window.selectedDispCat = 'PTP';
        }
        
        mainCategories.forEach(cat => {
            const count = dispMainCounts[cat] || 0;
            const pct = totalFiltered > 0 ? ((count / totalFiltered) * 100) : 0;
            
            // Icon and Color Class Mapping
            let iconName = 'help-circle';
            let colorClass = 'na';
            if (cat === 'ALREADY PAID') { iconName = 'check-circle'; colorClass = 'paid'; }
            else if (cat === 'LANGUAGE BARRIER') { iconName = 'languages'; colorClass = 'barrier'; }
            else if (cat === 'PTP') { iconName = 'thumbs-up'; colorClass = 'ptp'; }
            else if (cat === 'RTP') { iconName = 'thumbs-down'; colorClass = 'rtp'; }
            else if (cat === 'QUERY') { iconName = 'help-circle'; colorClass = 'query'; }
            else if (cat === 'NA') { iconName = 'phone-off'; colorClass = 'na'; }
            else if (cat === 'Not Connected') { iconName = 'phone-missed'; colorClass = 'rtp'; }
            
            const cardEl = document.createElement('div');
            cardEl.className = `intent-card${window.selectedDispCat === cat ? ' active' : ''}`;
            cardEl.setAttribute('data-cat', cat);
            cardEl.id = `intent-card-${cat.replace(/\s+/g, '-')}`;
            
            cardEl.innerHTML = `
                <div class="intent-card-header">
                    <div class="intent-card-icon-container ${colorClass}">
                        <i data-lucide="${iconName}" style="width: 16px; height: 16px;"></i>
                    </div>
                    <span class="intent-card-pct">${pct.toFixed(1)}%</span>
                </div>
                <div class="intent-card-body">
                    <div class="intent-card-title">${cat}</div>
                    <div class="intent-card-count">${formatNumber(count)} <span class="intent-card-label">calls</span></div>
                </div>
                <div class="intent-card-footer">
                    <div class="intent-card-progress-container">
                        <div class="intent-card-progress-fill ${colorClass}" style="width: ${pct}%"></div>
                    </div>
                </div>
            `;
            
            cardEl.addEventListener('click', () => {
                selectDispositionCategory(cat);
            });
            
            cardsGridContainer.appendChild(cardEl);
        });
    }

    // Render the interactive Table List
    const dispListContainer = document.getElementById('disposition-list-items');
    if (dispListContainer) {
        dispListContainer.innerHTML = '';
        
        mainCategories.forEach(cat => {
            const count = dispMainCounts[cat] || 0;
            const pct = totalFiltered > 0 ? ((count / totalFiltered) * 100) : 0;
            
            const rowItem = document.createElement('div');
            rowItem.className = 'disposition-row-item';
            rowItem.setAttribute('data-cat', cat);
            
            // Icon mapping
            let iconName = 'help-circle';
            if (cat === 'ALREADY PAID') iconName = 'badge-check';
            else if (cat === 'LANGUAGE BARRIER') iconName = 'languages';
            else if (cat === 'PTP') iconName = 'thumbs-up';
            else if (cat === 'RTP') iconName = 'thumbs-down';
            else if (cat === 'QUERY') iconName = 'message-square-question';
            else if (cat === 'NA') iconName = 'phone-missed';
            else if (cat === 'Not Connected') iconName = 'phone-off';
            
            // Build main row
            let rightContent = '';
            if (cat === 'QUERY' || cat === 'Not Connected') {
                rightContent = `<i data-lucide="chevron-down" class="disposition-chevron"></i>`;
            }
            
            rowItem.innerHTML = `
                <div class="disposition-row-main${window.selectedDispCat === cat ? ' active' : ''}" id="disp-row-${cat.replace(/\s+/g, '-')}">
                    <span class="col-lbl">
                        <i data-lucide="${iconName}"></i>
                        <span>${cat}</span>
                    </span>
                    <span class="col-val">
                        <div class="disposition-progress-container">
                            <div class="disposition-progress-bar" style="width: ${pct}%"></div>
                        </div>
                        <span class="val-cnt">${formatNumber(count)}</span>
                        <span class="val-pct">${pct.toFixed(1)}%</span>
                        ${rightContent}
                    </span>
                </div>
            `;
            
            // If QUERY or Not Connected, append subdivisions list
            if (cat === 'QUERY' || cat === 'Not Connected') {
                const subList = document.createElement('div');
                subList.className = 'query-sub-list';
                
                const subCounts = cat === 'QUERY' ? querySubCounts : notConnectedSubCounts;
                
                // Sort sub categories descending by count
                const sortedSubs = Object.entries(subCounts)
                    .sort((a, b) => b[1] - a[1]);
                
                sortedSubs.forEach(([subName, subCount]) => {
                    const subPct = totalFiltered > 0 ? ((subCount / totalFiltered) * 100) : 0;
                    
                    const subItem = document.createElement('div');
                    subItem.className = 'query-sub-item';
                    subItem.innerHTML = `
                        <span class="col-lbl">${subName}</span>
                        <span class="col-val">
                            <span class="val-cnt">${formatNumber(subCount)}</span>
                            <span class="val-pct">${subPct.toFixed(1)}%</span>
                        </span>
                    `;
                    subList.appendChild(subItem);
                });
                
                if (sortedSubs.length === 0) {
                    const emptyItem = document.createElement('div');
                    emptyItem.className = 'query-sub-item';
                    emptyItem.style.color = 'var(--text-muted)';
                    emptyItem.style.fontStyle = 'italic';
                    emptyItem.textContent = `No ${cat.toLowerCase()} subdivisions recorded`;
                    subList.appendChild(emptyItem);
                }
                
                rowItem.appendChild(subList);
            }
            
            dispListContainer.appendChild(rowItem);
            
            // Interactions
            const rowMain = rowItem.querySelector('.disposition-row-main');
            rowMain.addEventListener('click', (e) => {
                selectDispositionCategory(cat);
            });
        });
        
        // Re-draw Lucide Icons inside list
        if (window.lucide) {
            lucide.createIcons();
        }
    }
    
    // Set Grand Total label
    const totalEl = document.getElementById('disp-total-count');
    if (totalEl) {
        totalEl.textContent = formatNumber(totalFiltered);
    }
    
    // Save counts on global scope for toggles
    window.lastDispMainCounts = dispMainCounts;
    window.lastQuerySubCounts = querySubCounts;
    window.lastNotConnectedSubCounts = notConnectedSubCounts;
    
    // Render the chart initially
    updateDispositionChart();
    
    // Auto-select initial state
    if (window.selectedDispCat) {
        selectDispositionCategory(window.selectedDispCat);
    }
}

/**
 * Update the disposition chart dynamically (swapping between Main Categories Donut and Query Details Bar)
 */
function updateDispositionChart() {
    if (!chartDispAnalysisInstance || !window.lastDispMainCounts || !window.lastQuerySubCounts) return;
    
    const isLight = document.documentElement.classList.contains('light-theme');
    const foreColor = isLight ? '#475569' : '#94a3b8';
    
    if (activeDispChartView === 'main') {
        const counts = window.lastDispMainCounts;
        const labels = ['NA', 'QUERY', 'PTP', 'LANGUAGE BARRIER', 'RTP', 'ALREADY PAID', 'Not Connected'];
        const series = labels.map(l => counts[l] || 0);
        
        // Show Donut Chart
        chartDispAnalysisInstance.updateOptions({
            chart: {
                type: 'donut'
            },
            plotOptions: {
                pie: {
                    donut: {
                        size: '72%',
                        labels: {
                            show: true,
                            total: {
                                show: true,
                                label: 'Total Analyzed',
                                color: foreColor,
                                formatter: function (w) {
                                    return formatNumber(w.globals.seriesTotals.reduce((a, b) => a + b, 0));
                                }
                            }
                        }
                    }
                }
            },
            legend: {
                show: true
            },
            xaxis: {
                categories: [],
                labels: { show: false }
            },
            colors: ['#64748b', '#8b5cf6', '#10b981', '#f59e0b', '#ef4444', '#3b82f6', '#f43f5e'],
            labels: labels
        }, true); // Redraw
        
        chartDispAnalysisInstance.updateSeries(series);
    } else {
        const subCounts = window.selectedDispCat === 'Not Connected' 
            ? (window.lastNotConnectedSubCounts || {}) 
            : (window.lastQuerySubCounts || {});
        
        // Sort sub categories descending by count
        const sortedSubs = Object.entries(subCounts)
            .sort((a, b) => b[1] - a[1]);
        
        const categories = sortedSubs.map(e => e[0]);
        const data = sortedSubs.map(e => e[1]);
        
        // Show Horizontal Bar Chart
        chartDispAnalysisInstance.updateOptions({
            chart: {
                type: 'bar'
            },
            plotOptions: {
                bar: {
                    horizontal: true,
                    barHeight: '70%',
                    borderRadius: 4,
                    distributed: true,
                    minBarLength: 24  // ensures even 1-count bars are wide enough to hover
                }
            },
            legend: {
                show: false
            },
            tooltip: {
                intersect: false,   // fires on hover anywhere in the row, not just on bar pixel
                followCursor: true, // tooltip follows mouse for easy reading
                y: {
                    formatter: (val) => `${formatNumber(val)} calls`
                }
            },
            xaxis: {
                categories: categories,
                labels: { show: true, formatter: (val) => formatNumber(val) }
            },
            colors: ['#8b5cf6', '#a855f7', '#c084fc', '#d8b4fe', '#a78bfa', '#c4b5fd', '#ddd6fe', '#e8e5ff', '#f3f0ff'],
            labels: categories
        }, true);
        
        chartDispAnalysisInstance.updateSeries([{
            name: 'Details',
            data: data
        }]);
    }
}

/**
 * Helper to debounce functions (e.g. search filter input typing)
 */
function debounce(func, wait) {
    let timeout;
    return function (...args) {
        clearTimeout(timeout);
        timeout = setTimeout(() => func.apply(this, args), wait);
    };
}

/**
 * Format timestamps into readable Date+Time strings
 * @param {String} isoString 
 * @returns {String}
 */
function formatDateTime(isoString) {
    if (!isoString) return '-';
    // String is in YYYY-MM-DDTHH:mm:ss local format
    const parts = isoString.split('T');
    const datePart = parts[0];
    const timePart = parts[1] ? parts[1].substring(0, 5) : '00:00';
    
    // Convert YYYY-MM-DD to DD-MMM-YYYY
    const dParts = datePart.split('-');
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const day = dParts[2];
    const month = months[parseInt(dParts[1]) - 1] || 'Jan';
    const year = dParts[0];

    return `${day}-${month}-${year} ${timePart}`;
}

function formatNumber(num) {
    return num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}
