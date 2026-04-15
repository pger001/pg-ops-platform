import { apiClient } from './client'

export interface Instance {
  id: number
  name: string
  host: string
  port: number
  env: string
  vault_path: string
  pg_user: string | null
  status: string
  created_at: string
}

export interface InstanceCreate {
  name: string
  host: string
  port: number
  env: string
  vault_path?: string
  pg_user?: string
  pg_password?: string
}

export interface InstanceUpdate {
  name?: string
  host?: string
  port?: number
  env?: string
  vault_path?: string
  pg_user?: string
  pg_password?: string   // 空字符串=不修改密码，非空=更新密码
}

export const getInstances = async (): Promise<{ items: Instance[]; total: number }> =>
  (await apiClient.get('/instances')).data

export const createInstance = async (data: InstanceCreate) =>
  (await apiClient.post('/instances', data)).data as Instance

export const updateInstance = async (id: number, data: InstanceUpdate) =>
  (await apiClient.put(`/instances/${id}`, data)).data as Instance

export const updateInstanceStatus = async (id: number, status: 'active' | 'disabled') =>
  (await apiClient.put(`/instances/${id}/status`, { status })).data as Instance

export const getInstanceDatabases = async (id: number): Promise<string[]> =>
  (await apiClient.get(`/instances/${id}/databases`)).data.databases

export const getInstanceSchemas = async (id: number, db_name: string): Promise<string[]> =>
  (await apiClient.get(`/instances/${id}/schemas`, { params: { db_name } })).data.schemas
