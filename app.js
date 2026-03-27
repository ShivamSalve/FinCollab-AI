/* ============================================================
   AXIA FINANCE — app.js
   Full dashboard logic: charts, tables, modals, navigation
   ============================================================ */

'use strict';

/* ── Auth Check ───────────────────────────────────────────── */
if (!localStorage.getItem('axia_token')) {
  window.location.href = 'login.html';
}

const user = JSON.parse(localStorage.getItem('axia_user') || '{}');

/* ── Utility helpers ──────────────────────────────────────── */
const $ = id => document.getElementById(id);
const qs = (sel, root = document) => root.querySelector(sel);
const qsAll = (sel, root = document) => [...root.querySelectorAll(sel)];

function showToast(msg, type = 'info', icon = 'ℹ️') {
  const container = $('toastContainer');
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.innerHTML = `<span class="toast-icon">${icon}</span><span>${msg}</span>`;
  container.appendChild(toast);
  setTimeout(() => { toast.style.opacity = '0'; toast.style.transform = 'translateX(50px)'; toast.style.transition = 'all 0.3s'; setTimeout(() => toast.remove(), 320); }, 3500);
}

function formatDate(d) {
  return new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(d));
}

/* ── Date in topbar ───────────────────────────────────────── */
(function setDate() {
  const el = $('topbarDate');
  if (el) el.textContent = new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
})();

/* ── Set default date for expense form ───────────────────── */
(function setDefaultDate() {
  const el = $('expDate');
  if (el) { const d = new Date(); el.value = d.toISOString().split('T')[0]; }
})();

/* ============================================================
   NAVIGATION
   ============================================================ */
const pages = ['dashboard', 'budgets', 'investments', 'profile'];

function showPage(pageId) {
  pages.forEach(p => {
    const pg = $(`page-${p}`);
    const nav = $(`nav-${p}`);
    if (pg) pg.classList.toggle('hidden', p !== pageId);
    if (nav) nav.classList.toggle('active', p === pageId);
  });

  const breadcrumb = $('breadcrumbCurrent');
  if (breadcrumb) {
    const labels = { dashboard: 'Dashboard', budgets: 'Budgets', investments: 'Investments', profile: 'Profile & Settings' };
    breadcrumb.textContent = labels[pageId] || pageId;
  }

  // Init charts for newly visible pages
  if (pageId === 'investments') initInvestmentCharts();
  if (pageId === 'budgets') renderBudgetsPage();
}

qsAll('.nav-item').forEach(link => {
  link.addEventListener('click', e => {
    e.preventDefault();
    const page = link.dataset.page;
    if (page) showPage(page);
  });
});

/* ============================================================
   MODAL — ADD EXPENSE
   ============================================================ */
const modal = $('addExpenseModal');

function openModal() { modal.classList.add('open'); $('expAmount').focus(); }
function closeModalFn() { modal.classList.remove('open'); }

$('openAddExpense').addEventListener('click', openModal);
$('closeModal').addEventListener('click', closeModalFn);
modal.addEventListener('click', e => { if (e.target === modal) closeModalFn(); });

// Keyboard close
document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeModalFn(); closeProfilePanel(); } });

// AI Category hint
$('expAmount').addEventListener('input', function() {
  const amt = parseFloat(this.value);
  const hint = $('aiCategoryHint');
  if (!hint) return;
  if (amt > 0 && amt <= 200)     hint.textContent = '✦ Likely: Dining';
  else if (amt > 200 && amt <= 1000) hint.textContent = '✦ Likely: Groceries';
  else if (amt > 1000 && amt <= 5000) hint.textContent = '✦ Likely: Shopping';
  else if (amt > 5000) hint.textContent = '✦ Likely: Rent';
  else hint.textContent = '';
});

