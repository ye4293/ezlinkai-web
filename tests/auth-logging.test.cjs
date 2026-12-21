const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

// 执行实际认证配置并捕获日志，测试数据均为合成凭据。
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
      ...globals
    },
    { filename }
  );
  return exports;
}

test('登录与 NextAuth 日志在开发和生产环境均不输出 MFA 或完整认证对象', async () => {
  for (const environment of ['development', 'production']) {
    for (const success of [true, false]) {
      const logs = [];
      const requests = [];
      const config = loadModule(
        'auth.config.ts',
        {
          'next-auth/providers/credentials': { default: (value) => value },
          'next-auth/providers/github': { default: (value) => value },
          'next-auth/providers/google': { default: (value) => value }
        },
        {
          process: { env: { NODE_ENV: environment } },
          console: {
            log: (...items) => logs.push(items),
            error: (...items) => logs.push(items),
            warn: (...items) => logs.push(items),
            debug: (...items) => logs.push(items)
          },
          fetch: async (url, options) => {
            requests.push(JSON.parse(options.body));
            return Response.json({
              success,
              data: {
                id: 42,
                username: 'test-user',
                session_token: 'synthetic-session-token',
                totp_secret: 'synthetic-mfa-secret'
              }
            });
          }
        }
      ).default;
      const provider = config.providers[2];
      const user = await provider.authorize({
        username: 'test-user',
        password: 'synthetic-password',
        totpCode: '654321'
      });
      assert.equal(requests[0].totp_code, '654321');
      assert.equal(Boolean(user), success);
      assert.equal(logs.length, 0);
      assert.equal(config.debug, false);
      config.logger.error(
        new Error('totp_code=654321 secret=synthetic-mfa-secret')
      );
      config.logger.warn('secret=synthetic-mfa-secret');
      config.logger.debug('totp_code=654321', { totpCode: '654321' });
      const output = JSON.stringify(logs);
      for (const secret of [
        '654321',
        'synthetic-mfa-secret',
        'synthetic-session-token',
        'synthetic-password'
      ]) {
        assert.equal(output.includes(secret), false);
      }
      assert.equal(logs.length, 2);
    }
  }
});

test('代理异常日志不输出可能携带 MFA 的异常或堆栈', async () => {
  const logs = [];
  const { ApiHandler } = loadModule(
    'app/lib/api-handler.ts',
    { '@/auth': { auth: async () => null } },
    {
      process: {
        env: {
          NODE_ENV: 'development',
          NEXT_PUBLIC_API_BASE_URL: 'https://backend.example'
        },
        stderr: { write: (line) => logs.push(line) }
      },
      fetch: async () => {
        throw new Error('totp_code=654321 secret=synthetic-mfa-secret');
      }
    }
  );
  const handler = new ApiHandler({ endpoint: '/api/user/reauth' });
  const response = await handler.post({
    headers: new Headers(),
    url: 'https://platform.example/api/user/reauth',
    nextUrl: new URL('https://platform.example/api/user/reauth'),
    text: async () => JSON.stringify({ totp_code: '654321' })
  });
  assert.equal(response.status, 500);
  assert.equal(logs.length, 1);
  const output = JSON.stringify(logs) + JSON.stringify(await response.json());
  assert.equal(output.includes('654321'), false);
  assert.equal(output.includes('synthetic-mfa-secret'), false);
});

test('登录表单不将包含 MFA 的提交数据或会话打印到控制台', () => {
  const filename = path.join(
    __dirname,
    '..',
    'sections/auth/user-auth-form.tsx'
  );
  const source = ts.createSourceFile(
    filename,
    fs.readFileSync(filename, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  let consoleCalls = 0;
  function inspect(node) {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.expression.getText(source) === 'console'
    ) {
      consoleCalls++;
    }
    ts.forEachChild(node, inspect);
  }
  inspect(source);
  assert.equal(consoleCalls, 0);
});
