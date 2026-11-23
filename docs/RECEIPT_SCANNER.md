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

## Privacy

- The picture is read **on the device itself**. It is **not uploaded, not saved, and not sent to any company**.
- Mobile numbers on the receipt are **ignored and never kept**.
- Only the details you confirm and save are stored (reference number, amount, name, time).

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
