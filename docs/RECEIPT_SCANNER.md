# Receipt scanner

Take a photo of a receipt, or upload a screenshot, and the form fills itself in:
**reference number, amount, name (if the receipt shows one), and the receipt's date and time.**

## How to use it

**Cash Out** (the customer sent money to you): open **Cash Out** and tap **Take a photo** of the receipt on the
customer's phone (or **Upload screenshot** of the notification on your own phone).

**Cash In** (you sent money to the customer): open **Cash In** and tap **Upload screenshot** to choose the
screenshot of the money you sent. If you use one device for both GCash and this app, take the screenshot first,
then upload it from the gallery.

After scanning:
1. The details appear in the form. Anything the scanner was **not sure about is highlighted in yellow** with "Please check it".
2. Check the amount against the receipt. **The scanner can make mistakes, so look before you save.**
3. Press **Save** as usual. Nothing is saved until you do.

## What it checks for you

| Check | What you see |
|---|---|
| Receipt time | Green: "The receipt is from ... That matches now." Yellow: "This receipt is from Oct 20 (2 days ago), not from just now." (catches an old receipt shown again) |
| Reused receipt | The duplicate-reference warning, for both cash-in and cash-out |
| Wrong kind of receipt | For a cash-in, a yellow note if the receipt looks like money you RECEIVED |
| Unsure fields | Yellow field with "Please check it" |

Staff cannot change the saved time (it is always the real time of saving). The owner sees a button to record the
transaction with the receipt's date and time instead.

## The receipt picture is saved as proof

When you press Save, the receipt picture is saved **together with the transaction**, as supporting evidence.
Either both are saved or neither is.

- Open any transaction to see its **Receipt picture** (tap it to enlarge). A small paperclip in the lists shows which records have one.
- It is a clear colour copy, shrunk to a few hundred KB, with a **fingerprint** (SHA-256) so any later change would be noticeable.
- **It can never be edited or deleted**, not even by the owner. Cancelling a transaction keeps its picture.
- Who can see it: exactly the people who can open that transaction (staff: today's transactions only; owner: everything).
- Forgot to scan? On the transaction, tap **Add a receipt picture**. Staff can do this for their own transaction from today; the owner for any. A picture can be added **once** and never replaced.
- If a picture is refused (too big, not a real photo/screenshot), the transaction is **not** saved, so you never end up with half a record.

## Privacy

- The picture is **read on the device itself** (nothing is sent to any scanning company).
- Only when you press Save is the picture stored, in your own database, behind the same access rules as the transactions.
- The saved picture shows whatever is on the receipt, which can include a partly hidden mobile number. The system itself **never copies mobile numbers into any field**.

## Storage space (please read)

Each picture takes roughly **60-250 KB**. At about 30 transactions a day that is roughly **1-2 GB a year**.
The free Supabase plan includes 500 MB of database space, so on the free plan it fills up within months, and a paid plan
includes much more. Check your usage any time:

```sql
select pg_size_pretty(pg_total_relation_size('public.transaction_receipts')) as receipts_size,
       count(*) as receipts
from public.transaction_receipts;
```

Also check **Supabase -> Settings -> Usage**. If space becomes a problem, tell me: the pictures can be moved into Supabase file
storage (more room), or older ones can be exported for the owner's own archive.

## Names

The scanner reads a name when the receipt labels it ("Sent to", "from", "Recipient") **and also when it is just printed on its
own line**, as on most GCash receipts, usually right above the mobile number (like `JU**** DE**`). A name found without a label
is a guess, so the Customer name box turns yellow and says "Please check it". Mobile numbers are ignored.

**Asterisks are kept exactly as on the receipt**, so `VI*N IZ*A J.` is saved as `VI*N IZ*A J.`. Small masked names are the hardest
thing for a scanner to read, so the app reads the name **twice**: once with the whole receipt, then again after cutting out
just the name line, enlarging it, and allowing only letters, asterisks, periods and dashes. If the scanner prints the asterisks
as a dot or another mark, it is turned back into `*`. If a digit is read in the middle of a word (like `I2A`), it is treated as a
misread letter, not the end of the name.

The scanner can still miss an asterisk if it cannot see it in the picture. Always compare the Customer name box with the receipt.
To correct a saved name, the owner opens the transaction and taps **Edit**.

## Tips for a good scan

- Screenshots read best. For a photo of another phone: hold steady, fill the frame, avoid glare, brightest screen.
- Keep the whole receipt in the picture, not cut off.
- Dark-mode screens are handled, but light mode is more accurate.

## The first scan is slower

The first time, the scanner loads its reading files (a few seconds on Wi-Fi, longer on weak data). After that they are
kept by the browser and it is much faster. You see "Getting the scanner ready (first time only)...".

## If something does not work

| What you see | What to do |
|---|---|
| "The scanner files are not installed on this site yet" | Run `npm install`, then restart the app (`npm run dev`). On the live site, redeploy (the build installs them automatically) |
| "Could not find the details in that picture" | Try a clearer photo or a screenshot; or just type them. Tap **Show what the scanner read** to see the text it found |
| Works on your laptop but not on the live site | Press F12, open Console, and look for lines starting "Refused to...". Send me that line |
| A field is wrong | Fix it by hand. Then send me the text from **Show what the scanner read** (hide names and numbers first) so I can teach the reader that receipt layout |

## For the developer

- The reading engine is **tesseract.js** (runs in the browser with WebAssembly). Its files are copied into `public/ocr`
  by `scripts/copy-ocr-assets.mjs` (automatic before `npm run dev` and `npm run build`; the build fails if they are missing).
- The security policy allows exactly what the scanner needs and nothing more: `'wasm-unsafe-eval'` and same-site workers.
- Receipt layouts are matched by rules in `src/utils/receiptParser.js` (tested in `tests/unit/receipt-parser.test.js`).
  To support a new layout, add a sample to that test file and adjust the rule.
- `npm run verify:deploy` also checks that the scanner files are live on the site.
