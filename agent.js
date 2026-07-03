// agent.js - RBL Bank Gold Loan Voice Bot Agent Records Controller

// Global Application State
let agentLogs = [];

// ApexCharts Instances
let chartDailyInstance = null;
let chartDonutInstance = null;
let chartStackedInstance = null;
let chartBreakdownInstance = null;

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
    window.addEventListener('agent-db-init-status', (event) => {
        const msgEl = document.getElementById('splash-message');
        if (msgEl) {
            msgEl.textContent = event.detail.message;
        }
        if (event.detail.status === 'empty') {
            dismissSplash();
        }
    });

    try {
        // Load or auto-initialize Agent database
        agentLogs = await checkAndInitializeAgentDB();

        // Configure Navigation and Permissions UI
        setupPermissions();

        dismissSplash();

        // Bind DOM Events
        setupEventBindings();

        // Draw Dashboard contents
        updateDashboard();

    } catch (err) {
        console.error('Agent dashboard initialization error:', err);
        dismissSplash();
        alert('Database Initialization Failed: ' + err.message);
    }
});

/**
 * Configure UI visibility according to user role
 */
function setupPermissions() {
    const userRole = sessionStorage.getItem('userRole');
    const navUploadBtn = document.getElementById('nav-upload-btn');
    const navGuideBtn = document.getElementById('nav-guide-btn');
    const navLoginBtn = document.getElementById('nav-login-btn');
    const navLogoutBtn = document.getElementById('nav-logout-btn');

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
    // Refresh Data
    document.getElementById('btn-refresh-agent').addEventListener('click', refreshAgentData);

    // Logout
    const logoutBtn = document.getElementById('nav-logout-btn');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', () => {
            sessionStorage.removeItem('userRole');
            sessionStorage.removeItem('isAdmin');
            window.location.href = 'login.html';
        });
    }

    // Theme changed listener to redraw ApexCharts
    window.addEventListener('theme-changed', (e) => {
        const theme = e.detail.theme;
        const themeMode = theme;
        const gridColor = theme === 'light' ? 'rgba(15, 23, 42, 0.05)' : 'rgba(255, 255, 255, 0.04)';
        const foreColor = theme === 'light' ? '#475569' : '#94a3b8';

        const updateOptions = {
            theme: { mode: themeMode },
            chart: { foreColor: foreColor },
            grid: { borderColor: gridColor }
        };

        if (chartDailyInstance) chartDailyInstance.updateOptions(updateOptions);
        if (chartDonutInstance) chartDonutInstance.updateOptions({ theme: { mode: themeMode }, chart: { foreColor: foreColor } });
        if (chartStackedInstance) chartStackedInstance.updateOptions(updateOptions);
        if (chartBreakdownInstance) chartBreakdownInstance.updateOptions(updateOptions);
    });
}

/**
 * Force refresh agent logs from database
 */
async function refreshAgentData() {
    const btn = document.getElementById('btn-refresh-agent');
    btn.disabled = true;
    btn.innerHTML = '<i data-lucide="refresh-cw" class="spinning"></i> Loading...';
    if (window.lucide) lucide.createIcons();

    try {
        agentLogs = await getAgentLogs();
        updateDashboard();
    } catch (err) {
        alert('Failed to refresh data: ' + err.message);
    } finally {
        btn.disabled = false;
        btn.innerHTML = '<i data-lucide="refresh-cw"></i> Refresh Data';
        if (window.lucide) lucide.createIcons();
    }
}

/**
 * Update KPIs, Table, and Charts
 */
function updateDashboard() {
    updateKpis();
    renderAgentTable();
    initOrUpdateCharts();
}

/**
 * Compute and display KPI card metrics
 */
