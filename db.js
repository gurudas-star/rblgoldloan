// db.js - RBL Bank Gold Loan Voice Bot Dashboard IndexedDB Service

const DB_NAME = 'RBLVoiceBotDB';
const DB_VERSION = 4;
const STORE_NAME = 'call_logs';
const CAMPAIGN_STORE_NAME = 'campaign_dispositions';
const AGENT_STORE_NAME = 'agent_call_records';

/**
 * Build a stable duplicate-detection key for a call log.
 * Uses msisdn + timestamp truncated to the minute (ignoring seconds)
 * so that minor Excel date-parsing variations don't break dedup.
 * @param {Number|String} msisdn
 * @param {String} record_at_queue  - ISO-like string "YYYY-MM-DDTHH:mm:ss"
 * @returns {String}
 */
function makeLogKey(msisdn, record_at_queue) {
    // Keep only up to the minute: "YYYY-MM-DDTHH:mm"
    const ts = record_at_queue ? String(record_at_queue).substring(0, 16) : '';
    return `${msisdn}_${ts}`;
}

/**
 * Open connection to IndexedDB
 * @returns {Promise<IDBDatabase>}
 */
function openDB() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);

        request.onerror = (event) => {
            console.error('Database error:', event.target.error);
            reject(event.target.error);
        };

        request.onsuccess = (event) => {
            resolve(event.target.result);
        };

        request.onupgradeneeded = (event) => {
            const db = event.target.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                db.createObjectStore(STORE_NAME, { keyPath: 'id', autoIncrement: true });
                console.log(`Object store '${STORE_NAME}' created.`);
            }
            if (!db.objectStoreNames.contains(CAMPAIGN_STORE_NAME)) {
                db.createObjectStore(CAMPAIGN_STORE_NAME, { keyPath: 'id', autoIncrement: true });
                console.log(`Object store '${CAMPAIGN_STORE_NAME}' created.`);
            }
            if (!db.objectStoreNames.contains(AGENT_STORE_NAME)) {
                db.createObjectStore(AGENT_STORE_NAME, { keyPath: 'id', autoIncrement: true });
                console.log(`Object store '${AGENT_STORE_NAME}' created.`);
            }
        };
    });
}

/**
 * Save an array of call logs to IndexedDB
 * @param {Array<Object>} logs 
 * @returns {Promise<void>}
 */
async function saveLogs(logs) {
    const db = await openDB();
    const existing = await getLogs();

    // Build a Set of keys from EXISTING DB records.
    // Key = msisdn + timestamp-to-minute, so minor second-level parsing
    // differences in Excel dates don't cause false "not a duplicate" results.
    const existingKeys = new Set(
        existing
            .filter(l => l.msisdn && l.record_at_queue)
            .map(l => makeLogKey(l.msisdn, l.record_at_queue))
    );

    const uniqueLogsToSave = [];
    const localKeys = new Set(); // dedup within the current upload batch as well
    let skippedCount = 0;

    for (let i = 0; i < logs.length; i++) {
        const log = logs[i];

        if (!log.msisdn || !log.record_at_queue) {
            // Row has no unique key — still save it (it's a valid call record,
            // just missing phone/timestamp). Use a positional sentinel so it
            // is never matched as a duplicate of a keyed record.
            uniqueLogsToSave.push(log);
            continue;
        }

        const key = makeLogKey(log.msisdn, log.record_at_queue);
        if (!existingKeys.has(key) && !localKeys.has(key)) {
            localKeys.add(key);
            uniqueLogsToSave.push(log);
        } else {
            skippedCount++; // True duplicate — already in DB or earlier in this batch
        }
    }

    const stats = {
        total: logs.length,
        added: uniqueLogsToSave.length,
        skipped: skippedCount
    };

    if (uniqueLogsToSave.length === 0) {
        console.log('No new call logs to add (all duplicates).');
        return stats;
    }

    return new Promise((resolve, reject) => {
        const transaction = db.transaction([STORE_NAME], 'readwrite');
        const store = transaction.objectStore(STORE_NAME);

        console.log(`Adding ${uniqueLogsToSave.length} new records to IndexedDB (skipped ${stats.skipped} duplicates)...`);
        for (const log of uniqueLogsToSave) {
            store.add(log); // use add() not put() to avoid accidental overwrites
        }

        transaction.oncomplete = () => {
            console.log('Successfully saved new logs to database.');
            resolve(stats);
        };

        transaction.onerror = (event) => {
            console.error('Transaction failed:', event.target.error);
            reject(event.target.error);
        };
    });
}

