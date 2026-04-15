import { apiClient } from './client'

export interface RiskItem {
  level: 'block' | 'warn' | 'ok'
  message: string
  suggestion: string
}

export const analyzeSql = async (sql_text: string, schema_ids: number[] = []) =>
  (await apiClient.post('/batch/analyze', { sql_text, schema_ids })).data as {
    risks: RiskItem[]
    blocked: boolean
  }

export const submitBatch = async (sql_text: string, schema_ids: number[]) =>
  (await apiClient.post('/batch/submit', { sql_text, schema_ids })).data

export const getJobResults = async (job_id: number) =>
  (await apiClient.get(`/batch/${job_id}/results`)).data

export const approveJob = async (job_id: number) =>
  (await apiClient.post(`/batch/${job_id}/approve`)).data

export interface QueryTableResult {
  table: string
  columns: string[]
  rows: (string | null)[][]
  total: number
  duration_ms: number
  error: string | null
}

export interface ParallelQueryResult {
  schema: string
  instance: string
  results: QueryTableResult[]
  total_ms: number
}

export const parallelQuery = async (
  schema_id: number,
  tables: string[],
  where_clause: string = '',
  limit: number = 100,
) =>
  (await apiClient.post('/batch/query', { schema_id, tables, where_clause, limit }))
    .data as ParallelQueryResult