// Form submit
$('addExpenseForm').addEventListener('submit', async function(e) {
  e.preventDefault();
  const amount   = $('expAmount').value;
  const category = $('expCategory').value;
  const desc     = $('expDesc').value || 'New Expense';
  const date     = $('expDate').value;

  if (!amount || !category || !date) { showToast('Please fill all required fields.', 'error', '❌'); return; }

  // Create new transaction object
  const newTx = {
    desc,
    category,
    date: new Date(date).toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' }).replace(/\//g, '/'),
    amount: `−₹ ${parseFloat(amount).toLocaleString('en-IN')}`,
    type: 'debit',
    confidence: Math.floor(Math.random() * 15 + 83),
    status: 'pending',
    catClass: getCatClass(category)
  };

  try {
    const res = await fetch('http://localhost:5000/api/transactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newTx)
    });
    
    if (res.ok) {
      const savedTx = await res.json();
      transactions.unshift(savedTx); // Add to local state
      currentPage = 0;
      renderTransactions();
      
      closeModalFn();
      this.reset();
      $('expDate').value = new Date().toISOString().split('T')[0];
      showToast(`Expense of ₹${parseFloat(amount).toLocaleString('en-IN')} added!`, 'success', '✅');
    } else {
      showToast('Error saving expense to server.', 'error', '❌');
    }
  } catch (error) {
    console.error('Error:', error);
    showToast('Network error, please try again.', 'error', '❌');
  }
});

function getCatClass(cat) {
  const map = { groceries: 'cat-groceries', rent: 'cat-rent', entertainment: 'cat-entertainment', dining: 'cat-food', transport: 'cat-transport', health: 'cat-health', shopping: 'cat-groceries', utilities: 'cat-rent' };
  return map[cat] || 'cat-food';
}

/* ============================================================
   PROFILE PANEL
   ============================================================ */
const profilePanel = $('profilePanel');

function openProfilePanel() { profilePanel.classList.add('open'); }
function closeProfilePanel() { profilePanel.classList.remove('open'); }

$('openProfile').addEventListener('click', openProfilePanel);
$('topbarProfile').addEventListener('click', openProfilePanel);
$('topbarProfile').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') openProfilePanel(); });
$('closeProfile').addEventListener('click', closeProfilePanel);

// Close on outside click
document.addEventListener('click', e => {
  if (profilePanel.classList.contains('open') &&
    !profilePanel.contains(e.target) &&
    e.target !== $('openProfile') &&
    !$('openProfile').contains(e.target) &&
    e.target !== $('topbarProfile') &&
    !$('topbarProfile').contains(e.target)) {
    closeProfilePanel();
  }
});

// Profile nav link → profile page
$('nav-profile').addEventListener('click', e => { e.preventDefault(); showPage('profile'); });

/* ---- Profile Panel Menu Actions ---- */
qsAll('.profile-menu-item').forEach(item => {
  item.addEventListener('click', () => {
    const text = item.textContent.trim();
    if (text.includes('Edit Profile') || text.includes('Settings')) {
      closeProfilePanel();
      showPage('profile');
      showToast('Navigated to Profile & Settings.', 'info', '👤');
    } else if (text.includes('Logout')) {
      showToast('Logging out… See you soon!', 'info', '👋');
      localStorage.removeItem('axia_token');
      localStorage.removeItem('axia_user');
      setTimeout(() => { window.location.href = 'login.html'; }, 1000);
      closeProfilePanel();
    } else {
      showToast(`Opening ${text.replace(/^[^\w]+/, '').trim()}…`, 'info', 'ℹ️');
    }
  });
});

/* ============================================================
   QUICK ADD (Sidebar collapsible)
   ============================================================ */
const quickToggle  = $('quickAddToggle');
const quickBody    = $('quickAddBody');
const quickChevron = $('quickChevron');
let quickOpen = false;

quickToggle.addEventListener('click', () => {
  quickOpen = !quickOpen;
  quickBody.classList.toggle('collapsed', !quickOpen);
  quickChevron.classList.toggle('open', quickOpen);
});
// Start collapsed
quickBody.classList.add('collapsed');

$('quickSave').addEventListener('click', () => {
  const amt = $('quickAmount').value;
  const cat = $('quickCat').value;
  if (!amt || !cat) { showToast('Enter amount and pick a category.', 'error', '❌'); return; }
  showToast(`Quick-saved ₹${parseFloat(amt).toFixed(0)} for ${cat}`, 'success', '✅');
  $('quickAmount').value = '';
  $('quickCat').value = '';
});

