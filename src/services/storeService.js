import { supabase } from './supabaseClient'
import { call } from './errors'
import { cleanText } from '../utils/validation'

function mapSettings(row) {
  return {
    storeName: row.store_name,
    timezone: row.timezone,
    staffHistoryDays: row.staff_history_days,
    logo: row.logo_data ?? null,
  }
}

export async function getStoreSettings() {
  try {
    const { data } = await call(
      supabase.from('store_settings').select('store_name, timezone, staff_history_days, logo_data').maybeSingle(),
    )
    return data ? mapSettings(data) : null
  } catch (error) {
    // The logo column only exists after migration 9. Until then, keep everything else working.
    if (!/logo_data/i.test(error.message ?? '')) throw error
    const { data } = await call(
      supabase.from('store_settings').select('store_name, timezone, staff_history_days').maybeSingle(),
    )
    return data ? mapSettings(data) : null
  }
}

export async function updateStoreSettings({ storeName, staffHistoryDays }) {
  const { data } = await call(
    supabase.rpc('update_store_settings', {
      p_store_name: cleanText(storeName),
      p_staff_history_days: staffHistoryDays,
    }),
  )
  return mapSettings(data)
}

// Owner only. Pass null to remove the logo. The database checks it is a real, small picture.
export async function updateStoreLogo(dataUrl) {
  await call(supabase.rpc('set_store_logo', { p_logo: dataUrl ?? null }))
}
