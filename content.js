// Heuristic patterns for field matching
const FIELD_PATTERNS = {
  name: /(first|last|full|given|family)?\s*name/i,
  email: /e?-?mail/i,
  phone: /phone|mobile|tel|contact\s*no/i,
  linkedin: /linkedin/i,
  github: /github/i,
  leetcode: /leetcode/i,
  portfolio: /portfolio|website|personal\s*site/i,
  resume: /resume|cv|curriculum\s*vitae.*link/i,
  experience: /experience|years|yoe/i,
  company: /company|employer|organization|internship/i,
  address: /address|location|street/i,
  city: /city/i,
  pincode: /pincode|zip\s*code|postal\s*code|post\s*code/i,
  salutation: /salutation|title|prefix/i,
  nationality: /nationality|citizenship|country/i,
  gender: /gender|sex/i
};

let profileData = null;

chrome.storage.local.get(['userProfile'], (result) => {
  if (result.userProfile) profileData = result.userProfile;
});

chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace === 'local' && changes.userProfile) {
    profileData = changes.userProfile.newValue;
  }
});

function generateUniqueSelector(el) {
  if (el.id) return `#${CSS.escape(el.id)}`;
  if (el.name) return `${el.tagName.toLowerCase()}[name="${CSS.escape(el.name)}"]`;
  
  let path = [];
  let current = el;
  while (current && current.nodeType === Node.ELEMENT_NODE) {
    let selector = current.nodeName.toLowerCase();
    if (current.id) {
      selector += `#${CSS.escape(current.id)}`;
      path.unshift(selector);
      break;
    } else {
      let sibling = current;
      let nth = 1;
      while (sibling = sibling.previousElementSibling) {
        if (sibling.nodeName.toLowerCase() == selector) nth++;
      }
      if (nth != 1) selector += `:nth-of-type(${nth})`;
    }
    path.unshift(selector);
    current = current.parentNode;
  }
  return path.join(' > ');
}

function getFieldContext(input) {
  let text = [
    input.name || '',
    input.id || '',
    input.placeholder || '',
    input.getAttribute('aria-label') || '',
    input.getAttribute('data-automation-id') || ''
  ].join(' ');

  if (input.id) {
    try {
      const label = document.querySelector(`label[for="${CSS.escape(input.id)}"]`);
      if (label) text += ' ' + label.innerText;
    } catch(e) {}
  }
  
  const wrapLabel = input.closest('label');
  if (wrapLabel) text += ' ' + wrapLabel.innerText;
  
  let parent = input.parentElement;
  let depth = 0;
  let foundLabel = false;
  
  while (parent && depth < 5 && !foundLabel) {
    const labels = parent.querySelectorAll('label');
    if (labels.length > 0) {
      labels.forEach(l => {
        text += ' ' + l.innerText;
        foundLabel = true;
      });
    }
    if (!foundLabel && parent.innerText && parent.innerText.length < 50) {
        text += ' ' + parent.innerText;
    }
    parent = parent.parentElement;
    depth++;
  }

  const prev = input.previousElementSibling;
  if (prev && prev.tagName !== 'INPUT' && prev.tagName !== 'SELECT') {
    text += ' ' + (prev.innerText || prev.textContent);
  }

  return text.toLowerCase();
}

function findBestMatch(context) {
  for (const [key, pattern] of Object.entries(FIELD_PATTERNS)) {
    if (pattern.test(context)) return key;
  }
  return null;
}

function fillText(input, value) {
  if (!value) return false;
  
  const nativeInputValueSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  const nativeTextAreaValueSetter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set;
  
  if (input.tagName === 'TEXTAREA' && nativeTextAreaValueSetter) {
    nativeTextAreaValueSetter.call(input, value);
  } else if (nativeInputValueSetter) {
    nativeInputValueSetter.call(input, value);
  } else {
    input.value = value;
  }

  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  input.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true }));
  
  return true;
}

