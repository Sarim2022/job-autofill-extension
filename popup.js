document.addEventListener('DOMContentLoaded', () => {
  const fields = ['name', 'email', 'phone', 'linkedin', 'github', 'leetcode', 'portfolio', 'resume', 'experience', 'company', 'address', 'city', 'pincode', 'salutation', 'nationality', 'gender'];
  
  const saveBtn = document.getElementById('saveBtn');
  const autofillBtn = document.getElementById('autofillBtn');
  const resetBtn = document.getElementById('resetBtn');
  const statusDiv = document.getElementById('status');
  
  const mainView = document.getElementById('main-view');
  const gapFillerView = document.getElementById('gap-filler-view');
  const missingContainer = document.getElementById('missing-fields-container');
  const fillRememberBtn = document.getElementById('fillRememberBtn');
  const skipBtn = document.getElementById('skipBtn');

  let currentMissingFields = [];
  let currentTabId = null;

  // Load data
  chrome.storage.local.get(['userProfile'], (result) => {
    if (result.userProfile) {
      fields.forEach(field => {
        const input = document.getElementById(field);
        if (input && result.userProfile[field]) {
          input.value = result.userProfile[field];
        }
      });
    }
  });

  // Save data
  saveBtn.addEventListener('click', () => {
    const userProfile = {};
    fields.forEach(field => {
      userProfile[field] = document.getElementById(field).value.trim();
    });
    
    // preserve custom fields
    chrome.storage.local.get(['userProfile'], (res) => {
      if (res.userProfile && res.userProfile.customFields) {
        userProfile.customFields = res.userProfile.customFields;
      }
      chrome.storage.local.set({ userProfile }, () => {
        showStatus('Profile saved successfully!', '#10b981');
      });
    });
  });

  resetBtn.addEventListener('click', () => {
    if (confirm('Are you sure you want to clear all details?')) {
      chrome.storage.local.remove(['userProfile'], () => {
        fields.forEach(field => {
          document.getElementById(field).value = '';
        });
        showStatus('Profile reset!', '#ef4444');
      });
    }
  });

  autofillBtn.addEventListener('click', async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) return;
    currentTabId = tab.id;
    
    showStatus('Autofilling...', '#2563eb');
    
    chrome.tabs.sendMessage(tab.id, { action: 'autofill' }, (response) => {
      if (chrome.runtime.lastError) {
        showStatus('Cannot run on this page. Try refreshing.', '#ef4444');
      } else if (response) {
        showStatus('Autofill command sent!', '#10b981');
        
        // Trigger Gap-Filler if empty fields were detected
        if (response.missingFields && response.missingFields.length > 0) {
          showGapFiller(response.missingFields);
        }
      }
    });
  });

  function showGapFiller(missingFields) {
    mainView.style.display = 'none';
    gapFillerView.style.display = 'block';
    missingContainer.innerHTML = '';
    
    // Deduplicate by clean label
    const unique = [];
    const seen = new Set();
    missingFields.forEach(f => {
      if (f.label.length > 2 && !seen.has(f.label)) {
        seen.add(f.label);
        unique.push(f);
      }
    });
    
    currentMissingFields = unique.slice(0, 8); // Limit to 8 to avoid giant popups
    
    if (currentMissingFields.length === 0) {
      gapFillerView.style.display = 'none';
      mainView.style.display = 'block';
      return;
    }

    currentMissingFields.forEach((field, index) => {
      const div = document.createElement('div');
      div.className = 'form-group';
      // title case label
      const displayLabel = field.label.replace(/\b\w/g, l => l.toUpperCase());
      div.innerHTML = `<label>${displayLabel}</label><input type="text" id="missing-${index}" data-selector="${field.selector}">`;
      missingContainer.appendChild(div);
    });
  }

  skipBtn.addEventListener('click', () => {
    gapFillerView.style.display = 'none';
    mainView.style.display = 'block';
  });

  fillRememberBtn.addEventListener('click', () => {
    const customFieldsToSave = {};
    
    currentMissingFields.forEach((field, index) => {
      const input = document.getElementById(`missing-${index}`);
      if (input && input.value.trim() !== '') {
        const val = input.value.trim();
        const labelKey = field.label.toLowerCase();
        
        // Command content script to fill it natively
        chrome.tabs.sendMessage(currentTabId, { 
          action: 'fillSpecific', 
          selector: field.selector, 
          value: val 
        });
        
        customFieldsToSave[labelKey] = val;
      }
    });

    // Save custom schema mapping
    chrome.storage.local.get(['userProfile'], (result) => {
      const profile = result.userProfile || {};
      if (!profile.customFields) profile.customFields = {};
      Object.assign(profile.customFields, customFieldsToSave);
      
      chrome.storage.local.set({ userProfile: profile }, () => {
         gapFillerView.style.display = 'none';
         mainView.style.display = 'block';
         showStatus('Fields filled and remembered!', '#10b981');
      });
    });
  });

  function showStatus(message, color) {
    statusDiv.textContent = message;
    statusDiv.style.color = color;
    statusDiv.style.opacity = 1;
    setTimeout(() => {
      statusDiv.style.opacity = 0;
      setTimeout(() => { statusDiv.textContent = ''; }, 300);
    }, 3000);
  }
});
