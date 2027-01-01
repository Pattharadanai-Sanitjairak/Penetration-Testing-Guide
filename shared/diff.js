/*
 * Tiny line-based diff for the AI review panel. No dependencies.
 * Exposes window.TCDiff = { diffLines(a, b), renderHtml(a, b) }.
 */
(function (global) {
  'use strict';

  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ESC[c]; }); }

  /* Returns [{type: 'same'|'add'|'del', text}] */
  function diffLines(oldText, newText) {
    var A = String(oldText == null ? '' : oldText).replace(/\r\n/g, '\n').split('\n');
    var B = String(newText == null ? '' : newText).replace(/\r\n/g, '\n').split('\n');
    var n = A.length, m = B.length;

    // Guard against pathological sizes: fall back to block replace.
    if (n * m > 4000000) {
      var out = A.map(function (t) { return { type: 'del', text: t }; })
        .concat(B.map(function (t) { return { type: 'add', text: t }; }));
      return out;
    }

    // LCS table over suffixes: lcs[i][j] = LCS length of A[i..], B[j..]
    var w = m + 1;
    var lcs = new Uint16Array((n + 1) * w);
    for (var i = n - 1; i >= 0; i--) {
      for (var j = m - 1; j >= 0; j--) {
        lcs[i * w + j] = A[i] === B[j]
          ? lcs[(i + 1) * w + (j + 1)] + 1
          : Math.max(lcs[(i + 1) * w + j], lcs[i * w + (j + 1)]);
      }
    }

    var res = [];
    i = 0; j = 0;
    while (i < n && j < m) {
      if (A[i] === B[j]) { res.push({ type: 'same', text: A[i] }); i++; j++; }
      else if (lcs[(i + 1) * w + j] >= lcs[i * w + (j + 1)]) { res.push({ type: 'del', text: A[i] }); i++; }
      else { res.push({ type: 'add', text: B[j] }); j++; }
    }
    while (i < n) { res.push({ type: 'del', text: A[i++] }); }
    while (j < m) { res.push({ type: 'add', text: B[j++] }); }
    return res;
  }

  /* Render a diff as HTML, collapsing long runs of unchanged lines. */
  function renderHtml(oldText, newText, context) {
    context = context == null ? 1 : context;
    var d = diffLines(oldText, newText);
    var keep = new Array(d.length).fill(false);
    d.forEach(function (line, idx) {
      if (line.type !== 'same') {
        for (var k = Math.max(0, idx - context); k <= Math.min(d.length - 1, idx + context); k++) keep[k] = true;
      }
    });
    var html = '<div class="diff">';
    var skipped = 0;
    function flushSkipped() {
      if (skipped > 0) {
        html += '<div class="diff-line diff-skip">… ' + skipped + ' unchanged line' + (skipped === 1 ? '' : 's') + ' …</div>';
        skipped = 0;
      }
    }
    d.forEach(function (line, idx) {
      if (!keep[idx]) { skipped++; return; }
      flushSkipped();
      if (line.type === 'same') html += '<div class="diff-line diff-same">  ' + (esc(line.text) || '&nbsp;') + '</div>';
      else if (line.type === 'del') html += '<div class="diff-line diff-del">- ' + (esc(line.text) || '&nbsp;') + '</div>';
      else html += '<div class="diff-line diff-add">+ ' + (esc(line.text) || '&nbsp;') + '</div>';
    });
    flushSkipped();
    html += '</div>';
    return html;
  }

  /* Flatten an array of reference objects into lines for diffing. */
  function refsToText(refs) {
    return (Array.isArray(refs) ? refs : []).map(function (r) {
      r = r || {};
      return [r.title || '', r.url || '', r.author || '', r.date || ''].join(' | ');
    }).join('\n');
  }

  /* Flatten example findings into lines for diffing. */
  function findingsToText(findings) {
    return (Array.isArray(findings) ? findings : []).map(function (f) {
      f = f || {};
      return [f.severity || '', f.name || '', String(f.summary || '').replace(/\s+/g, ' ')].join(' | ');
    }).join('\n');
  }

  global.TCDiff = {
    diffLines: diffLines,
    renderHtml: renderHtml,
    refsToText: refsToText,
    findingsToText: findingsToText
  };
})(typeof window !== 'undefined' ? window : globalThis);
