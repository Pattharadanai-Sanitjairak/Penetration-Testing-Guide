/*
 * Theme controller shared by the static site and the local admin app.
 * Applies data-theme="light|dark" on <html>, persists the choice in
 * localStorage ('tc-theme') and keeps .theme-toggle buttons in sync.
 * A tiny inline script in each index.html applies the stored theme before
 * first paint to avoid a flash.
 */
(function (global) {
  'use strict';

  var KEY = 'tc-theme';
  var doc = global.document;

  function stored() {
    try { return global.localStorage.getItem(KEY); } catch (e) { return null; }
  }

  function systemTheme() {
    try {
      return global.matchMedia && global.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } catch (e) {
      return 'light';
    }
  }

  function current() {
    var attr = doc.documentElement.getAttribute('data-theme');
    if (attr === 'dark' || attr === 'light') return attr;
    return stored() || systemTheme();
  }

  function syncButtons(theme) {
    var buttons = doc.querySelectorAll('[data-theme-toggle]');
    for (var i = 0; i < buttons.length; i++) {
      var b = buttons[i];
      b.textContent = theme === 'dark' ? '☀' : '🌙';
      b.setAttribute('aria-label', theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
      b.setAttribute('title', theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
    }
  }

  function apply(theme) {
    doc.documentElement.setAttribute('data-theme', theme === 'dark' ? 'dark' : 'light');
    syncButtons(theme);
  }

  function set(theme) {
    var t = theme === 'dark' ? 'dark' : 'light';
    try { global.localStorage.setItem(KEY, t); } catch (e) { /* private mode */ }
    apply(t);
  }

  function toggle() {
    set(current() === 'dark' ? 'light' : 'dark');
  }

  function init() {
    apply(current());
    var buttons = doc.querySelectorAll('[data-theme-toggle]');
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].addEventListener('click', toggle);
    }
  }

  global.TCTheme = { current: current, apply: apply, set: set, toggle: toggle, init: init };

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init);
  else init();
})(typeof window !== 'undefined' ? window : globalThis);
