/* ============================================================
   FINCOLLAB AI — app.js
   Multi-Agent Financial Decision-Support System Client Logic
   ============================================================ */

'use strict';

/* ── Global State & Helper Selectors ──────────────────────── */
const $ = id => document.getElementById(id);
const qs = (sel, root = document) => root.querySelector(sel);
const qsAll = (sel, root = document) => [...root.querySelectorAll(sel)];

let activeQueryData = null;
let activeDocuments = [];
let activePositions = [];
let activeBenchmarks = null;
let currentChartMonths = 6;

// Chart references
let strategyChartInstance = null;
let gaugeChartInstance = null;
let portfolioDonutInstance = null;
let portfolioPerfInstance = null;
const evaluationCharts = new Map();

const themeToggle = $('themeToggle');
const colorSchemeQuery = window.matchMedia('(prefers-color-scheme: dark)');
const savedColorTheme = localStorage.getItem('fincollab-color-theme');
let hasSavedColorTheme = savedColorTheme === 'light' || savedColorTheme === 'dark';
let currentColorTheme = hasSavedColorTheme
  ? savedColorTheme
  : colorSchemeQuery.matches ? 'dark' : 'light';

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[char]);
}

function readChartThemeColors() {
  const styles = getComputedStyle(document.documentElement);
  const names = [
    '--accent', '--muted', '--text-dim', '--line', '--surface', '--ink',
    '--buy', '--hold-foreground', '--sell', '--buy-bg', '--hold-bg', '--sell-bg'
  ];
  return Object.fromEntries(names.map(name => [name, styles.getPropertyValue(name).trim()]));
}

function applyColorTheme(theme) {
  document.documentElement.dataset.theme = theme;
  if (!themeToggle) return;
  themeToggle.setAttribute('aria-pressed', String(theme === 'dark'));
  themeToggle.title = theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
}

function refreshChartTheme(previousColors) {
  if (typeof Chart === 'undefined') return;

  const colors = readChartThemeColors();
  const colorMap = new Map(Object.keys(previousColors).map(name => [
    previousColors[name].toLowerCase(),
    colors[name]
  ]));
  const remapColor = value => {
    if (Array.isArray(value)) return value.map(remapColor);
    if (typeof value !== 'string') return value;
    return colorMap.get(value.toLowerCase()) || value;
  };

  Chart.defaults.color = colors['--muted'];
  Chart.defaults.borderColor = colors['--line'];

  Object.values(Chart.instances).forEach(chart => {
    chart.data.datasets.forEach(dataset => {
      ['borderColor', 'backgroundColor', 'pointBackgroundColor', 'pointBorderColor', 'hoverBackgroundColor', 'hoverBorderColor']
        .forEach(property => {
          if (dataset[property] !== undefined) dataset[property] = remapColor(dataset[property]);
        });
    });

    const plugins = chart.options.plugins;
    if (plugins?.legend?.labels) plugins.legend.labels.color = colors['--muted'];
    if (plugins?.tooltip && typeof plugins.tooltip === 'object') {
      plugins.tooltip.backgroundColor = colors['--surface'];
      plugins.tooltip.titleColor = colors['--ink'];
      plugins.tooltip.bodyColor = colors['--muted'];
      plugins.tooltip.borderColor = colors['--line'];
    }

    Object.values(chart.options.scales || {}).forEach(scale => {
      if (scale.grid && scale.grid.display !== false) scale.grid.color = colors['--line'];
      if (scale.ticks && scale.ticks.display !== false) scale.ticks.color = colors['--muted'];
      if (scale.border && scale.border.display !== false) scale.border.color = colors['--line'];
      if (scale.title?.display) scale.title.color = colors['--muted'];
    });

    chart.update('none');
  });
}

applyColorTheme(currentColorTheme);
themeToggle?.addEventListener('click', () => {
  const previousColors = readChartThemeColors();
  currentColorTheme = currentColorTheme === 'dark' ? 'light' : 'dark';
  hasSavedColorTheme = true;
  localStorage.setItem('fincollab-color-theme', currentColorTheme);
  applyColorTheme(currentColorTheme);
  refreshChartTheme(previousColors);
});

colorSchemeQuery.addEventListener('change', event => {
  if (hasSavedColorTheme) return;
  const previousColors = readChartThemeColors();
  currentColorTheme = event.matches ? 'dark' : 'light';
  applyColorTheme(currentColorTheme);
  refreshChartTheme(previousColors);
});

function showToast(msg, type = 'info', icon = 'ℹ️') {
  const container = $('toastContainer');
  if (!container) return;
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  const iconNode = document.createElement('span');
  iconNode.className = 'toast-icon';
  iconNode.textContent = icon;
  const messageNode = document.createElement('span');
  messageNode.textContent = msg;
  toast.append(iconNode, messageNode);
  container.appendChild(toast);
  while (container.children.length > 2) container.firstElementChild.remove();
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transition = 'opacity 0.2s';
    setTimeout(() => toast.remove(), 200);
  }, 3000);
}

/* ── Topbar Date ─────────────────────────────────────────── */
(function setDate() {
  const el = $('topbarDate');
  if (el) el.textContent = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date());
})();

/* ============================================================
   NAVIGATION
   ============================================================ */
const pages = ['dashboard', 'query', 'portfolio', 'agents', 'research', 'evaluation', 'profile'];

function showPage(pageId) {
  pages.forEach(p => {
    const pg = $(`page-${p}`);
    const nav = $(`nav-${p}`);
    if (pg) pg.classList.toggle('hidden', p !== pageId);
    if (nav) {
      nav.classList.toggle('active', p === pageId);
      if (p === pageId) nav.setAttribute('aria-current', 'page');
      else nav.removeAttribute('aria-current');
    }
  });

  if (window.location.hash !== `#${pageId}`) {
    history.replaceState(null, '', `#${pageId}`);
  }

  const breadcrumb = $('breadcrumbCurrent');
  if (breadcrumb) {
    const labels = {
      dashboard: 'Dashboard',
      query: 'Query & Multi-Agent Planner',
      portfolio: 'Paper Portfolio',
      agents: 'Agents & Evidence',
      research: 'Research (RAG Library)',
      evaluation: 'Evaluation & Benchmarks',
      profile: 'Profile & Personalization'
    };
    breadcrumb.textContent = labels[pageId] || pageId;
  }

  // Trigger page-specific data inits
  if (pageId === 'portfolio') renderPortfolioPage();
  if (pageId === 'agents') renderAgentsPage();
  if (pageId === 'research') loadRAGDocuments();
  if (pageId === 'evaluation') renderEvaluationPage();
  if (pageId === 'profile') loadAboutModelInfo();
}

qsAll('.nav-item').forEach(link => {
  link.addEventListener('click', e => {
    e.preventDefault();
    const page = link.dataset.page;
    if (page) showPage(page);
  });
});

/* ============================================================
   MODALS MANAGEMENT
   ============================================================ */
const newQueryModal = $('newQueryModal');
const paperOrderModal = $('paperOrderModal');
const ingestDocModal = $('ingestDocModal');
const profilePanel = $('profilePanel');

$('openNewQueryBtn')?.addEventListener('click', () => {
  newQueryModal.style.display = 'flex';
  $('modalQueryInput')?.focus();
});
$('closeQueryModal')?.addEventListener('click', () => newQueryModal.style.display = 'none');

$('closeOrderModal')?.addEventListener('click', () => paperOrderModal.style.display = 'none');
$('openPaperOrderFromPage')?.addEventListener('click', () => paperOrderModal.style.display = 'flex');

$('openIngestModalBtn')?.addEventListener('click', () => ingestDocModal.style.display = 'flex');
$('closeIngestModal')?.addEventListener('click', () => ingestDocModal.style.display = 'none');

$('openProfile')?.addEventListener('click', () => profilePanel.classList.toggle('open'));
$('topbarProfile')?.addEventListener('click', () => profilePanel.classList.toggle('open'));
$('closeProfile')?.addEventListener('click', () => profilePanel.classList.remove('open'));

// Quick Add / Quick Paper Order Sidebar Drawer
$('quickAddToggle')?.addEventListener('click', () => {
  $('quickAddBody')?.classList.toggle('hidden');
  $('quickChevron')?.classList.toggle('open');
});

// Profile Panel Shortcuts
$('menuProfilePref')?.addEventListener('click', () => { showPage('profile'); profilePanel.classList.remove('open'); });
$('menuEvaluations')?.addEventListener('click', () => { showPage('evaluation'); profilePanel.classList.remove('open'); });
$('menuRAGDocs')?.addEventListener('click', () => { showPage('research'); profilePanel.classList.remove('open'); });
$('btnLogout')?.addEventListener('click', () => {
  localStorage.removeItem('axia_token');
  localStorage.removeItem('axia_user');
  window.location.href = 'login.html';
});

/* ============================================================
   DECISION CONFIDENCE GAUGE
   ============================================================ */
