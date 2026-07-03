// upload.js - RBL Bank Gold Loan Voice Bot Dashboard Import Logic

// Guard access check: Redirect non-admin users to login.html
if (sessionStorage.getItem('userRole') !== 'admin') {
    alert('Access Denied: Admin authorization is required to access this page.');
    window.location.href = 'login.html';
}

// Global references
const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('file-input');

const progressContainer = document.getElementById('progress-container');
const progressStatus = document.getElementById('progress-status');
const progressPercent = document.getElementById('progress-percent');
const progressFill = document.getElementById('progress-fill');

const successPanel = document.getElementById('upload-success-panel');
const uploadAnotherBtn = document.getElementById('btn-upload-another');

// Initialize Upload Page
window.addEventListener('DOMContentLoaded', () => {
    // Prevent execution if not admin
    if (sessionStorage.getItem('userRole') !== 'admin') return;

    // Initialize Lucide Icons
    if (window.lucide) {
        lucide.createIcons();
    }

    // Configure Log Out Button
    const logoutBtn = document.getElementById('nav-logout-btn');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', () => {
            sessionStorage.removeItem('userRole');
            sessionStorage.removeItem('isAdmin');
            window.location.href = 'login.html';
        });
    }

    // File Upload Bindings
    setupFileHandlers();

    // Navigation and Action Buttons
    uploadAnotherBtn.addEventListener('click', resetUploader);

    const clearDbBtn = document.getElementById('btn-clear-db');
    if (clearDbBtn) {
        clearDbBtn.addEventListener('click', handleClearDatabase);
    }
});

/**
 * Configure drag-and-drop and manual file picker events
 */
function setupFileHandlers() {
    if (!dropzone) return;

    // Clicking the dropzone opens the file selector
    dropzone.addEventListener('click', () => fileInput.click());

    fileInput.addEventListener('change', (e) => {
        if (e.target.files.length > 0) {
            handleFileSelection(e.target.files[0]);
        }
    });

    // Drag-over styling cues
    dropzone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropzone.classList.add('dragover');
    });

    dropzone.addEventListener('dragleave', () => {
        dropzone.classList.remove('dragover');
    });

    dropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropzone.classList.remove('dragover');
        if (e.dataTransfer.files.length > 0) {
            handleFileSelection(e.dataTransfer.files[0]);
        }
    });
}

/**
 * Validation and routing for selected spreadsheet files
 * @param {File} file 
 */
function handleFileSelection(file) {
    const validExtensions = ['.xlsx', '.xls'];
    const fileName = file.name.toLowerCase();
    const isValid = validExtensions.some(ext => fileName.endsWith(ext));

    if (!isValid) {
        alert('Invalid file format. Please upload an Excel spreadsheet (.xlsx or .xls file).');
        return;
    }

    // Limit maximum size to 25MB
    if (file.size > 25 * 1024 * 1024) {
        alert('File size exceeds the 25MB limit. Please upload a smaller log file.');
        return;
    }

    // Start parser workflow
    processExcelFile(file);
}

/**
 * Asynchronous Reader and SheetJS compiler
 * @param {File} file 
 */