function updateKpis() {
    if (agentLogs.length === 0) {
        document.getElementById('akpi-total').textContent = '0';
        document.getElementById('akpi-connected').textContent = '0';
        document.getElementById('akpi-conn-rate').textContent = '0.00%';
        document.getElementById('akpi-notconn').textContent = '0';
        document.getElementById('akpi-notconn-rate').textContent = '0.00%';
        document.getElementById('akpi-ptp').textContent = '0';
        document.getElementById('akpi-ptp-rate').textContent = '0.00% of connected';
        document.getElementById('akpi-rnr').textContent = '0';
        document.getElementById('akpi-days').textContent = '0';
        return;
    }

    // Totals across all dates
    const totalDisp = agentLogs.reduce((s, r) => s + r.total_disp, 0);
    const connected = agentLogs.reduce((s, r) => s + r.connected, 0);
    const notConnected = agentLogs.reduce((s, r) => s + r.not_connected_total, 0);
    const ptp = agentLogs.reduce((s, r) => s + r.ptp, 0);
    const rnr = agentLogs.reduce((s, r) => s + r.rnr, 0);
    const daysCount = agentLogs.length;

    const connRate = totalDisp > 0 ? (connected / totalDisp) * 100 : 0;
    const notConnRate = totalDisp > 0 ? (notConnected / totalDisp) * 100 : 0;
    const ptpRate = connected > 0 ? (ptp / connected) * 100 : 0;

    document.getElementById('akpi-total').textContent = formatNumber(totalDisp);
    document.getElementById('akpi-connected').textContent = formatNumber(connected);
    document.getElementById('akpi-conn-rate').innerHTML = `<i data-lucide="arrow-up-right" style="width:12px;height:12px;vertical-align:middle;"></i> ${connRate.toFixed(2)}% Contactability`;
    document.getElementById('akpi-notconn').textContent = formatNumber(notConnected);
    document.getElementById('akpi-notconn-rate').textContent = `${notConnRate.toFixed(2)}% Unreachable`;
    document.getElementById('akpi-ptp').textContent = formatNumber(ptp);
    document.getElementById('akpi-ptp-rate').textContent = `${ptpRate.toFixed(2)}% of connected`;
    document.getElementById('akpi-rnr').textContent = formatNumber(rnr);
    document.getElementById('akpi-days').textContent = formatNumber(daysCount);

    if (window.lucide) lucide.createIcons();
}

/**
 * Render the agent daily call data grid table
 */
