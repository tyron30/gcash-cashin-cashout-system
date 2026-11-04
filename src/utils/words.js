// The everyday words used on screen. Change a word here and it changes everywhere.
// (Behind the scenes the database still says "voided", "volume" etc. Only what
// people READ is translated into plain store language.)

export const WORDS = {
  // Money cards
  totalCashIn: 'Total Cash In',
  totalCashOut: 'Total Cash Out',
  totalHandled: 'Total Handled',
  totalHandledHelp: 'Cash In + Cash Out added together',
  cashDifference: 'Cash Difference',
  cashDifferenceHelp: 'Cash In minus Cash Out',
  feesEarned: 'Fees Earned',
  feesEarnedHelp: 'Charges from customers',
  transactionsToday: 'Transactions Today',
  transactions: 'Transactions',

  // Cancelling a mistake
  cancelled: 'Cancelled',
  cancelRecord: 'Cancel',

  // Names of things
  customerName: 'Customer name',
  endOfDay: 'End of Day',
  reports: 'Reports',
  activityLog: 'Activity Log',
}

// Turns technical wording (for example from database messages) into the store's plain words.
const REPLACEMENTS = [
  [/\bvoided\b/g, 'cancelled'],
  [/\bVoided\b/g, 'Cancelled'],
  [/\bvoid\b/g, 'cancel'],
  [/\bVoid\b/g, 'Cancel'],
  [/\bBusiness date\b/g, 'The day'],
  [/\bbusiness date\b/g, 'day'],
]

export function plainWords(text) {
  return REPLACEMENTS.reduce((result, [pattern, replacement]) => result.replace(pattern, replacement), String(text ?? ''))
}