/* ============================================================
   MINI SPARKLINE (Welcome card)
   ============================================================ */
(function drawSparkline() {
  const canvas = $('miniSparkline');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const data = [38200, 40100, 39500, 41800, 43000, 42500, 45670];
  const W = canvas.width, H = canvas.height;
  const max = Math.max(...data), min = Math.min(...data);
  const pts = data.map((v, i) => ({
    x: (i / (data.length - 1)) * (W - 8) + 4,
    y: H - 4 - ((v - min) / (max - min)) * (H - 8)
  }));
  const grad = ctx.createLinearGradient(0, 0, W, 0);
  grad.addColorStop(0, '#10b981');
  grad.addColorStop(1, '#22d3ee');
  ctx.beginPath();
  pts.forEach((p, i) => i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y));
  ctx.strokeStyle = grad;
  ctx.lineWidth = 2.5;
  ctx.lineJoin = 'round';
  ctx.stroke();
  // Fill
  ctx.lineTo(pts[pts.length-1].x, H);
  ctx.lineTo(pts[0].x, H);
  ctx.closePath();
  const fillGrad = ctx.createLinearGradient(0, 0, 0, H);
  fillGrad.addColorStop(0, 'rgba(16,185,129,0.25)');
  fillGrad.addColorStop(1, 'rgba(16,185,129,0)');
  ctx.fillStyle = fillGrad;
  ctx.fill();
})();

/* ============================================================
   HEALTH GAUGE (Doughnut)
   ============================================================ */
(function drawGauge() {
  const canvas = $('healthGauge');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  const cx = W / 2, cy = H * 0.92, r = Math.min(W, H * 1.9) * 0.42;
  const startAngle = Math.PI, endAngle = 2 * Math.PI;
  const score = 0.85;

  // Background arc
  ctx.beginPath();
  ctx.arc(cx, cy, r, startAngle, endAngle);
  ctx.strokeStyle = 'rgba(255,255,255,0.07)';
  ctx.lineWidth = 12;
  ctx.lineCap = 'round';
  ctx.stroke();

  // Fill arc
  const fillEnd = startAngle + score * Math.PI;
  const grad = ctx.createLinearGradient(cx - r, 0, cx + r, 0);
  grad.addColorStop(0, '#f59e0b');
  grad.addColorStop(0.5, '#10b981');
  grad.addColorStop(1, '#22d3ee');
  ctx.beginPath();
  ctx.arc(cx, cy, r, startAngle, fillEnd);
  ctx.strokeStyle = grad;
  ctx.lineWidth = 12;
  ctx.lineCap = 'round';
  ctx.stroke();

  // Tick marks
  for (let i = 0; i <= 10; i++) {
    const angle = Math.PI + (i / 10) * Math.PI;
    const x1 = cx + (r - 8) * Math.cos(angle);
    const y1 = cy + (r - 8) * Math.sin(angle);
    const x2 = cx + (r + 2) * Math.cos(angle);
    const y2 = cy + (r + 2) * Math.sin(angle);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.strokeStyle = 'rgba(255,255,255,0.15)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
})();

/* ============================================================
   MONTHLY SPENDING CHART
   ============================================================ */
const spendingLabels = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'];
const spendingData = {
  groceries:     [8200,  7900,  8600,  9100,  8700,  9200],
  rent:          [14000, 14000, 14000, 14000, 14000, 14000],
  entertainment: [3200,  2800,  3500,  4100,  2900,  3700],
  dining:        [4500,  3900,  4200,  5100,  3800,  4400],
  transport:     [2200,  1900,  2400,  2600,  2100,  2500],
};
const aiTrend = [30800, 28900, 31800, 33800, 30100, 32500];

let spendingChart;
function createSpendingChart() {
  const ctx = qs('#spendingChart').getContext('2d');
  if (spendingChart) spendingChart.destroy();
  spendingChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: spendingLabels,
      datasets: [
        { label: 'Groceries',    data: spendingData.groceries,     backgroundColor: 'rgba(34,211,238,0.75)', borderRadius: 4, stack: 'spend' },
        { label: 'Rent',         data: spendingData.rent,          backgroundColor: 'rgba(99,102,241,0.75)', borderRadius: 4, stack: 'spend' },
        { label: 'Entertainment',data: spendingData.entertainment, backgroundColor: 'rgba(245,158,11,0.75)', borderRadius: 4, stack: 'spend' },
        { label: 'Dining',       data: spendingData.dining,        backgroundColor: 'rgba(16,185,129,0.75)', borderRadius: 4, stack: 'spend' },
        { label: 'Transport',    data: spendingData.transport,     backgroundColor: 'rgba(236,72,153,0.75)', borderRadius: 4, stack: 'spend' },
        {
          label: 'AI Trend', data: aiTrend, type: 'line',
          borderColor: '#facc15', borderWidth: 2, borderDash: [6, 4],
          pointBackgroundColor: '#facc15', pointRadius: 4,
          tension: 0.45, fill: false, stack: undefined,
        }
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: 'rgba(15,20,32,0.95)', borderColor: 'rgba(255,255,255,0.08)',
          borderWidth: 1, padding: 12, titleColor: '#f1f5f9', bodyColor: '#94a3b8',
          callbacks: {
            label: ctx => ` ${ctx.dataset.label}: ₹ ${ctx.parsed.y.toLocaleString('en-IN')}`
          }
        }
      },
      scales: {
        x: { stacked: true, grid: { color: 'rgba(255,255,255,0.04)' }, ticks: { color: '#475569', font: { size: 11 } } },
        y: { stacked: true, grid: { color: 'rgba(255,255,255,0.04)' }, ticks: { color: '#475569', font: { size: 11 }, callback: v => '₹' + (v/1000).toFixed(0) + 'k' } }
      }
    }
  });
}
createSpendingChart();

