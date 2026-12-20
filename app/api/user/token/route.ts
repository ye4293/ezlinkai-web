import { ApiHandler } from '@/app/lib/api-handler';

const handler = new ApiHandler({
  endpoint: '/api/user/token'
});

export const POST = handler.post;
export const GET = handler.post;
