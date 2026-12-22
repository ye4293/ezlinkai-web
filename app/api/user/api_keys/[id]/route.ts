import { ApiHandler } from '@/app/lib/api-handler';

const handler = new ApiHandler({
  endpoint: '/api/user/api_keys/:id',
  useParams: true
});

export const DELETE = handler.delete;