function processExcelFile(file) {
    // Toggle views
    dropzone.style.display = 'none';
    progressContainer.style.display = 'block';
    updateProgress(10, 'Reading spreadsheet binary...');

    const reader = new FileReader();

    reader.onload = function(e) {
        updateProgress(35, 'Compiling sheet bytes...');
        
        // Timeout to let DOM progress bar render before blocking Excel parser starts
        setTimeout(async () => {
            try {
                const arrayBuffer = e.target.result;
                const data = new Uint8Array(arrayBuffer);
                
                updateProgress(50, 'Analyzing sheet structure...');
                const workbook = XLSX.read(data, { type: 'array', cellDates: true });
                
                const firstSheetName = workbook.SheetNames[0];
                const worksheet = workbook.Sheets[firstSheetName];
                
                updateProgress(70, 'Loading and analyzing columns...');
                const rawRows = XLSX.utils.sheet_to_json(worksheet);
                
                if (rawRows.length === 0) {
                    throw new Error('Spreadsheet appears to contain no data rows.');
                }

                // Analyze first row columns to detect sheet type
                const firstRow = rawRows[0];
                const keys = Object.keys(firstRow).map(k => k.toLowerCase().trim());

                // CC - Call Disposition_Query format: has 'call disconnected', 'rnr', 'not connected'
                const isAgentFile = keys.some(k => k.includes('call disconnected') || k === 'rnr' || k.includes('not connected') || k.includes('not answered'));

                // Campaign Dispositions summary: has 'data recvd', 'base', 'ptp' as key col
                const isCampaignFile = !isAgentFile && keys.some(k => k.includes('data recvd') || k.includes('base') || k === 'ptp' || k === 'query');

                if (isAgentFile) {
                    updateProgress(80, 'Detected Agent Call Disposition file. Normalizing...');
                    // Filter out Grand Total and blank rows
                    const dataRows = rawRows.filter(row => {
                        const dateVal = String(row['Date'] || row['date'] || '').trim().toLowerCase();
                        return dateVal && dateVal !== 'grand total' && dateVal !== 'date';
                    });
                    const normalizedLogs = dataRows.map(row => normalizeAgentData(row));

                    updateProgress(90, `Saving ${normalizedLogs.length} agent daily records...`);
                    const stats = await saveAgentLogs(normalizedLogs);

                    updateProgress(100, 'Agent Record Import Completed!');
                    setTimeout(() => {
                        displayAgentImportStats(normalizedLogs, stats);
                    }, 300);

                } else if (isCampaignFile) {
                    updateProgress(80, 'Detected Campaign Dispositions summary file. Normalizing...');
                    const normalizedLogs = rawRows.map(row => normalizeCampaignData(row));

                    updateProgress(90, `Updating campaign database with ${normalizedLogs.length} run dates...`);
                    const stats = await saveCampaignLogs(normalizedLogs);

                    updateProgress(100, 'Campaign Import Completed!');
                    setTimeout(() => {
                        displayCampaignImportStats(normalizedLogs, stats);
                    }, 300);
                } else {
                    updateProgress(80, 'Detected Dialer Call Log file. Normalizing...');
                    const normalizedLogs = rawRows.map(row => normalizeLogData(row));

                    updateProgress(90, `Updating call logs database with ${normalizedLogs.length} calls...`);
                    const stats = await saveLogs(normalizedLogs);

                    updateProgress(100, 'Call Log Import Completed!');
                    setTimeout(() => {
                        displayCallLogImportStats(normalizedLogs, stats);
                    }, 300);
                }

            } catch (err) {
                console.error('File import error:', err);
                alert('Parsing failed: ' + err.message + '\nPlease check that the file is not corrupted and matches the RBL Gold Bot log layouts.');
                resetUploader();
            }
        }, 150);
    };

    reader.onerror = () => {
        alert('Error reading log file. Please check permissions and try again.');
        resetUploader();
    };

    reader.readAsArrayBuffer(file);
}

/**
 * Update visual progress bars
 * @param {Number} pct 
 * @param {String} statusMsg 
 */
function updateProgress(pct, statusMsg) {
    progressPercent.textContent = `${pct}%`;
    progressStatus.textContent = statusMsg;
    progressFill.style.width = `${pct}%`;
}

/**
 * Computes and renders stats summary for Dialer Call Log formats
 */
function displayCallLogImportStats(logs, stats) {
    progressContainer.style.display = 'none';
    successPanel.style.display = 'block';

    const totalRecords = stats ? stats.total : logs.length;
    const addedCount = stats ? stats.added : logs.length;
    const skippedCount = stats ? stats.skipped : 0;
    
    const successes = logs.filter(l => l.call_status === 'succ').length;
    const failures = logs.filter(l => l.call_status === 'fail').length;
    // Count only exact 'PTP' or 'FUTURE PTP' dispositions (as in Excel)
    const ptps = logs.filter(l => {
        if (!l.disposition) return false;
        const d = l.disposition.trim().toUpperCase();
        return d === 'PTP' || d === 'FUTURE PTP';
    }).length;

    // Update labels and values
    document.getElementById('import-success-title').textContent = 'Dialer Call Logs Imported!';
    
    let descText = `The client-side browser database (IndexedDB) has been successfully updated. Read ${formatNumber(totalRecords)} rows from Excel.`;
    if (stats) {
        if (skippedCount > 0) {
            descText += ` Saved ${formatNumber(addedCount)} records; skipped ${formatNumber(skippedCount)} duplicates.`;
        } else {
            descText += ` All ${formatNumber(addedCount)} records saved successfully.`;
        }
    }
    descText += ' Go to Call Analytics to view details.';
    
    document.getElementById('import-success-desc').textContent = descText;
    
    document.getElementById('lbl-stat-1').textContent = 'TOTAL CALLS SAVED';
    document.getElementById('lbl-stat-2').textContent = 'CONNECTED / FAIL';
    document.getElementById('lbl-stat-3').textContent = 'PTP INTENTS RECORDED';

    // Show addedCount (actually saved) so it matches the dashboard count
    document.getElementById('stat-total-records').textContent = formatNumber(addedCount);
    document.getElementById('stat-success-fail').textContent = `${formatNumber(successes)} / ${formatNumber(failures)}`;
    document.getElementById('stat-ptp-count').textContent = formatNumber(ptps);
    
    const redirectBtn = document.getElementById('btn-view-analytics');
    redirectBtn.href = 'index.html';
    redirectBtn.innerHTML = '<i data-lucide="layout-dashboard"></i> View Call Analytics';

    if (window.lucide) lucide.createIcons();
}

/**
 * Computes and renders stats summary for Campaign Disposition formats
 */
