/* Perfect Player offline shell: update this name whenever cached assets change. */
'use strict';

var CACHE_PREFIX = 'perfect-player-shell-';
var CACHE_NAME = CACHE_PREFIX + '20261213-career-v48';
var SHELL = [
  './',
  './nba-perfect-player.html',
  './assets/css/fonts.css?v=20260826-performance-v1',
  './assets/css/perfect-player.css?v=20261005-review-fixes-v3',
  './assets/css/perfect-player-season-report.css?v=20260826-season-report-v1',
  './assets/css/perfect-player-premium.css?v=20261213-career-v20',
  './assets/fonts/fredoka-latin.woff2',
  './assets/fonts/nunito-latin.woff2',
  './assets/fonts/nunito-italic-latin.woff2',
  './assets/data/perfect-player-pool-local.js?v=20260825-retirement-floor-v10',
  './assets/data/player-ages-local.js?v=20260824-age-local-v5',
  './assets/data/era-mode-data.js?v=20260825-era-v11',
  './assets/data/era-complete-rosters.js?v=20260825-era-v11',
  './assets/data/era-opening-membership.js?v=20261004-opening-membership-v2',
  './assets/data/player-rating-calibration.js?v=20261001-season-stars-v5',
  './assets/data/era-presentation.js?v=20260826-era-presentation-v2',
  './assets/data/nba-award-history.js?v=20261004-honor-history-v1',
  './assets/data/player-cn-names.js?v=20261007-cn-names-v1',
  './assets/data/era-headshot-index.js?v=20260826-era-headshots-v1',
  './assets/data/verified-headshots.js?v=20261002-verified-headshots-v2',
  './assets/data/historical/legend-team-rosters-local.js?v=20260824-legend-v4',
  './assets/images/ui/career-avatar-v1.webp',
  './assets/js/perfect-player-boot.js?v=20261213-career-boot-v35',
  './assets/js/current-player-ratings-2026.js?v=20260826-rating-v1',
  './assets/js/hupu/script-00-2678-58zyeprc-upload-1783508428855-12.js?v=20260827-verified-names-v1',
  './assets/js/hupu/script-01-2678-5hu3djrc-upload-1783494754597-12.js?v=20261003-official-rosters-v2',
  './assets/js/hupu/script-02-2678-gd4jvxrc-upload-1783494754597-15.js',
  './assets/js/hupu/script-03-2678-456sfprc-upload-1783494754597-18.js',
  './assets/js/hupu/script-04-2678-mdo4zerc-upload-1783494754597-21.js',
  './assets/js/hupu/script-05-2678-qlg35lrc-upload-1783494754597-24.js',
  './assets/js/perfect-player-core.js?v=20261213-career-v21',
  './assets/js/perfect-player-season-report.js?v=20261213-career-v7',
  './assets/js/perfect-player-mod-v4.js?v=20261213-career-v23',
  './assets/js/perfect-player-career-events.js?v=20261213-career-v14',
  './assets/js/perfect-player-era-mode.js?v=20261213-career-v39',
  './assets/js/perfect-player-event-runtime.js?v=20261213-career-v12',
  './assets/js/perfect-player-poster.js?v=20261213-career-v5',
  './assets/js/perfect-player-hupu-extensions.js?v=20261007-round2-v21',
  './assets/js/perfect-player-skills.js?v=20260827-style-economy-v9',
  './assets/js/perfect-player-awards.js?v=20261213-career-v5',
  './assets/js/perfect-player-enhancements.js?v=20261005-review-fixes-v21',
  './assets/js/perfect-player-event-library.js?v=20261002-choice-forecast-v16',
  './assets/js/perfect-player-story-events.js?v=20261007-round2-v15',
  './assets/js/perfect-player-era-story.js?v=20261004-era-story-v5',
  './assets/js/perfect-player-legend-challenge.js?v=20261007-round2-v13',
  './assets/js/perfect-player-allstar.js?v=20261213-career-v3',
  './assets/js/perfect-player-live-court.js?v=20261005-review-fixes-v8',
  './assets/js/perfect-player-live-sim.js?v=20261213-career-v24'
];

