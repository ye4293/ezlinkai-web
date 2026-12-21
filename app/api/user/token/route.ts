import { ApiHandler } from '@/app/lib/api-handler';

const handler = new ApiHandler({
  endpoint: '/api/user/token'
});

export async function POST(req: Parameters<typeof handler.post>[0]) {
  const response = await handler.post(req);
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

export async function GET() {
  return Response.json(
    { success: false, message: '请使用 POST 请求生成管理令牌' },
    { status: 405, headers: { Allow: 'POST', 'Cache-Control': 'no-store' } }
  );
}
