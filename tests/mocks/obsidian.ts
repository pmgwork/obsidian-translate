export interface RequestUrlParam {
  url: string;
  method?: string;
  contentType?: string;
  body?: string | ArrayBuffer;
  headers?: Record<string, string>;
  throw?: boolean;
}

export function requestUrl(request: RequestUrlParam | string): Promise<never> {
  void request;
  return Promise.reject(new Error("requestUrl must be replaced by a test transport."));
}
