// campaign.js - RBL Bank Gold Loan Voice Bot Campaign Analytics Controller

// Global Application State
let allCampaignLogs = [];
let filteredCampaignLogs = [];
let activeMonthFilter = 'all';
let activeDateFilter = 'all';

// Pagination States
let runCurrentPage = 1;
const runPageSize = 3; // Render 3 detailed campaign cards at a time for optimal performance

let ledgerCurrentPage = 1;
let ledgerPageSize = 10;

// ApexCharts Instances
let chartOverallTrendInstance = null;
let activeCardChartInstances = []; // Holds list of { id: String, donut: Chart, bar: Chart }

// Month Name Mapper
const MONTH_NAMES = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
];

// Initialize Application on Window Load
window.addEventListener('DOMContentLoaded', async () => {
    // ── Auth Guard ──────────────────────────────────────────────────────────
    const userRole = sessionStorage.getItem('userRole');
    if (!userRole) {
        window.location.href = 'login.html';
        return;
    }
    // ────────────────────────────────────────────────────────────────────────

    // Splash Loader Event Listeners
    window.addEventListener('campaign-db-init-status', (event) => {
        const msgEl = document.getElementById('splash-message');
        if (msgEl) {
            msgEl.textContent = event.detail.message;
        }
        if (event.detail.status === 'empty') {
            dismissSplash();
        }
    });

    try {
        // Load or auto-initialize Campaign database
        allCampaignLogs = await checkAndInitializeCampaignDB();

        // Configure Navigation and Permissions UI
        setupPermissions();

        // Initial Filter and Page Render Setup
        syncFiltersDropdowns();
        applyFilters();
        dismissSplash();

        // Bind DOM Events
        setupEventBindings();

        // Draw Dashboard contents
        updateDashboard();

    } catch (err) {
        console.error('Campaign dashboard initialization error:', err);
        dismissSplash();
        alert('Database Initialization Failed: ' + err.message);
    }
});

/**
 * Configure UI visibility according to user role
 */
function setupPermissions() {
    const userRole = sessionStorage.getItem('userRole');
    const emptyAdminActions = document.getElementById('admin-empty-actions');

    const navUploadBtn = document.getElementById('nav-upload-btn');
    const navGuideBtn = document.getElementById('nav-guide-btn');
    const navLoginBtn = document.getElementById('nav-login-btn');
    const navLogoutBtn = document.getElementById('nav-logout-btn');

    // Global navigation buttons
    if (navUploadBtn && navLoginBtn && navLogoutBtn) {
        if (userRole === 'admin') {
            navUploadBtn.style.display = 'inline-flex';
            if (navGuideBtn) navGuideBtn.style.display = 'inline-flex';
            navLoginBtn.style.display = 'none';
            navLogoutBtn.style.display = 'inline-flex';
        } else {
            navUploadBtn.style.display = 'none';
            if (navGuideBtn) navGuideBtn.style.display = 'none';
            navLoginBtn.style.display = 'none';
            navLogoutBtn.style.display = 'inline-flex';
        }
    }

    // Campaign empty actions
    if (emptyAdminActions) {
        emptyAdminActions.style.display = userRole === 'admin' ? 'block' : 'none';
    }

    if (window.lucide) {
        lucide.createIcons();
    }
}

/**
 * Dismisses initialization loader overlay
 */
function dismissSplash() {
    const splashEl = document.getElementById('splash-loader');
    if (splashEl) {
        splashEl.classList.add('fade-out');
        setTimeout(() => splashEl.remove(), 600);
    }
}

/**
 * Bind DOM Event listeners
 */
