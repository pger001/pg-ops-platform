import { createBrowserRouter, Navigate } from 'react-router-dom'
import AuthGuard from './components/AuthGuard'
import Layout from './components/Layout'
import LoginPage from './pages/Login/LoginPage'
import PermissionPage from './pages/Permission/PermissionPage'
import BatchChangePage from './pages/BatchChange/BatchChangePage'
import MonitorPage from './pages/Monitor/MonitorPage'
import AuditPage from './pages/Audit/AuditPage'
import BackupPage from './pages/Backup/BackupPage'

export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    path: '/',
    element: <AuthGuard />,
    children: [
      {
        element: <Layout />,
        children: [
          { index: true, element: <Navigate to="/permissions" replace /> },
          { path: 'permissions', element: <PermissionPage /> },
          { path: 'batch', element: <BatchChangePage /> },
          { path: 'monitor', element: <MonitorPage /> },
          { path: 'audit', element: <AuditPage /> },
          { path: 'backup', element: <BackupPage /> },
        ],
      },
    ],
  },
])
