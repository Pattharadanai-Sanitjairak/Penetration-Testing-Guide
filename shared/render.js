/*
 * Shared rendering helpers used by both the GitHub Pages site and the local
 * management app. Loaded as a classic script; exposes window.TC.
 *
 * Requires (loaded before this file): marked UMD bundle, DOMPurify.
 */
(function (global) {
  'use strict';

  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) { return ESC[c]; });
  }

  function safeUrl(url) {
    var s = String(url == null ? '' : url).trim();
    if (!s) return '';
    if (/^(https?:|mailto:)/i.test(s)) return s;
    // allow bare domains like example.com/path -> https://
    if (/^[\w.-]+\.[a-z]{2,}([/?#].*)?$/i.test(s) && !/\s/.test(s)) return 'https://' + s;
    return '';
  }

  /* Markdown -> sanitized HTML. */
  function renderMarkdown(markdown) {
    var src = String(markdown == null ? '' : markdown);
    if (!src.trim()) return '';
    if (!global.marked) return '<pre>' + escapeHtml(src) + '</pre>';
    var html;
    try {
      html = global.marked.parse(src, { gfm: true, breaks: false, async: false });
    } catch (e) {
      return '<pre>' + escapeHtml(src) + '</pre>';
    }
    if (typeof html !== 'string') html = String(html);
    if (global.DOMPurify) {
      html = global.DOMPurify.sanitize(html, { ADD_ATTR: ['target', 'rel'] });
    }
    html = html.replace(/<a href="(https?:[^"]*)"/g, '<a href="$1" target="_blank" rel="noopener noreferrer"');
    return html;
  }

  function pad4(n) {
    return String(n).padStart(4, '0');
  }

  function caseDisplayId(engCode, catCode, number) {
    return String(engCode || '') + '-' + String(catCode || '') + '-' + pad4(number || 0);
  }

  function refsHtml(refs) {
    var list = Array.isArray(refs) ? refs.filter(function (r) { return r && (r.title || r.url); }) : [];
    if (!list.length) return '<p class="muted">No references provided.</p>';
    return '<ol class="ref-list">' + list.map(function (r) {
      var url = safeUrl(r.url);
      var title = escapeHtml(r.title || url || 'Untitled reference');
      var meta = [r.author ? escapeHtml(r.author) : '', r.date ? escapeHtml(r.date) : ''].filter(Boolean).join(', ');
      var link = url
        ? '<a href="' + escapeHtml(url) + '" target="_blank" rel="noopener noreferrer">' + title + '</a>'
        : title;
      return '<li>' + link + (meta ? ' <span class="ref-meta">&mdash; ' + meta + '</span>' : '') + '</li>';
    }).join('') + '</ol>';
  }

  function findingsHtml(findings) {
    var list = Array.isArray(findings) ? findings.filter(function (f) { return f && (f.name || f.summary || f.severity); }) : [];
    if (!list.length) return '<p class="muted">No example findings provided.</p>';
    return '<ul class="finding-list">' + list.map(function (f) {
      var sev = String(f.severity || '').trim();
      var cls = 'sev-' + (sev.toLowerCase().replace(/[^a-z]/g, '') || 'info');
      return '<li class="finding-item">' +
        '<div class="finding-head">' +
        (sev ? '<span class="severity ' + cls + '">' + escapeHtml(sev) + '</span>' : '') +
        '<span class="finding-name">' + escapeHtml(f.name || 'Untitled finding') + '</span>' +
        '</div>' +
        (f.summary ? '<div class="finding-summary markdown-body">' + renderMarkdown(f.summary) + '</div>' : '') +
        '</li>';
    }).join('') + '</ul>';
  }

  /* Inner HTML of a test-case document page (shared by site + admin preview). */
  function casePageHtml(tc) {
    tc = tc || {};
    var id = tc.caseId || tc.displayId || '';
    return [
      '<header class="doc-head">',
      id ? '<span class="id-badge" title="Test case ID">' + escapeHtml(id) + '</span>' : '',
      '<h1>' + escapeHtml(tc.title || 'Untitled test case') + '</h1>',
      '</header>',
      '<section class="doc-section" id="objectives">',
      '<h2>Test Objectives</h2>',
      '<div class="markdown-body">' + (renderMarkdown(tc.testObjectives) || '<p class="muted">Not documented yet.</p>') + '</div>',
      '</section>',
      '<section class="doc-section" id="how-to-test">',
      '<h2>How to Test</h2>',
      '<div class="markdown-body">' + (renderMarkdown(tc.howToTest) || '<p class="muted">Not documented yet.</p>') + '</div>',
      '</section>',
      '<section class="doc-section" id="example-findings">',
      '<h2>Example Findings</h2>',
      findingsHtml(tc.exampleFindings),
      '</section>',
      '<section class="doc-section" id="references">',
      '<h2>References</h2>',
      refsHtml(tc.references),
      '</section>'
    ].join('\n');
  }

  /* Plain-text excerpt from markdown (for cards / snippets). */
  function mdExcerpt(markdown, maxLen) {
    maxLen = maxLen || 160;
    var text = String(markdown || '')
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/`([^`]*)`/g, '$1')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/^\s{0,3}#{1,6}\s+/gm, '')
      .replace(/^\s{0,3}>\s?/gm, '')
      .replace(/^\s*[-*+]\s+/gm, '')
      .replace(/^\s*\d+\.\s+/gm, '')
      .replace(/[*_~]{1,3}/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (text.length <= maxLen) return text;
    return text.slice(0, maxLen).replace(/\s+\S*$/, '') + '…';
  }

  global.TC = {
    escapeHtml: escapeHtml,
    safeUrl: safeUrl,
    renderMarkdown: renderMarkdown,
    refsHtml: refsHtml,
    findingsHtml: findingsHtml,
    casePageHtml: casePageHtml,
    caseDisplayId: caseDisplayId,
    mdExcerpt: mdExcerpt
  };
})(typeof window !== 'undefined' ? window : globalThis);