function initDecisionGauge(score = null) {
  const canvas = $('healthGauge');
  if (!canvas) return;

  if (gaugeChartInstance) gaugeChartInstance.destroy();

  const hasScore = Number.isFinite(score) && score >= 0 && score <= 100;
  const gaugeScore = hasScore ? score : 0;
  const ctx = canvas.getContext('2d');
  const theme = getComputedStyle(document.documentElement);
  gaugeChartInstance = new Chart(ctx, {
    type: 'doughnut',
    data: {
      datasets: [{
        data: [gaugeScore, 100 - gaugeScore],
        backgroundColor: [
          theme.getPropertyValue('--accent').trim(),
          theme.getPropertyValue('--line').trim()
        ],
        borderWidth: 0,
        circumference: 180,
        rotation: 270
      }]
    },
    options: {
      responsive: false,
      maintainAspectRatio: false,
      cutout: '94%',
      plugins: { tooltip: { enabled: false } }
    }
  });

  const valEl = $('gaugeScoreVal');
  if (valEl) valEl.textContent = hasScore ? String(score) : 'Pending';
  const labelEl = $('gaugeScoreLabel');
  if (labelEl) labelEl.textContent = hasScore ? '/100' : '';

  const badge = $('gaugeVerdictBadge');
  if (badge) {
    badge.textContent = !hasScore ? 'Pending' : score >= 85 ? 'High Conviction' : score >= 70 ? 'Moderate Conviction' : 'Low Conviction';
    badge.style.color = !hasScore ? 'var(--text-muted)' : score >= 85 ? 'var(--accent-green)' : score >= 70 ? 'var(--accent-amber)' : 'var(--accent-red)';
    badge.style.background = 'var(--bg-input)';
    badge.style.border = '1px solid var(--bg-border)';
  }
}

/* ============================================================
   BENCHMARK STRATEGY PERFORMANCE CHART
   ============================================================ */
/* ============================================================
   LIVE YAHOO FINANCE — QUOTE FETCH
   ============================================================ */
async function fetchLiveQuote(ticker) {
  try {
    const res = await fetch(`/api/market/quote/${ticker}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (e) {
    console.warn(`[LiveQuote] Failed for ${ticker}:`, e.message);
    return null;
  }
}

/* Apply a live quote to the dashboard hero price & Market Data tile */
async function updateHeroWithLiveQuote(ticker) {
  const quote = await fetchLiveQuote(ticker);
  if (!quote) return;

  // Hero price tag
  const priceEl = $('heroAssetPrice');
  if (priceEl) priceEl.textContent = `$${Number(quote.price).toFixed(2)}`;

  // Hero asset label
  const assetEl = $('heroTargetAsset');
  if (assetEl) assetEl.textContent = quote.ticker;

  // Live badge on topbar date
  const dateEl = $('topbarDate');
  if (dateEl) {
    const chg = quote.changePct;
    const sign = chg >= 0 ? '+' : '';
    const color = chg >= 0 ? 'var(--accent-green)' : 'var(--accent-red)';
    dateEl.innerHTML =
      `${new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).format(new Date())}` +
      ` &nbsp;<span style="font-weight:700; color:${color}; font-family:var(--font-mono);">${quote.ticker} $${Number(quote.price).toFixed(2)} <span style="font-size:11px;">(${sign}${chg}%)</span></span>`;
  }

  // Show a live data toast
  showToast(
    `Live: ${quote.ticker} $${Number(quote.price).toFixed(2)} (${quote.changePct >= 0 ? '+' : ''}${quote.changePct}%) — Yahoo Finance`,
    'success', '📡'
  );

  return quote;
}

/* ============================================================
   LIVE YAHOO FINANCE — PERFORMANCE CHART
   ============================================================ */
async function createStrategyBenchmarkChart(months = 6) {
  const canvas = $('spendingChart');
  if (!canvas) return;

  if (strategyChartInstance) strategyChartInstance.destroy();

  const ticker = activeQueryData?.ticker;
  const chartWrapper = canvas.closest('.chart-wrapper');
  const status = $('dashboardCurveStatus');
  if (!ticker) {
    if (chartWrapper) chartWrapper.classList.add('hidden');
    if (status) {
      status.textContent = 'Run a query to load live market comparison data.';
      status.classList.remove('hidden');
    }
    return;
  }
  const period = months === 1 ? '1m' : months === 3 ? '3m' : '6m';

  const cardTitle = canvas.closest('.card')?.querySelector('.card-subtitle');
  if (cardTitle) cardTitle.textContent = `Loading live data for ${ticker} vs S&P 500…`;

  try {
    const res = await fetch(`/api/market/history/${ticker}?period=${period}&benchmark=true`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    if (!Array.isArray(json.data) || json.data.length === 0 || !Array.isArray(json.benchmark) || json.benchmark.length === 0) {
      throw new Error('Market history response did not contain both requested series.');
    }
    const labels = json.data.map(d => new Date(d.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }));
    const tickerData = json.data.map(d => d.pctReturn);
    const sp500Data = json.benchmark.map(d => d.pctReturn);
    if (cardTitle) cardTitle.textContent = `Live Yahoo Finance: ${ticker} vs S&P 500 — ${period.toUpperCase()} Return (%)`;
    if (status) status.classList.add('hidden');
    if (chartWrapper) chartWrapper.classList.remove('hidden');

    const ctx = canvas.getContext('2d');
    const theme = getComputedStyle(document.documentElement);
    const accentColor = theme.getPropertyValue('--accent').trim();
    const mutedColor = theme.getPropertyValue('--muted').trim();
    const lineColor = theme.getPropertyValue('--line').trim();
    const surfaceColor = theme.getPropertyValue('--surface').trim();
    const inkColor = theme.getPropertyValue('--ink').trim();
    const fontFamily = getComputedStyle(document.body).fontFamily;
    strategyChartInstance = new Chart(ctx, {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: `${ticker} price return (live)`,
            data: tickerData,
            borderColor: accentColor,
            backgroundColor: 'transparent',
            fill: false,
            tension: 0.25,
            borderWidth: 2,
            pointBackgroundColor: accentColor,
            pointRadius: 2.5
          },
          {
            label: 'S&P 500 benchmark (live)',
            data: sp500Data,
            borderColor: mutedColor,
            borderWidth: 2,
            borderDash: [4, 4],
            pointRadius: 2,
            fill: false,
            tension: 0.25
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        font: { family: fontFamily },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: surfaceColor,
            titleColor: inkColor,
            bodyColor: inkColor,
            borderColor: lineColor,
            borderWidth: 1,
            padding: 10,
            callbacks: {
              label: item => `${item.dataset.label}: ${item.parsed.y >= 0 ? '+' : ''}${item.parsed.y}%`
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            border: { display: false },
            ticks: { color: mutedColor, font: { family: fontFamily, size: 12 } }
          },
          y: {
            grid: { color: lineColor },
            border: { display: false },
            ticks: {
              color: mutedColor,
              font: { family: fontFamily, size: 12 },
              callback: value => `${value >= 0 ? '+' : ''}${value}%`
            }
          }
        }
      }
    });
    showToast(`Chart updated: live ${period.toUpperCase()} data for ${ticker} vs S&P 500`, 'success', '📡');
  } catch (error) {
    console.error('[Chart] Live market history unavailable:', error);
    if (cardTitle) cardTitle.textContent = `Live market comparison: ${ticker} vs S&P 500`;
    if (chartWrapper) chartWrapper.classList.add('hidden');
    if (status) {
      status.textContent = 'Live market curve: pending.';
      status.classList.remove('hidden');
    }
  }
}

function initChartTimeframes() {
  const container = $('chartTimeframes');
  if (!container) return;

  container.querySelectorAll('.btn-opt').forEach(btn => {
    btn.addEventListener('click', () => {
      container.querySelectorAll('.btn-opt').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const months = parseInt(btn.getAttribute('data-months'));
      currentChartMonths = months;
      createStrategyBenchmarkChart(months);
    });
  });

}

/* ============================================================
   PLANNER / COORDINATOR PIPELINE ANIMATION & EXECUTION
   ============================================================ */
async function executePlannerQuery(queryText, customTicker = null) {
  if (!queryText) return;

  const horizon = $('ctxHorizon')?.value || $('modalHorizon')?.value || '6-12 Months';
  const risk = $('ctxRisk')?.value || $('modalRisk')?.value || 'Moderate';
  const goal = $('ctxGoal')?.value || $('modalGoals')?.value || 'Capital Growth';

  showToast(`Planner Agent decomposing query: "${queryText.slice(0, 35)}..."`, 'info', '🤖');

  // Update pipeline visualizer to running states
  const stages = [1, 2, 3, 4, 5];
  stages.forEach(i => {
    const pill = $(`stagePill${i}`);
    const node = $(`stageNode${i}`);
    if (pill && node) {
      pill.className = 'stage-status-pill queued';
      pill.textContent = 'Queued';
      node.className = 'pipeline-stage-node';
    }
  });

  const badge = $('pipelineStatusBadge');
  if (badge) badge.textContent = 'Orchestrating...';

  // Step 1: Decomposition
  setStageStatus(1, 'running');
  await waitMs(400);
  setStageStatus(1, 'done');

  // Step 2: Dispatch Specialists
  setStageStatus(2, 'running');
  await waitMs(500);

  // Step 3: RAG Retrieval
  setStageStatus(3, 'running');

  try {
    const res = await fetch('/api/fincollab/query', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: queryText,
        ticker: customTicker,
        horizon,
        riskTolerance: risk,
        goals: goal
      })
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.msg || `Query failed (${res.status})`);
    activeQueryData = data;

    setStageStatus(2, 'done');
    setStageStatus(3, 'done');

    // Step 4: Supervisor / Verifier
    setStageStatus(4, 'running');
    await waitMs(400);
    setStageStatus(4, 'done');

    // Step 5: Final Consensus
    setStageStatus(5, 'running');
    await waitMs(300);
    setStageStatus(5, 'done');

    if (badge) badge.textContent = 'Consensus Formed ✦';

    // Update Dashboard & Query Screen displays
    updateDashboardWithDecision(data);
    renderQueryResultBox(data);
    renderRightRailSupervisorAlerts(data);

    // Fetch real-time price from Yahoo Finance
    if (data.ticker) updateHeroWithLiveQuote(data.ticker);
    createStrategyBenchmarkChart(currentChartMonths || 6);

    const confidence = Number.isFinite(data.confidence) ? `${data.confidence}%` : 'Pending';
    showToast(`Consensus recommendation generated: ${data.recommendation} (${confidence} confidence)`, 'success', '🎯');
  } catch (err) {
    console.error('Planner Query Error:', err);
    showToast(err.message || 'Failed to run the multi-agent analysis.', 'error', '❌');
    stages.forEach(i => setStageStatus(i, 'done'));
  }
}

function setStageStatus(stageNum, status) {
  const pill = $(`stagePill${stageNum}`);
  const node = $(`stageNode${stageNum}`);
  if (!pill || !node) return;

  if (status === 'running') {
    pill.className = 'stage-status-pill running';
    pill.textContent = 'Running';
    node.className = 'pipeline-stage-node active';
  } else if (status === 'done') {
    pill.className = 'stage-status-pill done';
    pill.textContent = 'Done';
    node.className = 'pipeline-stage-node completed';
  }
}

function waitMs(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/* ============================================================
   UPDATE DASHBOARD HERO & METRICS
   ============================================================ */
function updateDashboardWithDecision(data) {
  if (!data) return;

  const recSignal = $('heroRecSignal');
  if (recSignal && data.recommendation) {
    const rec = data.recommendation.toUpperCase();
    recSignal.className = `verdict-signal ${rec.toLowerCase()}`;
    recSignal.textContent = rec;
  }

  const assetEl = $('heroTargetAsset');
  if (assetEl) assetEl.textContent = data.ticker || 'Pending';

  const priceEl = $('heroAssetPrice');
  if (priceEl && data.tickerPrice) {
    priceEl.textContent = `$${Number(data.tickerPrice).toFixed(2)}`;
  }

  const balEl = $('balanceAmount');
  if (balEl && data.recommendation) {
    balEl.textContent = (data.recommendation === 'BUY') ? 'Overweight Accumulation'
      : (data.recommendation === 'SELL') ? 'Underweight Reduction'
      : 'Neutral Stance';
  }

  const horizonVal = $('heroHorizonVal');
  if (horizonVal) horizonVal.textContent = data.horizon || 'Pending';

  const riskVal = $('heroRiskVal');
  if (riskVal) riskVal.textContent = data.riskLevel || 'Pending';

  const confVal = $('heroConfidenceVal');
  if (confVal) confVal.textContent = Number.isFinite(data.confidence) ? `${data.confidence}%` : 'Pending';

  const rationaleEl = $('heroExecutiveRationale');
  if (rationaleEl) rationaleEl.textContent = 'See the retrieved evidence passages below; unsupported model-generated claims are omitted.';

  initDecisionGauge(data.confidence);

  if (data.verifierReport) {
    const contCount = data.verifierReport.flaggedContradictions ? data.verifierReport.flaggedContradictions.length : 0;
    const contEl = $('statContradictions');
    if (contEl) contEl.textContent = data.verifierReport.contradictionFlag ? `${contCount} detected` : 'None detected';

    const consEl = $('statConsensus');
    if (consEl) consEl.textContent = Number.isFinite(data.verifierReport.consensusScore)
      ? `${data.verifierReport.consensusScore}%`
      : 'Pending';
  }

  const tipsList = $('tipsList');
  if (tipsList && data.specialists) {
    tipsList.innerHTML = Object.values(data.specialists).map(agent => {
      const verdict = agent.verdict || 'Pending';
      const isBull = verdict === 'BUY';
      const isBear = verdict === 'SELL';
      const isCaution = verdict === 'HOLD';
      const chipClass = isBull ? 'chip-bullish' : isBear ? 'chip-bearish' : isCaution ? 'chip-conflict' : 'chip-neutral';
      return `
        <div class="tip-card">
          <div class="tip-icon">⬡</div>
          <div class="tip-body">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:2px;">
              <span class="tip-type">${escapeHtml(agent.agentName || agent.name || 'Specialist')}</span>
              <span class="specialist-verdict-chip ${chipClass}">${escapeHtml(verdict)}</span>
            </div>
            <div class="tip-text">Confidence: ${evaluationValue(agent.confidence, 0, '%')}</div>
          </div>
        </div>
      `;
    }).join('');
  }

  // Prepend to Decision Log Feed Table
  const tbody = $('txBody');
  if (tbody) {
    const evidence = Array.isArray(data.explainableEvidence) ? data.explainableEvidence : [];
    const citationMarkup = evidence.length
      ? evidence.map(item => `<span class="source-chip">${escapeHtml(item.title || item.source || 'Retrieved source')}</span>`).join('')
      : '<span class="evaluation-pending">No retrieved citations</span>';
    const supervisorStatus = data.verifierReport?.contradictionFlag
      ? 'Contradiction detected'
      : 'No contradiction detected';
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><strong>${escapeHtml(data.ticker || 'Pending')}</strong><div style="font-size:11px; color:var(--text-muted);">${escapeHtml(String(data.query || '').slice(0, 32))}</div></td>
      <td><span class="badge-rec ${escapeHtml(String(data.recommendation || 'pending').toLowerCase())}" style="font-size:11px; padding:3px 8px;">${escapeHtml(data.recommendation || 'Pending')}</span></td>
      <td><strong>${evaluationValue(data.confidence, 0, '%')}</strong></td>
      <td>${escapeHtml(supervisorStatus)}</td>
      <td>${citationMarkup}</td>
      <td>${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</td>
    `;
    tbody.prepend(tr);
  }
}