// Period buttons
qsAll('.chart-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    qsAll('.chart-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    // Simulate data change
    const period = btn.dataset.period;
    const len = period === '1m' ? 1 : period === '3m' ? 3 : 6;
    spendingChart.data.labels = spendingLabels.slice(-len);
    Object.keys(spendingData).forEach((key, i) => {
      spendingChart.data.datasets[i].data = spendingData[key].slice(-len);
    });
    spendingChart.data.datasets[5].data = aiTrend.slice(-len);
    spendingChart.update();
  });
});

/* ============================================================
   TIPS REFRESH
   ============================================================ */
const allTips = [
  { type: 'AI Insight', text: 'Your dining spend is <strong>15% lower</strong> than last month — keep it up!', icon: '📉', cls: 'tip-green' },
  { type: 'Optimization Tip', text: 'Moving <strong>₹500 to savings</strong> now will secure your \'New Car\' goal 3 weeks early.', icon: '💡', cls: 'tip-blue' },
  { type: 'Budget Alert', text: 'Entertainment budget is <strong>78% used</strong>. Limit 2 more outings this month.', icon: '⚠️', cls: 'tip-amber' },
  { type: 'Goal Forecast', text: 'At current rate, you\'ll reach your <strong>Emergency Fund goal</strong> in 6 weeks.', icon: '🎯', cls: 'tip-purple' },
  { type: 'AI Insight', text: 'You saved <strong>₹2,340 more</strong> than the previous month. Excellent discipline!', icon: '🏆', cls: 'tip-green' },
  { type: 'Optimization Tip', text: 'Switch your electricity plan to save an estimated <strong>₹300/month</strong>.', icon: '⚡', cls: 'tip-blue' },
  { type: 'Budget Alert', text: 'Groceries spend trending <strong>8% above forecast</strong>. Review your cart habits.', icon: '🛒', cls: 'tip-amber' },
  { type: 'Goal Forecast', text: 'Your Vacation Fund will reach target by <strong>August 2026</strong> at current rate.', icon: '🏖️', cls: 'tip-purple' },
];

