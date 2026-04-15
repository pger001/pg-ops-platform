import { apiClient } from './client'

export const getConnections = async (instance_id?: number) =>
  (await apiClient.get('/monitor/connections', { params: instance_id ? { instance_id } : {} })).data

export const getSlowQueries = async (instance_id?: number, sort_by?: string) =>
  (await apiClient.get('/monitor/slow-queries', { params: { instance_id, sort_by } })).data