/**
 * Fetch all call logs from IndexedDB
 * @returns {Promise<Array<Object>>}
 */
async function getLogs() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction([STORE_NAME], 'readonly');
        const store = transaction.objectStore(STORE_NAME);
        const request = store.getAll();

        request.onsuccess = () => {
            resolve(request.result || []);
        };

        request.onerror = (event) => {
            reject(event.target.error);
        };
    });
}

/**
 * Clear all records from IndexedDB
 * @returns {Promise<void>}
 */
async function clearDB() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction([STORE_NAME], 'readwrite');
        const store = transaction.objectStore(STORE_NAME);
        const request = store.clear();

        request.onsuccess = () => {
            console.log('Database cleared.');
            resolve();
        };

        request.onerror = (event) => {
            reject(event.target.error);
        };
    });
}

/**
 * Normalizes Excel row data into structured database fields
 * @param {Object} row 
 * @returns {Object}
 */
function normalizeLogData(row) {
    const getVal = (keys) => {
        for (const k of keys) {
            if (row[k] !== undefined) return row[k];
        }
        return null;
    };

    const mdn = getVal(['msisdn', 'MSISDN', 'Msisdn', 'Phone', 'PHONE', 'mobile', 'Mobile']);
    const recordAtQueueRaw = getVal(['record_at_queue', 'Record At Queue', 'RECORD_AT_QUEUE', 'time', 'Time', 'Date', 'date']);
    const callStatus = getVal(['call_status', 'Call Status', 'CALL_STATUS', 'Status', 'status']);
    const errCode = getVal(['err_code', 'Error Code', 'ERR_CODE', 'err_code', 'error_code', 'code', 'Code']);
    const attempt = getVal(['Attempt', 'attempt', 'ATTEMPT', 'Attempts', 'attempts']);
    const maskedAcctNo = getVal(['MASKED_ACCT_NO', 'masked_acct_no', 'Masked Acct No', 'Account No', 'account_no', 'Account']);
    const disposition = getVal(['Disposition', 'disposition', 'DISPOSITION', 'disp', 'Disp']);
    const summary = getVal(['summary', 'Summary', 'SUMMARY']);
    const transcription = getVal(['Transcription', 'transcription', 'TRANSCRIPTION', 'transcript', 'Transcript']);
    // Note: Duration column does not exist in the current RBL Excel dataset.
    // Keeping duration field for future compatibility if added to the log format.
    const duration = getVal(['Duration', 'duration', 'DURATION', 'talk_time', 'TalkTime', 'Talk Time', 'call_duration', 'Call Duration', 'dur']);

    // Check if valid date
    const isValidDate = (d) => d instanceof Date && !isNaN(d.getTime());

    // Format Date to local ISO string YYYY-MM-DDTHH:mm:ss
    const toLocalISOString = (d) => {
        const pad = (n) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    };

    let record_at_queue = null;
    if (recordAtQueueRaw) {
        let d = null;
        if (recordAtQueueRaw instanceof Date) {
            d = recordAtQueueRaw;
        } else if (typeof recordAtQueueRaw === 'number') {
            // Excel serial date offset (Excel uses Dec 30, 1899 as epoch for bug compatibility)
            d = new Date((recordAtQueueRaw - 25569) * 86400 * 1000);
        } else {
            d = new Date(recordAtQueueRaw);
        }
        if (isValidDate(d)) {
            record_at_queue = toLocalISOString(d);
        }
    }

    const isBlankValue = (v) => {
        const s = String(v).trim().toLowerCase();
        return !v || s === '' || s === 'nan' || s === 'na' || s === 'n/a' || s === 'none' || s === 'null';
    };

    return {
        msisdn: mdn ? Number(mdn) : null,
        record_at_queue: record_at_queue,
        call_status: callStatus ? String(callStatus).trim().toLowerCase() : 'fail',
        err_code: errCode !== null && errCode !== undefined ? Number(errCode) : 19,
        attempt: attempt ? Number(attempt) : 1,
        masked_acct_no: maskedAcctNo ? String(maskedAcctNo).trim() : '',
        duration: duration !== null && duration !== undefined && !isNaN(Number(duration)) ? Number(duration) : 0,
        disposition: !isBlankValue(disposition) ? String(disposition).trim() : null,
        summary: !isBlankValue(summary) ? String(summary).trim() : null,
        transcription: !isBlankValue(transcription) ? String(transcription).trim() : null
    };
}

