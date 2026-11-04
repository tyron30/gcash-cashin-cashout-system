# Words used in the app

The app uses everyday store words. Behind the scenes the database keeps its technical names
(for example the status is stored as `voided`), but people only ever read the words below.

| Old technical word | What the app says now | Where |
|---|---|---|
| Combined Volume | **Total Handled** (Cash In + Cash Out added together) | Dashboard, End of Day, Reports, CSV |
| Net Cash Movement | **Cash Difference** (Cash In minus Cash Out) | Dashboard, End of Day, Reports, CSV |
| Fees Collected / Service charges | **Fees Earned** (charges from customers) | Dashboard, End of Day, Reports, CSV |
| Void / Voided | **Cancel / Cancelled** | Buttons, badges, filters, messages, CSV |
| Sender / receiver name | **Customer name** | Forms, lists, details, CSV |
| Business date | **Day** | Details, messages |
| Daily Closing | **End of Day** | Menu, page title, printed report |
| Closing summary | **End-of-day count** | End of Day page |
| Actual cash counted | **Cash counted in your drawer** | End of Day page |
| Recorded cash balance | **Cash you should have** | End of Day page |
| Shortage / Overage | **Short by / Over by** | End of Day page |
| Reports & Export | **Reports** (button: **Download for Excel**) | Menu, Reports page |
| Audit logs | **Activity Log** | Menu, page title |

Meanings in one line each:
- **Total Handled**: all the money that went through GCash (not your income).
- **Cash Difference**: Cash In minus Cash Out. It is *not* the cash in your drawer. Count the drawer at the end of the day.
- **Fees Earned**: what you charged customers, before your own costs. It is not profit.

## Changing a word

The main words live in one file: `src/utils/words.js`. Change a word there and it changes everywhere.
A few sentences are written directly in the screens (search the project for the old text).
Run `npm test` afterwards: a test fails if any of the old technical phrases come back onto a screen.
Database messages are translated automatically (for example "voided" is shown as "cancelled").
