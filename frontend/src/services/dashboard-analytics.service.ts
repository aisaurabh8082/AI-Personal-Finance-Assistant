import { apiRequest } from './api'
export async function fetchDashboardAnalytics(month:string,signal:AbortSignal){const r=await apiRequest('/api/dashboard/analytics?month='+encodeURIComponent(month),{credentials:'include',cache:'no-store',signal});if(!r.ok)throw new Error('Analytics preview unavailable.');return (await r.json()).data}
