// 与后端接口对齐的类型定义
// 注意：pg 驱动把 BIGSERIAL(int8) 以字符串返回，所以 id 是 string 不是 number

export interface AuthTokens {
  accessToken: string
  refreshToken: string
}

export interface Item {
  id: string
  user_id: string
  name: string
  code: string
  created_at: string
  updated_at: string
}

export interface ItemListResponse {
  data: Item[]
  total: number
  page: number
  pageSize: number
}

export interface AuthEnvelope {
  code: number
  msg?: string
  data?: {
    id?: string
    username?: string
    accessToken?: string
    refreshToken?: string
  }
}