function setupEventBindings() {
    // Dropdown filters
    document.getElementById('month-filter').addEventListener('change', (e) => {
        activeMonthFilter = e.target.value;
        activeDateFilter = 'all'; // Reset date choice when month changes
        syncFiltersDropdowns(false); // Populate dates matching chosen month
        applyFilters();
        updateDashboard();
    });

    document.getElementById('date-filter').addEventListener('change', (e) => {
        activeDateFilter = e.target.value;
        applyFilters();
        updateDashboard();
    });

    // Reset button
    document.getElementById('btn-reset-filters').addEventListener('click', () => {
        activeMonthFilter = 'all';
        activeDateFilter = 'all';
        syncFiltersDropdowns(true);
        applyFilters();
        updateDashboard();
    });

    // Refresh Data
    document.getElementById('btn-refresh-data').addEventListener('click', refreshCampaignData);

    // Ledger page size selector
    document.getElementById('campaign-page-size').addEventListener('change', (e) => {
        ledgerPageSize = parseInt(e.target.value);
        ledgerCurrentPage = 1;
        renderLedgerTable();
    });

    // Logout
    const logoutBtn = document.getElementById('nav-logout-btn');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', () => {
            sessionStorage.removeItem('userRole');
            sessionStorage.removeItem('isAdmin');
            window.location.href = 'login.html';
        });
    }

    // Theme changed listener to repaint charts
    window.addEventListener('theme-changed', (e) => {
        const theme = e.detail.theme;
        const gridColor = theme === 'light' ? 'rgba(15, 23, 42, 0.05)' : 'rgba(255, 255, 255, 0.04)';
        const foreColor = theme === 'light' ? '#475569' : '#94a3b8';

        // Update overall trend chart
        if (chartOverallTrendInstance) {
            chartOverallTrendInstance.updateOptions({
                theme: { mode: theme },
                chart: { foreColor: foreColor },
                grid: { borderColor: gridColor }
            });
        }

        // Update all active campaign cards sub-charts
        activeCardChartInstances.forEach(inst => {
            if (inst.donut) {
                inst.donut.updateOptions({
                    theme: { mode: theme },
                    chart: { foreColor: foreColor }
                });
            }
            if (inst.bar) {
                inst.bar.updateOptions({
                    theme: { mode: theme },
                    chart: { foreColor: foreColor },
                    grid: { borderColor: gridColor }
                });
            }
        });
    });
}

/**
 * Reloads campaign data from local DB
 */
async function refreshCampaignData() {
    const btn = document.getElementById('btn-refresh-data');
    btn.disabled = true;
    btn.innerHTML = '<i data-lucide="refresh-cw" class="spinning"></i> Loading...';
    if (window.lucide) lucide.createIcons();

    try {
        allCampaignLogs = await getCampaignLogs();
        syncFiltersDropdowns(activeMonthFilter === 'all');
        applyFilters();
        updateDashboard();
        console.log('Campaign data refreshed from database.');
    } catch (err) {
        alert('Refresh failed: ' + err.message);
    } finally {
        btn.disabled = false;
        btn.innerHTML = '<i data-lucide="refresh-cw"></i> Refresh Data';
        if (window.lucide) lucide.createIcons();
    }
}

/**
 * Normalizes Date parsed to Month name + Year string for dropdowns
 */
function getMonthYearString(dateStr) {
    if (!dateStr || dateStr.length < 7) return 'Unknown';
    const parts = dateStr.split('-');
    const monthIdx = parseInt(parts[1]) - 1;
    const year = parts[0];
    return `${MONTH_NAMES[monthIdx]} ${year}`;
}

/**
 * Synchronizes Month and Date filters based on logs in database
 */
function syncFiltersDropdowns(rebuildAll = true) {
    const monthSelect = document.getElementById('month-filter');
    const dateSelect = document.getElementById('date-filter');
    if (!monthSelect || !dateSelect) return;

    // 1. Build Unique Months
    if (rebuildAll) {
        const uniqueMonths = new Set();
        allCampaignLogs.forEach(log => {
            if (log.date_parsed) {
                uniqueMonths.add(getMonthYearString(log.date_parsed));
            }
        });

        // Sorted months: extract components to sort logically
        const sortedMonths = Array.from(uniqueMonths).sort((a, b) => {
            const getScore = (mStr) => {
                const parts = mStr.split(' ');
                const mIdx = MONTH_NAMES.indexOf(parts[0]);
                const yr = parseInt(parts[1]);
                return yr * 12 + mIdx;
            };
            return getScore(a) - getScore(b);
        });

        monthSelect.innerHTML = '<option value="all">All Months</option>';
        sortedMonths.forEach(m => {
            const opt = document.createElement('option');
            opt.value = m;
            opt.textContent = m;
            monthSelect.appendChild(opt);
        });
        monthSelect.value = activeMonthFilter;
    }

    // 2. Build Dates corresponding to the chosen month
    const datesAvailable = allCampaignLogs.filter(log => {
        if (!log.date_parsed) return false;
        if (activeMonthFilter !== 'all') {
            return getMonthYearString(log.date_parsed) === activeMonthFilter;
        }
        return true;
    });

    // Sort by parsed date ascending
    datesAvailable.sort((a, b) => a.date_parsed.localeCompare(b.date_parsed));

    dateSelect.innerHTML = '<option value="all">All Dates</option>';
    datesAvailable.forEach(log => {
        const opt = document.createElement('option');
        opt.value = log.date_parsed;
        opt.textContent = `${log.date_raw} (${log.date_parsed})`;
        dateSelect.appendChild(opt);
    });

    dateSelect.value = activeDateFilter;
}