// 网络可能已经返回新 worker，但入口或脚本仍是上一版的 200 响应。
async function fillShell(cache, url) {
  // 旧 worker 可能把一次错误的 200 响应写进新版 URL，升级时重新取这一批资源。
  var response = url.includes('?v=') && !url.includes('20261213-career-') && await caches.match(url);
  if (!response) response = await fetch(url, {cache:'reload'});
  if (!response.ok) throw new Error('离线资源加载失败 ' + url);
  if (url === './nba-perfect-player.html') {
    var html = await response.clone().text();
    var required = SHELL.filter(function(path) {
      return path.includes('20261213-career-') && !/-(?:live-sim|awards|allstar)\.js/.test(path);
    });
    if (!required.every(function(path) { return html.includes(path.slice(2)); })) {
      throw new Error('离线入口与脚本版本不一致');
    }
  }
  var module = /perfect-player-([\w-]+)\.js\?v=20261213-career-/.exec(url);
  if (module) {
    var script = await response.clone().text();
    var marker = module[1] === 'core' ? 'window.PP_CAREER_BUILD' : "window.__PP_builds['" + module[1] + "']";
    if (!script.includes(marker + " = '20261213'")) throw new Error('离线脚本版本不一致 ' + url);
  }
  return cache.put(url, response);
}

self.addEventListener('install', function (event) {
  event.waitUntil(caches.open(CACHE_NAME).then(function (cache) {
    // 离线壳是一个整体：任一必需资源失败都不安装半成品 SW。
    return Promise.allSettled(SHELL.map(function (url) { return fillShell(cache, url); })).then(async function(results) {
      var failed = results.find(function(r) { return r.status === 'rejected'; });
      if (failed) {
        await caches.delete(CACHE_NAME);
        throw failed.reason;
      }
    });
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (event) {
  event.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.map(function (key) {
      if (key.indexOf(CACHE_PREFIX) === 0 && key !== CACHE_NAME) return caches.delete(key);
    }));
  }).then(function () { return self.clients.claim(); }));
});

function makeCacheTracker() {
  var finish;
  var fail;
  var promise = new Promise(function (resolve, reject) { finish = resolve; fail = reject; });
  var done = false;
  return {
    promise:promise,
    finish:function () { if (!done) { done = true; finish(); } },
    follow:function (work) {
      if (done) return;
      Promise.resolve(work).then(this.finish, function (error) {
        if (!done) { done = true; fail(error); }
      });
    }
  };
}

function remember(cache, request, response, tracker) {
  if (!response || !response.ok || response.type === 'opaque') {
    tracker.finish();
    return response;
  }
  var copy = response.clone();
  tracker.follow(cache.put(request, copy));
  return response;
}

function networkFirst(cache, request, tracker) {
  return fetch(request).then(function (response) {
    // 保留安装时与脚本配套的入口。新版页面不能覆盖仍在服务的旧版离线入口。
    var path = new URL(request.url).pathname;
    if (path === new URL('./', self.location).pathname || path.endsWith('/nba-perfect-player.html') || path.endsWith('/index.html')) {
      tracker.finish();
      if (!response.ok) return cache.match('./nba-perfect-player.html').then(function(saved) { return saved || response; });
      return response;
    }
    return remember(cache, request, response, tracker);
  }).catch(function () {
    tracker.finish();
    return cache.match(request).then(function (cached) {
      return cached || cache.match('./nba-perfect-player.html');
    });
  });
}

function cacheFirst(cache, request, tracker) {
  return cache.match(request).then(function (cached) {
    if (cached) { tracker.finish(); return cached; }
    return fetch(request).then(function (response) {
      return remember(cache, request, response, tracker);
    }, function (error) {
      // 地址中的版本号也是兼容约定，不能用旧脚本冒充新版本。
      tracker.finish();
      throw error;
    });
  });
}

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET') return;
  var url = new URL(request.url);
  if (request.mode === 'navigate') {
    var navTracker = makeCacheTracker();
    event.waitUntil(navTracker.promise);
    event.respondWith(caches.open(CACHE_NAME).then(function (cache) {
      return networkFirst(cache, request, navTracker);
    }).catch(function (error) {
      navTracker.finish();
      throw error;
    }));
    return;
  }
  if (url.origin !== self.location.origin) return;
  var staticAsset = ['style','script','font','image'].indexOf(request.destination) >= 0 || /\.(?:css|js|json|woff2|png|jpe?g|webp|svg)(?:$|\?)/i.test(url.pathname);
  if (staticAsset) {
    var assetTracker = makeCacheTracker();
    event.waitUntil(assetTracker.promise);
    event.respondWith(caches.open(CACHE_NAME).then(function (cache) {
      return cacheFirst(cache, request, assetTracker);
    }).catch(function (error) {
      assetTracker.finish();
      throw error;
    }));
  }
});
