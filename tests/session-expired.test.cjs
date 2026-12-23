const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

function loadSessionExpired({ signOut, window }) {
  const filename = path.join(__dirname, '..', 'app/lib/session-expired.ts');
  const source = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022
    }
  }).outputText;
  const exports = {};
  vm.runInNewContext(
    source,
    {
      exports,
      module: { exports },
      require: (name) => {
        assert.equal(name, 'next-auth/react');
        return { signOut };
      },
      URLSearchParams,
      URL,
      window
    },
    { filename }
  );
  return exports;
}

function fakeWindow(pathname = '/dashboard/channel', search = '?page=2') {
  const window = {
    location: {
      pathname,
      search,
      replaced: null,
      replace(url) {
        this.replaced = url;
      }
    }
  };
  return window;
}

test('非认证接口的 401 清除登录态并跳转登录页，带原因和回跳地址', async () => {
  const calls = [];
  const window = fakeWindow();
  const { handleSessionExpired } = loadSessionExpired({
    signOut: async (options) => {
      calls.push(options);
    },
    window
  });
  handleSessionExpired('/api/channel/search?page=2');
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].redirect, false);
  assert.equal(
    window.location.replaced,
    `/sign-in?reason=session_expired&callbackUrl=${encodeURIComponent(
      '/dashboard/channel?page=2'
    )}`
  );
});

test('多个 401 并发只处理一次', async () => {
  const calls = [];
  const window = fakeWindow();
  const { handleSessionExpired } = loadSessionExpired({
    signOut: async (options) => {
      calls.push(options);
    },
    window
  });
  handleSessionExpired('/api/log/');
  handleSessionExpired('/api/channel/search');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls.length, 1);
});

test('认证接口 401 与已在登录页时不跳转', async () => {
  const calls = [];
  const window = fakeWindow();
  const { handleSessionExpired } = loadSessionExpired({
    signOut: async (options) => {
      calls.push(options);
    },
    window
  });
  handleSessionExpired('/api/user/login');
  handleSessionExpired('/api/user/register');
  handleSessionExpired('/api/auth/callback/credentials');
  handleSessionExpired('/api/oauth/github');
  assert.equal(calls.length, 0);

  const onSignIn = fakeWindow('/sign-in', '?reason=session_expired');
  const onSignInResult = loadSessionExpired({
    signOut: async (options) => {
      calls.push(options);
    },
    window: onSignIn
  });
  onSignInResult.handleSessionExpired('/api/user/self');
  assert.equal(calls.length, 0);
  assert.equal(onSignIn.location.replaced, null);
});