/**
 * Execute filter constraints on campaign logs
 */
function applyFilters() {
    filteredCampaignLogs = allCampaignLogs.filter(log => {
        // Month Filter
        if (activeMonthFilter !== 'all' && log.date_parsed) {
            if (getMonthYearString(log.date_parsed) !== activeMonthFilter) return false;
        }

        // Specific Date Filter
        if (activeDateFilter !== 'all' && log.date_parsed) {
            if (log.date_parsed !== activeDateFilter) return false;
        }

        return true;
    });

    // Sort ascending by parsed date
    filteredCampaignLogs.sort((a, b) => a.date_parsed.localeCompare(b.date_parsed));

    // Reset pagination to first page
    runCurrentPage = 1;
    ledgerCurrentPage = 1;
}

/**
 * Master controller method to orchestrate front-end render
 */
function updateDashboard() {
    const emptyContainer = document.getElementById('empty-state-container');
    const graphicsContainer = document.getElementById('dashboard-graphics-container');

    if (allCampaignLogs.length === 0) {
        if (emptyContainer) emptyContainer.style.display = 'block';
        if (graphicsContainer) graphicsContainer.style.display = 'none';
        return;
    } else {
        if (emptyContainer) emptyContainer.style.display = 'none';
        if (graphicsContainer) graphicsContainer.style.display = 'block';
    }

    renderKpis();
    renderTrendChart();
    renderRunCards();
    renderLedgerTable();
}

/**
 * Computes global KPI metrics
 */
function renderKpis() {
    let totalBase = 0;
    let totalSucc = 0;
    let totalFail = 0;
    let totalDisp = 0;

    filteredCampaignLogs.forEach(log => {
        totalBase += log.base_count || 0;
        totalSucc += log.success_count || 0;
        totalFail += log.fail_count || 0;
        totalDisp += log.disposition_count || 0;
    });

    // Set numbers
    document.getElementById('kpi-total-base').textContent = formatNumber(totalBase);
    document.getElementById('kpi-success-calls').textContent = formatNumber(totalSucc);
    document.getElementById('kpi-failed-calls').textContent = formatNumber(totalFail);
    document.getElementById('kpi-total-disposition').textContent = formatNumber(totalDisp);

    // Connected Call Rates
    const contactability = totalBase > 0 ? (totalSucc / totalBase) * 100 : 0;
    const failRate = totalBase > 0 ? (totalFail / totalBase) * 100 : 0;
    const dispRate = totalSucc > 0 ? (totalDisp / totalSucc) * 100 : 0;

    document.getElementById('kpi-success-rate').textContent = `${contactability.toFixed(2)}%`;
    const failedRateEl = document.getElementById('kpi-failed-rate');
    if (failedRateEl) {
        failedRateEl.textContent = `${failRate.toFixed(2)}%`;
    }
    document.getElementById('kpi-disposition-rate').textContent = `${dispRate.toFixed(2)}%`;
}

/**
 * Draws the aggregated Volumetric Trends Chart (Base vs Succ vs Fail)
 */