/**
 * Automatically loads the default Excel log if the database is empty.
 * If no default file is available (e.g. after DB clear), returns an
 * empty array so the dashboard opens cleanly instead of freezing.
 * @returns {Promise<Array<Object>>}
 */
async function checkAndInitializeDB() {
    // ── Step 1: Check existing data ──────────────────────────────────────────
    let logs = await getLogs();
    if (logs.length > 0) {
        console.log('Database already initialized with', logs.length, 'records.');
        return logs;
    }

    // ── Step 1.5: Check if auto-load is disabled by user clearing database ──
    if (localStorage.getItem('prevent_auto_load') === 'true') {
        console.log('Auto-loading default log file is prevented by user action.');
        window.dispatchEvent(new CustomEvent('db-init-status', {
            detail: { status: 'empty', message: 'Database cleared – upload new file.' }
        }));
        return [];
    }

    // ── Step 2: DB is empty – try to auto-load default Excel file ────────────
    console.log('Database is empty. Attempting to load default log file...');
    window.dispatchEvent(new CustomEvent('db-init-status', {
        detail: { status: 'loading', message: 'Looking for default RBL log file...' }
    }));

    // Try candidate filenames in order
    const candidates = [
        'rbl_gold_data.xlsx',
        'RBL_Gold_BOT_05thJun26_LOG%20(2)-%20Guru%20dashboard%20(1).xlsx',
        'RBL_Gold_BOT_05thJun26_LOG%20(2)-%20Guru%20dashboard.xlsx'
    ];

    let response = null;
    for (const filename of candidates) {
        try {
            const r = await fetch(filename);
            if (r.ok) {
                response = r;
                console.log('Default file found:', filename);
                break;
            }
        } catch (_) {
            // Try next candidate
        }
    }

    // ── Step 3: No file found → open dashboard empty ─────────────────────────
    if (!response || !response.ok) {
        console.warn('No default log file found. Opening dashboard with empty data.');
        window.dispatchEvent(new CustomEvent('db-init-status', {
            detail: { status: 'empty', message: 'No data found – opening dashboard.' }
        }));
        return []; // Dashboard opens cleanly; user uploads via Upload Portal
    }

    // ── Step 4: Parse and save the found file ────────────────────────────────
    try {
        window.dispatchEvent(new CustomEvent('db-init-status', {
            detail: { status: 'parsing', message: 'Parsing Excel spreadsheet... This may take a few seconds.' }
        }));

        const arrayBuffer = await response.arrayBuffer();
        const data = new Uint8Array(arrayBuffer);
        const workbook = XLSX.read(data, { type: 'array', cellDates: true });
        const firstSheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheetName];

        window.dispatchEvent(new CustomEvent('db-init-status', {
            detail: { status: 'normalizing', message: 'Normalizing call record columns...' }
        }));

        const rawRows = XLSX.utils.sheet_to_json(worksheet);
        const normalizedLogs = rawRows.map(normalizeLogData);

        window.dispatchEvent(new CustomEvent('db-init-status', {
            detail: { status: 'saving', message: `Saving ${normalizedLogs.length} call logs to database...` }
        }));

        await saveLogs(normalizedLogs);

        window.dispatchEvent(new CustomEvent('db-init-status', {
            detail: { status: 'success', message: 'Initialization complete!' }
        }));

        return normalizedLogs;
    } catch (parseError) {
        console.error('Failed to parse default file:', parseError);
        // Still open dashboard empty rather than freezing
        window.dispatchEvent(new CustomEvent('db-init-status', {
            detail: { status: 'empty', message: 'Could not parse file. Please upload your Excel log.' }
        }));
        return [];
    }
}