function displayCampaignImportStats(logs, stats) {
    progressContainer.style.display = 'none';
    successPanel.style.display = 'block';

    const totalRuns = stats ? stats.total : logs.length;
    const addedCount = stats ? stats.added : logs.length;
    const updatedCount = stats ? stats.updated : 0;
    
    let totalBase = 0;
    let totalPtp = 0;

    logs.forEach(l => {
        totalBase += l.base_count || 0;
        totalPtp += l.details ? (l.details.ptp || 0) : 0;
    });

    // Update labels and values
    document.getElementById('import-success-title').textContent = 'Campaign Dispositions Summary Imported!';
    
    let descText = 'The client-side campaign database (IndexedDB) has been successfully updated with the Campaign run summaries.';
    if (stats) {
        descText += ` Added ${formatNumber(addedCount)} new dates; updated ${formatNumber(updatedCount)} existing dates.`;
    }
    descText += ' Go to Summary to view details.';
    
    document.getElementById('import-success-desc').textContent = descText;

    document.getElementById('lbl-stat-1').textContent = 'TOTAL RUN DATES';
    document.getElementById('lbl-stat-2').textContent = 'TOTAL LEADS DIALED';
    document.getElementById('lbl-stat-3').textContent = 'TOTAL PTP INTENTS';

    document.getElementById('stat-total-records').textContent = formatNumber(totalRuns);
    document.getElementById('stat-success-fail').textContent = formatNumber(totalBase);
    document.getElementById('stat-ptp-count').textContent = formatNumber(totalPtp);
    
    const redirectBtn = document.getElementById('btn-view-analytics');
    redirectBtn.href = 'disposition.html';
    redirectBtn.innerHTML = '<i data-lucide="bar-chart-3"></i> View Summary';

    if (window.lucide) lucide.createIcons();
}

/**
 * Computes and renders stats summary for Agent Call Disposition (CC) format
 */
function displayAgentImportStats(logs, stats) {
    progressContainer.style.display = 'none';
    successPanel.style.display = 'block';

    const totalDays  = stats ? stats.added  : logs.length;
    const updatedDays = stats ? stats.updated : 0;
    const totalCalls = logs.reduce((s, l) => s + (l.grand_total || 0), 0);
    const totalPtp   = logs.reduce((s, l) => s + (l.ptp || 0), 0);
    const totalConn  = logs.reduce((s, l) => s + (l.connected || 0), 0);
    const totalNotC  = logs.reduce((s, l) => s + (l.not_connected_total || 0), 0);

    document.getElementById('import-success-title').textContent = 'Agent Call Records Imported!';

    let descText = `Agent CC disposition data successfully saved to database.`;
    if (stats) {
        descText += ` Saved ${totalDays} new date${totalDays !== 1 ? 's' : ''}`;
        if (updatedDays > 0) descText += `, updated ${updatedDays} existing`;
        descText += '. Go to Agent Records to view details.';
    }
    document.getElementById('import-success-desc').textContent = descText;

    document.getElementById('lbl-stat-1').textContent = 'TOTAL CONTACTS';
    document.getElementById('lbl-stat-2').textContent = 'CONNECTED / NOT CONNECTED';
    document.getElementById('lbl-stat-3').textContent = 'PTP COUNT';

    document.getElementById('stat-total-records').textContent = formatNumber(totalCalls);
    document.getElementById('stat-success-fail').textContent  = `${formatNumber(totalConn)} / ${formatNumber(totalNotC)}`;
    document.getElementById('stat-ptp-count').textContent     = formatNumber(totalPtp);

    const redirectBtn = document.getElementById('btn-view-analytics');
    redirectBtn.href = 'agent.html';
    redirectBtn.innerHTML = '<i data-lucide="users"></i> View Agent Records';

    if (window.lucide) lucide.createIcons();
}

/**
 * Return file uploader panel back to initial state
 */
function resetUploader() {
    successPanel.style.display = 'none';
    progressContainer.style.display = 'none';
    dropzone.style.display = 'flex';
    fileInput.value = '';
    updateProgress(0, '');
}


/**
 * Clears both Call logs and Campaign logs databases and prevents automatic reload.
 */
async function handleClearDatabase() {
    const confirmation = confirm('This will erase ALL records (call logs, campaign and agent records) from the browser database and keep the dashboard empty. \n\nAre you sure you want to continue?');
    if (!confirmation) return;

    // Toggle loader views
    dropzone.style.display = 'none';
    successPanel.style.display = 'none';
    progressContainer.style.display = 'block';

    updateProgress(15, 'Clearing call logs database...');

    try {
        await clearDB();
        updateProgress(45, 'Clearing campaign summaries database...');
        await clearCampaignDB();
        updateProgress(75, 'Clearing agent call records database...');
        await clearAgentDB();

        // Prevent automatic load of default files on dashboard pages
        localStorage.setItem('prevent_auto_load', 'true');

        updateProgress(100, 'All databases cleared successfully!');

        setTimeout(() => {
            alert('All databases have been successfully cleared. The dashboards will now be empty.');
            resetUploader();
            window.location.href = 'index.html';
        }, 800);
    } catch (err) {
        alert('Clear failed: ' + err.message);
        resetUploader();
    }
}

/**
 * Formatting helpers
 */
function formatNumber(num) {
    return num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}
