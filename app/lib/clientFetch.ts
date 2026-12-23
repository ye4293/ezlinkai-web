import axios, {
  AxiosInstance,
  InternalAxiosRequestConfig,
  AxiosRequestHeaders,
  AxiosResponse
} from 'axios';
import { getSession } from 'next-auth/react';
import { isStepUpError, requestReauth } from '@/app/lib/stepup';
import { handleSessionExpired } from '@/app/lib/session-expired';

// 创建 axios 实例 - Vercel Pro 会员 5 分钟超时
const request: AxiosInstance = axios.create({
  baseURL: '', // 使用相对路径，通过 Next.js API routes 代理请求
  timeout: 295000, // Pro 会员：5 分钟超时，预留 5 秒安全余量
  headers: {
    'Content-Type': 'application/json'
  }
});

// 缓存 session，避免每次请求都调用 getSession()
let cachedSession: any = null;
let sessionPromise: Promise<any> | null = null;
let lastSessionFetch = 0;
const SESSION_CACHE_TTL = 60 * 1000; // 缓存 60 秒

async function getCachedSession() {
  const now = Date.now();
  if (cachedSession && now - lastSessionFetch < SESSION_CACHE_TTL) {
    return cachedSession;
  }
  if (!sessionPromise) {
    sessionPromise = getSession()
      .then((session) => {
        cachedSession = session;
        lastSessionFetch = Date.now();
        sessionPromise = null;
        return session;
      })
      .catch((err) => {
        sessionPromise = null;
        throw err;
      });
  }
  return sessionPromise;
}

export function clearSessionCache() {
  cachedSession = null;
  lastSessionFetch = 0;
  sessionPromise = null;
}

// 请求拦截器
request.interceptors.request.use(
  async (config: InternalAxiosRequestConfig<any>) => {
    const session = await getCachedSession();
    if (session?.user?.accessToken) {
      config.headers = {
        ...config.headers,
        Authorization: `Bearer ${session.user.accessToken}`
      } as AxiosRequestHeaders;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// 响应拦截器
request.interceptors.response.use(
  (response: AxiosResponse) => {
    // 对响应数据做点什么
    const { data, status } = response;
    // 根据后端约定的状态码判断请求是否成功
    // console.log(response.status);
    // console.log(response.statusText);
    if (status === 200) {
      return data;
    }
    return Promise.reject(new Error(data.message || '请求失败'));
  },
  (error) => {
    // 处理错误响应
    if (error.response) {
      // 敏感操作 step-up 过期：弹出密码 + TOTP 验证，通过后重放原请求
      const originalConfig = error.config as
        | (InternalAxiosRequestConfig & { _stepUpRetried?: boolean })
        | undefined;
      if (
        isStepUpError(error.response.status, error.response.data) &&
        originalConfig &&
        !originalConfig._stepUpRetried
      ) {
        return requestReauth().then((verified) => {
          if (!verified) {
            return error.response;
          }
          originalConfig._stepUpRetried = true;
          return request.request(originalConfig);
        });
      }
      // console.log(error.response);
      switch (error.response.status) {
        case 401:
          // 后端会话过期：清除登录态并跳转登录页
          handleSessionExpired(error.config?.url ?? '');
          break;
        case 403:
          // 禁止访问处理
          break;
        case 404:
          // 资源不存在处理
          break;
        default:
          // 其他错误处理
          break;
      }
      // console.log(error.response.status);
      // console.log(error.response.statusText);
      // console.log('error.response', error.response)
      return error.response;
    }
    return Promise.reject(error);
  }
);

// 封装 GET 请求
export function get<T>(url: string, params?: any): Promise<T> {
  return request.get(url, { params });
}

// 封装 POST 请求
export function post<T>(url: string, data?: any): Promise<T> {
  return request.post(url, data);
}

// 封装 PUT 请求
export function put<T>(url: string, data?: any): Promise<T> {
  return request.put(url, data);
}

// 封装 DELETE 请求
export function del<T>(url: string): Promise<T> {
  return request.delete(url);
}

export default request;
