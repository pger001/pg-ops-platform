import { apiClient } from './client'

export const getAuditLogs = async (params: Record<string, unknown> = {}) =>
  (await apiClient.get('/audit', { params })).data

export const getAuditDetail = async (id: number) =>
  (await apiClient.get(`/audit/${id}`)).data

export const exportAudit = async (start_time?: string, end_time?: string) => {
  const res = await apiClient.get('/audit/export', {
    params: { start_time, end_time },
    responseType: 'blob',
  })
  const url = URL.createObjectURL(res.data)
  const a = document.createElement('a')
  a.href = url
  a.download = 'audit_logs.csv'
  a.click()
  URL.revokeObjectURL(url)
}
