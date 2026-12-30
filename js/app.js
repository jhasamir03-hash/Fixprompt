/* FixPrompt UI controller: four-stage workflow on top of FixPromptEngine. */
(function () {
  'use strict';

  var E = window.FixPromptEngine;
  if (!E) return;

  var FEEDBACK_URL = '';
  var DRAFT_KEY = 'fp_draft_v2';
  var THEME_KEY = 'fp_theme';

  var TIPS = {
    bolt: 'In Bolt, talk it through in Discussion mode first. Name one file and paste the exact error.',
    lovable: 'In Lovable, ask for the cause before any edit. Check whether restoring a past version is free on your plan.',
    v0: 'In v0, ask it to work on a branch and open a pull request, so your live site stays safe.',
    agent: 'Name the exact file and ask the agent to list what it will edit before it edits.',
    other: 'Keep it to one change, name the file, and paste the exact error.'
  };

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  /* ---------- state & draft ---------- */

  function loadDraft() {
    try {
      var raw = sessionStorage.getItem(DRAFT_KEY);
      if (raw) return E.hydrateState(JSON.parse(raw));
    } catch (e) {}
    return E.createState();
  }

  function saveDraft() {
    try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(state)); } catch (e) {}
  }

  var state = loadDraft();

  function onStateChanged() {
    saveDraft();
    refreshStepper();
    renderGuards();
  }

  /* ---------- form binding ---------- */

  function bindFields() {
    $$('[data-field]').forEach(function (input) {
      var key = input.dataset.field;
      var evt = input.tagName === 'SELECT' ? 'change' : 'input';
      input.addEventListener(evt, function () {
        state.fields[key] = input.value;
        clearFieldError(key);
        onStateChanged();
        if (key === 'tool') applyToolTip();
      });
    });
    $$('[data-protect]').forEach(function (input) {
      var key = input.dataset.protect;
      var evt = input.tagName === 'SELECT' ? 'change' : 'input';
      input.addEventListener(evt, function () {
        state.protect[key] = input.value;
        onStateChanged();
      });
    });
  }

  function syncForm() {
    $$('[data-field]').forEach(function (input) {
      input.value = state.fields[input.dataset.field] || '';
    });
    $$('[data-protect]').forEach(function (input) {
      input.value = state.protect[input.dataset.protect] || '';
    });
    ['allowed', 'forbidden', 'keep'].forEach(renderChips);
    applyPlaceholders();
    applyToolTip();
  }

  function addItems(listKey, rawText) {
    return E.addItems(state.protect[listKey], rawText);
  }

  function renderChips(listKey) {
    var field = document.querySelector('[data-list="' + listKey + '"]');
    if (!field) return;
    var ul = $('[data-list-chips]', field);
    var items = state.protect[listKey];
    ul.hidden = items.length === 0;
    ul.replaceChildren.apply(ul, items.map(function (item) {
      var li = el('li', 'chip');
      li.append(el('span', 'chip-text', item));
      var btn = el('button', '', '×');
      btn.type = 'button';
      btn.setAttribute('aria-label', 'Remove ' + item);
      btn.addEventListener('click', function () {
        var idx = state.protect[listKey].indexOf(item);
        if (idx !== -1) state.protect[listKey].splice(idx, 1);
        renderChips(listKey);
        onStateChanged();
        var input = $('[data-list-input]', field);
        if (input) input.focus();
      });
      li.append(btn);
      return li;
    }));
  }

  function initListEditors() {
    $$('[data-list]').forEach(function (field) {
      var key = field.dataset.list;
      var input = $('[data-list-input]', field);
      var addBtn = $('[data-list-add]', field);

      function commit(refocus) {
        if (input.value.trim()) {
          addItems(key, input.value);
          input.value = '';
          renderChips(key);
          onStateChanged();
        }
        if (refocus) input.focus();
      }

      addBtn.addEventListener('click', function () { commit(true); });
      input.addEventListener('keydown', function (event) {
        if (event.key !== 'Enter') return;
        if (event.isComposing || event.keyCode === 229) return;
        event.preventDefault();
        commit(true);
      });
      input.addEventListener('blur', function () {
        if (input.value.trim()) commit(false);
      });
    });
  }

  /* ---------- placeholders, tool tip, validation ---------- */

  function applyPlaceholders() {
    $$('[data-field]').forEach(function (input) {
      if (input.tagName === 'SELECT') return;
      var placeholder = E.placeholderFor(state, input.dataset.field);
      input.placeholder = placeholder || '';
    });
  }

  function applyToolTip() {
    var node = $('#toolTip');
    if (!node) return;
    var tip = TIPS[state.fields.tool] || '';
    node.textContent = tip ? 'Tip: ' + tip : '';
  }

  function showFieldError(key, message) {
    var err = document.querySelector('[data-error-for="' + key + '"]');
    var field = document.getElementById(key);
    if (!err || !field) return;
    err.textContent = message;
    err.hidden = false;
    err.id = 'err-' + key;
    field.setAttribute('aria-invalid', 'true');
    field.setAttribute('aria-describedby', err.id);
    field.focus();
    field.scrollIntoView({ block: 'center' });
  }

  function clearFieldError(key) {
    var err = document.querySelector('[data-error-for="' + key + '"]');
    var field = document.getElementById(key);
    if (err) { err.hidden = true; err.textContent = ''; }
    if (field) {
      field.removeAttribute('aria-invalid');
      field.removeAttribute('aria-describedby');
    }
  }

  function clearAllErrors() {
    $$('[data-error-for]').forEach(function (err) {
      err.hidden = true;
      err.textContent = '';
    });
    $$('[aria-invalid="true"]').forEach(function (field) {
      field.removeAttribute('aria-invalid');
      field.removeAttribute('aria-describedby');
    });
  }

  function validateStage1() {
    var def = E.TYPES[state.type];
    var field = document.getElementById(def.objectiveField);
    if (!field || !field.value.trim()) {
      showFieldError(def.objectiveField, def.requiredError);
      return false;
    }
    clearFieldError(def.objectiveField);
    return true;
  }

  /* ---------- task type & templates ---------- */

  function setType(type) {
    if (!E.TYPES[type] || state.type === type) return;
    var prevDefault = E.defaultRefactorPolicy(state.type);
    var nextDefault = E.defaultRefactorPolicy(type);
    state.type = type;

    var tpl = E.getTemplate(state.template);
    if (!tpl || tpl.type !== type) state.template = null;

    if (state.protect.refactorPolicy === prevDefault) {
      state.protect.refactorPolicy = nextDefault;
      var refSelect = $('#refactorPolicy');
      if (refSelect) refSelect.value = nextDefault;
    }

    clearAllErrors();
    renderTypeUI();
    onStateChanged();
  }

  function selectTemplate(id) {
    state.template = state.template === id ? null : id;
    renderTemplates();
    applyPlaceholders();
    onStateChanged();
  }

  function renderTypeUI() {
    $$('.type-btn').forEach(function (btn) {
      btn.setAttribute('aria-pressed', String(btn.dataset.type === state.type));
    });
    $$('[data-for]').forEach(function (group) {
      group.hidden = group.dataset.for !== state.type;
    });
    renderTemplates();
    applyPlaceholders();
  }

  function renderTemplates() {
    var grid = $('#templateGrid');
    if (!grid) return;
    var templates = E.templatesFor(state.type);
    grid.replaceChildren.apply(grid, templates.map(function (tpl) {
      var btn = el('button', 'tpl');
      btn.type = 'button';
      btn.setAttribute('aria-pressed', String(state.template === tpl.id));
      var name = el('span', 'tpl-name', tpl.name);
      var flag = el('span', 'tpl-flag', 'Selected');
      flag.setAttribute('aria-hidden', 'true');
      name.append(flag);
      btn.append(name, el('span', 'tpl-desc', tpl.desc));
      btn.addEventListener('click', function () { selectTemplate(tpl.id); });
      return btn;
    }));
    renderTemplateNote();
  }

  function renderTemplateNote() {
    var box = $('#templateNote');
    if (!box) return;
    var tpl = E.activeTemplate(state);
    if (!tpl) {
      box.hidden = true;
      box.replaceChildren();
      return;
    }
    box.hidden = false;
    var head = el('div', 'tpl-note-head');
    head.append(el('span', 'tpl-note-title', 'Template: ' + tpl.name));
    var clear = el('button', 'link-btn', 'Clear template');
    clear.type = 'button';
    clear.addEventListener('click', function () { selectTemplate(tpl.id); });
    head.append(clear);

    var hint = el('p', 'hint', 'Adds these checks to Technical constraints. It never overwrites what you typed.');
    var ul = el('ul', 'tpl-guidance');
    tpl.guidance.forEach(function (line) {
      ul.append(el('li', '', line));
    });
    box.replaceChildren(head, hint, ul);
  }

  /* ---------- stepper & navigation ---------- */

  function refreshStepper() {
    var done = {
      1: E.hasObjective(state),
      2: state.protect.allowed.length + state.protect.forbidden.length + state.protect.keep.length > 0,
      3: !!state.out.impl && !E.isImplStale(state),
      4: !!state.out.verify && !E.isVerifyStale(state)
    };
    $$('.step-btn').forEach(function (btn) {
      var step = Number(btn.dataset.step);
      if (step === state.step) btn.setAttribute('aria-current', 'step');
      else btn.removeAttribute('aria-current');
      btn.classList.toggle('is-done', !!done[step]);
    });
  }

  function renderStep() {
    $$('.stage').forEach(function (stage) {
      stage.hidden = Number(stage.dataset.stage) !== state.step;
    });
    renderStage3();
    renderStage4();
    renderGuards();
  }

  function goToStep(step, options) {
    if (step < 1 || step > 4) return;
    options = options || {};
    state.step = step;
    saveDraft();
    renderStep();
    refreshStepper();
    if (options.noScroll) return;
    var stage = document.querySelector('.stage[data-stage="' + step + '"]');
    if (!stage) return;
    stage.scrollIntoView({ block: 'start' });
    var heading = stage.querySelector('h2');
    if (heading) heading.focus({ preventScroll: true });
  }

  function jumpToFix(fix) {
    goToStep(fix.step, { noScroll: true });
    var target = null;
    if (fix.field) target = document.getElementById(fix.field);
    if (fix.list) {
      var wrap = document.querySelector('[data-list="' + fix.list + '"]');
      target = wrap ? wrap.querySelector('[data-list-input]') : null;
    }
    if (!target) return;
    target.focus();
    target.scrollIntoView({ block: 'center' });
  }

  function jumpToObjective() {
    jumpToFix({ step: 1, field: E.TYPES[state.type].objectiveField });
  }

  function bindNav() {
    $$('.step-btn').forEach(function (btn) {
      btn.addEventListener('click', function () { goToStep(Number(btn.dataset.step)); });
    });
    $$('.type-btn').forEach(function (btn) {
      btn.addEventListener('click', function () { setType(btn.dataset.type); });
    });
    $$('[data-go-objective]').forEach(function (btn) {
      btn.addEventListener('click', jumpToObjective);
    });

    $('#toStage2').addEventListener('click', function () {
      if (validateStage1()) goToStep(2);
    });
    $('#backTo1').addEventListener('click', function () { goToStep(1); });
    $('#toStage3').addEventListener('click', function () { goToStep(3); });
    $('#backTo2').addEventListener('click', function () { goToStep(2); });
    $('#backTo3').addEventListener('click', function () { goToStep(3); });
  }

  /* ---------- scope guard ---------- */

  function renderGuards() {
    var summary = E.scopeSummary(state);
    $$('[data-guard]').forEach(function (host) {
      host.replaceChildren(buildGuard(summary));
    });
  }

  function buildGuard(s) {
    var root = el('section', 'guard');
    root.setAttribute('aria-label', 'Scope guard');

    var head = el('div', 'guard-head');
    head.append(el('h3', 'guard-title', 'Scope guard'), el('p', 'guard-sub', 'What your prompt will enforce.'));
    root.append(head);

    var blocks = [
      { cls: 'guard-allow', label: 'Can change', items: s.can, empty: 'Not set. The agent must name every file it plans to change and wait for your approval.' },
      { cls: 'guard-deny', label: 'Must not change', items: s.cannot, empty: 'Not set. Add files or areas you don’t want touched.' },
      { cls: 'guard-keep', label: 'Must keep working', items: s.mustKeep, empty: 'Not set. Name the features that must not break.' }
    ];

    blocks.forEach(function (blockInfo) {
      var block = el('div', 'guard-block ' + blockInfo.cls);
      var label = el('p', 'guard-label');
      var dot = el('span', 'guard-dot');
      dot.setAttribute('aria-hidden', 'true');
      label.append(dot, document.createTextNode(blockInfo.label));
      block.append(label);

      if (blockInfo.items.length) {
        var ul = el('ul', 'guard-list');
        blockInfo.items.forEach(function (item) { ul.append(el('li', '', item)); });
        block.append(ul);
      } else {
        block.append(el('p', 'guard-empty', blockInfo.empty));
      }
      root.append(block);
    });

    var rules = el('dl', 'guard-rules');
    [['Dependencies', s.depLabel], ['Refactoring', s.refactorLabel]].forEach(function (pair) {
      var row = el('div');
      row.append(el('dt', '', pair[0]), el('dd', '', pair[1]));
      rules.append(row);
    });
    root.append(rules);
    return root;
  }

  /* ---------- stage 3: quality checks & implementation prompt ---------- */

  function metaText(text) {
    return E.countWords(text) + ' words · ' + E.countSections(text) + ' sections';
  }

  function setStatus(selector, text) {
    var node = $(selector);
    if (node) node.textContent = text;
  }

  function renderQuality() {
    var summary = E.qualitySummary(state);
    var list = $('#qualityList');
    var count = $('#qualityCount');
    count.textContent = summary.covered + ' of ' + summary.total + ' covered';
    count.classList.toggle('is-complete', summary.missing.length === 0);
    $('#qualityIntro').hidden = summary.missing.length === 0;
    $('#qualityOk').hidden = summary.missing.length !== 0;
    list.hidden = summary.missing.length === 0;
    list.replaceChildren.apply(list, summary.missing.map(checkItem));
  }

  function checkItem(check) {
    var li = el('li', 'check');
    var mark = el('span', 'check-mark', '!');
    mark.setAttribute('aria-hidden', 'true');
    var body = el('div', 'check-body');
    body.append(el('p', 'check-title', check.title), el('p', 'check-hint', check.hint));
    var btn = el('button', 'link-btn', 'Add');
    btn.type = 'button';
    btn.setAttribute('aria-label', 'Add ' + check.title + ' in stage ' + check.fix.step);
    btn.addEventListener('click', function () { jumpToFix(check.fix); });
    li.append(mark, body, btn);
    return li;
  }

  function renderStage3() {
    renderQuality();
    var hasObj = E.hasObjective(state);
    var hasImpl = !!state.out.impl;
    $('#implEmpty').hidden = hasImpl;
    $('#implResult').hidden = !hasImpl;
    $('#generateImpl').disabled = !hasObj;
    $('#implNeedObjective').hidden = hasObj;
    if (hasImpl) {
      $('#implOut').value = state.out.impl;
      $('#implMeta').textContent = metaText(state.out.impl);
      $('#implDirty').hidden = !E.isImplStale(state);
    }
    applyToolTip();
  }

  function generateImpl(regen) {
    if (!E.hasObjective(state)) {
      jumpToObjective();
      return;
    }
    var result = E.buildImplementationPrompt(state);
    state.out.impl = result.text;
    state.out.implHash = E.hashState(state);
    saveDraft();
    renderStep();
    refreshStepper();
    setStatus('#implStatus', (regen ? 'Regenerated from your current inputs — ' : 'Implementation prompt generated — ') + result.words + ' words, ' + result.sections + ' sections.');
  }

  /* ---------- stage 4: verification prompt ---------- */

  function renderStage4() {
    var hasObj = E.hasObjective(state);
    var hasVerify = !!state.out.verify;
    $('#verifyEmpty').hidden = hasVerify;
    $('#verifyResult').hidden = !hasVerify;
    $('#generateVerify').disabled = !hasObj;
    $('#verifyNeedObjective').hidden = hasObj;
    if (hasVerify) {
      $('#verifyOut').value = state.out.verify;
      $('#verifyMeta').textContent = metaText(state.out.verify);
      $('#verifyDirty').hidden = !E.isVerifyStale(state);
    }
  }

  function buildVerify() {
    if (!E.hasObjective(state)) return null;
    var result = E.buildVerificationPrompt(state);
    state.out.verify = result.text;
    state.out.verifyHash = E.hashState(state);
    saveDraft();
    return result;
  }

  function generateVerifyOnStage4(regen) {
    if (!E.hasObjective(state)) {
      jumpToObjective();
      return;
    }
    var result = buildVerify();
    if (!result) return;
    renderStep();
    refreshStepper();
    setStatus('#verifyStatus', (regen ? 'Regenerated from your current inputs — ' : 'Verification prompt generated — ') + result.words + ' words, ' + result.sections + ' sections.');
  }

  function bindStages34() {
    $('#generateImpl').addEventListener('click', function () { generateImpl(false); });
    $('#regenImpl').addEventListener('click', function () { generateImpl(true); });
    $('#implDirtyRegen').addEventListener('click', function () { generateImpl(true); });
    $('#editInputs').addEventListener('click', jumpToObjective);

    $('#genVerifyFromImpl').addEventListener('click', function () {
      var result = buildVerify();
      if (!result) {
        jumpToObjective();
        return;
      }
      goToStep(4);
      setStatus('#verifyStatus', 'Verification prompt generated — ' + result.words + ' words, ' + result.sections + ' sections.');
    });

    $('#generateVerify').addEventListener('click', function () { generateVerifyOnStage4(false); });
    $('#regenVerify').addEventListener('click', function () { generateVerifyOnStage4(true); });
    $('#verifyDirtyRegen').addEventListener('click', function () { generateVerifyOnStage4(true); });
    $('#editInputs4').addEventListener('click', jumpToObjective);
  }

  /* ---------- copy ---------- */

  function copyFromTextarea(textarea, text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return legacyCopy(textarea, text); });
    }
    return Promise.resolve(legacyCopy(textarea, text));
  }

  function legacyCopy(textarea, text) {
    try {
      textarea.focus();
      textarea.select();
      textarea.setSelectionRange(0, text.length);
      return document.execCommand('copy');
    } catch (e) {
      return false;
    }
  }

  function bindCopy(buttonSel, textareaSel, statusSel, label, defaultLabel) {
    var btn = $(buttonSel);
    var ta = $(textareaSel);
    var timer = null;
    btn.addEventListener('click', function () {
      var text = ta.value;
      if (!text) {
        setStatus(statusSel, 'Nothing to copy yet.');
        return;
      }
      copyFromTextarea(ta, text).then(function (ok) {
        window.clearTimeout(timer);
        if (ok) {
          btn.textContent = 'Copied ✓';
          setStatus(statusSel, label + ' copied to clipboard.');
        } else {
          btn.textContent = 'Press Ctrl+C';
          setStatus(statusSel, 'Couldn’t copy automatically. The text is selected — press Ctrl+C (or ⌘C).');
        }
        timer = window.setTimeout(function () { btn.textContent = defaultLabel; }, 2200);
      });
    });
  }

  /* ---------- theme ---------- */

  var theme = 'dark';
  try {
    var savedTheme = localStorage.getItem(THEME_KEY);
    if (savedTheme === 'light' || savedTheme === 'dark') theme = savedTheme;
  } catch (e) {}

  function applyTheme(next) {
    document.documentElement.setAttribute('data-theme', next);
    var btn = $('#themeToggle');
    if (!btn) return;
    btn.setAttribute('aria-label', next === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
    btn.setAttribute('aria-pressed', String(next === 'light'));
  }

  function initTheme() {
    applyTheme(theme);
    var btn = $('#themeToggle');
    if (!btn) return;
    btn.addEventListener('click', function () {
      theme = theme === 'dark' ? 'light' : 'dark';
      applyTheme(theme);
      try { localStorage.setItem(THEME_KEY, theme); } catch (e) {}
    });
  }

  /* ---------- preserved extras: checklist, credit counter, share, reset ---------- */

  function initChecklist() {
    var boxes = $$('.chk input');
    var msg = $('#chkmsg');
    boxes.forEach(function (box) {
      box.addEventListener('change', function () {
        var done = boxes.filter(function (b) { return b.checked; }).length;
        msg.textContent = done === boxes.length ? 'All done — worth sending' : done + ' of ' + boxes.length + ' done';
      });
    });
  }

  var EST = {
    bolt: ['Bolt', 3, 'estimate: about 3 big prompts a day'],
    lovable: ['Lovable', 5, 'estimate: about 5 credits a day'],
    v0: ['v0', 7, 'estimate: about 7 messages a day']
  };

  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  }
  function loadUsed() {
    try {
      var s = JSON.parse(localStorage.getItem('fp_used') || '{}');
      return s.d === today() ? s : { d: today() };
    } catch (e) { return { d: today() }; }
  }
  function saveUsed(s) { try { localStorage.setItem('fp_used', JSON.stringify(s)); } catch (e) {} }
  function loadLim() {
    try { return JSON.parse(localStorage.getItem('fp_lim') || '{}') || {}; } catch (e) { return {}; }
  }
  function saveLim(s) { try { localStorage.setItem('fp_lim', JSON.stringify(s)); } catch (e) {} }

  function drawBudget() {
    var box = $('#budget');
    if (!box) return;
    var used = loadUsed();
    var lims = loadLim();
    box.replaceChildren();

    Object.keys(EST).forEach(function (key) {
      var info = EST[key];
      var name = info[0];
      var fallback = info[1];
      var note = info[2];
      var custom = parseInt(lims[key], 10);
      var lim = Math.max(1, custom || fallback);
      var count = used[key] || 0;
      var left = Math.max(lim - count, 0);

      var row = el('div', 'b-row');
      var head = el('div', 'b-head');
      head.append(el('b', 'b-name', name), el('span', 'b-meta', count + ' used · ' + (left ? left + ' left' : 'used up, try another tool')));
      var bar = el('div', 'b-bar');
      var fill = el('i');
      fill.style.width = Math.min(100, (count / lim) * 100) + '%';
      bar.append(fill);

      var controls = el('div', 'b-controls');
      var limitWrap = el('div', 'b-limit');
      var label = el('label', '', 'Daily limit');
      label.htmlFor = 'lim-' + key;
      var input = el('input');
      input.type = 'number';
      input.inputMode = 'numeric';
      input.min = '1';
      input.max = '999';
      input.id = 'lim-' + key;
      input.value = String(lim);
      input.addEventListener('change', function () {
        var v = parseInt(input.value, 10);
        var next = loadLim();
        if (v > 0) next[key] = v; else delete next[key];
        saveLim(next);
        drawBudget();
      });
      limitWrap.append(label, input, el('span', 'b-note', custom ? 'your number' : note));

      var stepper = el('div', 'b-stepper');
      var minus = el('button', 'b-step', '−');
      minus.type = 'button';
      minus.setAttribute('aria-label', 'One less ' + name + ' prompt used');
      minus.addEventListener('click', function () {
        var u = loadUsed();
        u[key] = Math.max((u[key] || 0) - 1, 0);
        saveUsed(u);
        drawBudget();
      });
      var counter = el('span', 'b-count', count + '/' + lim);
      counter.setAttribute('aria-label', count + ' of ' + lim + ' used');
      var plus = el('button', 'b-step', '+');
      plus.type = 'button';
      plus.setAttribute('aria-label', 'One more ' + name + ' prompt used');
      plus.addEventListener('click', function () {
        var u = loadUsed();
        u[key] = (u[key] || 0) + 1;
        saveUsed(u);
        drawBudget();
      });
      stepper.append(minus, counter, plus);

      controls.append(limitWrap, stepper);
      row.append(head, bar, controls);
      box.append(row);
    });
  }

  function initExtras() {
    var shareBtn = $('#share');
    if (shareBtn) {
      shareBtn.addEventListener('click', function () {
        var url = location.href;
        if (navigator.share) {
          navigator.share({ title: 'FixPrompt', text: 'Fix the bug. Don’t break the rest.', url: url }).catch(function () {});
          return;
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(url).then(function () {
            shareBtn.textContent = 'Link copied';
            window.setTimeout(function () { shareBtn.textContent = 'Share this tool'; }, 1800);
          }, function () {});
        }
      });
    }

    var fb = $('#fb');
    if (fb && FEEDBACK_URL) {
      fb.href = FEEDBACK_URL;
      fb.hidden = false;
    }

    var resetBtn = $('#reset');
    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        if (!window.confirm('Clear all inputs and generated prompts and start over?')) return;
        state = E.createState();
        try { sessionStorage.removeItem(DRAFT_KEY); } catch (e) {}
        clearAllErrors();
        syncForm();
        renderTypeUI();
        setStatus('#implStatus', '');
        setStatus('#verifyStatus', '');
        goToStep(1);
      });
    }
  }

  /* ---------- init ---------- */

  function init() {
    initTheme();
    syncForm();
    renderTypeUI();
    bindFields();
    initListEditors();
    bindNav();
    bindStages34();
    bindCopy('#copyImpl', '#implOut', '#implStatus', 'Implementation prompt', 'Copy prompt');
    bindCopy('#copyVerify', '#verifyOut', '#verifyStatus', 'Verification prompt', 'Copy prompt');
    initChecklist();
    initExtras();
    drawBudget();
    refreshStepper();
    renderStep();
  }

  init();
})();