/**
 * Save an array of campaign logs to IndexedDB
 * @param {Array<Object>} logs 
 * @returns {Promise<void>}
 */
async function saveCampaignLogs(logs) {
    const db = await openDB();
    const existing = await getCampaignLogs();

    let addedCount = 0;
    let updatedCount = 0;

    // Step 1: Deduplicate within the incoming batch — keep the last occurrence per date.
    const incomingMap = new Map();
    for (const log of logs) {
        if (log.date_parsed) {
            incomingMap.set(log.date_parsed, log);
        }
    }
    const filteredLogs = Array.from(incomingMap.values());

    // Step 2: Build a lookup of existing records by date_parsed for O(1) access.
    const existingByDate = new Map();
    for (const r of existing) {
        if (r.date_parsed) existingByDate.set(r.date_parsed, r);
    }

    return new Promise((resolve, reject) => {
        const transaction = db.transaction([CAMPAIGN_STORE_NAME], 'readwrite');
        const store = transaction.objectStore(CAMPAIGN_STORE_NAME);

        console.log(`Processing ${filteredLogs.length} unique campaign records (${logs.length - filteredLogs.length} within-batch duplicates removed)...`);

        for (const log of filteredLogs) {
            const existingRecord = existingByDate.get(log.date_parsed);
            if (existingRecord) {
                // Preserve the existing DB id so put() updates instead of inserting a new row.
                log.id = existingRecord.id;
                updatedCount++;
            } else {
                addedCount++;
            }
            store.put(log);
        }

        transaction.oncomplete = () => {
            console.log('Successfully saved campaign logs to database.');
            resolve({
                total: logs.length,
                added: addedCount,
                updated: updatedCount,
                skipped: logs.length - filteredLogs.length
            });
        };

        transaction.onerror = (event) => {
            console.error('Transaction failed:', event.target.error);
            reject(event.target.error);
        };
    });
}

/**
 * Fetch all campaign logs from IndexedDB
 * @returns {Promise<Array<Object>>}
 */
async function getCampaignLogs() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction([CAMPAIGN_STORE_NAME], 'readonly');
        const store = transaction.objectStore(CAMPAIGN_STORE_NAME);
        const request = store.getAll();

        request.onsuccess = () => {
            resolve(request.result || []);
        };

        request.onerror = (event) => {
            reject(event.target.error);
        };
    });
}

/**
 * Clear all campaign records from IndexedDB
 * @returns {Promise<void>}
 */
async function clearCampaignDB() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction([CAMPAIGN_STORE_NAME], 'readwrite');
        const store = transaction.objectStore(CAMPAIGN_STORE_NAME);
        const request = store.clear();

        request.onsuccess = () => {
            console.log('Campaign database cleared.');
            resolve();
        };

        request.onerror = (event) => {
            reject(event.target.error);
        };
    });
}

/**
 * Normalizes Excel row data into structured campaign database fields
 * @param {Object} row 
 * @returns {Object}
 */