let tipOffset = 0;
$('refreshTips').addEventListener('click', () => {
  tipOffset = (tipOffset + 4) % allTips.length;
  const list = $('tipsList');
  list.style.opacity = '0';
  setTimeout(() => {
    list.innerHTML = allTips.slice(tipOffset, tipOffset + 4).concat(allTips.slice(0, Math.max(0, tipOffset + 4 - allTips.length))).slice(0, 4)
      .map(t => `<div class="tip-card ${t.cls}"><div class="tip-icon">${t.icon}</div><div class="tip-body"><div class="tip-type">${t.type}</div><div class="tip-text">${t.text}</div></div></div>`).join('');
    list.style.opacity = '1';
    list.style.transition = 'opacity 0.3s';
  }, 180);
  showToast('Tips refreshed by AI!', 'info', '✦');
});

let transactions = [];

async function fetchTransactions() {
  try {
    const res = await fetch('http://localhost:5000/api/transactions');
    if (res.ok) {
      transactions = await res.json();
      filteredTx = [...transactions];
      renderTransactions();
      updateDashboardBalance();
    } else {
      console.error('Failed to fetch transactions');
      showToast('Error loading transactions.', 'error', '⚠️');
    }
  } catch (error) {
    console.error('Network error while fetching transactions:', error);
    showToast('Could not connect to backend.', 'error', '🔌');
  }
}
fetchTransactions();

const TX_PER_PAGE = 5;
let currentPage = 0;
let filteredTx  = [...transactions];
let currentFilter = 'all';

function filterTransactions() {
  if (currentFilter === 'all') { filteredTx = [...transactions]; return; }
  filteredTx = transactions.filter(t => t.category.toLowerCase().includes(currentFilter));
}

function renderTransactions() {
  filterTransactions();
  const body   = $('txBody');
  const start  = currentPage * TX_PER_PAGE;
  const slice  = filteredTx.slice(start, start + TX_PER_PAGE);
  const total  = Math.ceil(filteredTx.length / TX_PER_PAGE);

  body.innerHTML = slice.map(tx => `
    <tr>
      <td>${tx.desc}</td>
      <td><span class="tx-category ${tx.catClass}">${tx.category}</span></td>
      <td>${tx.date}</td>
      <td class="tx-amount ${tx.type === 'credit' ? 'credit' : 'debit'}">${tx.amount}</td>
      <td>
        <div class="confidence-bar-wrap">
          <div class="confidence-bar"><div class="confidence-fill" style="width:${tx.confidence}%"></div></div>
          <span class="confidence-val">${tx.confidence}%</span>
        </div>
      </td>
      <td><span class="status-badge status-${tx.status}">${tx.status.charAt(0).toUpperCase() + tx.status.slice(1)}</span></td>
    </tr>
  `).join('');

  $('pageInfo').textContent = `Page ${currentPage + 1} of ${Math.max(1, total)}`;
  $('prevPage').disabled = currentPage === 0;
  $('nextPage').disabled = currentPage >= total - 1;
}

$('prevPage').addEventListener('click', () => { if (currentPage > 0) { currentPage--; renderTransactions(); } });
$('nextPage').addEventListener('click', () => {
  if ((currentPage + 1) * TX_PER_PAGE < filteredTx.length) { currentPage++; renderTransactions(); }
});

$('txFilter').addEventListener('change', function() {
  currentFilter = this.value;
  currentPage = 0;
  renderTransactions();
  showToast(`Filtered by: ${this.options[this.selectedIndex].text}`, 'info', '🔍');
});

$('exportBtn').addEventListener('click', () => {
  showToast('Exporting transactions as CSV…', 'info', '⤓');
});

$('sortDate').addEventListener('click', () => {
  filteredTx.reverse();
  renderTransactions();
});

/* renderTransactions() is called initially via fetchTransactions() */

/* ============================================================
   SMART BUDGETING CIRCLES (Right Panel)
   ============================================================ */