/* ============================================================
   QUERY RESULT BOX
   ============================================================ */
function renderQueryResultBox(data) {
  const container = $('queryResultContainer');
  if (!container || !data) return;

  const specialists = Object.values(data.specialists || {});
  const evidence = Array.isArray(data.explainableEvidence) ? data.explainableEvidence : [];
  const contradictionFlag = data.verifierReport?.contradictionFlag === true;
  const cap = data.capApplication;
  const capText = cap?.applied
    ? `Cap applied: ${evaluationValue(cap.requestedWeight, 2, '%')} -> ${evaluationValue(cap.maxPositionWeight, 2, '%')}`
    : cap && Number.isFinite(cap.recommendedWeight)
      ? `Cap applied: No (${evaluationValue(cap.recommendedWeight, 2, '%')} within ${evaluationValue(cap.maxPositionWeight, 2, '%')} cap)`
      : 'Position cap: Pending';

  container.innerHTML = `
    <div class="card glassmorphism query-result-card">
      <div class="query-result-heading">
        <div>
          <div class="query-result-label">Final recommendation</div>
          <div class="query-result-decision">
            <span class="badge-rec ${escapeHtml(String(data.recommendation || 'pending').toLowerCase())}">${escapeHtml(data.recommendation || 'Pending')}</span>
            <strong>${escapeHtml(data.ticker || 'Pending')}</strong>
          </div>
        </div>
        <div class="query-result-summary">
          <div><strong>Aggregate confidence:</strong> ${evaluationValue(data.confidence, 0, '%')}</div>
          <div><strong>Contradiction flag:</strong> ${contradictionFlag ? 'Yes' : 'No'}</div>
          <div><strong>${escapeHtml(capText)}</strong></div>
        </div>
      </div>
      <section class="query-result-section">
        <h3>Specialist verdicts</h3>
        <div class="specialist-verdict-grid">
          ${specialists.map(agent => `
            <div class="specialist-verdict-item">
              <strong>${escapeHtml(agent.agentName || agent.name || 'Specialist')}</strong>
              <span>${escapeHtml(agent.verdict || 'Pending')}</span>
              <small>Confidence: ${evaluationValue(agent.confidence, 0, '%')}</small>
            </div>
          `).join('') || '<p class="evaluation-pending">Specialist results: pending</p>'}
        </div>
      </section>
      <section class="query-result-section">
        <h3>Explainable Evidence</h3>
        ${evidence.length ? `
          <div class="evidence-passage-list">
            ${evidence.map(item => `
              <article class="evidence-passage">
                <h4>${escapeHtml(item.title || 'Retrieved passage')}</h4>
                <div class="evidence-source">${escapeHtml([item.source, item.date].filter(Boolean).join(' · ') || 'In-memory retrieved source')}</div>
                <p>${escapeHtml(item.passage || '')}</p>
              </article>
            `).join('')}
          </div>
        ` : '<p class="evaluation-pending">No retrieved evidence passages. Unsupported narrative claims are omitted.</p>'}
      </section>
    </div>
  `;
}

