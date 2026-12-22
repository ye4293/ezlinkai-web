const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

// 编译实际 TypeScript 模块，只替换登录服务与网络，避免依赖运行中的 Next.js。
function loadModule(relativePath, dependencies, globals = {}) {
  const filename = path.join(__dirname, '..', relativePath);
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
        assert.ok(name in dependencies, `未替换的依赖：${name}`);
        return dependencies[name];
      },
      Headers,
      Response,
      URL,
      Buffer,
      process: {
        env: {
          NEXT_PUBLIC_API_BASE_URL: 'https://backend.example',
          NODE_ENV: 'test'
        }
      },
      ...globals
    },
    { filename }
  );
  return exports;
}

function setupHandler({ session = null, upstreamStatus = 200 } = {}) {
  let authCalls = 0;
  const requests = [];
  const { ApiHandler } = loadModule(
    'app/lib/api-handler.ts',
    {
      '@/auth': {
        auth: async () => {
          authCalls++;
          return session;
        }
      }
    },
    {
      fetch: async (url, options) => {
        requests.push({ url, options });
        return Response.json(
          upstreamStatus === 200
            ? { success: true }
            : { success: false, message: '令牌无效' },
          { status: upstreamStatus }
        );
      }
    }
  );
  return {
    handler: new ApiHandler({ endpoint: '/api/user/self' }),
    requests,
    authCalls: () => authCalls
  };
}

function request(headers = {}) {
  return {
    headers: new Headers(headers),
    nextUrl: new URL('https://platform.example/api/user/self'),
    url: 'https://platform.example/api/user/self',
    text: async () => ''
  };
}

test('无浏览器登录的管理 Bearer 可转发到后端，认证请求与响应不缓存', async () => {
  const { handler, requests, authCalls } = setupHandler();
  const token = 'a'.repeat(64);
  const response = await handler.get(
    request({ Authorization: `Bearer ${token}` })
  );
  assert.equal(response.status, 200);
  assert.equal(authCalls(), 0);
  assert.equal(
    requests[0].options.headers.get('authorization'),
    `Bearer ${token}`
  );
  assert.equal(requests[0].options.cache, 'no-store');
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('失效 Bearer 不回退到浏览器账号，保留后端认证失败', async () => {
  const { handler, requests, authCalls } = setupHandler({
    session: { user: { id: '1', accessToken: 'browser-admin-token' } },
    upstreamStatus: 401
  });
  const response = await handler.get(
    request({ Authorization: 'Bearer expired-token' })
  );
  assert.equal(response.status, 401);
  assert.equal(authCalls(), 0);
  assert.equal(
    requests[0].options.headers.get('authorization'),
    'Bearer expired-token'
  );
  assert.equal(requests[0].options.headers.has('Ezlinkai-User'), false);
  assert.equal((await response.json()).error.message, '令牌无效');
});

test('未携带 Bearer 时继续使用 NextAuth 浏览器会话', async () => {
  const { handler, requests, authCalls } = setupHandler({
    session: { user: { id: '42', accessToken: 'browser-session-token' } }
  });
  await handler.get(request());
  assert.equal(authCalls(), 1);
  assert.equal(
    requests[0].options.headers.get('authorization'),
    'Bearer browser-session-token'
  );
  assert.equal(requests[0].options.headers.get('Ezlinkai-User'), '42');
});

test('GET 管理令牌端点不触发签发，POST 响应禁止缓存', async () => {
  let calls = 0;
  class ApiHandler {
    post = async () => {
      calls++;
      return Response.json({ success: true, data: 'test-only-token' });
    };
  }
  const route = loadModule('app/api/user/token/route.ts', {
    '@/app/lib/api-handler': { ApiHandler }
  });
  const getResponse = await route.GET();
  assert.equal(getResponse.status, 405);
  assert.equal(getResponse.headers.get('allow'), 'POST');
  assert.equal(calls, 0);
  const postResponse = await route.POST(request());
  assert.equal(postResponse.status, 200);
  assert.equal(postResponse.headers.get('cache-control'), 'no-store');
  assert.equal(calls, 1);
});

test('长期访问密钥（ezk_）不得经控制台代理转发，避免 IP 白名单按代理服务器 IP 判定', async () => {
  const { handler, requests, authCalls } = setupHandler({
    session: { user: { id: '1', accessToken: 'browser-admin-token' } }
  });
  const response = await handler.post(
    request({ Authorization: `Bearer ezk_${'b'.repeat(64)}` })
  );
  assert.equal(response.status, 400);
  assert.equal(requests.length, 0);
  assert.equal(authCalls(), 0);
  assert.equal(response.headers.get('cache-control'), 'no-store');
});
