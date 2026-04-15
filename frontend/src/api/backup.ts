import { apiClient } from './client'

export const getBackupRecords = async (instance_id?: number, status?: string) =>
  (await apiClient.get('/backup', { params: { instance_id, status } })).data

export const triggerBackup = async (schema_id: number) =>
  (await apiClient.post(`/backup/schema/${schema_id}`)).data

export const getBackupSummary = async () =>
  (await apiClient.get('/backup/summary')).data

export const executeRollback = async (backup_id: number) =>
  (await apiClient.post(`/backup/${backup_id}/rollback`)).data