/* ============================================================
   IMPLEMENTED SPECIALIST REPORT CARDS
   ============================================================ */
function renderAgentsPage() {
  const grid = $('specialistsCardsGrid');
  if (!grid) return;

  if (!activeQueryData) {
    grid.innerHTML = '<div class="evaluation-pending">No query has been run yet. Run a query to display specialist verdicts and evidence.</div>';
  } else {
    renderSpecialistCards(activeQueryData);
    renderSupervisorVerifier(activeQueryData);
  }
}

function renderSpecialistCards(data) {
  const grid = $('specialistsCardsGrid');
  if (!grid || !data || !data.specialists) return;

  const agents = Object.values(data.specialists);
  grid.innerHTML = agents.map(a => {
    const v = a.verdict || 'Pending';
    const isBull = v === 'BUY';
    const isBear = v === 'SELL';
    const isCaution = v === 'HOLD';
    const chipClass = isBull ? 'chip-bullish' : isBear ? 'chip-bearish' : isCaution ? 'chip-conflict' : 'chip-neutral';

    return `
      <div class="specialist-card">
        <div class="specialist-card-header">
          <div class="specialist-info">
            <div class="specialist-avatar">⬡</div>
            <div>
              <div class="specialist-title">${escapeHtml(a.agentName || a.name || 'Specialist')}</div>
              <div style="font-size:11.5px; color:var(--text-muted); font-weight:600;">Confidence: ${evaluationValue(a.confidence, 0, '%')}</div>
            </div>
          </div>
          <span class="specialist-verdict-chip ${chipClass}">${escapeHtml(v)}</span>
        </div>
      </div>
    `;
  }).join('');
}

function renderSupervisorVerifier(data) {
  if (!data || !data.verifierReport) return;
  const report = data.verifierReport;

  const badge = $('verifierStatusBadge');
  if (badge) badge.textContent = `Contradiction: ${report.contradictionFlag ? 'Yes' : 'No'} · Confidence: ${evaluationValue(report.consensusScore, 0, '%')}`;

  const contraList = $('contradictionsList');
  if (contraList) {
    if (!report.contradictionFlag || !Array.isArray(report.flaggedContradictions) || report.flaggedContradictions.length === 0) {
      contraList.innerHTML = '<div class="evaluation-pending">Contradiction flag: No</div>';
    } else {
      contraList.innerHTML = report.flaggedContradictions.map(c => `
        <div class="contradiction-item">
          <div class="contra-header">
            <span class="contra-title">${escapeHtml((c.agentsInvolved || []).join(' vs '))}</span>
            <span style="font-size:11px; font-weight:700; color:var(--accent-amber); text-transform:uppercase;">Detected</span>
          </div>
          <div class="contra-description">Different verdicts were returned by these specialists.</div>
        </div>
      `).join('');
    }
  }

  const weightsBar = $('credibilityWeightsBar');
  if (weightsBar) weightsBar.textContent = 'Not reported by the current decision result.';
}

/* ============================================================
   RIGHT RAIL: SUPERVISOR AUDITS & AGENT STATUS
   ============================================================ */
async function renderRightRailSupervisorAlerts(data) {
  const alertsList = $('alertsList');
  if (!alertsList) return;

  const report = data?.verifierReport;
  const contradictions = Array.isArray(report?.flaggedContradictions) ? report.flaggedContradictions : [];
  const auditBadge = $('auditStatusBadge');
  if (auditBadge) auditBadge.textContent = report ? 'Audit complete' : 'Audit pending';
  alertsList.innerHTML = !report
    ? '<div class="evaluation-pending">No supervisor result yet.</div>'
    : !report.contradictionFlag
      ? '<div class="evaluation-pending">Contradiction flag: No</div>'
      : contradictions.map(item => `
        <div class="alert-item alert-amber">
          <div class="alert-top">
            <span class="alert-title">${escapeHtml((item.agentsInvolved || []).join(' vs '))}</span>
            <span class="alert-badge">Detected</span>
          </div>
          <div class="alert-desc">Different verdicts were returned by these specialists.</div>
        </div>
      `).join('');

  // Specialist implementation inventory
  const miniList = $('agentsMiniList');
  if (miniList) {
    const groups = [
      { title: 'Active specialists', items: ['Fundamental', 'Technical', 'Risk Assessment', 'Scenario Analysis'], state: 'Implemented' },
      { title: 'Planned (not implemented)', items: ['Macroeconomic', 'News & Sentiment', 'Financial Q&A'], state: 'Planned' },
      { title: 'Infrastructure', items: ['Market Data — data feed', 'Portfolio Decision — Supervisor step'], state: 'Infrastructure' }
    ];
    miniList.innerHTML = groups.map(group => `
      <div class="agent-status-group">
        <div class="agent-status-group-title">${group.title}</div>
        ${group.items.map(name => `
          <div class="agent-status-item ${group.state === 'Planned' ? 'planned-agent' : ''}">
            <span>${name}</span><span>${group.title === 'Planned (not implemented)' && name === 'Macroeconomic' ? 'Not implemented' : group.state}</span>
          </div>
        `).join('')}
      </div>
    `).join('');
  }

  // Active Personalization Widget — reads live from API (single source of truth)
  const goalsList = $('goalsList');
  if (goalsList) {
    try {
      const prefRes = await fetch('/api/fincollab/personalization');
      if (!prefRes.ok) throw new Error(`Personalization request failed (${prefRes.status})`);
      const prefs = await prefRes.json();
      const maxCap = Number(prefs.maxPositionWeight);
      const cashBuf = Number(prefs.cashBuffer);
      goalsList.innerHTML = `
        <div class="goal-item">
          <div class="goal-info"><span class="goal-name">Max Single-Asset Weight:</span> <span class="goal-amount">${evaluationValue(maxCap, 0, '%')}</span></div>
          <div class="goal-progress-bar"><div class="goal-progress-fill" style="width: ${(maxCap / 30) * 100}%;"></div></div>
        </div>
        <div class="goal-item">
          <div class="goal-info"><span class="goal-name">Minimum Cash Buffer:</span> <span class="goal-amount">${evaluationValue(cashBuf, 0, '%')} Reserve</span></div>
          <div class="goal-progress-bar"><div class="goal-progress-fill" style="width: ${(cashBuf / 30) * 100}%;"></div></div>
        </div>
        <div class="goal-item">
          <div class="goal-info"><span class="goal-name">Risk Profile:</span> <span class="goal-amount" style="color:var(--accent-blue);">${escapeHtml(prefs.riskTolerance || 'Pending')}</span></div>
        </div>
      `;
    } catch (error) {
      console.error('Personalization status unavailable:', error);
      goalsList.innerHTML = '<div class="evaluation-pending">Personalization status unavailable.</div>';
    }
  }
}

/* ============================================================
   RESEARCH / RAG LIBRARY
   ============================================================ */
async function loadRAGDocuments(typeFilter = 'all', querySearch = '') {
  const tbody = $('ragTableBody');
  if (!tbody) return;

  try {
    let url = 'http://localhost:5000/api/fincollab/rag/documents';
    const params = new URLSearchParams();
    if (typeFilter && typeFilter !== 'all') params.append('type', typeFilter);
    if (querySearch) params.append('query', querySearch);
    if (params.toString()) url += `?${params.toString()}`;

    const res = await fetch(url);
    const data = await res.json();
    activeDocuments = data.documents;

    if (activeDocuments.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; padding:30px; color:var(--text-muted);">No documents match the search criteria.</td></tr>';
      return;
    }

    tbody.innerHTML = activeDocuments.map(d => `
      <tr>
        <td>
          <strong>${d.title}</strong>
          <div style="font-size:11.5px; color:var(--text-muted);">${d.summary.slice(0, 60)}...</div>
        </td>
        <td><span class="source-chip" style="font-weight:700;">${d.ticker}</span></td>
        <td><span style="font-size:12px;">${d.type}</span></td>
        <td><span style="font-size:12px; color:var(--text-secondary);">${d.source}</span></td>
        <td>${d.chunks} Chunks</td>
        <td><span style="color:var(--accent-green); font-weight:700;">${d.confidence}%</span></td>
        <td>
          <button class="icon-btn" onclick="previewDoc('${d.id}')" style="font-size:11px; padding:4px 8px;">Preview</button>
        </td>
      </tr>
    `).join('');
  } catch (e) {
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; padding:30px; color:var(--text-muted);">Failed to load RAG documents.</td></tr>';
  }
}

window.previewDoc = function(docId) {
  const doc = activeDocuments.find(d => d.id === docId);
  if (!doc) return;
  alert(`=== [RAG DOCUMENT INSPECTION] ===\nTitle: ${doc.title}\nTicker: ${doc.ticker}\nType: ${doc.type}\nChunks: ${doc.chunks}\nConfidence: ${doc.confidence}%\n\nSummary:\n${doc.summary}`);
};