function normalizeCampaignData(row) {
    // Case-insensitive key lookup (same pattern as normalizeAgentData)
    const getVal = (keys) => {
        for (const k of keys) {
            const found = Object.keys(row).find(rk => rk.trim().toLowerCase() === k.toLowerCase());
            if (found !== undefined && row[found] !== undefined && row[found] !== null) return row[found];
        }
        return 0;
    };
    
    const getStr = (keys) => {
        for (const k of keys) {
            const found = Object.keys(row).find(rk => rk.trim().toLowerCase() === k.toLowerCase());
            if (found !== undefined && row[found] !== undefined && row[found] !== null) return String(row[found]).trim();
        }
        return '';
    };

    const dateRaw = getStr(['Date', 'date', 'DATE']);
    // 'Base count' is the exact header in rbl.xlsx — case-insensitive match covers all variants
    const baseCount = Number(getVal(['Base count', 'Base Count', 'Base - count data recvd from client ', 'base', 'Base', 'Total Leads', 'Base Count']));
    const succCount = Number(getVal(['Succ', 'succ', 'Success', 'success', 'SUCCESS']));
    const failCount = Number(getVal(['Fail', 'fail', 'Failure', 'failure', 'FAILURE']));
    const dispTotal = Number(getVal(['Disposition', 'disposition', 'DISPOSITION']));

    // Details columns
    const alreadyPaid = Number(getVal(['ALREADY PAID', 'Already Paid', 'already_paid']));
    const callBack = Number(getVal(['CALL BACK', 'Call Back', 'call_back', 'CALLBACK']));
    const languageBarrier = Number(getVal(['LANGUAGE BARRIER', 'Language Barrier', 'language_barrier']));
    const naCount = Number(getVal(['NA', 'na', 'N/A', 'Na']));
    const parkQuestion = Number(getVal(['PARKQUESTION', 'Park Question', 'park_question', 'ParkQuestion']));
    const ptp = Number(getVal(['PTP', 'ptp']));
    const query = Number(getVal(['QUERY', 'query', 'Query']));
    const rtp = Number(getVal(['RTP', 'rtp']));

    const parsedDate = parseCampaignDate(dateRaw);

    return {
        date_raw: dateRaw,
        date_parsed: parsedDate,
        base_count: baseCount,
        success_count: succCount,
        fail_count: failCount,
        disposition_count: dispTotal || (alreadyPaid + callBack + languageBarrier + naCount + parkQuestion + ptp + query + rtp),
        details: {
            already_paid: alreadyPaid,
            call_back: callBack,
            language_barrier: languageBarrier,
            na: naCount,
            park_question: parkQuestion,
            ptp: ptp,
            query: query,
            rtp: rtp
        }
    };
}

/**
 * Parses arbitrary campaign run date string to standard YYYY-MM-DD
 * @param {String} dateStr 
 * @returns {String}
 */
function parseCampaignDate(dateStr) {
    if (!dateStr) return '2026-04-01';
    
    const cleaned = dateStr.trim().toLowerCase();
    
    let year = 2026;
    const yearMatch = cleaned.match(/\b(202\d)\b/);
    if (yearMatch) {
        year = parseInt(yearMatch[1]);
    }
    
    const dayMatch = cleaned.match(/^(\d+)(?:st|nd|rd|th)?/i);
    let day = 1;
    if (dayMatch) {
        day = parseInt(dayMatch[1]);
    }
    
    const months = [
        'january', 'february', 'march', 'april', 'may', 'june',
        'july', 'august', 'september', 'october', 'november', 'december'
    ];
    const monthAbbreviations = [
        'jan', 'feb', 'mar', 'apr', 'may', 'jun',
        'jul', 'aug', 'sep', 'oct', 'nov', 'dec'
    ];
    
    let monthIdx = 3; // Default to April
    for (let i = 0; i < 12; i++) {
        if (cleaned.includes(months[i]) || cleaned.includes(monthAbbreviations[i])) {
            monthIdx = i;
            break;
        }
    }
    
    const pad = (n) => String(n).padStart(2, '0');
    return `${year}-${pad(monthIdx + 1)}-${pad(day)}`;
}

