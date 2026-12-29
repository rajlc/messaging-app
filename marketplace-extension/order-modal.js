// Fetch proxy helper using extension message passing to bypass Facebook page CSP
async function fetchProxy(url, options = {}) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({
      type: 'fetchProxy',
      url: url,
      options: options
    }, (response) => {
      if (chrome.runtime.lastError) {
        return reject(new Error(chrome.runtime.lastError.message));
      }
      if (!response) {
        return reject(new Error('No response received from background proxy'));
      }
      if (response.error) {
        return reject(new Error(response.error));
      }
      resolve({
        ok: response.ok,
        status: response.status,
        statusText: response.statusText,
        json: async () => response.body,
        text: async () => typeof response.body === 'string' ? response.body : JSON.stringify(response.body)
      });
    });
  });
}

function escapeHtmlAttr(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function parseNumericPrice(raw) {
  if (raw == null) return 0;
  const cleaned = String(raw).replace(/,/g, '').match(/\d+(?:\.\d+)?/);
  return cleaned ? Number(cleaned[0]) : 0;
}

// Create and inject the upgraded Order Panel on Facebook/Messenger (Slides out to the left of the sidebar)
window.MarketplaceOrderModal = {
  isOpen: false,
  products: [],
  cities: [],
  ncmBranches: [],
  pickdropBranches: [],
  pastOrders: [],

  injectStyles() {
    if (document.getElementById('mkt-assistant-styles')) return;

    const style = document.createElement('style');
    style.id = 'mkt-assistant-styles';
    style.textContent = `
      .mkt-panel-container {
        position: fixed;
        right: 320px;
        top: 0;
        bottom: 0;
        width: 620px;
        background-color: #ffffff;
        color: #1e293b;
        border-left: 1px solid #cbd5e1;
        border-right: 1px solid #cbd5e1;
        box-shadow: -10px 0 30px rgba(0, 0, 0, 0.15);
        display: flex;
        flex-direction: column;
        overflow: hidden;
        z-index: 999998;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        animation: mktSlideIn 0.25s cubic-bezier(0.16, 1, 0.3, 1);
      }
      @keyframes mktSlideIn {
        from { transform: translateX(80px); opacity: 0; }
        to { transform: translateX(0); opacity: 1; }
      }
      .mkt-panel-header {
        padding: 16px 20px;
        border-bottom: 1px solid #f1f5f9;
        display: flex;
        justify-content: space-between;
        align-items: center;
        background-color: #ffffff;
      }
      .mkt-panel-title {
        font-size: 16px;
        font-weight: 700;
        color: #1e293b;
        margin: 0;
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .mkt-panel-close-btn {
        background: transparent;
        border: none;
        color: #94a3b8;
        cursor: pointer;
        font-size: 20px;
        line-height: 1;
        padding: 4px 8px;
        border-radius: 6px;
      }
      .mkt-panel-close-btn:hover {
        background-color: #f1f5f9;
        color: #475569;
      }
      .mkt-panel-body {
        padding: 18px 20px;
        overflow-y: auto;
        flex: 1;
        background-color: #f8fafc;
      }
      .mkt-history-card {
        background: #ffffff;
        border: 1px solid #e2e8f0;
        border-radius: 12px;
        padding: 12px 14px;
        margin-bottom: 14px;
      }
      .mkt-history-card.has-risk {
        border-color: #fca5a5;
        background: #fef2f2;
      }
      .mkt-form-row {
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: 14px;
        margin-bottom: 14px;
      }
      .mkt-form-group {
        display: flex;
        flex-direction: column;
      }
      .mkt-form-label {
        font-size: 10px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: #64748b;
        margin-bottom: 5px;
      }
      .mkt-form-label span.required {
        color: #ef4444;
        margin-left: 2px;
      }
      .mkt-input, .mkt-select {
        box-sizing: border-box;
        padding: 9px 12px;
        background-color: #ffffff;
        border: 1px solid #cbd5e1;
        border-radius: 8px;
        color: #1e293b;
        font-size: 13px;
        outline: none;
        transition: all 0.2s;
      }
      .mkt-input:focus, .mkt-select:focus {
        border-color: #6366f1;
        box-shadow: 0 0 0 3px rgba(99, 102, 241, 0.1);
      }
      .mkt-items-container {
        border: 1px solid #e2e8f0;
        border-radius: 12px;
        padding: 14px;
        background-color: #ffffff;
        margin-bottom: 14px;
      }
      .mkt-item-row {
        display: grid;
        grid-template-columns: 3.6fr 0.9fr 1.4fr 0.45fr;
        gap: 8px;
        margin-bottom: 10px;
        align-items: center;
      }
      .mkt-prod-combo {
        position: relative;
      }
      .mkt-prod-dropdown {
        position: absolute;
        top: calc(100% + 4px);
        left: 0;
        right: 0;
        max-height: 210px;
        overflow-y: auto;
        background: #ffffff;
        border: 1px solid #cbd5e1;
        border-radius: 8px;
        box-shadow: 0 10px 25px rgba(15, 23, 42, 0.14);
        z-index: 999999;
        display: none;
      }
      .mkt-prod-option {
        padding: 8px 10px;
        font-size: 12px;
        cursor: pointer;
        border-bottom: 1px solid #f1f5f9;
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 8px;
      }
      .mkt-prod-option:hover {
        background: #eef2ff;
        color: #4338ca;
      }
      .mkt-delete-item-btn {
        background: transparent;
        border: none;
        color: #ef4444;
        cursor: pointer;
        font-size: 20px;
        line-height: 1;
        padding: 4px;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .mkt-delete-item-btn:hover {
        color: #b91c1c;
      }
      .mkt-panel-footer {
        padding: 14px 20px;
        border-top: 1px solid #e2e8f0;
        display: flex;
        justify-content: flex-end;
        gap: 12px;
        background-color: #ffffff;
      }
      .mkt-btn {
        padding: 10px 18px;
        border-radius: 8px;
        font-weight: 700;
        font-size: 13px;
        cursor: pointer;
        border: none;
        transition: all 0.2s;
      }
      .mkt-btn-primary {
        background-color: #6366f1;
        color: #ffffff;
        box-shadow: 0 4px 6px -1px rgba(99, 102, 241, 0.2);
      }
      .mkt-btn-primary:hover {
        background-color: #4f46e5;
      }
      .mkt-btn-secondary {
        background-color: #f1f5f9;
        color: #475569;
      }
      .mkt-btn-secondary:hover {
        background-color: #e2e8f0;
      }
    `;
    document.head.appendChild(style);
  },

  findBestMatchingProduct(listingTitle) {
    const clean = String(listingTitle || '').trim();
    if (!clean || !Array.isArray(this.products) || this.products.length === 0) return null;
    const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9\u0900-\u097f]+/g, ' ').trim();
    const targetNorm = norm(clean);
    const targetWords = targetNorm.split(/\s+/).filter(w => w.length >= 2);
    if (targetWords.length === 0) return null;

    let best = null;
    let bestScore = 0;

    for (const p of this.products) {
      const pName = norm(p.product_name || p.name || '');
      if (!pName) continue;
      let score = 0;
      if (pName === targetNorm) score = 100;
      else if (pName.includes(targetNorm) || targetNorm.includes(pName)) score = 80;
      else {
        const pWords = new Set(pName.split(/\s+/).filter(w => w.length >= 2));
        let hits = 0;
        for (const w of targetWords) if (pWords.has(w)) hits++;
        const ratio = hits / Math.max(targetWords.length, 1);
        if (hits >= 2 && ratio >= 0.35) score = Math.round(ratio * 70);
      }
      if (score > bestScore) {
        bestScore = score;
        best = p;
      }
    }
    return bestScore >= 30 ? best : null;
  },

  async open(customerName, customerId, profileId, profileName, extraContext = {}) {
    if (this.isOpen) {
      this.close();
    }
    this.injectStyles();

    const data = await chrome.storage.local.get(['token', 'backendUrl']);
    if (!data.token) {
      alert('Please log in through the Marketplace Assistant sidebar first to create orders.');
      return;
    }

    const backendUrl = String(data.backendUrl || 'http://localhost:3002').trim().replace(/\/+$/, '');
    const token = data.token;
    this.isOpen = true;
    this.pastOrders = [];

    // Fetch inventory products, logistics branches & customer's past order history in parallel
    try {
      const [productsRes, citiesRes, ncmRes, pdRes, pastOrdersRes] = await Promise.all([
        this.fetchBackend(backendUrl, '/api/orders/inventory-products', token),
        this.fetchBackend(backendUrl, '/api/logistics/cities', token),
        this.fetchBackend(backendUrl, '/api/logistics/ncm/branches', token),
        this.fetchBackend(backendUrl, '/api/logistics/pickdrop/branches', token),
        customerId && customerId !== 'customer-id'
          ? this.fetchBackend(backendUrl, `/api/orders?customer_id=${encodeURIComponent(customerId)}`, token)
          : Promise.resolve([])
      ]);
      this.products = Array.isArray(productsRes) ? productsRes : [];
      this.cities = Array.isArray(citiesRes) ? citiesRes : [];
      this.ncmBranches = ncmRes?.success && Array.isArray(ncmRes.data) ? ncmRes.data : [];
      this.pickdropBranches = pdRes?.success && Array.isArray(pdRes.data) ? pdRes.data : [];
      this.pastOrders = Array.isArray(pastOrdersRes)
        ? pastOrdersRes
        : (Array.isArray(pastOrdersRes?.data) ? pastOrdersRes.data : []);
    } catch (e) {
      console.error('Failed to prefetch order lists', e);
    }

    const panel = document.createElement('div');
    panel.className = 'mkt-panel-container';
    panel.id = 'mkt-order-panel';

    const header = document.createElement('div');
    header.className = 'mkt-panel-header';
    header.innerHTML = `
      <div>
        <h3 class="mkt-panel-title">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#6366f1" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"></path><polyline points="3.27 6.96 12 12.01 20.73 6.96"></polyline><line x1="12" y1="22.08" x2="12" y2="12"></line></svg>
          Create New Order
        </h3>
        <div style="font-size:11px; color:#64748b; margin-top:2px;">
          Profile: <strong>${escapeHtmlAttr(profileName || 'Facebook Marketplace')}</strong>
          ${extraContext?.productName ? ` · Listing: <strong>${escapeHtmlAttr(String(extraContext.productName).slice(0, 42))}</strong>` : ''}
        </div>
      </div>
      <button class="mkt-panel-close-btn" id="mkt-panel-close-x">&times;</button>
    `;
    panel.appendChild(header);

    const body = document.createElement('div');
    body.className = 'mkt-panel-body';
    panel.appendChild(body);

    // Build customer order history card if past orders exist
    let historyHtml = '';
    if (this.pastOrders.length > 0) {
      const riskyCount = this.pastOrders.filter(o => /cancel|return|fail/i.test(String(o.order_status || ''))).length;
      const rows = this.pastOrders.slice(0, 4).map(o => {
        const st = String(o.order_status || 'New');
        const isBad = /cancel|return|fail/i.test(st);
        const badgeStyle = isBad
          ? 'background:#fee2e2;color:#b91c1c;'
          : 'background:#dcfce7;color:#15803d;';
        return `
          <div style="display:flex; justify-content:space-between; align-items:center; font-size:11px; padding:4px 0; border-top:1px solid #f1f5f9;">
            <span><strong>#${escapeHtmlAttr(o.order_number || '')}</strong> · Rs. ${Number(o.total_amount || 0).toLocaleString()} · ${(o.created_at || '').slice(0, 10)}</span>
            <span style="padding:2px 7px; border-radius:99px; font-weight:700; font-size:10px; ${badgeStyle}">${escapeHtmlAttr(st)}</span>
          </div>
        `;
      }).join('');

      historyHtml = `
        <div class="mkt-history-card ${riskyCount > 0 ? 'has-risk' : ''}">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
            <span style="font-size:11px; font-weight:800; color:${riskyCount > 0 ? '#b91c1c' : '#334155'};">
              ${riskyCount > 0 ? `⚠ Customer History Alert (${riskyCount} Cancelled/Returned)` : `📦 Customer Past Orders (${this.pastOrders.length})`}
            </span>
          </div>
          ${rows}
        </div>
      `;
    }

    body.innerHTML = `
      ${historyHtml}
      <div class="mkt-form-row">
        <div class="mkt-form-group">
          <label class="mkt-form-label">Customer Name <span class="required">*</span></label>
          <input type="text" id="mkt-cust-name" class="mkt-input" value="${escapeHtmlAttr(customerName || '')}" placeholder="Customer Name">
        </div>
        <div class="mkt-form-group">
          <label class="mkt-form-label">Phone Number <span class="required">*</span></label>
          <input type="text" id="mkt-cust-phone" class="mkt-input" placeholder="98XXXXXXXX">
        </div>
      </div>

      <div class="mkt-form-row">
        <div class="mkt-form-group">
          <label class="mkt-form-label">Alt. Phone</label>
          <input type="text" id="mkt-cust-altphone" class="mkt-input" placeholder="Optional Alt Phone">
        </div>
        <div class="mkt-form-group">
          <label class="mkt-form-label">Address (Auto-scraped if in chat)</label>
          <input type="text" id="mkt-cust-addr" class="mkt-input" placeholder="Full delivery address">
        </div>
      </div>

      <div class="mkt-form-row">
        <div class="mkt-form-group">
          <label class="mkt-form-label">Courier Provider</label>
          <select id="mkt-courier" class="mkt-select">
            <option value="self">Self (No Shipping)</option>
            <option value="pathao">Pathao Parcel</option>
            <option value="ncm">Nepal Can Move (NCM)</option>
            <option value="pickdrop">Pick &amp; Drop</option>
            <option value="local">Local Logistics</option>
          </select>
        </div>
        <div class="mkt-form-group">
          <label class="mkt-form-label">Delivery Branch / City</label>
          <select id="mkt-branch" class="mkt-select">
            <option value="">Select Branch/City...</option>
          </select>
        </div>
      </div>

      <div class="mkt-form-row">
        <div class="mkt-form-group">
          <label class="mkt-form-label">Delivery Charge (Paid by Customer)</label>
          <input type="number" id="mkt-del-charge" class="mkt-input" value="0">
        </div>
        <div class="mkt-form-group">
          <label class="mkt-form-label">Remarks</label>
          <input type="text" id="mkt-remarks" class="mkt-input" placeholder="Add any internal remarks here...">
        </div>
      </div>

      <div class="mkt-items-container">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
          <label class="mkt-form-label" style="margin-bottom:0;">Order Items <span class="required">*</span> <span style="font-weight:500; color:#94a3b8; text-transform:none;">(Type to search ${this.products.length} products)</span></label>
          <button type="button" class="mkt-btn mkt-btn-secondary" id="mkt-add-item-row" style="padding: 4px 10px; font-size:11px; border-radius:6px;">+ Add Item</button>
        </div>
        <div id="mkt-items-list"></div>
      </div>

      <div style="display: flex; justify-content: space-between; align-items: center; background: #ffffff; padding: 14px 16px; border: 1px solid #e2e8f0; border-radius: 12px; margin-top: 12px;">
        <span style="font-size: 12px; font-weight: 700; color: #64748b;">DELIVERY CHARGE</span>
        <span id="mkt-del-charge-display" style="font-size: 14px; font-weight: bold; color: #1e293b;">Rs 0</span>
      </div>

      <div style="display: flex; justify-content: space-between; align-items: center; background: #ffffff; padding: 14px 16px; border: 1px solid #e2e8f0; border-radius: 12px; margin-top: 8px;">
        <span style="font-size: 12px; font-weight: 700; color: #64748b;">TOTAL AMOUNT</span>
        <span id="mkt-total-display" style="font-size: 20px; font-weight: 800; color: #10b981;">Rs 0</span>
      </div>
    `;

    const footer = document.createElement('div');
    footer.className = 'mkt-panel-footer';
    footer.innerHTML = `
      <button class="mkt-btn mkt-btn-secondary" id="mkt-panel-cancel">Cancel</button>
      <button class="mkt-btn mkt-btn-primary" id="mkt-panel-save">Confirm &amp; Sync</button>
    `;
    panel.appendChild(footer);
    document.body.appendChild(panel);

    document.getElementById('mkt-panel-close-x').onclick = () => this.close();
    document.getElementById('mkt-panel-cancel').onclick = () => this.close();
    document.getElementById('mkt-add-item-row').onclick = () => this.addItemRow();
    document.getElementById('mkt-courier').onchange = () => this.updateBranchOptions();
    document.getElementById('mkt-del-charge').oninput = () => {
      const val = parseFloat(document.getElementById('mkt-del-charge').value) || 0;
      document.getElementById('mkt-del-charge-display').textContent = 'Rs ' + val.toLocaleString();
      this.calculateTotal();
    };

    // Auto-match active Marketplace listing product & price into first item row!
    const matchedProduct = this.findBestMatchingProduct(extraContext?.productName);
    const scrapedPrice = parseNumericPrice(extraContext?.productPrice);
    this.addItemRow(matchedProduct, scrapedPrice > 0 ? scrapedPrice : null);

    this.updateBranchOptions();
    this.autoScrapePhoneAndAddress(extraContext?.chatMessages);

    document.getElementById('mkt-panel-save').onclick = async () => {
      const name = document.getElementById('mkt-cust-name').value.trim();
      const phone = document.getElementById('mkt-cust-phone').value.trim();
      const altPhone = document.getElementById('mkt-cust-altphone').value.trim();
      const address = document.getElementById('mkt-cust-addr').value.trim();
      const courier = document.getElementById('mkt-courier').value;
      const branchSelect = document.getElementById('mkt-branch');
      const branchName = branchSelect.options[branchSelect.selectedIndex]?.text || '';
      const branchId = branchSelect.value;
      const delCharge = parseFloat(document.getElementById('mkt-del-charge').value || '0');
      const remarksText = document.getElementById('mkt-remarks').value.trim();

      if (!name) { alert('Customer Name is required'); return; }
      if (!phone || phone.length < 10) { alert('Valid 10-digit Phone Number is required'); return; }

      const itemRows = document.querySelectorAll('.mkt-item-row');
      const items = [];
      for (const row of itemRows) {
        const productId = row.querySelector('.mkt-item-product-id')?.value || '';
        const productName = row.querySelector('.mkt-item-product-search')?.value?.trim() || '';
        const qty = parseInt(row.querySelector('.mkt-item-qty')?.value) || 0;
        const amount = parseFloat(row.querySelector('.mkt-item-price')?.value) || 0;

        if (!productId) {
          alert('Please select a valid product from the search dropdown for all rows.');
          return;
        }
        if (qty <= 0) {
          alert('Quantity must be greater than 0.');
          return;
        }

        items.push({
          product_id: productId,
          product_name: productName,
          qty,
          amount,
          total_amount: qty * amount
        });
      }

      if (items.length === 0) {
        alert('Please add at least one item.');
        return;
      }

      const itemsTotal = items.reduce((sum, item) => sum + item.total_amount, 0);
      const totalAmt = itemsTotal + delCharge;

      const orderPayload = {
        customer_name: name,
        customer_id: customerId || 'manual',
        phone_number: phone,
        alt_phone: altPhone,
        address: address,
        platform: 'Facebook',
        page_name: profileName || 'Facebook Marketplace',
        platform_account: profileId || 'manual_profile',
        order_status: 'New Order',
        delivery_charge: delCharge,
        total_amount: totalAmt,
        weight: 0.5,
        items: items,
        remarks: remarksText,
        courier_provider: courier,
        order_date: new Date().toISOString().split('T')[0],
        order_number: `MKT-${Math.floor(1000 + Math.random() * 9000)}`,
        tracking_number: `TRK-${Date.now()}`,
        order_type: 'others',
        city_id: courier === 'pathao' ? parseInt(branchId) : null,
        city_name: courier === 'pathao' ? branchName : null,
        delivery_branch: courier !== 'pathao' ? branchName : null,
        courier_delivery_fee: 0
      };

      const btnSave = document.getElementById('mkt-panel-save');
      btnSave.disabled = true;
      btnSave.textContent = 'Saving...';

      try {
        const res = await fetchProxy(`${backendUrl}/api/orders`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify(orderPayload)
        });

        if (!res.ok) {
          const errJson = await res.json().catch(() => ({}));
          throw new Error(errJson?.message || `Save API request failed (HTTP ${res.status})`);
        }

        alert('Order created successfully!');
        this.close();
      } catch (err) {
        alert('Failed to save order: ' + err.message);
      } finally {
        btnSave.disabled = false;
        btnSave.textContent = 'Confirm & Sync';
      }
    };
  },

  close() {
    const el = document.getElementById('mkt-order-panel');
    if (el) el.remove();
    this.isOpen = false;
  },

  addItemRow(prefillProduct = null, prefillPrice = null) {
    const list = document.getElementById('mkt-items-list');
    const row = document.createElement('div');
    row.className = 'mkt-item-row';

    const initId = prefillProduct ? String(prefillProduct.id || prefillProduct.uuid || prefillProduct.product_id || '') : '';
    const initName = prefillProduct ? String(prefillProduct.product_name || prefillProduct.name || '') : '';
    const initPrice = prefillPrice != null && prefillPrice > 0
      ? prefillPrice
      : (prefillProduct ? (Number(prefillProduct.price || prefillProduct.selling_price || prefillProduct.special_price) || 0) : 0);

    row.innerHTML = `
      <div class="mkt-prod-combo">
        <input type="hidden" class="mkt-item-product-id" value="${escapeHtmlAttr(initId)}">
        <input type="text" class="mkt-input mkt-item-product-search" style="width:100%; padding: 8px 10px;" value="${escapeHtmlAttr(initName)}" placeholder="Search product by name..." autocomplete="off">
        <div class="mkt-prod-dropdown"></div>
      </div>
      <input type="number" class="mkt-input mkt-item-qty" value="1" min="1" style="padding: 8px 8px; text-align: center;">
      <input type="number" class="mkt-input mkt-item-price" value="${initPrice}" min="0" style="padding: 8px 8px;">
      <button type="button" class="mkt-delete-item-btn">&times;</button>
    `;

    list.appendChild(row);

    const hiddenId = row.querySelector('.mkt-item-product-id');
    const searchInput = row.querySelector('.mkt-item-product-search');
    const dropdown = row.querySelector('.mkt-prod-dropdown');
    const priceInput = row.querySelector('.mkt-item-price');

    const renderOptions = (q) => {
      const needle = String(q || '').trim().toLowerCase();
      const filtered = needle
        ? this.products.filter(p => String(p.product_name || p.name || '').toLowerCase().includes(needle)).slice(0, 40)
        : this.products.slice(0, 35);

      if (filtered.length === 0) {
        dropdown.innerHTML = '<div style="padding:10px; font-size:11px; color:#94a3b8; text-align:center;">No matching products</div>';
      } else {
        dropdown.innerHTML = filtered.map(p => {
          const pid = String(p.id || p.uuid || p.product_id || '');
          const pname = String(p.product_name || p.name || 'Unnamed');
          const pprice = Number(p.price || p.selling_price || p.special_price || 0);
          return `<div class="mkt-prod-option" data-id="${escapeHtmlAttr(pid)}" data-name="${escapeHtmlAttr(pname)}" data-price="${pprice}">
            <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtmlAttr(pname)}</span>
            <span style="font-weight:700; color:#10b981; flex-shrink:0;">${pprice > 0 ? 'Rs.' + pprice : ''}</span>
          </div>`;
        }).join('');

        dropdown.querySelectorAll('.mkt-prod-option').forEach(opt => {
          opt.onmousedown = (ev) => {
            ev.preventDefault();
            hiddenId.value = opt.getAttribute('data-id') || '';
            searchInput.value = opt.getAttribute('data-name') || '';
            const pr = Number(opt.getAttribute('data-price') || 0);
            if (pr > 0) priceInput.value = pr;
            dropdown.style.display = 'none';
            this.calculateTotal();
          };
        });
      }
      dropdown.style.display = 'block';
    };

    searchInput.onfocus = () => renderOptions(searchInput.value);
    searchInput.oninput = () => {
      hiddenId.value = '';
      renderOptions(searchInput.value);
    };
    searchInput.onblur = () => {
      setTimeout(() => { dropdown.style.display = 'none'; }, 150);
    };

    row.querySelector('.mkt-delete-item-btn').onclick = () => {
      if (document.querySelectorAll('.mkt-item-row').length > 1) {
        row.remove();
        this.calculateTotal();
      }
    };

    row.querySelector('.mkt-item-qty').oninput = () => this.calculateTotal();
    priceInput.oninput = () => this.calculateTotal();

    this.calculateTotal();
  },

  updateBranchOptions() {
    const courier = document.getElementById('mkt-courier').value;
    const branchSelect = document.getElementById('mkt-branch');
    branchSelect.innerHTML = '';

    if (courier === 'self') {
      branchSelect.innerHTML = '<option value="self">N/A (Self Pickup)</option>';
    } else if (courier === 'pathao') {
      let options = '<option value="">Select Pathao City...</option>';
      this.cities.forEach(c => {
        options += `<option value="${escapeHtmlAttr(c.city_id)}">${escapeHtmlAttr(c.city_name)}</option>`;
      });
      branchSelect.innerHTML = options;
    } else if (courier === 'ncm') {
      let options = '<option value="">Select NCM Branch...</option>';
      this.ncmBranches.forEach(b => {
        const bName = b.name || b.branch_name || '';
        options += `<option value="${escapeHtmlAttr(bName)}">${escapeHtmlAttr(bName)}</option>`;
      });
      branchSelect.innerHTML = options;
    } else if (courier === 'pickdrop') {
      let options = '<option value="">Select PickDrop Branch...</option>';
      this.pickdropBranches.forEach(b => {
        const bName = b.name || b.branch_name || '';
        options += `<option value="${escapeHtmlAttr(bName)}">${escapeHtmlAttr(bName)}</option>`;
      });
      branchSelect.innerHTML = options;
    } else {
      branchSelect.innerHTML = '<option value="local">Local Delivery</option>';
    }
  },

  calculateTotal() {
    const itemRows = document.querySelectorAll('.mkt-item-row');
    let total = 0;
    itemRows.forEach(row => {
      const qty = parseFloat(row.querySelector('.mkt-item-qty')?.value) || 0;
      const price = parseFloat(row.querySelector('.mkt-item-price')?.value) || 0;
      total += qty * price;
    });

    const delCharge = parseFloat(document.getElementById('mkt-del-charge')?.value) || 0;
    total += delCharge;

    const totalEl = document.getElementById('mkt-total-display');
    if (totalEl) totalEl.textContent = 'Rs ' + total.toLocaleString();
  },

  autoScrapePhoneAndAddress(chatMessages = []) {
    const phoneInput = document.getElementById('mkt-cust-phone');
    const altPhoneInput = document.getElementById('mkt-cust-altphone');
    const addrInput = document.getElementById('mkt-cust-addr');

    const texts = Array.isArray(chatMessages) && chatMessages.length > 0
      ? chatMessages.filter(m => m.sender === 'customer' && !m.isAttachment).map(m => m.text)
      : Array.from(document.querySelectorAll('div[role="row"], div[data-testid="message_grid"] div[dir="auto"]'))
          .map(el => (el.textContent || '').trim())
          .filter(Boolean);

    const phoneRegex = /\b(9[678]\d{8})\b/g;
    const foundPhones = [];
    for (let i = texts.length - 1; i >= 0; i--) {
      const matches = texts[i].match(phoneRegex);
      if (matches) {
        for (const num of matches) {
          if (!foundPhones.includes(num)) foundPhones.push(num);
        }
      }
    }
    if (foundPhones[0] && phoneInput) phoneInput.value = foundPhones[0];
    if (foundPhones[1] && altPhoneInput) altPhoneInput.value = foundPhones[1];

    // Auto-extract Nepal delivery address from customer messages
    const locationKeywords = [
      'kathmandu', 'ktm', 'lalitpur', 'patan', 'bhaktapur', 'pokhara', 'butwal', 'biratnagar',
      'chitwan', 'bharatpur', 'dharan', 'itahari', 'hetauda', 'nepalgunj', 'dhangadhi', 'janakpur',
      'birgunj', 'damak', 'birtamode', 'kalanki', 'koteshwor', 'balaju', 'baneshwor', 'chabahil',
      'gongabu', 'samakhushi', 'maharajgunj', 'lazimpat', 'bouddha', 'jorpati', 'satdobato',
      'gwarko', 'imadol', 'bhaisepati', 'kirtipur', 'thimi', 'suryabinayak', 'pepsicola',
      'chowk', 'marg', 'tole', 'ward', 'nagar', 'bazar', 'bazaar', 'road', 'pul', 'gate', 'height'
    ];
    if (addrInput) {
      for (let i = texts.length - 1; i >= 0; i--) {
        const lower = texts[i].toLowerCase();
        if (texts[i].length >= 5 && texts[i].length <= 160 && locationKeywords.some(kw => lower.includes(kw))) {
          // Strip phone numbers out of the extracted address string cleanly
          const cleanedAddr = texts[i].replace(/\b9[678]\d{8}\b/g, '').replace(/[,\s]+$/g, '').trim();
          if (cleanedAddr.length >= 4) {
            addrInput.value = cleanedAddr;
            break;
          }
        }
      }
    }
  },

  async fetchBackend(backendUrl, path, token) {
    const res = await fetchProxy(`${backendUrl}${path}`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    if (res.ok) return await res.json();
    return null;
  }
};