/* ============================================================
   PORTFOLIO (PAPER-TRADING) LOGIC
   ============================================================ */
async function renderPortfolioPage() {
  const tbody = $('paperPositionsBody');
  if (!tbody) return;

  try {
    const res = await fetch('http://localhost:5000/api/fincollab/portfolio');
    const data = await res.json();
    activePositions = data.positions;

    const totalValEl = $('portfolioTotalVal');
    if (totalValEl) totalValEl.textContent = `$${data.currentTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}`;

    const retPctEl = $('portfolioReturnPct');
    if (retPctEl) retPctEl.textContent = `↑ +${data.totalReturnPct}% Cumulative Paper Return`;

    const unPnLEl = $('portfolioUnrealizedPnL');
    if (unPnLEl) unPnLEl.textContent = `+$${data.totalUnrealizedPnL.toLocaleString('en-US', { minimumFractionDigits: 2 })}`;

    const cashBufEl = $('portfolioCashBuffer');
    if (cashBufEl) cashBufEl.textContent = `$${data.cashBalance.toLocaleString('en-US', { minimumFractionDigits: 2 })}`;

    if (activePositions.length === 0) {
      tbody.innerHTML = '<tr><td colspan="8" style="text-align:center; padding:30px; color:var(--text-muted);">No paper-trading positions opened yet. Run a query to generate an actionable paper trade.</td></tr>';
      return;
    }

    tbody.innerHTML = activePositions.map(p => `
      <tr>
        <td>
          <strong>${p.ticker}</strong>
          <div style="font-size:11.5px; color:var(--text-muted);">${p.name}</div>
        </td>
        <td><strong>${p.shares}</strong></td>
        <td>$${p.avgBuyPrice.toFixed(2)}</td>
        <td>$${p.currentPrice.toFixed(2)}</td>
        <td>$${p.marketValue.toFixed(2)}</td>
        <td style="color:${p.unrealizedPnL >= 0 ? 'var(--accent-green)' : '#dc2626'}; font-weight:700;">
          ${p.unrealizedPnL >= 0 ? '+' : ''}$${p.unrealizedPnL.toFixed(2)}
        </td>
        <td>
          <span class="badge-rec ${p.recommendation.toLowerCase()}" style="font-size:11px; padding:3px 8px;">
            ${p.recommendation}
          </span>
        </td>
        <td>
          <button class="icon-btn" onclick="openOrderForTicker('${p.ticker}')" style="font-size:11px; padding:4px 8px;">
            Trade
          </button>
        </td>
      </tr>
    `).join('');

    renderPortfolioDonut(activePositions);
    renderPortfolioPerfChart();
  } catch (e) {
    tbody.innerHTML = '<tr><td colspan="8" style="text-align:center; padding:30px; color:var(--text-muted);">Failed to load paper portfolio.</td></tr>';
  }
}

window.openOrderForTicker = function(ticker) {
  const modal = $('paperOrderModal');
  const input = $('orderTicker');
  if (modal && input) {
    input.value = ticker;
    modal.style.display = 'flex';
  }
};

function renderPortfolioDonut(positions) {
  const canvas = $('portfolioChart');
  if (!canvas) return;

  if (portfolioDonutInstance) portfolioDonutInstance.destroy();

  const labels = positions.map(p => p.ticker);
  const values = positions.map(p => p.marketValue);
  const theme = getComputedStyle(document.documentElement);
  const accentColor = theme.getPropertyValue('--accent').trim();
  const mutedColor = theme.getPropertyValue('--muted').trim();
  const dimColor = theme.getPropertyValue('--text-dim').trim();
  const lineColor = theme.getPropertyValue('--line').trim();
  const surfaceColor = theme.getPropertyValue('--surface').trim();
  const inkColor = theme.getPropertyValue('--ink').trim();
  const colors = [accentColor, mutedColor, dimColor, lineColor];

  const ctx = canvas.getContext('2d');
  portfolioDonutInstance = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels,
      datasets: [{
        data: values,
        backgroundColor: colors.slice(0, labels.length),
        borderWidth: 2,
        borderColor: surfaceColor
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '72%',
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: surfaceColor,
          titleColor: inkColor,
          bodyColor: mutedColor,
          borderColor: lineColor,
          borderWidth: 1
        }
      }
    }
  });

  const legend = $('invLegend');
  if (legend) {
    legend.innerHTML = positions.map((p, idx) => `
      <span class="inv-legend-item">
        <span class="inv-legend-dot" style="background:${colors[idx % colors.length]};"></span>
        ${p.ticker} (${((p.marketValue / values.reduce((a, b) => a + b, 0)) * 100).toFixed(1)}%)
      </span>
    `).join('');
  }
}

function renderPortfolioPerfChart() {
  const canvas = $('perfChart');
  if (!canvas) return;

  if (portfolioPerfInstance) portfolioPerfInstance.destroy();

  const theme = getComputedStyle(document.documentElement);
  const accentColor = theme.getPropertyValue('--accent').trim();
  const mutedColor = theme.getPropertyValue('--muted').trim();
  const lineColor = theme.getPropertyValue('--line').trim();
  const surfaceColor = theme.getPropertyValue('--surface').trim();
  const inkColor = theme.getPropertyValue('--ink').trim();
  const fontFamily = getComputedStyle(document.body).fontFamily;
  const ctx = canvas.getContext('2d');
  portfolioPerfInstance = new Chart(ctx, {
    type: 'line',
    data: {
      labels: ['Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar'],
      datasets: [{
        label: 'Portfolio Value ($)',
        data: [40000, 41200, 42800, 42100, 44100, 45723.50],
        borderColor: accentColor,
        backgroundColor: 'transparent',
        borderWidth: 2,
        tension: 0.25,
        fill: false,
        pointBackgroundColor: accentColor,
        pointBorderColor: surfaceColor,
        pointBorderWidth: 2,
        pointRadius: 2,
        pointHoverRadius: 3
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: surfaceColor,
          titleColor: inkColor,
          bodyColor: mutedColor,
          borderColor: lineColor,
          borderWidth: 1
        }
      },
      font: { family: fontFamily },
      scales: {
        x: {
          grid: { display: false },
          border: { display: false },
          ticks: { color: mutedColor, font: { family: fontFamily, size: 11 } }
        },
        y: {
          grid: { color: lineColor, drawBorder: false },
          border: { display: false },
          ticks: {
            color: mutedColor,
            font: { family: fontFamily, size: 11 },
            callback: v => `$${(v / 1000).toFixed(0)}k`
          }
        }
      }
    }
  });
}

/* ============================================================
   EVALUATION & BENCHMARK CHARTS
   ============================================================ */
async function loadResultsJson() {
  if (activeBenchmarks) return activeBenchmarks;
  const res = await fetch('/frontend/public/results.json', { cache: 'no-store' });
  if (!res.ok) throw new Error(`Could not load results.json (${res.status})`);
  activeBenchmarks = await res.json();
  return activeBenchmarks;
}

function renderDashboardEvaluationSummary(data) {
  const systems = Array.isArray(data.systems) ? data.systems : [];
  const full = systems.find(system => system.name === 'FinCollab AI (full)');
  const baseline = systems.find(system => system.name === 'Buy-and-hold S&P 500');
  const singleAgent = systems.find(system => system.name === 'Single-agent LLM');
  if (!full || !baseline || !singleAgent) return;

  const assign = (id, value) => {
    const node = $(id);
    if (node) node.textContent = value;
  };
  assign('statCumReturn', evaluationSummaryValue(full.cum_return, 2, '%'));
  assign('statBenchmarkReturn', evaluationSummaryValue(baseline.cum_return, 2, '%'));
  assign('statSharpe', evaluationSummaryValue(full.sharpe, 2));
  assign('statBenchmarkSharpe', evaluationSummaryValue(baseline.sharpe, 2));
  assign('statDrawdown', evaluationSummaryValue(full.max_dd, 2, '%'));
  assign('statBenchmarkDrawdown', evaluationSummaryValue(baseline.max_dd, 2, '%'));
  assign('statAccuracy', evaluationSummaryValue(full.accuracy, 1, '%'));
  assign('statSingleAgentAccuracy', evaluationSummaryValue(singleAgent.accuracy, 1, '%'));
}

async function renderEvaluationPage() {
  try {
    const data = await loadResultsJson();

    renderDashboardEvaluationSummary(data);
    renderEvaluationMetadata(data);
    renderEvaluationTable(data);
    renderAblation(data.ablation);
    renderEvalCharts(data);
    try {
      await renderDailyCurve(data);
    } catch (error) {
      console.error('Daily curve unavailable:', error);
      const status = $('dailyCurveStatus');
      const chartWrapper = qs('.evaluation-daily-chart');
      if (status) {
        status.textContent = 'Daily curve: unavailable.';
        status.classList.remove('hidden');
      }
      if (chartWrapper) chartWrapper.classList.add('hidden');
    }
  } catch (e) {
    console.error('Evaluation page error:', e);
    const status = $('dailyCurveStatus');
    if (status) status.textContent = 'Evaluation data unavailable.';
    const body = $('benchmarkTableBody');
    if (body) body.innerHTML = '<tr><td colspan="9">Evaluation data unavailable.</td></tr>';
  }
}

