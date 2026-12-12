// 用实际离线资源清单验证安装约束，不使用本机的浏览器缓存。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

exports.checkOffline = async () => {
  const read = file => fs.readFileSync(path.join(__dirname,'..',file));
  const handlers = {};
  let active, removed, fault;
  const stored = new Map();
  const worker = {
    self:{
      addEventListener: (name,fn) => {handlers[name] = fn;},
      skipWaiting: () => {active = true;}
    },
    caches:{
      match: async url => url.includes('perfect-player-core.js') ? new Response('old') : null,
      open: async () => ({put:(url,res)=>stored.set(url,res)}),
      delete: async name => {removed=name; stored.clear();}
    },
    fetch:async url => {
      const file = url === './' ? 'index.html' : url.split('?')[0];
      if (fault && url.includes(fault)) return new Response('obsolete');
      if (fault === 'missing' && url.includes('perfect-player-live-sim.js')) return new Response('',{status:503});
      return new Response(read(file));
    }
  };
  vm.runInNewContext(read('sw.js').toString(),worker);
  const install = () => new Promise((resolve,reject) => {
    handlers.install({waitUntil: p => p.then(resolve,reject)});
  });
  for (fault of ['nba-perfect-player.html','perfect-player-core.js','missing']) {
    active = removed = null;
    await assert.rejects(install());
    assert.equal(active,null);
    assert.equal(removed,worker.CACHE_NAME);
    assert.equal(stored.size,0);
  }
  fault = null;
  await install();
  assert.equal(active,true);
  assert.equal(stored.size,worker.SHELL.length);
  const boot = read('assets/js/perfect-player-boot.js').toString();
  assert.ok(boot.includes('sw.js?v='+worker.CACHE_NAME.slice(worker.CACHE_PREFIX.length)));
  const entry = read('nba-perfect-player.html').toString();
  for (const match of (entry+'\n'+boot).matchAll(/['"](assets\/(?:js|css)\/[^'"\s]+\.(?:js|css)\?v=[^'"\s]+)['"]/g)) {
    assert.ok(stored.has('./'+match[1]),'离线资源缺失或版本不一致 '+match[1]);
  }
  return stored.size;
};
