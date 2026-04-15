import { apiClient } from './client'

export interface Schema {
  id: number
  instance_id: number
  instance_name: string
  env: string
  db_name: string
  schema_name: string
  pg_user: string
  owner_email?: string
  status: string
}

export interface SchemaCreate {
  instance_id: number
  db_name: string
  schema_name: string
  pg_user: string
  owner_email?: string
}

export const getSchemas = async (instance_id?: number) =>
  (await apiClient.get('/schemas', { params: instance_id ? { instance_id } : {} })).data as Schema[]

export const createSchema = async (data: SchemaCreate) =>
  (await apiClient.post('/schemas', data)).data as Schema

export const getSchemaPermissions = async (schema_id: number) =>
  (await apiClient.get(`/schemas/${schema_id}/permissions`)).data

export const triggerCollect = async (schema_id: number) =>
  (await apiClient.post(`/schemas/${schema_id}/collect`)).data

export interface RoleInfo {
  rolname: string
  rolsuper: boolean
  rolcreaterole: boolean
  rolcreatedb: boolean
  rolcanlogin: boolean
  rolreplication: boolean
  rolconnlimit: number
  members: string[]
  member_of: string[]
}

export const getSchemaRoles = async (schema_id: number) =>
  (await apiClient.get(`/schemas/${schema_id}/roles`)).data as RoleInfo[]
