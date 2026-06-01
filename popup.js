/**
 * ChatGPT Web Accelerator - Popup Script
 * 
 * Manages extension state, persists user settings in chrome.storage,
 * dispatches config updates to the content script, and queries rendering stats.
 */

const DEFAULT_SELECTOR = '[data-testid^="conversation-turn-"]';

document.addEventListener('DOMContentLoaded', () => {
  // UI Elements
  const powerSwitch = document.getElementById('power-switch');
  const modeRadios = document.querySelectorAll('input[name="opt-mode"]');
  const bufferRange = document.getElementById('buffer-range');
  const bufferVal = document.getElementById('buffer-val');
  const gpuSwitch = document.getElementById('gpu-switch');
  const debugSwitch = document.getElementById('debug-switch');
  const customSelectorInput = document.getElementById('custom-selector');
  const btnResetSelector = document.getElementById('btn-reset-selector');
  
  const nodesSavedEl = document.getElementById('nodes-saved');
  const msgOptimizedEl = document.getElementById('msg-optimized');
  const memSavedEl = document.getElementById('mem-saved');
  const statusIndicator = document.querySelector('.status-indicator');

  // 1. Load persisted settings and initialize UI
  chrome.storage.local.get({
    enabled: true,
    mode: 'js',
    buffer: 1.5,
    gpuAcceleration: true,
    debugMode: false,
    customSelector: DEFAULT_SELECTOR
  }, (items) => {
    // Migration: If the user has the old selector stored, auto-migrate to the new, more robust selector
    if (items.customSelector === 'article[data-testid^="conversation-turn-"], article') {
      items.customSelector = DEFAULT_SELECTOR;
      chrome.storage.local.set({ customSelector: DEFAULT_SELECTOR });
    }

    powerSwitch.checked = items.enabled;
    
    // Select correct radio mode
    const activeRadio = document.querySelector(`input[name="opt-mode"][value="${items.mode}"]`);
    if (activeRadio) activeRadio.checked = true;
    
    bufferRange.value = items.buffer;
    bufferVal.textContent = items.buffer + 'x';
    gpuSwitch.checked = items.gpuAcceleration;
    debugSwitch.checked = items.debugMode;
    customSelectorInput.value = items.customSelector;

    // Set enabled/disabled state of input panels
    updateUIState(items.enabled);
  });

  // 2. Setting sync functions
  function saveSetting(key, value) {
    chrome.storage.local.set({ [key]: value }, () => {
      sendConfigUpdate();
    });
  }

  function sendConfigUpdate() {
    const activeRadio = document.querySelector('input[name="opt-mode"]:checked');
    const config = {
      enabled: powerSwitch.checked,
      mode: activeRadio ? activeRadio.value : 'js',
      buffer: parseFloat(bufferRange.value),
      gpuAcceleration: gpuSwitch.checked,
      debugMode: debugSwitch.checked,
      customSelector: customSelectorInput.value || DEFAULT_SELECTOR
    };
    
    sendMessageToActiveTab({ type: 'UPDATE_CONFIG', config });
  }

  // Grey out control elements when master switch is off
  function updateUIState(enabled) {
    const controls = [
      bufferRange, gpuSwitch, debugSwitch, customSelectorInput, btnResetSelector
    ];
    modeRadios.forEach(radio => controls.push(radio));

    controls.forEach(el => {
      if (enabled) {
        el.removeAttribute('disabled');
        el.closest('.control-group, .toggle-row, .details-content')?.classList.remove('disabled');
      } else {
        el.setAttribute('disabled', 'true');
        el.closest('.control-group, .toggle-row, .details-content')?.classList.add('disabled');
      }
    });
  }

  // 3. User Input Change Handlers
  powerSwitch.addEventListener('change', () => {
    saveSetting('enabled', powerSwitch.checked);
    updateUIState(powerSwitch.checked);
  });

  modeRadios.forEach(radio => {
    radio.addEventListener('change', () => {
      saveSetting('mode', radio.value);
    });
  });

  bufferRange.addEventListener('input', () => {
    bufferVal.textContent = bufferRange.value + 'x';
  });

  bufferRange.addEventListener('change', () => {
    saveSetting('buffer', parseFloat(bufferRange.value));
  });

  gpuSwitch.addEventListener('change', () => {
    saveSetting('gpuAcceleration', gpuSwitch.checked);
  });

  debugSwitch.addEventListener('change', () => {
    saveSetting('debugMode', debugSwitch.checked);
  });

  let selectorTimeout = null;
  customSelectorInput.addEventListener('input', () => {
    clearTimeout(selectorTimeout);
    selectorTimeout = setTimeout(() => {
      saveSetting('customSelector', customSelectorInput.value || DEFAULT_SELECTOR);
    }, 800); // Debounce typing selector changes
  });

  btnResetSelector.addEventListener('click', () => {
    customSelectorInput.value = DEFAULT_SELECTOR;
    saveSetting('customSelector', DEFAULT_SELECTOR);
  });

  // 4. Statistics Polling
  function updateStats() {
    sendMessageToActiveTab({ type: 'GET_STATS' }, (response) => {
      if (response) {
        // Active and successfully connected
        statusIndicator.textContent = '已连接至当前标签页';
        statusIndicator.className = 'status-indicator online';
        
        nodesSavedEl.textContent = response.optimizedNodes.toLocaleString();
        msgOptimizedEl.textContent = `${response.optimizedMessages} / ${response.totalMessages}`;
        memSavedEl.textContent = `${response.memorySavedMB} MB`;
      } else {
        // Inactive / non-supported webpage
        statusIndicator.textContent = '未连接 (请刷新 ChatGPT 页面)';
        statusIndicator.className = 'status-indicator offline';
        
        nodesSavedEl.textContent = '-';
        msgOptimizedEl.textContent = '-';
        memSavedEl.textContent = '-';
      }
    });
  }

  // 5. Messaging utility
  function sendMessageToActiveTab(msg, callback) {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs && tabs[0] && tabs[0].url) {
        const url = tabs[0].url;
        // Check if it is a ChatGPT tab
        if (url.includes('chatgpt.com') || url.includes('chat.openai.com')) {
          chrome.tabs.sendMessage(tabs[0].id, msg, (response) => {
            if (chrome.runtime.lastError) {
              // Port disconnected (extension reloaded, or loading not complete)
              if (callback) callback(null);
            } else {
              if (callback) callback(response);
            }
          });
          return;
        }
      }
      if (callback) callback(null);
    });
  }

  // Poll statistics every 1 second when popup is active
  updateStats();
  const pollInterval = setInterval(updateStats, 1000);

  // Clean up polling if popup closes
  window.addEventListener('unload', () => {
    clearInterval(pollInterval);
  });
});