function renderTrendChart() {
    const chartContainer = document.getElementById('chart-campaign-overall-trend');
    if (!chartContainer) return;

    // Destroy existing trend chart if active
    if (chartOverallTrendInstance) {
        chartOverallTrendInstance.destroy();
    }

    const categories = filteredCampaignLogs.map(l => l.date_raw);
    const seriesBase = filteredCampaignLogs.map(l => l.base_count);
    const seriesSucc = filteredCampaignLogs.map(l => l.success_count);
    const seriesFail = filteredCampaignLogs.map(l => l.fail_count);

    const themeMode = document.documentElement.classList.contains('light-theme') ? 'light' : 'dark';
    const gridColor = themeMode === 'light' ? 'rgba(15, 23, 42, 0.05)' : 'rgba(255, 255, 255, 0.04)';
    const foreColor = themeMode === 'light' ? '#475569' : '#94a3b8';

    const options = {
        series: [
            {
                name: 'Not Connected',
                type: 'column',
                data: seriesFail
            },
            {
                name: 'Connected Calls',
                type: 'column',
                data: seriesSucc
            }
        ],
        chart: {
            height: 350,
            type: 'bar',
            stacked: true,
            toolbar: { show: false },
            foreColor: foreColor,
            background: 'transparent'
        },
        dataLabels: {
            enabled: false
        },
        stroke: {
            show: false
        },
        colors: ['#ef4444', '#10b981'],
        plotOptions: {
            bar: {
                columnWidth: '50%',
                borderRadius: 4,
                dataLabels: {
                    total: {
                        enabled: true,
                        style: {
                            color: foreColor,
                            fontSize: '12px',
                            fontWeight: 600
                        },
                        formatter: (val) => formatNumber(Math.round(val))
                    }
                }
            }
        },
        fill: {
            opacity: 0.85
        },
        grid: {
            borderColor: gridColor,
            strokeDashArray: 4,
            padding: { left: 20, right: 20 }
        },
        xaxis: {
            categories: categories,
            axisBorder: { show: false },
            axisTicks: { show: false }
        },
        yaxis: {
            title: { text: 'Volume Count' },
            labels: {
                formatter: (val) => formatNumber(Math.round(val))
            }
        },
        tooltip: {
            shared: true,
            intersect: false,
            theme: themeMode,
            y: {
                formatter: (val) => formatNumber(val) + " records"
            }
        },
        legend: {
            position: 'top',
            horizontalAlign: 'center'
        },
        theme: { mode: themeMode }
    };

    chartOverallTrendInstance = new ApexCharts(chartContainer, options);
    chartOverallTrendInstance.render();
}

/**
 * Draws the dynamic cards for campaign runs
 */