/**
 * Automatically loads the default Campaign Excel log if the campaign database is empty.
 * @returns {Promise<Array<Object>>}
 */
async function checkAndInitializeCampaignDB() {
    let logs = await getCampaignLogs();
    if (logs.length > 0) {
        console.log('Campaign database already initialized with', logs.length, 'records.');
        return logs;
    }

    // ── Check if auto-load is disabled by user clearing database ──
    if (localStorage.getItem('prevent_auto_load') === 'true') {
        console.log('Auto-loading default campaign file is prevented by user action.');
        window.dispatchEvent(new CustomEvent('campaign-db-init-status', {
            detail: { status: 'empty', message: 'Campaign database cleared – upload new file.' }
        }));
        return [];
    }

    console.log('Campaign database is empty. Attempting to load default campaign file (detail.xlsx)...');
    
    window.dispatchEvent(new CustomEvent('campaign-db-init-status', {
        detail: { status: 'loading', message: 'Fetching campaign details...' }
    }));

    try {
        const response = await fetch('detail.xlsx');
        if (!response.ok) {
            throw new Error('Default file detail.xlsx not found on server.');
        }

        const arrayBuffer = await response.arrayBuffer();
        const data = new Uint8Array(arrayBuffer);
        const workbook = XLSX.read(data, { type: 'array', cellDates: true });
        const firstSheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheetName];

        const rawRows = XLSX.utils.sheet_to_json(worksheet);
        const normalizedLogs = rawRows.map(normalizeCampaignData);

        await saveCampaignLogs(normalizedLogs);
        
        window.dispatchEvent(new CustomEvent('campaign-db-init-status', {
            detail: { status: 'success', message: 'Campaign database initialized!' }
        }));

        return normalizedLogs;
    } catch (err) {
        console.warn('Failed to initialize campaign DB automatically:', err);
        window.dispatchEvent(new CustomEvent('campaign-db-init-status', {
            detail: { status: 'empty', message: 'Could not load campaign. Please upload spreadsheet.' }
        }));
        return [];
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// AGENT CALL RECORDS — CC - Call Disposition_Query sheet functions
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Normalize a raw CC - Call Disposition_Query Excel row into a structured record.
 * @param {Object} row
 * @returns {Object}
 */
function normalizeAgentData(row) {
    const getVal = (keys) => {
        for (const k of keys) {
            const found = Object.keys(row).find(rk => rk.trim().toLowerCase() === k.toLowerCase());
            if (found !== undefined && row[found] !== undefined && row[found] !== null) return row[found];
        }
        return 0;
    };
    const getStr = (keys) => {
        for (const k of keys) {
            const found = Object.keys(row).find(rk => rk.trim().toLowerCase() === k.toLowerCase());
            if (found !== undefined && row[found] !== undefined && row[found] !== null) return String(row[found]).trim();
        }
        return '';
    };

    const dateRaw = getStr(['date', 'Date', 'DATE']);

    const n = (v) => { const x = Number(v); return isNaN(x) ? 0 : x; };

    const abuse          = n(getVal(['Abuse', 'abuse']));
    const alreadyPaid    = n(getVal(['Already paid', 'Already Paid', 'already paid', 'already_paid']));
    const branchPtp      = n(getVal(['Branch  PTP', 'Branch PTP', 'branch ptp', 'branch_ptp']));
    const callDisc       = n(getVal(['Call disconnected', 'call disconnected', 'call_disconnected']));
    const cb             = n(getVal(['CB', 'cb']));
    const dispute        = n(getVal(['Dispute', 'dispute']));
    const financialIssue = n(getVal(['Financial issue', 'financial issue', 'financial_issue']));
    const medicalIssue   = n(getVal(['Medical issue', 'medical issue', 'medical_issue']));
    const notConnected   = n(getVal(['Not connected', 'not connected', 'not_connected']));
    const notAnswered    = n(getVal(['Not Answered', 'not answered', 'not_answered']));
    const voiceMail      = n(getVal(['Voice mail', 'voice mail', 'voicemail', 'Voice Mail']));
    const ptp            = n(getVal(['PTP', 'ptp']));
    const rnr            = n(getVal(['RNR', 'rnr']));
    const rtp            = n(getVal(['RTP', 'rtp']));
    const grandTotal     = n(getVal(['Grand Total', 'grand total', 'grand_total']));
    const totalDisp      = n(getVal(['Total Disposition', 'total disposition', 'total_disposition']));
    const queryCount     = n(getVal(['Query count', 'query count', 'query_count']));

    // Connected = all dispositions except Not Connected / Not Answered / Voice mail / RNR / Call Disconnected
    // Call Disconnected is treated as Not Connected (matches Excel breakdown)
    const connected    = abuse + alreadyPaid + branchPtp + cb + dispute + financialIssue + medicalIssue + ptp + rtp;
    const notConnTotal = notConnected + notAnswered + voiceMail + rnr + callDisc;

    return {
        date_raw:        dateRaw,
        date_parsed:     parseAgentDate(dateRaw),
        total_disp:      totalDisp  || grandTotal,
        query_count:     queryCount,
        grand_total:     grandTotal || totalDisp,
        abuse,
        already_paid:    alreadyPaid,
        branch_ptp:      branchPtp,
        call_disconnected: callDisc,
        cb,
        dispute,
        financial_issue: financialIssue,
        medical_issue:   medicalIssue,
        not_connected:   notConnected,
        not_answered:    notAnswered,
        voice_mail:      voiceMail,
        ptp,
        rnr,
        rtp,
        connected,
        not_connected_total: notConnTotal
    };
}

/**
 * Parse agent report date strings like "1st June 2026", "4th June2026" to YYYY-MM-DD.
 * @param {String} dateStr
 * @returns {String}
 */
function parseAgentDate(dateStr) {
    if (!dateStr) return '2026-06-01';
    const cleaned = dateStr.trim().toLowerCase().replace(/([a-z])(\d)/g, '$1 $2');

    const months = ['january','february','march','april','may','june','july','august','september','october','november','december'];
    const monthAbbr = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];

    let year = 2026;
    const yearMatch = cleaned.match(/\b(202\d)\b/);
    if (yearMatch) year = parseInt(yearMatch[1]);

    const dayMatch = cleaned.match(/(\d+)/);
    let day = 1;
    if (dayMatch) day = parseInt(dayMatch[1]);

    let monthIdx = 5; // default June
    for (let i = 0; i < 12; i++) {
        if (cleaned.includes(months[i]) || cleaned.includes(monthAbbr[i])) { monthIdx = i; break; }
    }

    const pad = (n) => String(n).padStart(2, '0');
    return `${year}-${pad(monthIdx + 1)}-${pad(day)}`;
}