function fillSelect(element, value) {
  if (!value) return false;
  
  let matchFound = false;
  let otherOption = null;
  const valLower = value.toLowerCase().trim();
  
  Array.from(element.options).forEach((option, index) => {
    const optText = option.text.toLowerCase().trim();
    const optValue = option.value.toLowerCase().trim();
    
    if (optText === 'other' || optValue === 'other') {
      otherOption = option;
    }
    
    if (!matchFound) {
      if (optText === valLower || optValue === valLower || 
         (valLower === 'mr' && optText === 'mr.') || 
         (valLower === 'mr.' && optText === 'mr')) {
        element.selectedIndex = index;
        element.value = option.value;
        matchFound = true;
      }
    }
  });

  if (!matchFound) {
    Array.from(element.options).forEach((option, index) => {
      const optText = option.text.toLowerCase().trim();
      if (!matchFound && valLower.length > 2 && (optText.includes(valLower) || valLower.includes(optText))) {
        element.selectedIndex = index;
        element.value = option.value;
        matchFound = true;
      }
    });
  }

  if (matchFound) {
    element.dispatchEvent(new Event('change', { bubbles: true }));
    element.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }
  
  if (otherOption && !matchFound) {
    element.selectedIndex = otherOption.index;
    element.value = otherOption.value;
    element.dispatchEvent(new Event('change', { bubbles: true }));
    element.dispatchEvent(new Event('input', { bubbles: true }));
    
    setTimeout(() => {
      const form = element.closest('form') || element.parentElement.parentElement;
      if (form) {
        const textInputs = form.querySelectorAll('input[type="text"]:not([type="hidden"])');
        let targetInput = null;
        textInputs.forEach(ti => {
          if ((ti.name && ti.name.toLowerCase().includes('other')) || (ti.id && ti.id.toLowerCase().includes('other'))) {
            targetInput = ti;
          }
        });
        if (!targetInput && textInputs.length > 0) {
            targetInput = textInputs[textInputs.length - 1]; 
        }
        
        if (targetInput) fillText(targetInput, value);
      }
    }, 150);
    return true;
  }
  
  return false;
}

