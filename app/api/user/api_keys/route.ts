import { ApiHandler } from '@/app/lib/api-handler';

// 长期访问密钥管理：签发需要登录会话 + 二次验证，明文只在创建响应中出现一次。
const handler = new ApiHandler({
  endpoint: '/api/user/api_keys'
});

export const GET = handler.get;

export async function POST(req: Parameters<typeof handler.post>[0]) {
  const response = await handler.post(req);
  response.headers.set('Cache-Control', 'no-store');
  return response;
}
