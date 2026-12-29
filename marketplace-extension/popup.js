document.addEventListener('DOMContentLoaded', () => {
  const backendUrlInput = document.getElementById('backend-url');
  const chromeProfileInput = document.getElementById('chrome-profile');
  const emailInput = document.getElementById('email');
  const passwordInput = document.getElementById('password');
  const btnLogin = document.getElementById('btn-login');
  const btnLogout = document.getElementById('btn-logout');
  const loginSection = document.getElementById('login-section');
  const appSection = document.getElementById('app-section');
  const loggedInUserSpan = document.getElementById('logged-in-user');
  const loggedInStoreSpan = document.getElementById('logged-in-store');
  const loggedInRoleSpan = document.getElementById('logged-in-role');
  const connectionStatusSpan = document.getElementById('connection-status');

  const normalizeUrl = (raw) => String(raw || '').trim().replace(/\/+$/, '');

  // Load saved settings
  chrome.storage.local.get(['backendUrl', 'chromeProfile', 'token', 'user'], (data) => {
    const savedUrl = normalizeUrl(data.backendUrl) || 'http://localhost:3002';
    backendUrlInput.value = savedUrl;
    if (!data.backendUrl) {
      chrome.storage.local.set({ backendUrl: savedUrl });
    }

    if (data.chromeProfile) {
      chromeProfileInput.value = data.chromeProfile;
    }

    if (data.token && data.user) {
      showAppSection(data.user);
    } else {
      showLoginSection();
    }

    checkConnection(data.token || null);
  });

  // Save backend URL & chrome profile on change
  backendUrlInput.addEventListener('change', () => {
    const url = normalizeUrl(backendUrlInput.value);
    backendUrlInput.value = url;
    chrome.storage.local.set({ backendUrl: url }, () => {
      chrome.storage.local.get(['token'], (d) => checkConnection(d.token || null));
    });
  });

  chromeProfileInput.addEventListener('change', () => {
    chrome.storage.local.set({ chromeProfile: chromeProfileInput.value.trim() });
  });

  // Login click handler
  btnLogin.addEventListener('click', async () => {
    const email = emailInput.value.trim();
    const password = passwordInput.value;
    const backendUrl = normalizeUrl(backendUrlInput.value);

    if (!email || !password) {
      alert('Please fill in both email and password.');
      return;
    }
    if (!backendUrl) {
      alert('Please enter your Backend API URL.');
      return;
    }

    btnLogin.disabled = true;
    btnLogin.textContent = 'Logging in...';

    try {
      const response = await fetch(`${backendUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });

      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.message || `Invalid credentials (HTTP ${response.status})`);
      }

      const result = await response.json();
      const token = result.access_token;
      const user = result.user || { email, role: 'user' };

      if (String(user.role || '').toLowerCase() === 'superadmin') {
        throw new Error('Superadmin accounts cannot sync vendor Marketplace chats. Please log in with your Store/Vendor user account.');
      }

      chrome.storage.local.set({ backendUrl, token, user }, () => {
        showAppSection(user);
        emailInput.value = '';
        passwordInput.value = '';
        checkConnection(token);
      });

    } catch (error) {
      alert('Login failed: ' + error.message);
    } finally {
      btnLogin.disabled = false;
      btnLogin.textContent = 'Login';
    }
  });

  // Logout click handler
  btnLogout.addEventListener('click', () => {
    chrome.storage.local.remove(['token', 'user'], () => {
      showLoginSection();
      checkConnection(null);
    });
  });

  function showLoginSection() {
    loginSection.style.display = 'block';
    appSection.style.display = 'none';
  }

  function showAppSection(user) {
    loginSection.style.display = 'none';
    appSection.style.display = 'block';
    loggedInUserSpan.textContent = user.full_name || user.email || '-';
    if (loggedInStoreSpan) {
      const storeLabel = [user.store_name, user.store_code ? `(${user.store_code})` : ''].filter(Boolean).join(' ');
      loggedInStoreSpan.textContent = storeLabel || (user.store_id ? 'Store Linked' : 'Default Store');
    }
    loggedInRoleSpan.textContent = user.role ? String(user.role).toUpperCase() : 'USER';
  }

  async function checkConnection(activeToken) {
    const backendUrl = normalizeUrl(backendUrlInput.value);
    connectionStatusSpan.className = 'status-value status-disconnected';
    connectionStatusSpan.textContent = 'Checking...';

    if (!backendUrl) {
      connectionStatusSpan.textContent = 'Missing URL';
      return;
    }

    try {
      // If logged in, verify JWT & refresh multivendor store info via /api/auth/me
      if (activeToken) {
        const meRes = await fetch(`${backendUrl}/api/auth/me`, {
          headers: { 'Authorization': `Bearer ${activeToken}` }
        });
        if (meRes.ok) {
          const meData = await meRes.json();
          if (meData?.user) {
            chrome.storage.local.get(['user'], (d) => {
              const merged = { ...(d.user || {}), ...meData.user };
              chrome.storage.local.set({ user: merged });
              showAppSection(merged);
            });
          }
          connectionStatusSpan.className = 'status-value status-connected';
          connectionStatusSpan.textContent = 'Online & Authenticated';
          return;
        }
        if (meRes.status === 401) {
          connectionStatusSpan.className = 'status-value status-disconnected';
          connectionStatusSpan.textContent = 'Session Expired — Re-login';
          return;
        }
        // Fallback if backend hasn't deployed /api/auth/me yet -> test /api/pages with JWT
        if (meRes.status === 404) {
          const pagesRes = await fetch(`${backendUrl}/api/pages`, {
            headers: { 'Authorization': `Bearer ${activeToken}` }
          });
          if (pagesRes.ok) {
            connectionStatusSpan.className = 'status-value status-connected';
            connectionStatusSpan.textContent = 'Online & Authenticated';
            return;
          }
          if (pagesRes.status === 401) {
            connectionStatusSpan.className = 'status-value status-disconnected';
            connectionStatusSpan.textContent = 'Session Expired — Re-login';
            return;
          }
        }
      }

      // Unauthenticated health check
      const healthRes = await fetch(`${backendUrl}/api/health`);
      if (healthRes.ok) {
        connectionStatusSpan.className = 'status-value status-connected';
        connectionStatusSpan.textContent = activeToken ? 'Backend Reachable' : 'Online (Please Login)';
      } else {
        throw new Error(`HTTP ${healthRes.status}`);
      }
    } catch (e) {
      connectionStatusSpan.className = 'status-value status-disconnected';
      connectionStatusSpan.textContent = 'Offline';
    }
  }
});