function fillRadio(element, value) {
  let labelText = '';
  
  if (element.id) {
    try {
      const label = document.querySelector(`label[for="${CSS.escape(element.id)}"]`);
      if (label) labelText = label.innerText;
    } catch(e){}
  }
  const wrapLabel = element.closest('label');
  if (wrapLabel) labelText += ' ' + wrapLabel.innerText;
  
  const next = element.nextElementSibling;
  if (next && next.tagName !== 'INPUT') {
    labelText += ' ' + (next.innerText || next.textContent);
  }
  
  if (!labelText.trim() && element.parentElement) {
    element.parentElement.childNodes.forEach(node => {
        if (node.nodeType === 3) labelText += ' ' + node.textContent;
    });
  }

  labelText = labelText.toLowerCase().trim();
  const valLower = value.toLowerCase().trim();

  if (labelText === 'other' || labelText.includes('other')) {
    return 'OTHER';
  }

  if (labelText === valLower || 
     (labelText.length > 2 && valLower.includes(labelText)) || 
     (valLower.length > 2 && labelText.includes(valLower)) ||
     (valLower === 'mr' && labelText === 'mr.') ||
     (valLower === 'mr.' && labelText === 'mr')) {
    element.click();
    element.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  
  return false;
}

function findEmptyFields() {
  const elements = document.querySelectorAll('input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="checkbox"]), textarea, select');
  const missing = [];
  const seenRadios = new Set();

  elements.forEach(el => {
    // Basic visibility check
    if (el.offsetWidth === 0 || el.offsetHeight === 0) return;
    
    let isEmpty = false;
    if (el.tagName === 'SELECT') {
      isEmpty = !el.value || el.selectedIndex <= 0 || (el.options[el.selectedIndex] && el.options[el.selectedIndex].text.toLowerCase().includes('select'));
    } else if (el.tagName === 'INPUT' && el.type === 'radio') {
      if (seenRadios.has(el.name)) return;
      seenRadios.add(el.name);
      const checked = document.querySelector(`input[type="radio"][name="${CSS.escape(el.name)}"]:checked`);
      isEmpty = !checked;
    } else {
      isEmpty = !el.value;
    }

    if (isEmpty) {
      const context = getFieldContext(el);
      const cleanCtx = context.replace(/[^a-zA-Z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
      
      // We ignore fields that don't have enough context to ask the user
      if (cleanCtx.length > 2) {
        missing.push({
          selector: generateUniqueSelector(el),
          label: cleanCtx.substring(0, 60),
          type: el.tagName === 'SELECT' ? 'select' : el.type
        });
      }
    }
  });
  return missing;
}

function runAutofill() {
  if (!profileData) return 0;
  let count = 0;
  const elements = document.querySelectorAll('input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="checkbox"]), textarea, select');
  
  let otherRadiosPending = [];
  let filledRadioGroups = new Set();

  elements.forEach(element => {
    const isTextEmpty = !element.value;
    const isRadio = element.type === 'radio';
    const isSelectEmpty = element.tagName === 'SELECT' && (!element.value || element.selectedIndex <= 0);
    
    if (isTextEmpty || isRadio || isSelectEmpty) {
        const context = getFieldContext(element);
        const cleanCtx = context.replace(/[^a-zA-Z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
        
        let matchedKey = findBestMatch(context);
        let value = null;

        // Standard Schema Match
        if (matchedKey && profileData[matchedKey]) {
          value = profileData[matchedKey];
        } 
        // Custom Schema Match (Gap Filler learned logic)
        else if (profileData.customFields) {
          for (const [cKey, cVal] of Object.entries(profileData.customFields)) {
            // Check if context contains learned label key
            if (cleanCtx.includes(cKey) || cKey.includes(cleanCtx)) {
              matchedKey = cKey;
              value = cVal;
              break;
            }
          }
        }
        
        if (matchedKey && value) {
          let success = false;
          if (element.tagName === 'SELECT') {
            success = fillSelect(element, value);
          } else if (element.tagName === 'INPUT' && element.type === 'radio') {
            if (!filledRadioGroups.has(matchedKey)) {
               const res = fillRadio(element, value);
               if (res === true) {
                 filledRadioGroups.add(matchedKey);
                 success = true;
               } else if (res === 'OTHER') {
                 otherRadiosPending.push({ element, key: matchedKey, value });
               }
            }
          } else {
            success = fillText(element, value);
          }
          
          if (success) {
            count++;
            const originalBg = element.style.backgroundColor;
            const originalTransition = element.style.transition;
            element.style.transition = 'background-color 0.4s ease';
            element.style.backgroundColor = '#dbeafe';
            setTimeout(() => {
              element.style.backgroundColor = originalBg;
              setTimeout(() => { element.style.transition = originalTransition; }, 400);
            }, 600);
          }
        }
    }
  });

  otherRadiosPending.forEach(pending => {
    if (!filledRadioGroups.has(pending.key)) {
      pending.element.click();
      pending.element.dispatchEvent(new Event('change', { bubbles: true }));
      filledRadioGroups.add(pending.key);
      
      setTimeout(() => {
        const formOrParent = pending.element.closest('fieldset') || pending.element.closest('form') || pending.element.parentElement.parentElement;
        if (formOrParent) {
          const textInputs = Array.from(formOrParent.querySelectorAll('input[type="text"]:not([type="hidden"])'));
          let targetInput = textInputs.find(ti => (ti.name && ti.name.toLowerCase().includes('other')) || (ti.id && ti.id.toLowerCase().includes('other')));
          if (!targetInput && textInputs.length > 0) targetInput = textInputs[textInputs.length - 1]; 
          if (targetInput) fillText(targetInput, pending.value);
        }
      }, 150);
    }
  });
  
  return count;
}

// Active Message Listener
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'autofill') {
    const count = runAutofill();
    // Gather missing fields after filling
    const missingFields = findEmptyFields();
    sendResponse({ success: true, count, missingFields });
    return true; 
  }
  
  if (request.action === 'fillSpecific') {
    // Injection logic mapped from popup Bridge UI
    const el = document.querySelector(request.selector);
    if (el) {
       if (el.tagName === 'SELECT') fillSelect(el, request.value);
       else if (el.type === 'radio') fillRadio(el, request.value);
       else fillText(el, request.value);
    }
    sendResponse({ success: true });
  }
});

// Passive DOM MutationObserver to auto-fill dynamic fields in multi-step forms
let mutationTimeout = null;
const observer = new MutationObserver((mutations) => {
  let hasNewInputs = false;
  for (const mut of mutations) {
    if (mut.addedNodes.length) {
      mut.addedNodes.forEach(node => {
        if (node.nodeType === 1) {
          if (node.tagName === 'INPUT' || node.tagName === 'SELECT' || node.tagName === 'TEXTAREA') {
            hasNewInputs = true;
          } else if (node.querySelectorAll && node.querySelectorAll('input, select, textarea').length > 0) {
            hasNewInputs = true;
          }
        }
      });
    }
  }
  if (hasNewInputs && profileData) {
    // Debounce autofill to prevent lagging the browser
    clearTimeout(mutationTimeout);
    mutationTimeout = setTimeout(() => {
      runAutofill();
    }, 500);
  }
});
observer.observe(document.body, { childList: true, subtree: true });

// Interactive Sparkle Injection on Focus
document.addEventListener('focusin', (e) => {
  const input = e.target;
  if (!profileData) return;
  if (input.tagName !== 'INPUT' && input.tagName !== 'TEXTAREA') return;
  if (['hidden', 'submit', 'button', 'checkbox', 'radio'].includes(input.type)) return;
  if (input.value) return; 

  const context = getFieldContext(input);
  const matchedKey = findBestMatch(context);

  if (matchedKey && profileData[matchedKey]) {
    if (document.getElementById('smart-autofill-btn')) return;

    const btn = document.createElement('div');
    btn.id = 'smart-autofill-btn';
    btn.innerHTML = '✨';
    btn.style.position = 'absolute';
    btn.style.zIndex = '999999';
    btn.style.cursor = 'pointer';
    btn.style.background = '#2563eb';
    btn.style.color = '#fff';
    btn.style.borderRadius = '50%';
    btn.style.width = '24px';
    btn.style.height = '24px';
    btn.style.display = 'flex';
    btn.style.alignItems = 'center';
    btn.style.justifyContent = 'center';
    btn.style.fontSize = '12px';
    btn.style.boxShadow = '0 2px 8px rgba(37,99,235,0.4)';
    btn.title = `Autofill ${matchedKey}`;
    btn.style.transition = 'transform 0.1s ease';
    
    btn.onmouseenter = () => btn.style.transform = 'scale(1.1)';
    btn.onmouseleave = () => btn.style.transform = 'scale(1)';

    const rect = input.getBoundingClientRect();
    btn.style.top = `${window.scrollY + rect.top + (rect.height / 2) - 12}px`;
    btn.style.left = `${window.scrollX + rect.right - 34}px`; 

    btn.addEventListener('mousedown', (e) => {
      e.preventDefault(); 
      fillText(input, profileData[matchedKey]);
      btn.remove();
      input.focus();
    });

    document.body.appendChild(btn);

    const removeBtn = () => {
      setTimeout(() => {
        if (btn && btn.parentNode) btn.remove();
      }, 150);
      input.removeEventListener('blur', removeBtn);
    };
    input.addEventListener('blur', removeBtn);
  }
});