const budgetsData = [
  { label: 'Groceries',    pct: 70, color: '#22d3ee' },
  { label: 'Entertainment',pct: 40, color: '#3b82f6' },
  { label: 'Dining',       pct: 82, color: '#10b981' },
  { label: 'Transport',    pct: 55, color: '#8b5cf6' },
];

function drawCircle(canvas, pct, color) {
  const ctx = canvas.getContext('2d');
  const W = canvas.offsetWidth || 70, H = canvas.offsetHeight || 70;
  canvas.width = W * devicePixelRatio;
  canvas.height = H * devicePixelRatio;
  ctx.scale(devicePixelRatio, devicePixelRatio);
  const cx = W / 2, cy = H / 2, r = Math.min(W, H) * 0.38;

  ctx.clearRect(0, 0, W, H);
  // BG
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, 2 * Math.PI);
  ctx.strokeStyle = 'rgba(255,255,255,0.07)';
  ctx.lineWidth = 7; ctx.stroke();
  // Fill
  const end = -Math.PI / 2 + (pct / 100) * 2 * Math.PI;
  ctx.beginPath();
  ctx.arc(cx, cy, r, -Math.PI / 2, end);
  ctx.strokeStyle = color;
  ctx.lineWidth = 7; ctx.lineCap = 'round'; ctx.stroke();
}

function renderBudgetCircles() {
  const cont = $('budgetCircles');
  cont.innerHTML = budgetsData.slice(0, 4).map((b, i) => `
    <div class="budget-circle-item">
      <div class="circle-wrap" id="cw${i}">
        <canvas id="circleCanvas${i}" width="70" height="70"></canvas>
        <div class="circle-pct">${b.pct}%<span>used</span></div>
      </div>
      <div class="circle-label">${b.label}</div>
    </div>
  `).join('');

  setTimeout(() => {
    budgetsData.slice(0, 4).forEach((b, i) => {
      const c = $(`circleCanvas${i}`);
      if (c) drawCircle(c, b.pct, b.color);
    });
  }, 60);
}
renderBudgetCircles();

$('budgetWidget').addEventListener('change', () => {
  renderBudgetCircles();
  showToast('Budget view updated.', 'info', '📊');
});

/* ============================================================
   BUDGETS PAGE
   ============================================================ */
const budgetCategories = [
  { icon: '🛒', name: 'Groceries',    budget: 12000, spent: 9200,  color: '#22d3ee' },
  { icon: '🏠', name: 'Rent',         budget: 14000, spent: 14000, color: '#6366f1' },
  { icon: '🎬', name: 'Entertainment',budget: 5000,  spent: 3700,  color: '#f59e0b' },
  { icon: '🍽️', name: 'Dining',       budget: 6000,  spent: 4400,  color: '#10b981' },
  { icon: '🚗', name: 'Transport',    budget: 3000,  spent: 2500,  color: '#8b5cf6' },
  { icon: '💊', name: 'Health',       budget: 3000,  spent: 1500,  color: '#ec4899' },
  { icon: '⚡', name: 'Utilities',    budget: 3000,  spent: 1820,  color: '#facc15' },
  { icon: '🛍️', name: 'Shopping',     budget: 5000,  spent: 3499,  color: '#3b82f6' },
  { icon: '📱', name: 'Subscriptions',budget: 1200,  spent: 649,   color: '#f97316' },
];

function renderBudgetsPage() {
  const grid = $('budgetsGrid');
  if (!grid || grid.children.length > 0) return;
  grid.innerHTML = budgetCategories.map(b => {
    const pct = Math.round((b.spent / b.budget) * 100);
    const pctCol = pct > 90 ? '#ef4444' : pct > 70 ? '#f59e0b' : b.color;
    return `
      <div class="budget-card glassmorphism">
        <div class="budget-card-icon">${b.icon}</div>
        <div class="budget-card-name">${b.name}</div>
        <div class="budget-card-meta">₹ ${b.spent.toLocaleString('en-IN')} / ₹ ${b.budget.toLocaleString('en-IN')}</div>
        <div class="budget-card-bar">
          <div class="budget-card-fill" style="width:${pct}%;background:${pctCol};"></div>
        </div>
        <div class="budget-card-pct" style="color:${pctCol}">${pct}% used</div>
      </div>
    `;
  }).join('');
}