function renderAgentTable() {
    const container = document.getElementById('agent-table-container');
    if (!container) return;

    if (agentLogs.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <i data-lucide="database"></i>
                <h3>No Agent Data Found</h3>
                <p>Upload an agent disposition Excel sheet (.xlsx/.xls) in the Import Portal to see analysis metrics here.</p>
            </div>`;
        if (window.lucide) lucide.createIcons();
        return;
    }

    // Sort by date parsed ascending
    const sortedLogs = [...agentLogs].sort((a, b) => new Date(a.date_parsed) - new Date(b.date_parsed));

    // Compute Grand Totals
    const tTotalDisp = sortedLogs.reduce((s, r) => s + r.total_disp, 0);
    const tQueryCount = sortedLogs.reduce((s, r) => s + r.query_count, 0);
    const tAbuse = sortedLogs.reduce((s, r) => s + r.abuse, 0);
    const tAlreadyPaid = sortedLogs.reduce((s, r) => s + r.already_paid, 0);
    const tBranchPtp = sortedLogs.reduce((s, r) => s + r.branch_ptp, 0);
    const tCallDisconnected = sortedLogs.reduce((s, r) => s + r.call_disconnected, 0);
    const tCb = sortedLogs.reduce((s, r) => s + r.cb, 0);
    const tDispute = sortedLogs.reduce((s, r) => s + r.dispute, 0);
    const tFinancialIssue = sortedLogs.reduce((s, r) => s + r.financial_issue, 0);
    const tMedicalIssue = sortedLogs.reduce((s, r) => s + r.medical_issue, 0);
    const tNotConnected = sortedLogs.reduce((s, r) => s + r.not_connected, 0);
    const tNotAnswered = sortedLogs.reduce((s, r) => s + r.not_answered, 0);
    const tVoiceMail = sortedLogs.reduce((s, r) => s + r.voice_mail, 0);
    const tPtp = sortedLogs.reduce((s, r) => s + r.ptp, 0);
    const tRnr = sortedLogs.reduce((s, r) => s + r.rnr, 0);
    const tRtp = sortedLogs.reduce((s, r) => s + r.rtp, 0);
    const tConnected = sortedLogs.reduce((s, r) => s + r.connected, 0);
    const tNotConnectedT = sortedLogs.reduce((s, r) => s + r.not_connected_total, 0);

    let html = `
        <table class="agent-table">
            <thead>
                <tr>
                    <th rowspan="2" style="vertical-align: middle;">Date</th>
                    <th rowspan="2" style="vertical-align: middle;">Total Disp</th>
                    <th rowspan="2" style="vertical-align: middle;">Query count</th>
                    <th colspan="10" style="background: rgba(16, 185, 129, 0.08); color: var(--color-success); font-weight: 800; border-bottom: 2px solid var(--color-success); text-align: center; font-size: 0.75rem; letter-spacing: 0.8px;">Connected Dispositions</th>
                    <th colspan="4" style="background: rgba(239, 68, 68, 0.08); color: var(--color-danger); font-weight: 800; border-bottom: 2px solid var(--color-danger); text-align: center; font-size: 0.75rem; letter-spacing: 0.8px;">Not Connected Dispositions</th>
                    <th colspan="2" style="background: rgba(59, 130, 246, 0.08); color: var(--color-primary); font-weight: 800; border-bottom: 2px solid var(--color-primary); text-align: center; font-size: 0.75rem; letter-spacing: 0.8px;">Summary Totals</th>
                </tr>
                <tr>
                    <th>Abuse</th>
                    <th>Already Paid</th>
                    <th>Branch PTP</th>
                    <th>Call Disc</th>
                    <th>CB</th>
                    <th>Dispute</th>
                    <th>Fin Issue</th>
                    <th>Med Issue</th>
                    <th>PTP</th>
                    <th>RTP</th>
                    <th>Not Conn</th>
                    <th>Not Answered</th>
                    <th>Voice Mail</th>
                    <th>RNR</th>
                    <th>Connected</th>
                    <th>Not Connected</th>
                </tr>
            </thead>
            <tbody>`;

    sortedLogs.forEach(r => {
        html += `
            <tr>
                <td>${r.date_raw}</td>
                <td>${formatNumber(r.total_disp)}</td>
                <td>${formatNumber(r.query_count)}</td>
                <td>${formatNumber(r.abuse)}</td>
                <td>${formatNumber(r.already_paid)}</td>
                <td>${formatNumber(r.branch_ptp)}</td>
                <td>${formatNumber(r.call_disconnected)}</td>
                <td>${formatNumber(r.cb)}</td>
                <td>${formatNumber(r.dispute)}</td>
                <td>${formatNumber(r.financial_issue)}</td>
                <td>${formatNumber(r.medical_issue)}</td>
                <td class="badge-ptp">${formatNumber(r.ptp)}</td>
                <td>${formatNumber(r.rtp)}</td>
                <td>${formatNumber(r.not_connected)}</td>
                <td>${formatNumber(r.not_answered)}</td>
                <td>${formatNumber(r.voice_mail)}</td>
                <td class="badge-rnr">${formatNumber(r.rnr)}</td>
                <td class="badge-connected">${formatNumber(r.connected)}</td>
                <td class="badge-notconn">${formatNumber(r.not_connected_total)}</td>
            </tr>`;
    });

    html += `
            </tbody>
            <tfoot>
                <tr>
                    <td>Grand Total</td>
                    <td>${formatNumber(tTotalDisp)}</td>
                    <td>${formatNumber(tQueryCount)}</td>
                    <td>${formatNumber(tAbuse)}</td>
                    <td>${formatNumber(tAlreadyPaid)}</td>
                    <td>${formatNumber(tBranchPtp)}</td>
                    <td>${formatNumber(tCallDisconnected)}</td>
                    <td>${formatNumber(tCb)}</td>
                    <td>${formatNumber(tDispute)}</td>
                    <td>${formatNumber(tFinancialIssue)}</td>
                    <td>${formatNumber(tMedicalIssue)}</td>
                    <td class="badge-ptp">${formatNumber(tPtp)}</td>
                    <td>${formatNumber(tRtp)}</td>
                    <td>${formatNumber(tNotConnected)}</td>
                    <td>${formatNumber(tNotAnswered)}</td>
                    <td>${formatNumber(tVoiceMail)}</td>
                    <td class="badge-rnr">${formatNumber(tRnr)}</td>
                    <td class="badge-connected">${formatNumber(tConnected)}</td>
                    <td class="badge-notconn">${formatNumber(tNotConnectedT)}</td>
                </tr>
            </tfoot>
        </table>`;

    container.innerHTML = html;
}

/**
 * Initialize charts or update their series data
 */
function initOrUpdateCharts() {
    if (agentLogs.length === 0) return;

    // Sort logs chronologically for series
    const sorted = [...agentLogs].sort((a, b) => new Date(a.date_parsed) - new Date(b.date_parsed));
    const dates = sorted.map(r => r.date_raw);
    const totalDisps = sorted.map(r => r.total_disp);
    const connecteds = sorted.map(r => r.connected);
    const notConnecteds = sorted.map(r => r.not_connected_total);

    const theme = localStorage.getItem('theme') || 'dark';
    const isLight = theme === 'light';
    const gridColor = isLight ? 'rgba(15, 23, 42, 0.05)' : 'rgba(255, 255, 255, 0.04)';
    const foreColor = isLight ? '#475569' : '#94a3b8';

    // Chart 1: Daily Line Volume Chart
    const dailyOptions = {
        chart: {
            type: 'line',
            height: 300,
            foreColor: foreColor,
            toolbar: { show: false },
            background: 'transparent'
        },
        theme: { mode: theme },
        stroke: { curve: 'smooth', width: 4 },
        colors: ['#3b82f6'],
        grid: { borderColor: gridColor },
        series: [{ name: 'Total Dispositions', data: totalDisps }],
        xaxis: { categories: dates, axisBorder: { show: false } },
        yaxis: { labels: { formatter: (v) => formatNumber(Math.round(v)) } },
        tooltip: { theme: theme }
    };

    if (chartDailyInstance) {
        chartDailyInstance.updateOptions(dailyOptions);
    } else {
        chartDailyInstance = new ApexCharts(document.querySelector("#chart-agent-daily"), dailyOptions);
        chartDailyInstance.render();
    }

    // Chart 2: Connected vs Not Connected Overall Donut
    const totalConn = sorted.reduce((s, r) => s + r.connected, 0);
    const totalNotConn = sorted.reduce((s, r) => s + r.not_connected_total, 0);

    const donutOptions = {
        chart: {
            type: 'donut',
            height: 300,
            foreColor: foreColor,
            background: 'transparent'
        },
        theme: { mode: theme },
        colors: ['#10b981', '#f87171'],
        series: [totalConn, totalNotConn],
        labels: ['Connected', 'Not Connected'],
        legend: { position: 'bottom' },
        stroke: { show: false },
        plotOptions: {
            pie: {
                donut: {
                    size: '70%',
                    labels: {
                        show: true,
                        total: {
                            show: true,
                            label: 'Total Calls',
                            formatter: () => formatNumber(totalConn + totalNotConn)
                        }
                    }
                }
            }
        },
        tooltip: { theme: theme }
    };

    if (chartDonutInstance) {
        chartDonutInstance.updateOptions(donutOptions);
    } else {
        chartDonutInstance = new ApexCharts(document.querySelector("#chart-agent-donut"), donutOptions);
        chartDonutInstance.render();
    }

    // Chart 3: Stacked Daily Connected/Not Connected Column Chart
    const stackedOptions = {
        chart: {
            type: 'bar',
            height: 300,
            stacked: true,
            foreColor: foreColor,
            toolbar: { show: false },
            background: 'transparent'
        },
        theme: { mode: theme },
        grid: { borderColor: gridColor },
        colors: ['#10b981', '#f87171'],
        series: [
            { name: 'Connected', data: connecteds },
            { name: 'Not Connected', data: notConnecteds }
        ],
        xaxis: { categories: dates, axisBorder: { show: false } },
        yaxis: { labels: { formatter: (v) => formatNumber(Math.round(v)) } },
        legend: { position: 'bottom' },
        plotOptions: { bar: { columnWidth: '45%' } },
        tooltip: { theme: theme }
    };

    if (chartStackedInstance) {
        chartStackedInstance.updateOptions(stackedOptions);
    } else {
        chartStackedInstance = new ApexCharts(document.querySelector("#chart-agent-stacked"), stackedOptions);
        chartStackedInstance.render();
    }

    // Chart 4: Disposition Breakdown Horizontal Bar Chart
    const catSum = {
        'Abuse': sorted.reduce((s, r) => s + r.abuse, 0),
        'Already Paid': sorted.reduce((s, r) => s + r.already_paid, 0),
        'Branch PTP': sorted.reduce((s, r) => s + r.branch_ptp, 0),
        'Call Disc': sorted.reduce((s, r) => s + r.call_disconnected, 0),
        'CB': sorted.reduce((s, r) => s + r.cb, 0),
        'Dispute': sorted.reduce((s, r) => s + r.dispute, 0),
        'Fin Issue': sorted.reduce((s, r) => s + r.financial_issue, 0),
        'Med Issue': sorted.reduce((s, r) => s + r.medical_issue, 0),
        'Not Conn': sorted.reduce((s, r) => s + r.not_connected, 0),
        'Not Answered': sorted.reduce((s, r) => s + r.not_answered, 0),
        'Voice Mail': sorted.reduce((s, r) => s + r.voice_mail, 0),
        'PTP': sorted.reduce((s, r) => s + r.ptp, 0),
        'RNR': sorted.reduce((s, r) => s + r.rnr, 0),
        'RTP': sorted.reduce((s, r) => s + r.rtp, 0)
    };

    const breakdownEntries = Object.entries(catSum).sort((a, b) => b[1] - a[1]);
    const breakdownLabels = breakdownEntries.map(e => e[0]);
    const breakdownData = breakdownEntries.map(e => e[1]);

    const connectedCats = ['Abuse', 'Already Paid', 'Branch PTP', 'Call Disc', 'CB', 'Dispute', 'Fin Issue', 'Med Issue', 'PTP', 'RTP'];
    const breakdownColors = breakdownLabels.map(label => {
        return connectedCats.includes(label) ? '#10b981' : '#f87171'; // Green for Connected, Red for Not Connected
    });

    const breakdownOptions = {
        chart: {
            type: 'bar',
            height: 320,
            foreColor: foreColor,
            toolbar: { show: false },
            background: 'transparent'
        },
        theme: { mode: theme },
        grid: { borderColor: gridColor },
        colors: breakdownColors,
        series: [{ name: 'Total Cases', data: breakdownData }],
        xaxis: { categories: breakdownLabels, labels: { formatter: (v) => formatNumber(Math.round(v)) } },
        plotOptions: {
            bar: {
                horizontal: true,
                barHeight: '70%',
                borderRadius: 4,
                distributed: true,
                minBarLength: 24  // UX fix to ensure tiny items are hoverable
            }
        },
        dataLabels: {
            enabled: true,
            textAnchor: 'start',
            style: { colors: ['#fff'] },
            formatter: function (val, opt) {
                return opt.w.globals.labels[opt.dataPointIndex] + ": " + formatNumber(val);
            },
            offsetX: 10
        },
        legend: { show: false },
        tooltip: {
            theme: theme,
            intersect: false,
            followCursor: true,
            y: { formatter: (v) => `${formatNumber(v)} cases` }
        }
    };

    if (chartBreakdownInstance) {
        chartBreakdownInstance.updateOptions(breakdownOptions);
    } else {
        chartBreakdownInstance = new ApexCharts(document.querySelector("#chart-agent-breakdown"), breakdownOptions);
        chartBreakdownInstance.render();
    }
}

/**
 * Format helper for numbers
 */
function formatNumber(num) {
    if (num === null || num === undefined) return '0';
    return num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}