function renderRunCards() {
    const gridContainer = document.getElementById('run-cards-grid-container');
    const paginationContainer = document.getElementById('run-pagination-container');
    if (!gridContainer) return;

    // 1. Destroy and clear old card sub-charts
    activeCardChartInstances.forEach(inst => {
        if (inst.donut) inst.donut.destroy();
        if (inst.bar) inst.bar.destroy();
    });
    activeCardChartInstances = [];
    gridContainer.innerHTML = '';

    const totalRuns = filteredCampaignLogs.length;

    if (totalRuns === 0) {
        gridContainer.innerHTML = `
            <div class="glass-panel" style="padding: 40px; text-align: center; color: var(--text-secondary);">
                No matching campaign runs found for your search filter.
            </div>
        `;
        if (paginationContainer) paginationContainer.innerHTML = '';
        return;
    }

    // 2. Setup run-pagination
    const totalPages = Math.ceil(totalRuns / runPageSize);
    if (runCurrentPage > totalPages) runCurrentPage = totalPages;
    if (runCurrentPage < 1) runCurrentPage = 1;

    const startIndex = (runCurrentPage - 1) * runPageSize;
    const endIndex = Math.min(startIndex + runPageSize, totalRuns);
    const paginatedRuns = filteredCampaignLogs.slice(startIndex, endIndex);

    // Build pagination links in header
    if (paginationContainer) {
        if (totalPages <= 1) {
            paginationContainer.innerHTML = `<span style="font-size: 0.85rem; color: var(--text-muted);">Showing all ${totalRuns} run dates</span>`;
        } else {
            paginationContainer.innerHTML = `
                <button class="btn btn-secondary btn-sm" id="btn-runs-prev" ${runCurrentPage === 1 ? 'disabled' : ''} style="padding: 6px 12px; font-size: 0.8rem; border-radius: 6px;">
                    <i data-lucide="chevron-left" style="width: 14px; height: 14px; margin-right: 4px;"></i> Prev
                </button>
                <span style="font-size: 0.85rem; font-weight: 600; color: var(--text-secondary);">Run Page ${runCurrentPage} of ${totalPages}</span>
                <button class="btn btn-secondary btn-sm" id="btn-runs-next" ${runCurrentPage === totalPages ? 'disabled' : ''} style="padding: 6px 12px; font-size: 0.8rem; border-radius: 6px;">
                    Next <i data-lucide="chevron-right" style="width: 14px; height: 14px; margin-left: 4px;"></i>
                </button>
            `;

            // Bind page triggers
            document.getElementById('btn-runs-prev').addEventListener('click', () => {
                runCurrentPage--;
                renderRunCards();
                // Scroll page slightly to top of card container
                gridContainer.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            });
            document.getElementById('btn-runs-next').addEventListener('click', () => {
                runCurrentPage++;
                renderRunCards();
                gridContainer.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            });

            if (window.lucide) lucide.createIcons();
        }
    }

    // 3. Render HTML templates for each visible card
    const themeMode = document.documentElement.classList.contains('light-theme') ? 'light' : 'dark';
    const gridColor = themeMode === 'light' ? 'rgba(15, 23, 42, 0.05)' : 'rgba(255, 255, 255, 0.04)';
    const foreColor = themeMode === 'light' ? '#475569' : '#94a3b8';

    paginatedRuns.forEach((run, index) => {
        const runId = `run-card-${startIndex + index}`;
        const donutChartId = `chart-donut-${runId}`;
        const barChartId = `chart-bar-${runId}`;
        const tableCollapseId = `table-collapse-${runId}`;
        const btnToggleTableId = `btn-toggle-table-${runId}`;

        // Contactability Rate
        const contactRate = run.base_count > 0 ? (run.success_count / run.base_count) * 100 : 0;
        const failRate = run.base_count > 0 ? (run.fail_count / run.base_count) * 100 : 0;
        const dispositionRate = run.success_count > 0 ? (run.disposition_count / run.success_count) * 100 : 0;

        // Details breakdown lists
        const details = run.details || {};
        const breakdownData = [
            { label: 'PTP (Promise to Pay)', val: details.ptp || 0, color: '#10b981' },
            { label: 'Query / Response', val: details.query || 0, color: '#3b82f6' },
            { label: 'Language Barrier', val: details.language_barrier || 0, color: '#f59e0b' },
            { label: 'Already Paid', val: details.already_paid || 0, color: '#6366f1' },
            { label: 'Call Back Requested', val: details.call_back || 0, color: '#a855f7' },
            { label: 'Refusal (RTP)', val: details.rtp || 0, color: '#ec4899' },
            { label: 'Not Answered / NA', val: details.na || 0, color: '#64748b' },
            { label: 'Parked Question', val: details.park_question || 0, color: '#14b8a6' }
        ];

        // Sort descending by value
        breakdownData.sort((a, b) => b.val - a.val);

        // Generate Card HTML
        const cardHtml = `
            <div class="glass-panel run-card-container" style="padding: 24px; display: flex; flex-direction: column; gap: 20px;">
                <!-- Header -->
                <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border-color); padding-bottom: 14px; flex-wrap: wrap; gap: 10px;">
                    <div style="display: flex; align-items: center; gap: 12px;">
                        <div style="width: 40px; height: 40px; border-radius: var(--radius-sm); background: rgba(59, 130, 246, 0.1); border: 1px solid rgba(59, 130, 246, 0.15); display: flex; align-items: center; justify-content: center; color: var(--color-primary);">
                            <i data-lucide="calendar"></i>
                        </div>
                        <div>
                            <h4 style="font-size: 1.1rem; font-weight: 800;">Campaign Date: ${run.date_raw}</h4>
                            <span style="font-size: 0.8rem; color: var(--text-muted);">Standardized parsed date: ${run.date_parsed}</span>
                        </div>
                    </div>
                    <div>
                        <button class="btn btn-secondary btn-sm" id="${btnToggleTableId}" style="font-size: 0.75rem; border-radius: 6px; padding: 6px 12px;">
                            <i data-lucide="table" style="width: 14px; height: 14px; margin-right: 4px;"></i> Show Details Table
                        </button>
                    </div>
                </div>

                <!-- Mini KPIs Row -->
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 16px;">
                    <div style="background: var(--item-bg); border: 1px solid var(--border-color); border-radius: var(--radius-sm); padding: 12px; display: flex; flex-direction: column; gap: 4px;">
                        <span style="font-size: 0.75rem; color: var(--text-muted); font-weight: 700; text-transform: uppercase;">Total Leads</span>
                        <span style="font-size: 1.25rem; font-weight: 800;">${formatNumber(run.base_count)}</span>
                    </div>
                    <div style="background: var(--item-bg); border: 1px solid var(--border-color); border-radius: var(--radius-sm); padding: 12px; display: flex; flex-direction: column; gap: 4px;">
                        <span style="font-size: 0.75rem; color: var(--text-muted); font-weight: 700; text-transform: uppercase;">Connected</span>
                        <span style="font-size: 1.25rem; font-weight: 800; color: var(--color-success);">${formatNumber(run.success_count)} <small style="font-size: 0.75rem; font-weight: 600; color: var(--text-muted);">(${contactRate.toFixed(1)}%)</small></span>
                    </div>
                    <div style="background: var(--item-bg); border: 1px solid var(--border-color); border-radius: var(--radius-sm); padding: 12px; display: flex; flex-direction: column; gap: 4px;">
                        <span style="font-size: 0.75rem; color: var(--text-muted); font-weight: 700; text-transform: uppercase;">Not Connected</span>
                        <span style="font-size: 1.25rem; font-weight: 800; color: var(--color-danger);">${formatNumber(run.fail_count)} <small style="font-size: 0.75rem; font-weight: 600; color: var(--text-muted);">(${failRate.toFixed(1)}%)</small></span>
                    </div>
                    <div style="background: var(--item-bg); border: 1px solid var(--border-color); border-radius: var(--radius-sm); padding: 12px; display: flex; flex-direction: column; gap: 4px;">
                        <span style="font-size: 0.75rem; color: var(--text-muted); font-weight: 700; text-transform: uppercase;">Dispositions</span>
                        <span style="font-size: 1.25rem; font-weight: 800; color: var(--color-warning);">${formatNumber(run.disposition_count)} <small style="font-size: 0.75rem; font-weight: 600; color: var(--text-muted);">(${dispositionRate.toFixed(1)}% of succ)</small></span>
                    </div>
                </div>

                <!-- Graphs side by side -->
                <div style="display: flex; gap: 24px; flex-wrap: wrap; margin-top: 10px;">
                    <!-- Connection Donut -->
                    <div style="flex: 1; min-width: 280px; display: flex; flex-direction: column; align-items: center; justify-content: center; background: rgba(255,255,255,0.005); border: 1px solid var(--border-color); border-radius: var(--radius-md); padding: 16px; min-height: 280px;">
                        <h5 style="font-weight: 700; font-size: 0.85rem; color: var(--text-secondary); margin-bottom: 12px; text-transform: uppercase; align-self: flex-start; display: flex; align-items: center; gap: 6px;">
                            <i data-lucide="phone-call" style="width: 14px; height: 14px; color: var(--color-primary);"></i> Connection Outcome
                        </h5>
                        <div id="${donutChartId}" style="width: 100%;"></div>
                    </div>

                    <!-- Disposition Pillar Column -->
                    <div style="flex: 1.5; min-width: 320px; display: flex; flex-direction: column; justify-content: center; background: rgba(255,255,255,0.005); border: 1px solid var(--border-color); border-radius: var(--radius-md); padding: 16px; min-height: 280px;">
                        <h5 style="font-weight: 700; font-size: 0.85rem; color: var(--text-secondary); margin-bottom: 12px; text-transform: uppercase; display: flex; align-items: center; gap: 6px;">
                            <i data-lucide="bar-chart-horizontal" style="width: 14px; height: 14px; color: var(--color-warning);"></i> Disposition Breakdowns (Counts)
                        </h5>
                        <div id="${barChartId}" style="width: 100%;"></div>
                    </div>
                </div>

                <!-- Collapsible Details Table -->
                <div id="${tableCollapseId}" style="display: none; border-top: 1px solid var(--border-color); padding-top: 16px; margin-top: 10px;">
                    <h5 style="font-weight: 700; font-size: 0.9rem; margin-bottom: 10px;">Call Dispositions Analysis Detail</h5>
                    <div class="table-wrapper">
                        <table class="data-table" style="font-size: 0.825rem;">
                            <thead>
                                <tr>
                                    <th>Disposition Category</th>
                                    <th>Call Count</th>
                                    <th>% of Total Dispositions</th>
                                    <th>% of Total Succ Calls</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${breakdownData.map(item => {
                                    const pctOfDisp = run.disposition_count > 0 ? (item.val / run.disposition_count) * 100 : 0;
                                    const pctOfSucc = run.success_count > 0 ? (item.val / run.success_count) * 100 : 0;
                                    return `
                                        <tr>
                                            <td style="font-weight: 600;"><span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:${item.color}; margin-right:8px;"></span>${item.label}</td>
                                            <td style="font-weight: 700;">${formatNumber(item.val)}</td>
                                            <td>${pctOfDisp.toFixed(1)}%</td>
                                            <td>${pctOfSucc.toFixed(1)}%</td>
                                        </tr>
                                    `;
                                }).join('')}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        `;

        gridContainer.insertAdjacentHTML('beforeend', cardHtml);

        // Bind Details Table Toggle Button
        const toggleBtn = document.getElementById(btnToggleTableId);
        const detailsTable = document.getElementById(tableCollapseId);
        if (toggleBtn && detailsTable) {
            toggleBtn.addEventListener('click', () => {
                const isHidden = detailsTable.style.display === 'none';
                detailsTable.style.display = isHidden ? 'block' : 'none';
                toggleBtn.innerHTML = isHidden ? 
                    `<i data-lucide="eye-off" style="width: 14px; height: 14px; margin-right: 4px;"></i> Hide Details Table` :
                    `<i data-lucide="table" style="width: 14px; height: 14px; margin-right: 4px;"></i> Show Details Table`;
                if (window.lucide) lucide.createIcons();
            });
        }

        // Draw Sub-charts inside card
        // A. Connection Donut
        const donutOptions = {
            series: [run.success_count, run.fail_count],
            labels: ['Success (Connected)', 'Failed (No Connect)'],
            chart: {
                height: 240,
                type: 'donut',
                foreColor: foreColor
            },
            colors: ['#10b981', '#ef4444'],
            dataLabels: { enabled: true, style: { fontSize: '10px' } },
            legend: { position: 'bottom', fontSize: '11px' },
            stroke: { show: false },
            theme: { mode: themeMode },
            tooltip: {
                y: {
                    formatter: (val) => `${formatNumber(val)} calls`
                }
            }
        };
        const donutChart = new ApexCharts(document.getElementById(donutChartId), donutOptions);
        donutChart.render();

        // B. Disposition Horizontal Columns / Pillar
        const isAllZero = breakdownData.every(x => x.val === 0);
        const seriesData = isAllZero ? [] : breakdownData.map(x => x.val);
        const labelsData = isAllZero ? [] : breakdownData.map(x => x.label.split(' ')[0]); // Get abbreviation e.g. PTP, Query

        const barOptions = {
            series: [{
                name: 'Calls Count',
                data: seriesData
            }],
            chart: {
                height: 220,
                type: 'bar',
                toolbar: { show: false },
                foreColor: foreColor,
                background: 'transparent'
            },
            plotOptions: {
                bar: {
                    borderRadius: 4,
                    columnWidth: '55%',
                    distributed: true
                }
            },
            colors: breakdownData.map(x => x.color),
            stroke: { show: false },
            legend: { show: false },
            grid: {
                borderColor: gridColor,
                strokeDashArray: 3,
                yaxis: { lines: { show: true } }
            },
            xaxis: {
                categories: labelsData,
                labels: { rotate: 0, style: { fontSize: '10px', fontWeight: 600 } },
                axisBorder: { show: false },
                axisTicks: { show: false }
            },
            yaxis: {
                labels: {
                    formatter: (val) => formatNumber(val)
                }
            },
            theme: { mode: themeMode },
            tooltip: {
                y: {
                    formatter: (val) => `${formatNumber(val)} calls`
                }
            }
        };
        const barChart = new ApexCharts(document.getElementById(barChartId), barOptions);
        barChart.render();

        activeCardChartInstances.push({
            id: runId,
            donut: donutChart,
            bar: barChart
        });
    });

    if (window.lucide) lucide.createIcons();
}