/**
 * Save array of agent call records to IndexedDB.
 * Upserts by date_parsed (replaces existing record for same date).
 * @param {Array<Object>} logs
 * @returns {Promise<Object>} stats
 */
async function saveAgentLogs(logs) {
    const db = await openDB();
    const existing = await getAgentLogs();

    // Deduplicate incoming batch by date_parsed (keep last)
    const incomingMap = new Map();
    for (const log of logs) {
        if (log.date_parsed) incomingMap.set(log.date_parsed, log);
    }
    const filteredLogs = Array.from(incomingMap.values());

    // Build existing lookup
    const existingByDate = new Map();
    for (const r of existing) {
        if (r.date_parsed) existingByDate.set(r.date_parsed, r);
    }

    let addedCount = 0, updatedCount = 0;

    return new Promise((resolve, reject) => {
        const transaction = db.transaction([AGENT_STORE_NAME], 'readwrite');
        const store = transaction.objectStore(AGENT_STORE_NAME);

        for (const log of filteredLogs) {
            const existing = existingByDate.get(log.date_parsed);
            if (existing) {
                log.id = existing.id; // preserve id → put() will update
                updatedCount++;
            } else {
                addedCount++;
            }
            store.put(log);
        }

        transaction.oncomplete = () => {
            console.log(`Agent logs saved: ${addedCount} new, ${updatedCount} updated.`);
            resolve({
                total: logs.length,
                added: addedCount,
                updated: updatedCount,
                skipped: logs.length - filteredLogs.length
            });
        };
        transaction.onerror = (e) => reject(e.target.error);
    });
}

