import { auth } from '@/auth';
import { NextRequest } from 'next/server';

interface ApiHandlerOptions {
  requireAuth?: boolean;
  endpoint: string;
  useParams?: boolean;
}

export class ApiHandler {
  private baseUrl: string;
  private endpoint: string;
  private requireAuth: boolean;
  private useParams: boolean;

  constructor(options: ApiHandlerOptions) {
    this.baseUrl = process.env.NEXT_PUBLIC_API_BASE_URL || '';
    this.endpoint = options.endpoint;
    this.requireAuth = options.requireAuth ?? true;
    this.useParams = options.useParams ?? false;
  }

  private async getAuthHeaders(req: NextRequest) {
    // 外部脚本可携带管理令牌；身份与权限仍由后端实时校验。
    // 显式 Bearer 优先，失效令牌不能回退到浏览器中的其他账号。
    const authorization = req.headers.get('authorization');
    if (authorization?.startsWith('Bearer ')) {
      return { Authorization: authorization };
    }
    const session = await auth();
    if (!session?.user?.accessToken) return {};
    const headers: Record<string, string> = {
      Authorization: `Bearer ${session.user.accessToken}`
    };
    if (session.user.id) {
      headers['Ezlinkai-User'] = String(session.user.id);
    }
    return headers;
  }

  private async handleRequest(req: NextRequest, method: string) {
    try {
      let endpoint = this.endpoint;

      // 处理路由参数
      if (this.useParams) {
        const url = new URL(req.url);
        const pathParts = url.pathname.split('/');
        const paramPattern = /:[a-zA-Z]+/g;

        // 替换所有 :param 形式的参数
        endpoint = endpoint.replace(paramPattern, () => {
          const paramValue = pathParts[pathParts.length - 1]; // 获取URL最后一段作为参数值
          return paramValue;
        });
      }

      const url = new URL(this.baseUrl + endpoint);
      req.nextUrl.searchParams.forEach((value, key) => {
        url.searchParams.set(key, value);
      });

      const authHeaders = this.requireAuth
        ? await this.getAuthHeaders(req)
        : {};
      const headers = new Headers();

      // 合并认证头
      Object.entries(authHeaders).forEach(([key, value]) => {
        headers.set(key, value);
      });

      // 构建请求选项
      const fetchOptions: RequestInit = {
        method,
        headers,
        cache: this.requireAuth ? 'no-store' : undefined,
        redirect: 'follow'
      };

      // 只对非 GET 请求处理请求体
      if (method !== 'GET') {
        const contentType = req.headers.get('content-type');
        const body = await req.text();

        if (body) {
          fetchOptions.body = body;
          headers.set('content-type', contentType || 'application/json');
          headers.set('content-length', Buffer.byteLength(body).toString());
        }
      }

      const response = await fetch(url.toString(), fetchOptions);

      if (!response.ok) {
        const errorData = await response.json().catch(() => null);
        return new Response(
          JSON.stringify({
            error: errorData || 'API request failed',
            status: response.status,
            message: response.statusText
          }),
          {
            status: response.status,
            headers: {
              'Content-Type': 'application/json',
              ...(this.requireAuth ? { 'Cache-Control': 'no-store' } : {})
            }
          }
        );
      }

      const data = await response.json();
      return new Response(JSON.stringify(data), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          ...(this.requireAuth ? { 'Cache-Control': 'no-store' } : {})
        }
      });
    } catch (error) {
      if (process.env.NODE_ENV === 'development') {
        process.stderr.write(
          `API Handler Error: ${
            error instanceof Error
              ? error.stack ?? error.message
              : String(error)
          }\n`
        );
      }
      return new Response(
        JSON.stringify({
          error: 'Internal Server Error',
          details: error instanceof Error ? error.message : 'Unknown error'
        }),
        {
          status: 500,
          headers: { 'Content-Type': 'application/json' }
        }
      );
    }
  }

  public get = (req: NextRequest) => this.handleRequest(req, 'GET');
  public post = (req: NextRequest) => this.handleRequest(req, 'POST');
  public put = (req: NextRequest) => this.handleRequest(req, 'PUT');
  public delete = (req: NextRequest) => this.handleRequest(req, 'DELETE');
}