/* ============================================================
   INVESTMENT CHARTS (lazy init)
   ============================================================ */
let portfolioChart, perfChart;

function initInvestmentCharts() {
  if (portfolioChart && perfChart) return;

  const pCtx = qs('#portfolioChart').getContext('2d');
  portfolioChart = new Chart(pCtx, {
    type: 'doughnut',
    data: {
      labels: ['Mutual Funds', 'Stocks', 'Gold ETF', 'Fixed Deposit', 'Crypto'],
      datasets: [{
        data: [45000, 35000, 15000, 20000, 5000],
        backgroundColor: ['#3b82f6','#10b981','#f59e0b','#8b5cf6','#ec4899'],
        borderColor: '#0f1420', borderWidth: 3,
        hoverOffset: 6
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false, cutout: '65%',
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: 'rgba(15,20,32,0.95)', borderColor: 'rgba(255,255,255,0.08)', borderWidth:1,
          padding:10, titleColor:'#f1f5f9', bodyColor:'#94a3b8',
          callbacks: { label: ctx => ` ₹ ${ctx.parsed.toLocaleString('en-IN')}` }
        }
      }
    }
  });

  const invLegend = $('invLegend');
  if (invLegend) {
    invLegend.innerHTML = ['Mutual Funds','Stocks','Gold ETF','Fixed Deposit','Crypto']
      .map((l,i) => `<div class="inv-legend-item"><div class="inv-dot" style="background:${['#3b82f6','#10b981','#f59e0b','#8b5cf6','#ec4899'][i]}"></div>${l}</div>`).join('');
  }

  const pfCtx = qs('#perfChart').getContext('2d');
  const perfLabels = ['Aug','Sep','Oct','Nov','Dec','Jan','Feb','Mar','Apr','May'];
  const perfData   = [98000,104000,96000,108000,112000,105000,115000,118000,116000,120000];
  const grad = pfCtx.createLinearGradient(0, 0, 0, 200);
  grad.addColorStop(0, 'rgba(59,130,246,0.3)');
  grad.addColorStop(1, 'rgba(59,130,246,0)');

  perfChart = new Chart(pfCtx, {
    type: 'line',
    data: {
      labels: perfLabels,
      datasets: [{
        label: 'Portfolio Value', data: perfData,
        borderColor: '#3b82f6', borderWidth: 2.5,
        pointBackgroundColor: '#3b82f6', pointRadius: 4,
        tension: 0.4, fill: true, backgroundColor: grad
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { backgroundColor: 'rgba(15,20,32,0.95)', borderColor: 'rgba(255,255,255,0.08)', borderWidth:1, padding:10, titleColor:'#f1f5f9', bodyColor:'#94a3b8', callbacks: { label: ctx => ` ₹ ${ctx.parsed.y.toLocaleString('en-IN')}` } } },
      scales: {
        x: { grid: { color: 'rgba(255,255,255,0.04)' }, ticks: { color: '#475569', font: { size: 11 } } },
        y: { grid: { color: 'rgba(255,255,255,0.04)' }, ticks: { color: '#475569', font: { size: 11 }, callback: v => '₹' + (v/1000).toFixed(0) + 'k' } }
      }
    }
  });
}

/* ============================================================
   GLOBAL SEARCH
   ============================================================ */
let searchDebounce;
$('globalSearch').addEventListener('input', function() {
  clearTimeout(searchDebounce);
  searchDebounce = setTimeout(() => {
    const q = this.value.trim().toLowerCase();
    if (!q) { filteredTx = [...transactions]; renderTransactions(); return; }
    filteredTx = transactions.filter(t =>
      t.desc.toLowerCase().includes(q) ||
      t.category.toLowerCase().includes(q) ||
      t.amount.toLowerCase().includes(q)
    );
    currentPage = 0;
    renderTransactions();
    // Auto-switch to dashboard to show results
    showPage('dashboard');
  }, 280);
});

/* ============================================================
   BELL BUTTON
   ============================================================ */
$('bellBtn').addEventListener('click', () => {
  showToast('You have 3 unread alerts from Axia AI.', 'info', '🔔');
});

/* ============================================================
   BALANCE DYNAMICS
   ============================================================ */
function updateDashboardBalance() {
  const el = $('balanceAmount');
  if (!el) return;
  const initialBalance = parseFloat(localStorage.getItem(`axia_balance_${user.id}`) || 0);
  const totalExpenses = transactions.reduce((acc, tx) => {
    const amt = parseFloat(tx.amount.replace(/[^\d.-]/g, ''));
    return tx.type === 'debit' ? acc + amt : acc - amt;
  }, 0);
  const currentBalance = initialBalance - totalExpenses;
  
  el.innerHTML = `₹ ${currentBalance.toLocaleString('en-IN')}<span class="balance-decimal">.00</span>`;
  
  // Update other dynamic stats
  const spendVal = qs('.stat-value', $('statsCard')?.children[1]);
  if (spendVal) spendVal.textContent = `₹ ${totalExpenses.toLocaleString('en-IN')}`;
}

/* ============================================================
   ADD GOAL BUTTON
   ============================================================ */
$('addGoalBtn').addEventListener('click', () => {
  showToast('Goal creation coming soon!', 'info', '🎯');
});

/* ============================================================
   SCROLL BEHAVIOR — sticky active nav highlight
   ============================================================ */
let ticking = false;
$('mainContent')?.addEventListener('scroll', () => {
  if (!ticking) {
    requestAnimationFrame(() => { ticking = false; });
    ticking = true;
  }
});

/* ============================================================
   INIT
   ============================================================ */
/* ============================================================
   ONBOARDING
   ============================================================ */
const onboardModal = $('onboardingModal');
const onboardForm  = $('onboardingForm');

function checkOnboarding() {
  const key = `axia_balance_${user.id}`;
  if (!localStorage.getItem(key)) {
    onboardModal.style.display = 'flex';
  } else {
    updateDashboardBalance();
  }
}

onboardForm?.addEventListener('submit', (e) => {
  e.preventDefault();
  const val = $('initBalance').value;
  localStorage.setItem(`axia_balance_${user.id}`, val);
  onboardModal.style.display = 'none';
  showToast('Setup complete! Welcome to Axia.', 'success', '✨');
  updateDashboardBalance();
});

/* ============================================================
   INIT
   ============================================================ */
/* ============================================================
   PREFERENCES & TOGGLES
   ============================================================ */
function initSettings() {
  const dm = $('toggleDarkMode');
  const notif = $('toggleNotifications');
  const ai = $('toggleAI');
  const reports = $('toggleReports');

  // Load saved prefs
  if (localStorage.getItem('axia_dark_mode') === 'true') {
    document.body.classList.add('dark-mode');
    if (dm) dm.checked = true;
  }

  // Listeners
  dm?.addEventListener('change', () => {
    const isDark = dm.checked;
    document.body.classList.toggle('dark-mode', isDark);
    localStorage.setItem('axia_dark_mode', isDark);
    showToast(`${isDark ? 'Dark Mode' : 'Royal Blue'} theme activated.`, 'success', '🎨');
  });

  notif?.addEventListener('change', () => showToast(`Notifications ${notif.checked ? 'enabled' : 'disabled'}.`, 'info', '🔔'));
  ai?.addEventListener('change', () => showToast(`AI Suggestions ${ai.checked ? 'on' : 'off'}.`, 'info', '🤖'));
  reports?.addEventListener('change', () => showToast(`Weekly Reports ${reports.checked ? 'scheduled' : 'paused'}.`, 'info', '📧'));
}

/* ============================================================
   INIT
   ============================================================ */
showPage('dashboard');
checkOnboarding();
initSettings();
setTimeout(() => showToast(`Welcome back, ${user.name.split(' ')[0]}! ✦ AI analysis ready.`, 'success', '🚀'), 900);