function evaluationValue(value, digits, suffix = '') {
  if (value === null) return 'n/a';
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'Pending';
  return `${value.toFixed(digits)}${suffix}`;
}

function evaluationMean(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return value && typeof value === 'object' && typeof value.mean === 'number' && Number.isFinite(value.mean)
    ? value.mean
    : null;
}

function evaluationSummaryValue(value, digits, suffix = '') {
  if (value === null) return 'n/a';
  if (value && typeof value === 'object') {
    const mean = evaluationValue(value.mean, digits);
    const sd = evaluationValue(value.sd, digits);
    if (mean === 'Pending' || sd === 'Pending') return 'Pending';
    return `${mean} ± ${sd}${suffix}`;
  }
  return evaluationValue(value, digits, suffix);
}

function renderEvaluationMetadata(data) {
  const window = data.window || {};
  const windowNode = $('evalWindow');
  const universeNode = $('evalUniverse');
  const decisionsNode = $('evalDecisionCount');
  const runsNode = $('evalRunCount');
  const riskFreeNode = $('evalRiskFreeRate');
  const caption = $('evalChartsCaption');

  if (windowNode) {
    windowNode.textContent = window.start && window.end
      ? `${window.start} to ${window.end}`
      : 'Pending';
  }
  if (universeNode) {
    universeNode.textContent = Array.isArray(data.universe) ? data.universe.join(', ') : 'Pending';
  }
  if (decisionsNode) decisionsNode.textContent = Number.isFinite(data.n_decisions) ? String(data.n_decisions) : 'Pending';
  if (runsNode) runsNode.textContent = Number.isFinite(data.runs) ? String(data.runs) : 'Pending';
  if (riskFreeNode) {
    riskFreeNode.textContent = Number.isFinite(data.risk_free_rate)
      ? `${(data.risk_free_rate * 100).toFixed(2)}% annualized`
      : 'Pending';
  }
  if (caption) {
    const runCount = Number.isFinite(data.runs) ? data.runs : 'Pending';
    const repeatNote = data.repeatability?.sameSeedAcrossRepeats
      ? ' Same seed across repeats; SD indicates repeatability, not independent-run uncertainty.'
      : '';
    caption.textContent = `${runCount} runs; values are mean ± sample SD.${repeatNote}`;
  }
}

function renderEvaluationTable(data) {
  const body = $('benchmarkTableBody');
  if (!body) return;
  const systems = Array.isArray(data.systems) ? data.systems : [];
  body.innerHTML = systems.map(system => `
    <tr>
      <td><strong>${escapeHtml(system.name ?? 'Pending')}</strong></td>
      <td>${evaluationSummaryValue(system.n_decisions, 0)}</td>
      <td>${evaluationSummaryValue(system.cum_return, 2, '%')}</td>
      <td>${evaluationSummaryValue(system.ann_return, 2, '%')}</td>
      <td>${evaluationSummaryValue(system.sharpe, 2)}</td>
      <td>${evaluationSummaryValue(system.max_dd, 2, '%')}</td>
      <td>${evaluationSummaryValue(system.accuracy, 1, '%')}</td>
      <td>${evaluationSummaryValue(system.f1, 2)}</td>
      <td>${evaluationSummaryValue(system.calmar, 2)}</td>
    </tr>
  `).join('');
}

function renderAblation(ablation) {
  const pending = $('ablationPending');
  const table = $('ablationTable');
  const head = $('ablationTableHead');
  const body = $('ablationTableBody');
  if (!pending || !table || !head || !body) return;

  const ablationData = ablation && typeof ablation === 'object' ? ablation.systems ?? ablation : null;
  const entries = Array.isArray(ablationData)
    ? ablationData
    : ablationData && typeof ablationData === 'object'
      ? Object.entries(ablationData).map(([name, value]) => value && typeof value === 'object'
        ? { name, ...value }
        : { name, value })
      : [];
  const excludedField = key => /win.?rate|contradiction.*resolution.?rate/i.test(key);
  if (!entries.length) {
    pending.classList.remove('hidden');
    table.classList.add('hidden');
    return;
  }

  const columns = [...new Set(entries.flatMap(entry =>
    entry && typeof entry === 'object'
      ? Object.keys(entry).filter(key => !excludedField(key))
      : []
  ))];
  if (!columns.length) {
    pending.classList.remove('hidden');
    table.classList.add('hidden');
    return;
  }
  head.innerHTML = `<tr>${columns.map(key => `<th>${escapeHtml(key.replace(/[_-]+/g, ' '))}</th>`).join('')}</tr>`;
  body.innerHTML = entries.map(entry => `<tr>${columns.map(key => {
    const value = entry[key];
    return `<td>${value === null ? 'n/a' : escapeHtml(typeof value === 'object' ? JSON.stringify(value) : value ?? 'Pending')}</td>`;
  }).join('')}</tr>`).join('');
  pending.classList.add('hidden');
  table.classList.remove('hidden');
}

function renderEvalCharts(data) {
  const theme = getComputedStyle(document.documentElement);
  const accentColor = theme.getPropertyValue('--accent').trim();
  const lineColor = theme.getPropertyValue('--line').trim();
  const surfaceColor = theme.getPropertyValue('--surface').trim();
  const inkColor = theme.getPropertyValue('--ink').trim();
  const mutedColor = theme.getPropertyValue('--muted').trim();
  const barColors = [
    accentColor,
    theme.getPropertyValue('--buy').trim(),
    theme.getPropertyValue('--hold-foreground').trim(),
    theme.getPropertyValue('--sell').trim()
  ];
  const fontFamily = getComputedStyle(document.body).fontFamily;
  const pluginOptions = {
    legend: {
      display: false
    },
    tooltip: {
      backgroundColor: surfaceColor,
      titleColor: inkColor,
      bodyColor: mutedColor,
      borderColor: lineColor,
      borderWidth: 1
    }
  };

  const systems = Array.isArray(data.systems) ? data.systems : [];
  const chartSpecs = [
    { id: 'evalAnnualizedChart', key: 'ann_return', magnitude: false, suffix: '%' },
    { id: 'evalMaxDrawdownChart', key: 'max_dd', magnitude: true, suffix: '%' },
    { id: 'evalAccuracyChart', key: 'accuracy', magnitude: false, suffix: '%' },
    { id: 'evalSharpeChart', key: 'sharpe', magnitude: false, suffix: '' }
  ];
  chartSpecs.forEach(spec => {
    const canvas = $(spec.id);
    if (!canvas || typeof Chart === 'undefined') return;
    const existing = evaluationCharts.get(spec.id);
    if (existing) existing.destroy();
    const values = systems.map(system => {
      const value = system[spec.key];
      const mean = evaluationMean(value);
      return mean !== null
        ? spec.magnitude ? Math.abs(mean) : mean
        : null;
    });
    evaluationCharts.set(spec.id, new Chart(canvas.getContext('2d'), {
      type: 'bar',
      data: {
        labels: systems.map(system => system.name ?? 'Pending'),
        datasets: [{
          data: values,
          backgroundColor: systems.map((_, index) => barColors[index % barColors.length]),
          borderRadius: 3
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: pluginOptions,
        font: { family: fontFamily },
        scales: {
          x: {
            grid: { display: false },
            border: { display: false },
            ticks: { color: mutedColor, font: { family: fontFamily, size: 10 }, maxRotation: 25, minRotation: 0 }
          },
          y: {
            beginAtZero: true,
            grid: { color: lineColor, drawBorder: false },
            border: { display: false },
            ticks: {
              color: mutedColor,
              font: { family: fontFamily, size: 11 },
              callback: value => `${value}${spec.suffix}`
            }
          }
        }
      }
    }));
  });
}

async function renderDailyCurve(results) {
  const status = $('dailyCurveStatus');
  const chartWrapper = qs('.evaluation-daily-chart');
  const canvas = $('evalReturnsChart');
  if (!status || !chartWrapper || !canvas) return;

  const dailyResponse = await fetch('/frontend/public/daily_values.json', { cache: 'no-store' });
  if (dailyResponse.status === 404) {
    status.textContent = 'Daily curve: pending';
    chartWrapper.classList.add('hidden');
    return;
  }
  if (!dailyResponse.ok) throw new Error(`Could not load daily_values.json (${dailyResponse.status})`);
  const daily = await dailyResponse.json();
  if (daily.window?.start !== results.window?.start || daily.window?.end !== results.window?.end) {
    status.textContent = 'Daily curve: pending (daily window does not match the reported results).';
    chartWrapper.classList.add('hidden');
    return;
  }
  const seriesByName = new Map((daily.series || []).map(series => [series.name, series]));
  const systems = Array.isArray(results.systems) ? results.systems : [];
  const start = results.window?.start;
  const end = results.window?.end;
  const curves = systems.map(system => {
    const series = seriesByName.get(system.name);
    const values = Array.isArray(series?.values) ? series.values : [];
    if (values.length < 2 || values[0].date !== start || values[0].cum_return !== 0 || values[values.length - 1].date !== end) {
      return null;
    }
    const lastValue = values[values.length - 1].cum_return;
    const summaryMean = evaluationMean(system.cum_return);
    if (typeof lastValue !== 'number' || summaryMean === null || Math.abs(lastValue - summaryMean) > 1e-9) return null;
    const observedLastDate = values.length > 1 && values[values.length - 1].date === end
      ? values[values.length - 2].date
      : values[values.length - 1].date;
    if (observedLastDate !== daily.last_trading_date) return null;
    if (observedLastDate !== end && daily.end_value_policy !== 'carry_forward_last_observed_close_on_non_trading_end') return null;
    if (values.some(point => typeof point.cum_return !== 'number' || !Number.isFinite(point.cum_return))) return null;
    return { name: system.name, values };
  });
  if (curves.length !== systems.length || curves.some(curve => !curve)) {
    status.textContent = 'Daily curve: pending (daily values do not match the reported results).';
    chartWrapper.classList.add('hidden');
    return;
  }

  const colors = readChartThemeColors();
  const palette = [colors['--accent'], colors['--buy'], colors['--hold-foreground'], colors['--sell']];
  const labels = curves[0].values.map(point => point.date);
  if (evaluationCharts.has('evalReturnsChart')) evaluationCharts.get('evalReturnsChart').destroy();
  evaluationCharts.set('evalReturnsChart', new Chart(canvas.getContext('2d'), {
    type: 'line',
    data: {
      labels,
      datasets: curves.map((curve, index) => ({
        label: curve.name,
        data: curve.values.map(point => point.cum_return),
        borderColor: palette[index % palette.length],
        borderWidth: 2,
        pointRadius: 0,
        pointHoverRadius: 3,
        tension: 0,
        fill: false
      }))
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: true, labels: { color: colors['--muted'], usePointStyle: true } },
        tooltip: { callbacks: { label: item => `${item.dataset.label}: ${item.formattedValue}%` } }
      },
      scales: {
        x: { grid: { display: false }, ticks: { color: colors['--muted'], maxTicksLimit: 10 } },
        y: { grid: { color: colors['--line'] }, ticks: { color: colors['--muted'], callback: value => `${value}%` } }
      }
    }
  }));
  if (daily.last_trading_date === end) {
    status.textContent = `Daily values loaded through ${end}.`;
  } else {
    status.textContent = `Daily values include ${curves[0].values.length - 1} trading dates through ${daily.last_trading_date}; the final value is carried forward to ${end} because it is not a trading day.`;
  }
  status.classList.remove('hidden');
  chartWrapper.classList.remove('hidden');
}

