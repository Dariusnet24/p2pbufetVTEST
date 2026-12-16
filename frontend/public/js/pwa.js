/* Instalación PWA (Android) + registro del service worker. */
(function () {
  'use strict';
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/sw.js').catch(function () {});
    });
  }

  var isAndroid = /Android/i.test(navigator.userAgent || '');
  var standalone = window.matchMedia && window.matchMedia('(display-mode: standalone)').matches;
  var deferred = null;

  function ensureManifest() {
    if (!document.querySelector('link[rel="manifest"]')) {
      var l = document.createElement('link');
      l.rel = 'manifest';
      l.href = '/manifest.webmanifest';
      document.head.appendChild(l);
    }
    if (!document.querySelector('meta[name="theme-color"]')) {
      var m = document.createElement('meta');
      m.name = 'theme-color';
      m.content = '#070b16';
      document.head.appendChild(m);
    }
  }

  function showInstallButton() {
    if (!isAndroid || standalone) return;
    if (document.getElementById('pwaInstallBtn')) return;
    var btn = document.createElement('button');
    btn.id = 'pwaInstallBtn';
    btn.type = 'button';
    btn.innerHTML = '📲 Instalar app';
    btn.style.cssText = 'position:fixed;z-index:9000;right:14px;bottom:' + (location.pathname.indexOf('app.html') >= 0 ? '92px' : '14px') + ';padding:.75rem 1rem;border-radius:999px;border:1px solid rgba(212,175,55,.6);background:linear-gradient(135deg,#0b1224,#1a2742);color:#e8c56b;font-family:IBM Plex Mono,monospace;font-size:.72rem;font-weight:700;box-shadow:0 10px 30px rgba(0,0,0,.35);cursor:pointer;';
    btn.addEventListener('click', function () {
      if (deferred) {
        deferred.prompt();
        deferred.userChoice.finally(function () { deferred = null; btn.remove(); });
      } else {
        window.location.href = '/app.html';
      }
    });
    document.body.appendChild(btn);
  }

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferred = e;
    showInstallButton();
  });
  window.addEventListener('appinstalled', function () {
    var b = document.getElementById('pwaInstallBtn');
    if (b) b.remove();
  });
  ensureManifest();
  window.addEventListener('load', showInstallButton);
})();