/**
 * Renders the tabular runs ledger at bottom
 */
function renderLedgerTable() {
    const tableBody = document.getElementById('campaign-table-body');
    const statsText = document.getElementById('campaign-pagination-stats');
    const buttonsContainer = document.getElementById('campaign-pagination-buttons');
    if (!tableBody) return;

    tableBody.innerHTML = '';
    const totalRuns = filteredCampaignLogs.length;

    if (totalRuns === 0) {
        tableBody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding: 24px; color: var(--text-secondary);">No runs recorded matching filters.</td></tr>`;
        if (statsText) statsText.textContent = `Showing 0 to 0 of 0 runs`;
        if (buttonsContainer) buttonsContainer.innerHTML = '';
        return;
    }

    const totalPages = Math.ceil(totalRuns / ledgerPageSize);
    if (ledgerCurrentPage > totalPages) ledgerCurrentPage = totalPages;
    if (ledgerCurrentPage < 1) ledgerCurrentPage = 1;

    const startIndex = (ledgerCurrentPage - 1) * ledgerPageSize;
    const endIndex = Math.min(startIndex + ledgerPageSize, totalRuns);
    const paginatedRuns = filteredCampaignLogs.slice(startIndex, endIndex);

    paginatedRuns.forEach(run => {
        const contactRate = run.base_count > 0 ? (run.success_count / run.base_count) * 100 : 0;
        const details = run.details || {};
        const row = `
            <tr style="cursor: pointer;" onclick="scrollToCampaignDate('${run.date_parsed}')" title="Click to view details card above">
                <td style="font-weight: 700; color: var(--color-primary);">${run.date_raw}</td>
                <td style="font-family: monospace;">${run.date_parsed}</td>
                <td style="font-weight: 600;">${formatNumber(run.base_count)}</td>
                <td style="color: var(--color-success); font-weight: 700;">${formatNumber(run.success_count)}</td>
                <td style="color: var(--color-danger); font-weight: 600;">${formatNumber(run.fail_count)}</td>
                <td style="font-weight: 800; color: var(--text-primary);">${contactRate.toFixed(1)}%</td>
                <td>${formatNumber(run.disposition_count)}</td>
                <td style="font-weight: 700; color: var(--color-success);">${formatNumber(details.ptp || 0)}</td>
                <td style="font-weight: 700; color: var(--color-primary);">${formatNumber(details.query || 0)}</td>
            </tr>
        `;
        tableBody.insertAdjacentHTML('beforeend', row);
    });

    // Stats Label
    if (statsText) {
        statsText.textContent = `Showing ${startIndex + 1} to ${endIndex} of ${totalRuns} run dates`;
    }

    // Pagination Buttons
    if (buttonsContainer) {
        buttonsContainer.innerHTML = '';
        if (totalPages > 1) {
            // Back button
            const prevBtn = document.createElement('button');
            prevBtn.className = 'btn btn-secondary btn-sm';
            prevBtn.disabled = ledgerCurrentPage === 1;
            prevBtn.innerHTML = '<i data-lucide="chevron-left" style="width:14px; height:14px;"></i>';
            prevBtn.addEventListener('click', () => {
                ledgerCurrentPage--;
                renderLedgerTable();
            });
            buttonsContainer.appendChild(prevBtn);

            // Page numbers
            for (let i = 1; i <= totalPages; i++) {
                // Show max 5 pages centered around current page
                if (totalPages > 5 && Math.abs(i - ledgerCurrentPage) > 2) {
                    if (i === 1 || i === totalPages) {
                        // Keep first and last page
                    } else {
                        continue;
                    }
                }

                const pageBtn = document.createElement('button');
                pageBtn.className = `btn btn-secondary btn-sm ${i === ledgerCurrentPage ? 'active' : ''}`;
                pageBtn.textContent = i;
                pageBtn.addEventListener('click', () => {
                    ledgerCurrentPage = i;
                    renderLedgerTable();
                });
                buttonsContainer.appendChild(pageBtn);
            }

            // Next button
            const nextBtn = document.createElement('button');
            nextBtn.className = 'btn btn-secondary btn-sm';
            nextBtn.disabled = ledgerCurrentPage === totalPages;
            nextBtn.innerHTML = '<i data-lucide="chevron-right" style="width:14px; height:14px;"></i>';
            nextBtn.addEventListener('click', () => {
                ledgerCurrentPage++;
                renderLedgerTable();
            });
            buttonsContainer.appendChild(nextBtn);

            if (window.lucide) lucide.createIcons();
        }
    }
}