/* ============================================================
   EVENT LISTENERS & FORM HANDLERS
   ============================================================ */

// 1. Query Console Submission
$('btnExecutePlanner')?.addEventListener('click', () => {
  const query = $('queryConsoleInput')?.value.trim();
  if (query) executePlannerQuery(query);
});
$('queryConsoleInput')?.addEventListener('keydown', e => {
  if (e.key === 'Enter') {
    const query = $('queryConsoleInput')?.value.trim();
    if (query) executePlannerQuery(query);
  }
});

// Quick Prompts Chips
qsAll('.quick-prompt-chip').forEach(chip => {
  chip.addEventListener('click', () => {
    const prompt = chip.dataset.prompt;
    const input = $('queryConsoleInput');
    if (input) {
      input.value = prompt;
      executePlannerQuery(prompt);
    }
  });
});

// Modal Query Form
$('modalQueryForm')?.addEventListener('submit', e => {
  e.preventDefault();
  const query = $('modalQueryInput')?.value.trim();
  if (query) {
    newQueryModal.style.display = 'none';
    showPage('query');
    const consoleInput = $('queryConsoleInput');
    if (consoleInput) consoleInput.value = query;
    executePlannerQuery(query);
  }
});

// Paper Order Form
$('paperOrderForm')?.addEventListener('submit', async e => {
  e.preventDefault();
  const ticker = $('orderTicker')?.value.trim();
  const shares = $('orderShares')?.value;
  const price = $('orderPrice')?.value;
  const action = $('orderBuyBtn')?.classList.contains('active') ? 'BUY' : 'SELL';

  try {
    const res = await fetch('http://localhost:5000/api/fincollab/paper-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticker, shares, price, action })
    });
    const data = await res.json();
    showToast(data.msg, 'success', '⚡');
    paperOrderModal.style.display = 'none';
    renderPortfolioPage();
  } catch (err) {
    showToast('Failed to execute paper trade.', 'error', '❌');
  }
});

$('orderBuyBtn')?.addEventListener('click', () => {
  $('orderBuyBtn').classList.add('active');
  $('orderSellBtn').classList.remove('active');
});
$('orderSellBtn')?.addEventListener('click', () => {
  $('orderSellBtn').classList.add('active');
  $('orderBuyBtn').classList.remove('active');
});

// Quick Add Paper Buttons in Sidebar
$('quickPaperBuy')?.addEventListener('click', async () => {
  const ticker = $('quickOrderTicker')?.value.trim();
  const shares = $('quickOrderShares')?.value;
  if (!ticker || !shares) {
    showToast('Enter ticker and shares count', 'error', '⚠️');
    return;
  }
  await executeQuickTrade(ticker, shares, 'BUY');
});

$('quickPaperSell')?.addEventListener('click', async () => {
  const ticker = $('quickOrderTicker')?.value.trim();
  const shares = $('quickOrderShares')?.value;
  if (!ticker || !shares) {
    showToast('Enter ticker and shares count', 'error', '⚠️');
    return;
  }
  await executeQuickTrade(ticker, shares, 'SELL');
});

async function executeQuickTrade(ticker, shares, action) {
  try {
    const res = await fetch('http://localhost:5000/api/fincollab/paper-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticker, shares, price: 130.00, action })
    });
    const data = await res.json();
    showToast(data.msg, 'success', '⚡');
    $('quickOrderTicker').value = '';
    $('quickOrderShares').value = '';
    if (!pages.includes('hidden') && !$('page-portfolio')?.classList.contains('hidden')) {
      renderPortfolioPage();
    }
  } catch (e) {
    showToast('Order failed.', 'error', '❌');
  }
}

// Ingest Document Form
$('ingestDocForm')?.addEventListener('submit', async e => {
  e.preventDefault();
  const title = $('docTitle')?.value.trim();
  const ticker = $('docTicker')?.value.trim();
  const type = $('docType')?.value;
  const summary = $('docSummary')?.value.trim();

  try {
    const res = await fetch('http://localhost:5000/api/fincollab/rag/documents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, ticker, type, summary })
    });
    const data = await res.json();
    showToast('Document vectorized and indexed into RAG store ✦', 'success', '📚');
    ingestDocModal.style.display = 'none';
    loadRAGDocuments();
  } catch (err) {
    showToast('Failed to ingest document.', 'error', '❌');
  }
});

// RAG Search & Filters
$('ragTypeFilter')?.addEventListener('change', e => {
  loadRAGDocuments(e.target.value, $('ragSearchInput')?.value.trim());
});
$('ragSearchInput')?.addEventListener('input', e => {
  loadRAGDocuments($('ragTypeFilter')?.value, e.target.value.trim());
});

// Personalization Profile Form
$('personalizationForm')?.addEventListener('submit', async e => {
  e.preventDefault();
  const goals = $('prefGoals')?.value.trim();
  const riskTolerance = $('prefRisk')?.value;
  const maxPositionWeight = $('prefMaxWeight')?.value;
  const cashBuffer = $('prefCashBuffer')?.value;
  const esgPreference = $('prefESG')?.value.trim();
  const investmentHorizon = $('prefHorizon')?.value;
  const capitalAllocation = $('prefCapitalAllocation')?.value;

  try {
    const res = await fetch('/api/fincollab/personalization', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ goals, riskTolerance, maxPositionWeight, cashBuffer, esgPreference, investmentHorizon })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.msg || `Save failed (${res.status})`);
    if (capitalAllocation && Number.isFinite(Number(capitalAllocation))) {
      localStorage.setItem('fincollab-capital-allocation', capitalAllocation);
    } else {
      localStorage.removeItem('fincollab-capital-allocation');
    }
    showToast('Personalization preferences saved. Multi-Agent Planner updated ✦', 'success', '🎯');
    renderRightRailSupervisorAlerts(activeQueryData);
  } catch (err) {
    console.error('Personalization save failed:', err);
    showToast(err.message || 'Failed to update personalization preferences.', 'error', '❌');
  }
});

