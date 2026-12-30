/*
 * FixPrompt engine — pure logic shared by the UI and tests.
 * No DOM access, no network, no storage. Every prompt is assembled from the user's own inputs.
 */
(function (root) {
  'use strict';

  var TYPES = {
    bug: {
      label: 'Fix a bug',
      objectiveField: 'bugProblem',
      objectiveHint: 'Describe the problem in one or two sentences.',
      requiredError: 'Describe the problem before continuing.',
      relevant: ['bugProblem', 'bugTrigger', 'bugExpected', 'bugActual', 'bugError', 'bugRecent', 'bugAffected', 'bugDone']
    },
    feature: {
      label: 'Add a feature',
      objectiveField: 'featWant',
      objectiveHint: 'Describe the feature you want to add.',
      requiredError: 'Describe the feature you want before continuing.',
      relevant: ['featWant', 'featWhy', 'featWhere', 'featHow', 'featKeep', 'featDone']
    },
    refactor: {
      label: 'Refactor existing code',
      objectiveField: 'refPart',
      objectiveHint: 'Name the part of the code that needs refactoring.',
      requiredError: 'Name the part of the code that needs refactoring before continuing.',
      relevant: ['refPart', 'refWhy', 'refSame', 'refConstraints', 'refVerify', 'refDone']
    }
  };

  var TOOLS = {
    agent: { promptName: 'a coding agent (Copilot, Cursor, Claude Code or Gemini)' },
    bolt: { promptName: 'Bolt' },
    lovable: { promptName: 'Lovable' },
    v0: { promptName: 'v0' },
    other: { promptName: '' }
  };

  var DEP_POLICY = {
    locked: {
      label: 'No new, removed or upgraded packages',
      rule: 'Do not add, remove or upgrade any dependencies.'
    },
    ask: {
      label: 'Ask before changing dependencies',
      rule: 'Do not add, remove or upgrade any dependencies without asking me first.'
    },
    open: {
      label: 'Allowed if necessary, with a reason',
      rule: 'Only add or remove a dependency if the task cannot be completed without it. Explain why before you do.'
    }
  };

  var REFACTOR_POLICY = {
    strict: {
      label: 'Not allowed',
      rule: 'Do not refactor code. Make only the minimal change the task needs: no renames, no restructuring, no reformatting.'
    },
    scope: {
      label: 'Only within the allowed scope',
      rule: 'Refactoring is allowed only inside the files and areas in scope above, and only where the task requires it.'
    },
    ask: {
      label: 'Ask me first',
      rule: 'Ask me before refactoring any code that is not strictly required by the task.'
    }
  };

  var BASE_PLACEHOLDERS = {
    project: 'A focus timer app with login',
    stack: 'React, Vite, Supabase, Vercel',
    extra: 'Hosted on Vercel. The preview link works, the live site doesn\u2019t.',

    bugProblem: 'Login crashes after entering the wrong password',
    bugTrigger: 'Clicking Log in with a wrong password',
    bugExpected: 'A \u201cWrong password\u201d message shows and I stay on the login screen',
    bugActual: 'The screen goes blank',
    bugError: 'TypeError: Cannot read properties of undefined (reading \u2019message\u2019)',
    bugRecent: 'Added the login error banner',
    bugAffected: 'src/pages/Login.tsx',
    bugDone: 'The error message shows and a valid login still opens the dashboard',

    featWant: 'Show a day streak on the home screen, and add one each day I finish a session',
    featWhy: 'Users forget to come back without seeing their progress',
    featWhere: 'Top of the home screen, above the timer',
    featHow: 'Shows the current streak and increments once per day after a completed session',
    featKeep: 'Timer start, pause, reset and saving finished sessions',
    featDone: 'The streak appears on the home screen, increments once per day and existing sessions still save',

    refPart: 'The timer state logic in src/hooks/useTimer.ts',
    refWhy: 'It mixes interval handling with UI state, so every change risks breaking the countdown',
    refSame: 'Start, pause, reset and the displayed time behave exactly the same',
    refConstraints: 'Keep the public hook API unchanged. No new dependencies.',
    refVerify: 'Run the existing tests, then start, pause and reset a 25 minute session by hand',
    refDone: 'The hook is split into small functions and all timer behaviour is unchanged'
  };

  var TEMPLATES = [
    {
      id: 'runtime-error',
      type: 'bug',
      name: 'Runtime error',
      desc: 'The app crashes, throws, or shows a blank screen.',
      placeholders: {
        bugProblem: 'The dashboard crashes with a blank screen after login',
        bugTrigger: 'Signing in and landing on /dashboard',
        bugExpected: 'The dashboard loads with my saved sessions',
        bugActual: 'The screen goes blank and the error boundary shows',
        bugError: "TypeError: Cannot read properties of undefined (reading 'map')",
        bugRecent: 'Added the weekly summary card to the dashboard',
        bugAffected: 'src/pages/Dashboard.tsx',
        bugDone: 'The dashboard loads normally and the TypeError is gone'
      },
      guidance: [
        'Start from the first error in the stack trace and find where it is raised. Fix that cause, not the errors that appear after it.',
        'Do not hide the error: no empty catch blocks, no blanket optional chaining, and do not remove or disable the failing feature.',
        'If the cause is missing or malformed data, fix it where it is created and keep the data shape consistent.'
      ]
    },
    {
      id: 'ui-bug',
      type: 'bug',
      name: 'UI bug',
      desc: 'Something looks wrong, overlaps, or does not respond.',
      placeholders: {
        bugProblem: 'The Save button is hidden behind the footer on mobile',
        bugTrigger: 'Opening Settings on a 375px wide screen and scrolling to the bottom',
        bugExpected: 'The Save button is fully visible above the bottom navigation',
        bugActual: 'The footer overlaps the button and taps hit the footer instead',
        bugError: 'No console error \u2014 it is a layout problem',
        bugRecent: 'Changed the page padding and added a fixed footer',
        bugAffected: 'src/pages/Settings.tsx, src/components/Footer.tsx',
        bugDone: 'The Save button is visible and tappable on mobile, with no overlap'
      },
      guidance: [
        'Reproduce the problem at the exact screen size and state described before changing anything.',
        'Fix the cause of the visual or interaction problem. Do not redesign the component or change unrelated spacing, copy or colors.',
        'Follow the existing design tokens and styling conventions. Do not add a new style system.',
        'If there is no console error, say so instead of inventing one.'
      ]
    },
    {
      id: 'api-problem',
      type: 'bug',
      name: 'API integration problem',
      desc: 'A request fails, returns wrong data, or auth breaks.',
      placeholders: {
        bugProblem: 'Saving a new item fails with a 401 after the session refreshes',
        bugTrigger: 'Leaving the tab open for an hour, then submitting the form',
        bugExpected: 'The item saves and the list updates',
        bugActual: 'The request returns 401 and the form shows a generic error',
        bugError: 'POST /api/items 401 Unauthorized \u2014 {"error":"invalid token"}',
        bugRecent: 'Switched the API client to read the token from cookies',
        bugAffected: 'src/lib/api.ts, src/hooks/useItems.ts',
        bugDone: 'Requests succeed after the session refreshes and the form shows a real error message'
      },
      guidance: [
        'Check the request method, URL, headers, body shape and auth against the code that consumes the response.',
        'Treat the network response (status code and body) as the source of truth, not only the console message.',
        'Do not weaken authentication or bypass checks to make the request succeed. Do not hardcode, log or move secrets into client code.',
        'Do not change the API contract or database schema unless the error is caused by it.'
      ]
    },
    {
      id: 'broken-feature',
      type: 'bug',
      name: 'Broken existing feature',
      desc: 'Something that used to work has stopped working.',
      placeholders: {
        bugProblem: 'Password reset emails stopped being sent',
        bugTrigger: 'Requesting a reset link from the Forgot password screen',
        bugExpected: 'A reset email arrives and the confirmation shows',
        bugActual: 'The screen says \u201cEmail sent\u201d but no email arrives and no error is shown',
        bugError: 'Resend API 403: domain not verified',
        bugRecent: 'Moved the app to a new domain last week',
        bugAffected: 'src/app/api/forgot-password/route.ts',
        bugDone: 'Reset emails arrive again and the screen only claims success when the email was sent'
      },
      guidance: [
        'Find what changed: trace the code path that used to work and compare it with the current behaviour.',
        'Restore the working behaviour with the smallest reliable change.',
        'Do not remove or disable the feature to make the problem disappear, and do not change other features that still work.'
      ]
    },
    {
      id: 'new-ui',
      type: 'feature',
      name: 'New UI component',
      desc: 'Add a component, panel or screen to the existing interface.',
      placeholders: {
        featWant: 'Add a weekly summary card to the dashboard',
        featWhy: 'Users can\u2019t see their progress at a glance',
        featWhere: 'Top of the dashboard, above the session list',
        featHow: 'Shows total sessions this week and the best day. Collapses to one row on mobile.',
        featKeep: 'The session list, filters and the existing card styling',
        featDone: 'The card shows correct totals for this week, works on mobile, and the dashboard still loads as before'
      },
      guidance: [
        'Reuse the existing components, styling system, spacing and naming patterns. Do not add a component library or design system.',
        'Build the new component so it does not change existing layouts outside the area where it appears.',
        'Include loading, empty and error states that match how existing components handle them.'
      ]
    },
    {
      id: 'backend-feature',
      type: 'feature',
      name: 'Backend feature',
      desc: 'Add an endpoint, server action or data flow.',
      placeholders: {
        featWant: 'Let users export their sessions as a CSV',
        featWhy: 'People want to analyse their history in a spreadsheet',
        featWhere: 'A new GET /api/export endpoint and an Export button in the sessions header',
        featHow: 'Returns the signed-in user\u2019s sessions as CSV. Rejects requests without a session. The button downloads the file.',
        featKeep: 'The existing sessions endpoint, login and database schema',
        featDone: 'A signed-in user can download their own sessions as CSV, and a signed-out request gets 401'
      },
      guidance: [
        'Follow the existing patterns for routes, validation, error handling and data access in this codebase.',
        'Validate and authorize on the server for the current user. Never trust IDs or roles sent by the client.',
        'Prefer adding new routes, queries and fields over changing existing ones. Do not change existing API responses or schema fields unless the task requires it.',
        'Do not expose secrets or stack traces in responses.'
      ]
    },
    {
      id: 'performance',
      type: 'refactor',
      name: 'Performance improvement',
      desc: 'Make existing code faster without changing what it does.',
      objectiveLead: 'Improve the performance of the following without changing its behaviour',
      placeholders: {
        refPart: 'The session list in src/components/SessionList.tsx',
        refWhy: 'Typing in the search field lags on accounts with more than 200 sessions',
        refSame: 'The list shows the same sessions in the same order, filters identically, and supports the same actions',
        refConstraints: 'No new dependencies. Do not change the API response shape.',
        refVerify: 'Compare the number of renders before and after while typing, then test search, filter and delete',
        refDone: 'Typing is responsive with 500 sessions and behaviour is unchanged'
      },
      guidance: [
        'Find the actual bottleneck before changing code and explain the evidence for it.',
        'Improve the cause without changing visible behaviour, output, ordering or API contracts.',
        'Do not add caching or memoization that could serve stale data unless the task specifically asks for it.'
      ]
    },
    {
      id: 'refactoring',
      type: 'refactor',
      name: 'Refactoring',
      desc: 'Restructure code without changing its behaviour.',
      placeholders: {},
      guidance: [
        'Keep each step small enough to review, with no behaviour change mixed into the refactor.',
        'Do not change public interfaces, exports, file paths or route names unless the task explicitly asks for it.',
        'Keep the same external behaviour: same inputs produce the same outputs, errors and side effects.'
      ]
    }
  ];

  var FIELD_KEYS = [
    'project', 'stack', 'tool', 'extra',
    'bugProblem', 'bugTrigger', 'bugExpected', 'bugActual', 'bugError', 'bugRecent', 'bugAffected', 'bugDone',
    'featWant', 'featWhy', 'featWhere', 'featHow', 'featKeep', 'featDone',
    'refPart', 'refWhy', 'refSame', 'refConstraints', 'refVerify', 'refDone'
  ];

  var DONE_FIELD = { bug: 'bugDone', feature: 'featDone', refactor: 'refDone' };
  var EXPECTED_FIELD = { bug: 'bugExpected', feature: 'featHow', refactor: 'refSame' };
  var LOCATION_FIELD = { bug: 'bugAffected', feature: 'featWhere' };

  function has(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  function str(value) {
    return typeof value === 'string' ? value.trim() : '';
  }

  function defaultRefactorPolicy(type) {
    return type === 'refactor' ? 'scope' : 'strict';
  }

  function createState() {
    return {
      version: 1,
      step: 1,
      type: 'bug',
      template: null,
      fields: {
        project: '', stack: '', tool: 'agent', extra: '',
        bugProblem: '', bugTrigger: '', bugExpected: '', bugActual: '', bugError: '', bugRecent: '', bugAffected: '', bugDone: '',
        featWant: '', featWhy: '', featWhere: '', featHow: '', featKeep: '', featDone: '',
        refPart: '', refWhy: '', refSame: '', refConstraints: '', refVerify: '', refDone: ''
      },
      protect: {
        allowed: [],
        forbidden: [],
        keep: [],
        depPolicy: 'locked',
        depNote: '',
        refactorPolicy: 'strict',
        restrictions: ''
      },
      out: { impl: '', implHash: '', verify: '', verifyHash: '' }
    };
  }

  function getTemplate(id) {
    for (var i = 0; i < TEMPLATES.length; i++) {
      if (TEMPLATES[i].id === id) return TEMPLATES[i];
    }
    return null;
  }

  function activeTemplate(state) {
    var tpl = getTemplate(state.template);
    return tpl && tpl.type === state.type ? tpl : null;
  }

  function templatesFor(type) {
    return TEMPLATES.filter(function (t) { return t.type === type; });
  }

  function placeholderFor(state, field) {
    var tpl = activeTemplate(state);
    if (tpl && tpl.placeholders && str(tpl.placeholders[field])) return tpl.placeholders[field];
    return BASE_PLACEHOLDERS[field] || '';
  }

  function splitItems(text) {
    return String(text || '')
      .split(/[\n,]/)
      .map(function (part) { return part.trim(); })
      .filter(function (part) { return part.length > 0; })
      .map(function (part) { return part.slice(0, 300); });
  }

  /* Prose answers (for example "What should not change?") stay whole per line; only explicit lists are comma-split. */
  function splitLines(text) {
    return String(text || '')
      .split(/\n/)
      .map(function (part) { return part.replace(/^\s*(?:[-*\u2022]|\d+[.)])\s*/, '').trim(); })
      .filter(function (part) { return part.length > 0; })
      .map(function (part) { return part.slice(0, 300); });
  }

  function cleanList(list) {
    var out = [];
    if (!Array.isArray(list)) return out;
    list.forEach(function (item) {
      if (typeof item !== 'string') return;
      var value = item.trim().slice(0, 300);
      if (value && out.indexOf(value) === -1 && out.length < 100) out.push(value);
    });
    return out;
  }

  function addItems(existing, text) {
    var added = 0;
    splitItems(text).forEach(function (item) {
      if (existing.indexOf(item) === -1 && existing.length < 100) {
        existing.push(item);
        added++;
      }
    });
    return added;
  }

  function hydrateState(raw) {
    var base = createState();
    if (!raw || typeof raw !== 'object') return base;

    if (has(TYPES, raw.type)) base.type = raw.type;
    if (typeof raw.step === 'number' && raw.step >= 1 && raw.step <= 4 && Math.floor(raw.step) === raw.step) base.step = raw.step;

    var tpl = raw.template ? getTemplate(raw.template) : null;
    base.template = tpl && tpl.type === base.type ? tpl.id : null;

    if (raw.fields && typeof raw.fields === 'object') {
      FIELD_KEYS.forEach(function (key) {
        if (typeof raw.fields[key] === 'string') base.fields[key] = raw.fields[key].slice(0, 20000);
      });
    }
    if (!has(TOOLS, base.fields.tool)) base.fields.tool = 'agent';

    if (raw.protect && typeof raw.protect === 'object') {
      ['allowed', 'forbidden', 'keep'].forEach(function (key) {
        base.protect[key] = cleanList(raw.protect[key]);
      });
      if (has(DEP_POLICY, raw.protect.depPolicy)) base.protect.depPolicy = raw.protect.depPolicy;
      if (has(REFACTOR_POLICY, raw.protect.refactorPolicy)) base.protect.refactorPolicy = raw.protect.refactorPolicy;
      if (typeof raw.protect.depNote === 'string') base.protect.depNote = raw.protect.depNote.slice(0, 2000);
      if (typeof raw.protect.restrictions === 'string') base.protect.restrictions = raw.protect.restrictions.slice(0, 20000);
    }

    if (raw.out && typeof raw.out === 'object') {
      ['impl', 'verify', 'implHash', 'verifyHash'].forEach(function (key) {
        if (typeof raw.out[key] === 'string') base.out[key] = raw.out[key];
      });
    }

    return base;
  }

  function hasObjective(state) {
    var field = TYPES[state.type].objectiveField;
    return str(state.fields[field]).length > 0;
  }

  /* ---------- shared building blocks ---------- */

  function bullet(items) {
    return items.map(function (item) { return '- ' + item; }).join('\n');
  }

  function codeBlock(text) {
    var body = String(text).replace(/\r\n/g, '\n').trim();
    var fence = body.indexOf('```') !== -1 ? '````' : '```';
    return fence + '\n' + body + '\n' + fence;
  }

  function sectionCollector() {
    var sections = [];
    return {
      add: function (title, blocks) {
        var list = Array.isArray(blocks) ? blocks : [blocks];
        var clean = list
          .filter(function (b) { return typeof b === 'string' && b.trim() !== ''; })
          .map(function (b) { return b.replace(/\s+$/, ''); });
        if (clean.length) sections.push({ title: title, blocks: clean });
      },
      sections: sections
    };
  }

  function renderSections(header, sections) {
    var body = sections.map(function (section, index) {
      return '## ' + (index + 1) + '. ' + section.title + '\n' + section.blocks.join('\n\n');
    }).join('\n\n');
    return header.join('\n\n') + '\n\n' + body;
  }

  function countSections(text) {
    var matches = String(text).match(/^## \d+\. /gm);
    return matches ? matches.length : 0;
  }

  function countWords(text) {
    var trimmed = String(text).trim();
    return trimmed ? trimmed.split(/\s+/).length : 0;
  }

  function objectiveBlocks(state) {
    var f = state.fields;
    var type = state.type;
    var blocks = [];
    if (type === 'bug') {
      if (str(f.bugProblem)) blocks.push(str(f.bugProblem));
    } else if (type === 'feature') {
      if (str(f.featWant)) {
        blocks.push(str(f.featWant));
        if (str(f.featWhy)) blocks.push('Why it is needed: ' + str(f.featWhy));
      }
    } else {
      if (str(f.refPart)) {
        var tpl = activeTemplate(state);
        var lead = (tpl && tpl.objectiveLead) || 'Refactor the following without changing its behaviour';
        var parts = [lead + ':', str(f.refPart)];
        if (str(f.refWhy)) parts.push('Why it needs improvement: ' + str(f.refWhy));
        blocks.push(parts.join('\n'));
      }
    }
    return blocks;
  }

  function expectedBlocks(state, asLabel) {
    var f = state.fields;
    var type = state.type;
    if (type === 'refactor') {
      if (!str(f.refSame)) return [];
      return asLabel
        ? ['Behaviour that must stay identical:\n' + str(f.refSame)]
        : ['No behaviour change. This must keep working exactly as it does today:\n' + str(f.refSame)];
    }
    var value = str(f[EXPECTED_FIELD[type]]);
    if (!value) return [];
    return asLabel ? ['Expected behaviour:\n' + value] : [value];
  }

  function acceptanceText(state) {
    return str(state.fields[DONE_FIELD[state.type]]);
  }

  /* ---------- implementation prompt ---------- */

  function buildImplementationPrompt(state) {
    var f = state.fields;
    var p = state.protect;
    var type = state.type;
    var tpl = activeTemplate(state);
    var c = sectionCollector();

    /* 1. Project context */
    var ctx = [];
    if (str(f.project)) ctx.push('- Project: ' + str(f.project));
    if (str(f.stack)) ctx.push('- Framework and tools: ' + str(f.stack));
    var tool = TOOLS[f.tool];
    if (tool && tool.promptName) ctx.push('- Working in: ' + tool.promptName);
    c.add('Project context', [
      ctx.join('\n'),
      str(f.extra) ? 'Additional context:\n' + str(f.extra) : ''
    ]);

    /* 2. Task objective */
    var objective = objectiveBlocks(state);
    if (objective.length) {
      c.add('Task objective', ['Task type: ' + TYPES[type].label].concat(objective));
    }

    /* 3. Expected behaviour */
    c.add('Expected behaviour', expectedBlocks(state, false));

    /* 4-6. Bug-only context */
    if (type === 'bug') {
      var actual = [];
      if (str(f.bugTrigger)) actual.push('What I did: ' + str(f.bugTrigger));
      if (str(f.bugActual)) actual.push('What happened:\n' + str(f.bugActual));
      c.add('Actual behaviour', actual);

      if (str(f.bugError)) {
        c.add('Error details', ['Exact error message, copied as is:', codeBlock(f.bugError)]);
      }

      if (str(f.bugRecent)) c.add('Recent changes', [str(f.bugRecent)]);
    }

    /* 7. Relevant files */
    if (LOCATION_FIELD[type]) {
      var location = str(f[LOCATION_FIELD[type]]);
      if (location) {
        c.add('Relevant files', [
          (type === 'bug' ? 'Affected file or screen: ' : 'Where the feature should appear: ') + location
        ]);
      }
    }

    /* 8. Allowed modification scope */
    var scope = [];
    if (p.allowed.length) {
      scope.push('You may modify or create only these files and areas:\n' + bullet(p.allowed));
    } else {
      scope.push('No files were pre-approved. First identify the exact files that need to change, list them with a one-line reason, and edit only those files.');
    }
    if (p.forbidden.length) {
      scope.push('Do not modify these files or areas:\n' + bullet(p.forbidden));
    }
    scope.push((REFACTOR_POLICY[p.refactorPolicy] || REFACTOR_POLICY.strict).rule);
    scope.push('If the task cannot be completed inside this scope, stop and tell me which file or area needs to change and why before editing it.');
    scope.push('Do not delete, rename or move files unless the task specifically requires it.');
    c.add('Allowed modification scope', scope);

    /* 9. Protected functionality */
    var protectedBlocks = [];
    if (p.keep.length) {
      protectedBlocks.push('These existing features must keep working exactly as they do today:\n' + bullet(p.keep));
    }
    if (type === 'feature' && str(f.featKeep)) {
      protectedBlocks.push('This must not change:\n' + str(f.featKeep));
    }
    if (!protectedBlocks.length) {
      protectedBlocks.push('Everything that works today must still work after this change \u2014 every screen, route, form, API call, auth flow and style outside the task area.');
    }
    protectedBlocks.push('Do not remove, hide or disable existing behaviour to make this task easier.');
    c.add('Protected functionality', protectedBlocks);

    /* 10. Technical constraints */
    var constraints = [];
    if (type === 'bug') {
      constraints.push('Find the root cause before editing. If you cannot confirm it from the code, say what you checked and what is still unknown before changing anything.');
    }
    constraints.push('Follow the existing stack. Do not introduce a new framework, state library, styling system or UI component library.');
    constraints.push('Match the existing code style, naming, file structure and UI styling.');
    constraints.push('Never invent APIs, functions, packages, routes or file paths. If something does not exist in this codebase, say so.');
    constraints.push('Before editing, post a short plan: the root cause or approach, the exact files you will change, and why.');
    constraints.push((DEP_POLICY[p.depPolicy] || DEP_POLICY.locked).rule);
    if (str(p.depNote)) constraints.push('Dependency notes: ' + str(p.depNote));
    if (tpl && tpl.guidance.length) {
      constraints.push('Approach for this task:\n' + bullet(tpl.guidance));
    }
    if (type === 'refactor' && str(f.refConstraints)) {
      constraints.push('Constraints I need you to follow:\n' + str(f.refConstraints));
    }
    if (str(p.restrictions)) {
      constraints.push('Additional restrictions:\n' + str(p.restrictions));
    }
    c.add('Technical constraints', constraints);

    /* 11. Acceptance criteria */
    var acceptance = acceptanceText(state);
    if (acceptance) c.add('Acceptance criteria', [acceptance]);

    /* 12. Verification requirements */
    var verification = [];
    if (type === 'refactor' && str(f.refVerify)) {
      verification.push('How to verify this work:\n' + str(f.refVerify));
    }
    var verBullets = [
      'Run the existing checks that cover this change \u2014 tests, type check, lint or build. If the project has none, list the exact manual steps you used.'
    ];
    if (type === 'bug' && str(f.bugError)) verBullets.push('Confirm the reported error no longer occurs.');
    verBullets.push(acceptance ? 'Confirm every acceptance criterion above is met.' : 'Confirm the task objective above is met.');
    verBullets.push('Confirm the protected functionality still works.');
    verBullets.push('Report the files you changed, the checks you ran and their actual results.');
    verBullets.push('List anything you could not verify or run, and why.');
    verBullets.push('Never claim a test passed if you did not run it.');
    verification.push(bullet(verBullets));
    c.add('Verification requirements', verification);

    var header = [
      '# Implementation brief',
      'You are making one scoped change to an existing codebase. Read this brief in full before you edit anything. Follow the scope and protection rules exactly. If something you need is missing or ambiguous, ask me before you guess.'
    ];
    var text = renderSections(header, c.sections);
    return { text: text, words: countWords(text), sections: c.sections.length };
  }

  /* ---------- verification prompt ---------- */

  function buildVerificationPrompt(state) {
    var f = state.fields;
    var p = state.protect;
    var type = state.type;
    var c = sectionCollector();

    /* 1. Original task */
    var task = ['Task type: ' + TYPES[type].label];
    objectiveBlocks(state).forEach(function (block) { task.push(block); });
    var expected = expectedBlocks(state, true);
    if (expected.length) task.push(expected.join('\n\n'));
    var acceptance = acceptanceText(state);
    if (acceptance) task.push('Acceptance criteria:\n' + acceptance);
    if (type === 'bug' && str(f.bugError)) {
      task.push('Reported error (must no longer occur):\n' + codeBlock(f.bugError));
    }
    c.add('The original task', task);

    /* 2. Boundaries */
    var boundaries = [];
    boundaries.push(p.allowed.length
      ? 'Allowed to change:\n' + bullet(p.allowed)
      : 'Allowed to change:\nNo files were pre-approved. Only files that directly serve the task above may be changed.');
    if (p.forbidden.length) boundaries.push('Must not change:\n' + bullet(p.forbidden));
    var keepLines = p.keep.slice();
    if (type === 'feature' && str(f.featKeep)) {
      splitLines(f.featKeep).forEach(function (item) { keepLines.push(item); });
    }
    boundaries.push(keepLines.length
      ? 'Must keep working:\n' + bullet(keepLines)
      : 'Must keep working:\nEverything that worked before this change.');
    if (str(p.restrictions)) boundaries.push('Additional restrictions:\n' + str(p.restrictions));
    boundaries.push('Dependencies:\n' + (DEP_POLICY[p.depPolicy] || DEP_POLICY.locked).rule);
    boundaries.push('Refactoring:\n' + (REFACTOR_POLICY[p.refactorPolicy] || REFACTOR_POLICY.strict).rule);
    c.add('The boundaries you were given', boundaries);

    /* 3. What to check — the ten required checks */
    var checks = [
      'Review every file you changed. List each file and what changed in it.',
      'Compare your changes against the original task in section 1. Does every change serve the objective?',
      'Check whether you modified anything outside the allowed scope in section 2. Name it if you did.',
      'Verify each item under \u201cMust keep working\u201d in section 2 still works, and say how you checked it.',
      'Run the relevant tests, type check, lint or build for the changed area. Report each command and its actual result.',
      'Check for regressions: anything that worked before this change must still work.',
      'Identify any requirement from the task or the acceptance criteria that is not fully met.',
      'Report test results honestly: say which tests you ran, which passed, and which failed.',
      'List any remaining problems, risks or unfinished work.',
      'Never claim a test passed if you did not actually run it and see it pass.'
    ];
    c.add('What to check', [checks.map(function (line, i) { return (i + 1) + '. ' + line; }).join('\n')]);

    /* 4. Report format */
    var report = bullet([
      'Files changed: every file you changed, with a one-line summary of each change.',
      'Scope check: in scope, or list anything you touched outside the allowed scope.',
      'Protected functionality: each item from \u201cMust keep working\u201d and its result.',
      'Checks run: every command or test you ran and its actual result. Write \u201cnot run\u201d where it applies.',
      'Incomplete requirements: anything from the task or acceptance criteria that is not fully met, or say none found.',
      'Remaining problems: any bugs, risks or follow-up work you found, or say none found.'
    ]);
    c.add('What to report back', [report]);

    /* 5. Rules */
    c.add('Rules for this verification', [bullet([
      'Do not change any code yet. Report first and wait for my instructions.',
      'Base every statement on what you actually inspected or ran.',
      'If you find a problem, name the file and the line where it happens.'
    ])]);

    var header = [
      '# Verification brief',
      'You have just implemented the change described below. Do not start any new work yet. Your job is to check what you changed and report back honestly.'
    ];
    var text = renderSections(header, c.sections);
    return { text: text, words: countWords(text), sections: c.sections.length };
  }

  /* ---------- quality checks ---------- */

  function qualityChecks(state) {
    var f = state.fields;
    var p = state.protect;
    var type = state.type;
    var checks = [];

    function push(id, title, hint, fix, ok) {
      checks.push({ id: id, title: title, hint: hint, fix: fix, ok: !!ok });
    }

    var objectiveField = TYPES[type].objectiveField;
    push('objective', 'Task objective', TYPES[type].objectiveHint, { step: 1, field: objectiveField }, str(f[objectiveField]));

    push('context', 'Project context',
      'Name what you are building and the framework, so the agent can orient itself.',
      { step: 1, field: 'project' },
      str(f.project) || str(f.stack));

    if (type === 'bug') {
      push('expected', 'Expected behaviour',
        'Say what should happen instead of the bug.',
        { step: 1, field: 'bugExpected' }, str(f.bugExpected));
      push('trigger', 'Reproduction step',
        'Say what action triggers the bug, so the agent can reproduce it.',
        { step: 1, field: 'bugTrigger' }, str(f.bugTrigger));
      push('error', 'Error details',
        'Paste the exact error message \u2014 without it the agent has to guess the cause.',
        { step: 1, field: 'bugError' }, str(f.bugError));
      push('location', 'Affected file or screen',
        'Point to the file or screen, so the agent doesn\u2019t search the whole codebase.',
        { step: 1, field: 'bugAffected' }, str(f.bugAffected));
    } else if (type === 'feature') {
      push('expected', 'Expected behaviour',
        'Describe how the feature should behave.',
        { step: 1, field: 'featHow' }, str(f.featHow));
      push('location', 'Where it should appear',
        'Name the screen, component or route where the feature belongs.',
        { step: 1, field: 'featWhere' }, str(f.featWhere));
    } else {
      push('expected', 'Unchanged behaviour',
        'State what must stay functionally identical after the refactor.',
        { step: 1, field: 'refSame' }, str(f.refSame));
    }

    push('scope', 'Modification scope',
      'You haven\u2019t limited which files the agent may change. Name at least one allowed file or area, or one it must not touch.',
      { step: 2, list: 'allowed' },
      p.allowed.length > 0 || p.forbidden.length > 0);

    push('protection', 'Protected functionality',
      'List what must keep working \u2014 that is the difference between a fix and a rewrite.',
      { step: 2, list: 'keep' },
      p.keep.length > 0 || (type === 'feature' && str(f.featKeep)));

    var doneField = DONE_FIELD[type];
    push('acceptance', 'Acceptance criteria',
      'Define what done looks like, or the agent decides when to stop.',
      { step: 1, field: doneField }, str(f[doneField]));

    if (type === 'refactor') {
      push('verify', 'Verification plan',
        'Say how the refactor should be verified.',
        { step: 1, field: 'refVerify' }, str(f.refVerify));
    }

    return checks;
  }

  function qualitySummary(state) {
    var checks = qualityChecks(state);
    var missing = checks.filter(function (c) { return !c.ok; });
    return { total: checks.length, covered: checks.length - missing.length, missing: missing, checks: checks };
  }

  /* ---------- scope guard ---------- */

  function scopeSummary(state) {
    var f = state.fields;
    var p = state.protect;
    var keep = p.keep.slice();
    if (state.type === 'feature' && str(f.featKeep)) {
      splitLines(f.featKeep).forEach(function (item) {
        if (keep.indexOf(item) === -1) keep.push(item);
      });
    }
    return {
      can: p.allowed.slice(),
      cannot: p.forbidden.slice(),
      mustKeep: keep,
      depLabel: (DEP_POLICY[p.depPolicy] || DEP_POLICY.locked).label,
      refactorLabel: (REFACTOR_POLICY[p.refactorPolicy] || REFACTOR_POLICY.strict).label
    };
  }

  /* ---------- dirty detection ---------- */

  function relevantSnapshot(state) {
    var f = state.fields;
    var picked = {};
    ['project', 'stack', 'tool', 'extra'].concat(TYPES[state.type].relevant).forEach(function (key) {
      picked[key] = typeof f[key] === 'string' ? f[key] : '';
    });
    return {
      type: state.type,
      template: state.template || '',
      fields: picked,
      protect: {
        allowed: state.protect.allowed,
        forbidden: state.protect.forbidden,
        keep: state.protect.keep,
        depPolicy: state.protect.depPolicy,
        depNote: state.protect.depNote,
        refactorPolicy: state.protect.refactorPolicy,
        restrictions: state.protect.restrictions
      }
    };
  }

  function hashState(state) {
    var json = JSON.stringify(relevantSnapshot(state));
    var hash = 5381;
    for (var i = 0; i < json.length; i++) {
      hash = ((hash << 5) + hash + json.charCodeAt(i)) | 0;
    }
    return (hash >>> 0).toString(36);
  }

  function isImplStale(state) {
    return !!state.out.impl && state.out.implHash !== hashState(state);
  }

  function isVerifyStale(state) {
    return !!state.out.verify && state.out.verifyHash !== hashState(state);
  }

  root.FixPromptEngine = {
    TYPES: TYPES,
    TOOLS: TOOLS,
    DEP_POLICY: DEP_POLICY,
    REFACTOR_POLICY: REFACTOR_POLICY,
    BASE_PLACEHOLDERS: BASE_PLACEHOLDERS,
    TEMPLATES: TEMPLATES,
    FIELD_KEYS: FIELD_KEYS,
    createState: createState,
    hydrateState: hydrateState,
    defaultRefactorPolicy: defaultRefactorPolicy,
    getTemplate: getTemplate,
    activeTemplate: activeTemplate,
    templatesFor: templatesFor,
    placeholderFor: placeholderFor,
    splitItems: splitItems,
    addItems: addItems,
    hasObjective: hasObjective,
    buildImplementationPrompt: buildImplementationPrompt,
    buildVerificationPrompt: buildVerificationPrompt,
    qualityChecks: qualityChecks,
    qualitySummary: qualitySummary,
    scopeSummary: scopeSummary,
    hashState: hashState,
    isImplStale: isImplStale,
    isVerifyStale: isVerifyStale,
    countWords: countWords,
    countSections: countSections
  };
})(typeof window !== 'undefined' ? window : globalThis);