/**
 * Triggers focus scrolling to a specific date card above
 */
window.scrollToCampaignDate = function(parsedDate) {
    // 1. Locate index of the matching date in the filtered list
    const matchIdx = filteredCampaignLogs.findIndex(x => x.date_parsed === parsedDate);
    if (matchIdx === -1) return;

    // 2. Set the pagination page for card grid to contain this card
    const targetPage = Math.ceil((matchIdx + 1) / runPageSize);
    if (runCurrentPage !== targetPage) {
        runCurrentPage = targetPage;
        renderRunCards();
    }

    // 3. Wait for DOM drawing to complete, then scroll it into view
    setTimeout(() => {
        const cards = document.querySelectorAll('.run-card-container');
        // The index offset inside the paginated slice
        const offset = matchIdx % runPageSize;
        if (cards[offset]) {
            cards[offset].scrollIntoView({ behavior: 'smooth', block: 'center' });
            cards[offset].style.borderColor = 'var(--color-primary)';
            cards[offset].style.boxShadow = '0 0 20px var(--border-glow)';
            setTimeout(() => {
                cards[offset].style.borderColor = '';
                cards[offset].style.boxShadow = '';
            }, 2000);
        }
    }, 100);
};

/**
 * Format helper for commas in numbers
 */
function formatNumber(num) {
    return num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}