async function loadPersonalizationProfile() {
  const capitalInput = $('prefCapitalAllocation');
  const savedCapital = localStorage.getItem('fincollab-capital-allocation');
  if (capitalInput && savedCapital !== null) capitalInput.value = savedCapital;
  try {
    const res = await fetch('/api/fincollab/personalization');
    if (!res.ok) throw new Error(`Personalization request failed (${res.status})`);
    const preferences = await res.json();
    if ($('prefGoals') && preferences.goals) $('prefGoals').value = preferences.goals;
    if ($('prefRisk') && preferences.riskTolerance) $('prefRisk').value = preferences.riskTolerance;
    if ($('prefMaxWeight') && Number.isFinite(Number(preferences.maxPositionWeight))) {
      $('prefMaxWeight').value = preferences.maxPositionWeight;
    }
    if ($('prefCashBuffer') && Number.isFinite(Number(preferences.cashBuffer))) {
      $('prefCashBuffer').value = preferences.cashBuffer;
    }
    if ($('prefESG') && preferences.esgPreference) $('prefESG').value = preferences.esgPreference;
    if ($('prefHorizon') && preferences.investmentHorizon) $('prefHorizon').value = preferences.investmentHorizon;
  } catch (error) {
    console.error('Personalization profile could not be loaded:', error);
  }
}

async function loadAboutModelInfo() {
  const targets = {
    advisory: $('aboutAdvisoryModel'),
    backtest: $('aboutBacktestModel'),
    marketData: $('aboutMarketData'),
    retrieval: $('aboutRetrieval'),
    execution: $('aboutExecution')
  };
  try {
    const response = await fetch('/api/fincollab/model-info');
    if (!response.ok) throw new Error(`Model configuration request failed (${response.status})`);
    const config = await response.json();
    if (targets.advisory) targets.advisory.textContent = `${config.advisory.name} (${config.advisory.provider})`;
    if (targets.backtest) targets.backtest.textContent = `${config.backtest.name} (${config.backtest.provider})`;
    if (targets.marketData) targets.marketData.textContent = config.marketData;
    if (targets.retrieval) targets.retrieval.textContent = config.retrieval;
    if (targets.execution) targets.execution.textContent = config.execution;
  } catch (error) {
    console.error('Model configuration could not be loaded:', error);
    Object.values(targets).forEach(target => {
      if (target) target.textContent = 'Configuration unavailable';
    });
  }
}

$('editPrefShortcut')?.addEventListener('click', () => showPage('profile'));
$('btnRefreshAgentsView')?.addEventListener('click', () => renderAgentsPage());
$('refreshAiTips')?.addEventListener('click', () => {
  if (!activeQueryData?.query) {
    showToast('Run a query before refreshing specialist verdicts.', 'info', 'ℹ️');
    return;
  }
  showToast('Re-running multi-agent consensus checks...', 'info', '✦');
  executePlannerQuery(activeQueryData.query, activeQueryData.ticker);
});

/* ── Global Search: Live Yahoo Finance ticker lookup ─────── */
(function initGlobalSearch() {
  const input = $('globalSearch');
  if (!input) return;

  let suggestTimeout = null;

  // Suggestion dropdown
  const dropdown = document.createElement('div');
  dropdown.id = 'searchDropdown';
  dropdown.style.cssText = `
    position:absolute; top:calc(100% + 4px); left:0; right:0;
    background:#ffffff; border:1px solid var(--bg-border);
    border-radius:var(--radius-sm); box-shadow:0 4px 16px rgba(0,0,0,0.08);
    z-index:1000; display:none; overflow:hidden;
  `;
  input.parentElement.style.position = 'relative';
  input.parentElement.appendChild(dropdown);

  async function showSuggestions(q) {
    if (q.length < 1) { dropdown.style.display = 'none'; return; }
    try {
      const res = await fetch(`/api/market/search?q=${encodeURIComponent(q)}`);
      const json = await res.json();
      if (!json.results || json.results.length === 0) { dropdown.style.display = 'none'; return; }
      dropdown.innerHTML = json.results.map(r => `
        <div class="search-suggestion" data-ticker="${r.ticker}" style="
          padding:7px 12px; cursor:pointer; font-size:12.5px;
          display:flex; justify-content:space-between; align-items:center;
          border-bottom:1px solid var(--bg-border);
        ">
          <span><strong style="color:var(--text-primary)">${r.ticker}</strong>
            <span style="color:var(--text-muted); margin-left:6px;">${r.name}</span>
          </span>
          <span style="font-size:10px; color:var(--text-dim)">${r.exchange || ''}</span>
        </div>
      `).join('');
      dropdown.style.display = 'block';

      dropdown.querySelectorAll('.search-suggestion').forEach(el => {
        el.addEventListener('mouseenter', () => el.style.background = 'var(--bg-inset)');
        el.addEventListener('mouseleave', () => el.style.background = '');
        el.addEventListener('click', () => {
          const ticker = el.dataset.ticker;
          input.value = ticker;
          dropdown.style.display = 'none';
          runLiveTickerAnalysis(ticker);
        });
      });
    } catch (e) {
      dropdown.style.display = 'none';
    }
  }

  async function runLiveTickerAnalysis(ticker) {
    ticker = ticker.toUpperCase().trim();
    if (!ticker) return;
    showToast(`Fetching live data for ${ticker}...`, 'info', '📡');
    // Fetch live quote first (fast)
    await updateHeroWithLiveQuote(ticker);
    // Then run full agent analysis
    showPage('dashboard');
    await executePlannerQuery(`Analyze ${ticker} for a 6-month capital growth portfolio`, ticker);
    input.value = '';
  }

  input.addEventListener('input', () => {
    clearTimeout(suggestTimeout);
    suggestTimeout = setTimeout(() => showSuggestions(input.value.trim()), 280);
  });

  input.addEventListener('keydown', async (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      dropdown.style.display = 'none';
      const val = input.value.trim();
      if (val) runLiveTickerAnalysis(val);
    }
    if (e.key === 'Escape') {
      dropdown.style.display = 'none';
      input.blur();
    }
  });

  document.addEventListener('click', (e) => {
    if (!input.parentElement.contains(e.target)) dropdown.style.display = 'none';
  });
})();

// Chatbot Assistant Widget
const chatWidget = $('axiaChatWidget');
const chatWindow = $('axiaChatWindow');
const toggleChatBtn = $('toggleChat');
const closeChatBtn = $('closeChat');
const chatInput = $('chatInput');
const sendChatBtn = $('sendChat');
const chatMessages = $('chatMessages');

toggleChatBtn?.addEventListener('click', () => chatWindow.classList.toggle('hidden'));
closeChatBtn?.addEventListener('click', () => chatWindow.classList.add('hidden'));

async function handleSendMessage() {
  const text = chatInput?.value.trim();
  if (!text) return;

  const userMsg = document.createElement('div');
  userMsg.className = 'msg user';
  userMsg.textContent = text;
  chatMessages.appendChild(userMsg);
  chatInput.value = '';
  chatMessages.scrollTop = chatMessages.scrollHeight;

  const botMsg = document.createElement('div');
  botMsg.className = 'msg bot';
  botMsg.style.lineHeight = '1.5';
  botMsg.textContent = 'Checking Financial Q&A availability...';
  chatMessages.appendChild(botMsg);
  chatMessages.scrollTop = chatMessages.scrollHeight;

  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: text })
    });
    const data = await res.json();
    botMsg.textContent = data.reply || data.msg || 'Financial Q&A is not available.';
  } catch (error) {
    console.error('Financial Q&A request failed:', error);
    botMsg.textContent = 'Financial Q&A is planned and not implemented. Run a specialist analysis query to see verdicts and retrieved evidence.';
  }
  chatMessages.scrollTop = chatMessages.scrollHeight;
}

sendChatBtn?.addEventListener('click', handleSendMessage);
chatInput?.addEventListener('keydown', e => {
  if (e.key === 'Enter') handleSendMessage();
});

/* ============================================================
   INITIALIZATION
   ============================================================ */
const initialPage = window.location.hash.slice(1);
showPage(pages.includes(initialPage) ? initialPage : 'dashboard');
initDecisionGauge();
createStrategyBenchmarkChart(6);   // async — loads live Yahoo Finance data
initChartTimeframes();
renderRightRailSupervisorAlerts();
loadPersonalizationProfile();
loadResultsJson()
  .then(renderDashboardEvaluationSummary)
  .catch(error => console.error('Evaluation summary unavailable:', error));

/* ── Fetch and Render Market Ticker Tape ── */
async function initMarketTicker() {
  const tickerEl = $('marketTicker');
  if (!tickerEl) return;
  const symbols = ['^GSPC','^DJI','^IXIC','NVDA','AAPL','MSFT','TSLA','AMZN','META','GOOGL'];
  try {
    const res = await fetch('/api/market/batch?tickers=' + symbols.join(','));
    const data = await res.json();
    if (!data || !data.length) return;

    tickerEl.innerHTML = data.map(q => {
      const isUp = q.change >= 0;
      const sign = isUp ? '+' : '';
      const colorCls = isUp ? 'up' : 'down';
      return `<div class="ticker-item">
        <span class="ticker-symbol">${q.ticker}</span>
        <span class="ticker-price">$${q.price?.toFixed(2) || '---'}</span>
        <span class="ticker-change ${colorCls}">${sign}${q.change?.toFixed(2) || ''} (${sign}${q.changePct?.toFixed(2) || ''}%)</span>
      </div>`;
    }).join('');
  } catch (err) {
    console.error('Ticker tape error:', err);
  }
}
initMarketTicker();
setInterval(initMarketTicker, 60000); // refresh every minute