/**
 * Fetch all agent call records from IndexedDB.
 * @returns {Promise<Array<Object>>}
 */
async function getAgentLogs() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction([AGENT_STORE_NAME], 'readonly');
        const store = tx.objectStore(AGENT_STORE_NAME);
        const req = store.getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = (e) => reject(e.target.error);
    });
}

/**
 * Clear all agent call records from IndexedDB.
 * @returns {Promise<void>}
 */
async function clearAgentDB() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction([AGENT_STORE_NAME], 'readwrite');
        const store = tx.objectStore(AGENT_STORE_NAME);
        const req = store.clear();
        req.onsuccess = () => { console.log('Agent DB cleared.'); resolve(); };
        req.onerror = (e) => reject(e.target.error);
    });
}

/**
 * Automatically loads the default CC - Call Disposition_Query sheet if the agent database is empty.
 * @returns {Promise<Array<Object>>}
 */
async function checkAndInitializeAgentDB() {
    let logs = await getAgentLogs();
    if (logs.length > 0) {
        console.log('Agent database already initialized with', logs.length, 'records.');
        return logs;
    }

    if (localStorage.getItem('prevent_auto_load') === 'true') {
        console.log('Auto-loading default agent file is prevented by user action.');
        window.dispatchEvent(new CustomEvent('agent-db-init-status', {
            detail: { status: 'empty', message: 'Agent database cleared – upload new file.' }
        }));
        return [];
    }

    console.log('Agent database is empty. Attempting to load default MIS file (xls/RBL Gold Margin bot MIS.xlsx)...');
    
    window.dispatchEvent(new CustomEvent('agent-db-init-status', {
        detail: { status: 'loading', message: 'Fetching agent call records...' }
    }));

    try {
        const response = await fetch('xls/RBL%20Gold%20Margin%20bot%20MIS.xlsx');
        if (!response.ok) {
            throw new Error('Default file RBL Gold Margin bot MIS.xlsx not found on server.');
        }

        const arrayBuffer = await response.arrayBuffer();
        const data = new Uint8Array(arrayBuffer);
        const workbook = XLSX.read(data, { type: 'array', cellDates: true });
        
        const sheetName = 'CC - Call Disposition_Query';
        const worksheet = workbook.Sheets[sheetName];
        if (!worksheet) {
            throw new Error(`Sheet '${sheetName}' not found in MIS Excel file.`);
        }

        const rawRows = XLSX.utils.sheet_to_json(worksheet);
        
        // Filter out Grand Total and empty date rows
        const dataRows = rawRows.filter(row => {
            const dateVal = String(row['Date'] || row['date'] || '').trim().toLowerCase();
            return dateVal && dateVal !== 'grand total' && dateVal !== 'date';
        });

        const normalizedLogs = dataRows.map(normalizeAgentData);

        await saveAgentLogs(normalizedLogs);
        
        window.dispatchEvent(new CustomEvent('agent-db-init-status', {
            detail: { status: 'success', message: 'Agent database initialized!' }
        }));

        return normalizedLogs;
    } catch (err) {
        console.warn('Failed to initialize agent DB automatically:', err);
        window.dispatchEvent(new CustomEvent('agent-db-init-status', {
            detail: { status: 'empty', message: 'Could not load agent records. Please upload spreadsheet.' }
        }));
        return [];
    }
}
